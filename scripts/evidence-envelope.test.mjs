import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { validateEvidenceEnvelope } from "./evidence-envelope.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const ADAPTER = join(ROOT, "scripts/value-gated-activation-host-adapter.mjs");
const JS_VALIDATOR = join(ROOT, "scripts/evidence-envelope.mjs");
const PY_VALIDATOR = join(ROOT, "scripts/evidence_envelope.py");
const SKILL_FILE = join(ROOT, "shared-skills/value-gated-activation/SKILL.md");
const VALID_FIXTURE = join(ROOT, "scripts/fixtures/evidence-envelope-valid.v1.json");
const NOT_RUN_FIXTURE = join(ROOT, "scripts/fixtures/evidence-envelope-not-run.v1.json");
const PYTHON_AVAILABLE =
  spawnSync("python3", ["--version"], { encoding: "utf8", timeout: 10_000 }).status === 0;

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function runNode(args, input) {
  return spawnSync(process.execPath, args, {
    cwd: ROOT,
    input,
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 8 * 1024 * 1024,
  });
}

function validateWithJsCli(envelope) {
  return runNode([JS_VALIDATOR, "validate", "-"], JSON.stringify(envelope));
}

function runPython(args, input) {
  return spawnSync("python3", args, {
    cwd: ROOT,
    input,
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 8 * 1024 * 1024,
  });
}

function validateWithPythonCli(envelope) {
  return runPython([PY_VALIDATOR, "validate", "-"], JSON.stringify(envelope));
}

function makeExecutedCheck(id, expect, startedAt, result) {
  const finishedAt = new Date().toISOString();
  return {
    id,
    expect,
    status:
      (expect === "success" && result.status === 0) ||
      (expect === "rejection" && result.status !== 0 && result.status !== null)
        ? "pass"
        : "fail",
    executed: true,
    exitCode: result.status,
    startedAt,
    finishedAt,
    durationMs: Math.max(0, Date.parse(finishedAt) - Date.parse(startedAt)),
    stdoutSha256: sha256(result.stdout),
    stderrSha256: sha256(result.stderr),
  };
}

function realExecutionEnvelope() {
  const validInput = JSON.stringify({
    userMessage: "Synthetic direct request for $format-report; retain exact text.",
  });
  const rejectionInput = JSON.stringify({ userMessage: "" });
  const args = [
    ADAPTER,
    "fallback",
    "compose",
    "--role",
    "system",
    "--input",
    "-",
  ];
  const successStartedAt = new Date().toISOString();
  const success = runNode(args, validInput);
  assert.equal(success.status, 0, success.stderr);
  const rejectionStartedAt = new Date().toISOString();
  const rejection = runNode(args, rejectionInput);
  assert.equal(rejection.status, 2);
  assert.equal(rejection.stdout, "");
  assert.match(rejection.stderr, /userMessage/);

  return {
    schema: "10k-skill.evidence-envelope/v1",
    envelopeId: "ev-test-real-execution",
    createdAt: new Date().toISOString(),
    producer: { name: "evidence-envelope.test", version: "0.1.0" },
    subject: {
      kind: "verification",
      id: "fallback-compose-real-execution",
      ruleVersion: "0.1.0",
      ruleSha256: sha256(readFileSync(SKILL_FILE)),
    },
    host: {
      name: "node",
      version: process.versions.node,
      isolation: "stateless",
      network: "not_used",
    },
    input: {
      summary: "Synthetic direct request and empty-message rejection payload generated in test.",
      // 这里记录两条 stdin 的联合摘要，确保 envelope 与被测输入可对应。
      sha256: sha256(`${validInput}\n${rejectionInput}`),
    },
    command: {
      argv: ["node", "scripts/value-gated-activation-host-adapter.mjs", "fallback", "compose", "--role", "system", "--input", "-"],
      cwd: "$REPO_ROOT",
      env: { NODE_ENV: "test" },
    },
    environment: { os: process.platform, arch: process.arch },
    checks: [
      makeExecutedCheck("valid-compose", "success", successStartedAt, success),
      makeExecutedCheck("empty-message-rejected", "rejection", rejectionStartedAt, rejection),
    ],
    result: {
      status: "pass",
      summary: "Real success and real non-zero rejection both executed.",
      notRunReason: null,
    },
    rollback: { command: null, verified: null },
  };
}

test("真实成功与真实拒绝生成 envelope，并经 JS 与 Python 校验器共同通过", () => {
  const envelope = realExecutionEnvelope();
  const jsResult = validateEvidenceEnvelope(envelope);
  assert.equal(jsResult.ok, true, jsResult.errors.join("\n"));
  const jsCli = validateWithJsCli(envelope);
  assert.equal(jsCli.status, 0, jsCli.stdout || jsCli.stderr);
  assert.equal(JSON.parse(jsCli.stdout).ok, true);
  if (PYTHON_AVAILABLE) {
    const pyCli = validateWithPythonCli(envelope);
    assert.equal(pyCli.status, 0, pyCli.stdout || pyCli.stderr);
    assert.equal(JSON.parse(pyCli.stdout).ok, true);
  }
});

test("静态有效与 not_run 夹具均通过两种校验器", () => {
  for (const fixturePath of [VALID_FIXTURE, NOT_RUN_FIXTURE]) {
    const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
    const jsResult = validateEvidenceEnvelope(fixture);
    assert.equal(jsResult.ok, true, `${fixturePath}: ${jsResult.errors.join("\n")}`);
    const jsCli = validateWithJsCli(fixture);
    assert.equal(jsCli.status, 0, jsCli.stdout || jsCli.stderr);
    if (PYTHON_AVAILABLE) {
      const pyCli = validateWithPythonCli(fixture);
      assert.equal(pyCli.status, 0, pyCli.stdout || pyCli.stderr);
    }
  }
});

test("两种校验器共同拒绝伪造 pass、not_run 混入执行、零退出拒绝、缺失字段与非法日期", () => {
  const base = realExecutionEnvelope();
  const cases = [];

  const forgedPass = structuredClone(base);
  forgedPass.checks = forgedPass.checks.map((check) => ({
    ...check,
    status: "not_run",
    executed: false,
    exitCode: null,
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    stdoutSha256: null,
    stderrSha256: null,
  }));
  cases.push(["forged-pass-with-only-not-run-checks", forgedPass]);

  const notRunWithExecution = structuredClone(base);
  notRunWithExecution.result = {
    status: "not_run",
    summary: "forged",
    notRunReason: "forged",
  };
  cases.push(["not-run-with-executed-pass-check", notRunWithExecution]);

  const zeroExitRejection = structuredClone(base);
  zeroExitRejection.checks[1].exitCode = 0;
  cases.push(["rejection-exit-zero", zeroExitRejection]);

  const nonzeroSuccess = structuredClone(base);
  nonzeroSuccess.checks[0].exitCode = 1;
  cases.push(["success-nonzero-exit", nonzeroSuccess]);

  const missingHash = structuredClone(base);
  delete missingHash.checks[0].stdoutSha256;
  cases.push(["missing-stdout-hash", missingHash]);

  const noRejection = structuredClone(base);
  noRejection.checks = [noRejection.checks[0]];
  cases.push(["pass-without-rejection", noRejection]);

  const addCase = (name, mutate) => {
    const envelope = structuredClone(base);
    mutate(envelope);
    cases.push([name, envelope]);
  };
  addCase("missing-host-version", (envelope) => delete envelope.host.version);
  addCase("missing-result-notRunReason", (envelope) => delete envelope.result.notRunReason);
  addCase("artifacts-null", (envelope) => { envelope.artifacts = null; });
  addCase("rollback-null", (envelope) => { envelope.rollback = null; });
  addCase("rollback-missing-command", (envelope) => delete envelope.rollback.command);
  addCase("artifact-mediaType-null", (envelope) => {
    envelope.artifacts = [{
      path: "evidence/test.txt",
      sha256: "a".repeat(64),
      mediaType: null,
    }];
  });
  addCase("invalid-calendar-date", (envelope) => {
    envelope.createdAt = "2026-02-30T00:00:00Z";
  });
  addCase("invalid-end-of-day", (envelope) => {
    envelope.createdAt = "2026-01-01T24:00:00Z";
  });

  for (const [name, envelope] of cases) {
    const jsResult = validateEvidenceEnvelope(envelope);
    assert.equal(jsResult.ok, false, `${name} 必须被 JS 校验器拒绝`);
    if (PYTHON_AVAILABLE) {
      const pyCli = validateWithPythonCli(envelope);
      assert.notEqual(pyCli.status, 0, `${name} 必须被 Python 校验器拒绝`);
      assert.equal(JSON.parse(pyCli.stdout).ok, false);
    }
  }
});

test("两种校验器接受省略可选字段、Schema 允许的 null 与合法闰日", () => {
  const omittedOptional = structuredClone(realExecutionEnvelope());
  delete omittedOptional.artifacts;
  delete omittedOptional.rollback;
  delete omittedOptional.extensions;
  const nullableVersion = structuredClone(omittedOptional);
  nullableVersion.host.version = null;
  nullableVersion.createdAt = "2024-02-29T23:59:59.123+08:00";

  for (const [name, envelope] of [
    ["omitted-optional", omittedOptional],
    ["nullable-version-and-leap-day", nullableVersion],
  ]) {
    const jsResult = validateEvidenceEnvelope(envelope);
    assert.equal(jsResult.ok, true, `${name}: ${jsResult.errors.join("\n")}`);
    if (PYTHON_AVAILABLE) {
      const pyCli = validateWithPythonCli(envelope);
      assert.equal(pyCli.status, 0, `${name}: ${pyCli.stdout || pyCli.stderr}`);
      assert.equal(JSON.parse(pyCli.stdout).ok, true);
    }
  }
});

test("两种校验器共同拒绝个人绝对路径、秘密值、敏感环境键与未知字段", () => {
  const base = realExecutionEnvelope();
  const cases = [];

  const personalPath = structuredClone(base);
  personalPath.input.summary = `Evidence stored at ${["/Users/", "example/private/result.json"].join("")}`;
  cases.push(["personal-path", personalPath]);

  const secretValue = structuredClone(base);
  secretValue.input.summary = `Synthetic leak ${["ghp_", "1234567890abcdef"].join("")} must be rejected`;
  cases.push(["secret-value", secretValue]);

  const sensitiveEnv = structuredClone(base);
  sensitiveEnv.command.env.OPENAI_API_KEY = "not-redacted-value";
  cases.push(["sensitive-env-key", sensitiveEnv]);

  const unknownField = structuredClone(base);
  unknownField.checks[0].extra = "unknown";
  cases.push(["unknown-field", unknownField]);

  for (const [name, envelope] of cases) {
    const jsResult = validateEvidenceEnvelope(envelope);
    assert.equal(jsResult.ok, false, `${name} 必须被 JS 校验器拒绝`);
    if (PYTHON_AVAILABLE) {
      const pyCli = validateWithPythonCli(envelope);
      assert.notEqual(pyCli.status, 0, `${name} 必须被 Python 校验器拒绝`);
      assert.equal(JSON.parse(pyCli.stdout).ok, false);
    }
  }
});

test("校验命令行对非法 JSON 与非标准数值常量返回非零且输出机器可读失败", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "evidence-envelope-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const badFile = join(dir, "bad.json");
  writeFileSync(badFile, "{bad json");
  const fixture = readFileSync(VALID_FIXTURE, "utf8");
  const inputs = [
    { label: "malformed-json", file: badFile, raw: null },
    {
      label: "nan-constant",
      file: null,
      raw: fixture.replace('"extensions": {', '"extensions": {\n    "nonstandard": NaN,'),
    },
    {
      label: "infinity-constant",
      file: null,
      raw: fixture.replace('"extensions": {', '"extensions": {\n    "nonstandard": Infinity,'),
    },
  ];
  for (const { label, file, raw } of inputs) {
    const jsCli = file
      ? runNode([JS_VALIDATOR, "validate", file])
      : runNode([JS_VALIDATOR, "validate", "-"], raw);
    assert.equal(jsCli.status, 2, label);
    assert.equal(JSON.parse(jsCli.stdout).ok, false, label);
    if (PYTHON_AVAILABLE) {
      const pyCli = file
        ? runPython([PY_VALIDATOR, "validate", file])
        : runPython([PY_VALIDATOR, "validate", "-"], raw);
      assert.notEqual(pyCli.status, 0, label);
      assert.equal(JSON.parse(pyCli.stdout).ok, false, label);
    }
  }
});
