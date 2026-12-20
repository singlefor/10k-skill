import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  assertIsolatedHome,
  codexDisable,
  codexEnable,
  codexGlobalDisable,
  codexGlobalEnable,
  codexGlobalRepair,
  codexGlobalRollback,
  codexGlobalStatus,
  codexRollback,
  codexStatus,
  composeFallback,
  CODEX_POINTER,
  ompProfileDisable,
  ompProfileEnable,
  ompProfileRepair,
  ompProfileRollback,
  ompProfileStatus,
} from "./value-gated-activation-host-adapter.mjs";
import { ompVersion, probeOmpHost } from "./probe-omp-host.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const ADAPTER = join(ROOT, "scripts/value-gated-activation-host-adapter.mjs");
const SKILL_DIR = join(ROOT, "shared-skills/value-gated-activation");
const SKILL_FILE = join(SKILL_DIR, "SKILL.md");
const REFERENCE_FILE = join(SKILL_DIR, "references/activation-contract.md");
const CODEX_AVAILABLE = spawnSync("codex", ["--version"], { encoding: "utf8", timeout: 10_000 }).status === 0;
const OMP_AVAILABLE = Boolean(ompVersion());

function sandbox(t) {
  const home = mkdtempSync(join(tmpdir(), "host-adapter-home-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return home;
}

function runAdapter(args, input, cwd = ROOT) {
  return spawnSync(process.execPath, [ADAPTER, ...args], {
    cwd,
    input,
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 8 * 1024 * 1024,
  });
}

function launchPrompt(home, prompt) {
  const result = runAdapter([
    "codex",
    "launch",
    "--home",
    home,
    "--",
    "debug",
    "prompt-input",
    prompt,
  ]);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  JSON.parse(result.stdout);
  return result.stdout;
}

test("非临时 HOME 必须在写入前被拒绝", (t) => {
  assert.throws(() => assertIsolatedHome(process.env.HOME), /临时目录|isolated|temp/i);
  const home = sandbox(t);
  assert.equal(assertIsolatedHome(home), home);
});

test("Codex 启用幂等，新会话可见薄规则与 Skill 元数据但不预加载正文", { skip: !CODEX_AVAILABLE }, (t) => {
  const home = sandbox(t);
  const optionalSkill = join(home, ".codex/skills/fault-injection");
  mkdirSync(optionalSkill, { recursive: true });
  const optionalBody = "OPTIONAL_BODY_SENTINEL_VALUE_GATED_ACTIVATION";
  writeFileSync(
    join(optionalSkill, "SKILL.md"),
    `---\nname: fault-injection\ndescription: Fault injection candidate\n---\n\n${optionalBody}\n`,
  );
  const irrelevantSkill = join(home, ".codex/skills/irrelevant-skill");
  mkdirSync(irrelevantSkill, { recursive: true });
  const irrelevantBody = "IRRELEVANT_BODY_SENTINEL_VALUE_GATED_ACTIVATION";
  writeFileSync(
    join(irrelevantSkill, "SKILL.md"),
    `---\nname: irrelevant-skill\ndescription: Unrelated candidate\n---\n\n${irrelevantBody}\n`,
  );
  const baseConfig = join(home, ".codex/config.toml");
  writeFileSync(baseConfig, "# preexisting base config\nmodel = \"test-only\"\n");
  const baseBefore = readFileSync(baseConfig, "utf8");

  const first = codexEnable({ home });
  assert.equal(first.changed, true);
  assert.equal(first.status.enabled, true);
  const profilePath = join(home, ".codex/value-gated-activation.config.toml");
  const profileAfterFirst = readFileSync(profilePath, "utf8");
  const second = codexEnable({ home });
  assert.equal(second.changed, false);
  assert.equal(readFileSync(profilePath, "utf8"), profileAfterFirst);
  assert.equal(readFileSync(baseConfig, "utf8"), baseBefore);

  const prompt = launchPrompt(home, "请回答一个普通事实问题");
  assert.ok(prompt.includes(CODEX_POINTER));
  assert.ok(CODEX_POINTER.includes("whenever the task phase, goal, available tools, or risk changes"));
  assert.ok(CODEX_POINTER.includes("Earlier activation is not permission to keep extending"));
  assert.ok(prompt.includes("value-gated-activation"));
  assert.ok(prompt.includes("fault-injection"));
  assert.ok(prompt.includes("irrelevant-skill"));
  assert.equal(prompt.includes(optionalBody), false, "普通任务不得预加载可选 Skill 正文");
  assert.equal(prompt.includes(irrelevantBody), false, "普通任务不得预加载无关 Skill 正文");
  assert.equal(prompt.includes("本 Skill 是跨能力共用的价值门"), false, "宿主规则只注入入口指针");

  const strict = runAdapter(["codex", "launch", "--home", home, "--", "--strict-config", "--version"]);
  assert.equal(strict.status, 0, strict.stderr || strict.stdout);
  assert.match(strict.stdout, /codex-cli/);
});

test("Codex 不丢弃用户点名的原始请求", { skip: !CODEX_AVAILABLE }, (t) => {
  const home = sandbox(t);
  codexEnable({ home });
  const original = "请直接使用 $fault-injection；保留这段原始请求 EXACT_USER_TEXT_9d1b";
  const prompt = launchPrompt(home, original);
  assert.ok(prompt.includes(original));
});

test("Codex 禁用与回滚恢复原行为且重复禁用幂等", { skip: !CODEX_AVAILABLE }, (t) => {
  const home = sandbox(t);
  codexEnable({ home });
  const enabledPrompt = launchPrompt(home, "普通任务 one");
  assert.ok(enabledPrompt.includes(CODEX_POINTER));

  const disabled = codexDisable({ home });
  assert.equal(disabled.changed, true);
  assert.equal(disabled.status.enabled, false);
  assert.equal(codexDisable({ home }).changed, false);
  const disabledPrompt = launchPrompt(home, "普通任务 one");
  assert.equal(disabledPrompt.includes(CODEX_POINTER), false);
  assert.equal(disabledPrompt.includes("value-gated-activation"), false);

  codexEnable({ home });
  const rolledBack = codexRollback({ home });
  assert.equal(rolledBack.changed, true);
  assert.equal(codexStatus({ home }).enabled, false);
});

test("Codex 拒绝覆盖未托管 profile 或错误软链，且禁用不误删", (t) => {
  const home = sandbox(t);
  const codexHome = join(home, ".codex");
  mkdirSync(codexHome, { recursive: true });
  const profile = join(codexHome, "value-gated-activation.config.toml");
  const unmanaged = "developer_instructions = \"user-owned\"\n";
  writeFileSync(profile, unmanaged);
  assert.throws(() => codexEnable({ home }), /未托管|conflict|托管/i);
  assert.equal(readFileSync(profile, "utf8"), unmanaged);
  assert.equal(existsSync(join(codexHome, "skills/value-gated-activation")), false);
  assert.throws(() => codexDisable({ home }), /未托管|conflict|托管/i);
  assert.equal(readFileSync(profile, "utf8"), unmanaged);
});

test("真实全局路径只追加 AGENTS 标记块，跨 profile 生效且回滚字节复原", { skip: !CODEX_AVAILABLE }, (t) => {
  const home = sandbox(t);
  const codexHome = join(home, ".codex");
  mkdirSync(join(codexHome, "skills"), { recursive: true });
  const agentsPath = join(codexHome, "AGENTS.md");
  const originalAgents = "# 用户既有全局指令\nKEEP_ORIGINAL_AGENTS_BYTES\n";
  writeFileSync(agentsPath, originalAgents);
  const baseConfigPath = join(codexHome, "config.toml");
  const baseConfig = "# preexisting base config\nmodel = \"test-only\"\n";
  writeFileSync(baseConfigPath, baseConfig);
  writeFileSync(
    join(codexHome, "other.config.toml"),
    "developer_instructions = \"PROFILE_DEVELOPER_PROBE\"\n",
  );
  const optionalSkill = join(codexHome, "skills/fault-injection");
  mkdirSync(optionalSkill, { recursive: true });
  writeFileSync(
    join(optionalSkill, "SKILL.md"),
    "---\nname: fault-injection\ndescription: synthetic candidate\n---\n\nOPTIONAL_BODY_DO_NOT_PRELOAD\n",
  );

  const first = codexGlobalEnable({ codexHome });
  assert.equal(first.changed, true);
  assert.equal(first.status.enabled, true);
  assert.equal(readFileSync(baseConfigPath, "utf8"), baseConfig);
  assert.equal(readlinkSync(first.status.skillLink.path), realpathSync(SKILL_DIR));
  const afterEnable = readFileSync(agentsPath, "utf8");
  assert.ok(afterEnable.startsWith(originalAgents));
  const second = codexGlobalEnable({ codexHome });
  assert.equal(second.changed, false);
  assert.equal(readFileSync(agentsPath, "utf8"), afterEnable);

  const env = { ...process.env, HOME: home, CODEX_HOME: codexHome };
  for (const args of [
    ["debug", "prompt-input"],
    ["-p", "other", "debug", "prompt-input"],
  ]) {
    const result = spawnSync("codex", args, {
      env,
      encoding: "utf8",
      timeout: 30_000,
      maxBuffer: 32 * 1024 * 1024,
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.ok(result.stdout.includes(CODEX_POINTER));
    assert.ok(result.stdout.includes("KEEP_ORIGINAL_AGENTS_BYTES"));
    assert.ok(result.stdout.includes("value-gated-activation"));
    assert.equal(result.stdout.includes("OPTIONAL_BODY_DO_NOT_PRELOAD"), false);
  }
  const profilePrompt = spawnSync("codex", ["-p", "other", "debug", "prompt-input"], {
    env,
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 32 * 1024 * 1024,
  });
  assert.ok(profilePrompt.stdout.includes("PROFILE_DEVELOPER_PROBE"));
  const strict = spawnSync("codex", ["--strict-config", "--version"], {
    env,
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(strict.status, 0, strict.stderr || strict.stdout);

  const disabled = codexGlobalDisable({ codexHome });
  assert.equal(disabled.changed, true);
  assert.equal(readFileSync(agentsPath, "utf8"), originalAgents);
  assert.equal(existsSync(join(codexHome, "skills/value-gated-activation")), false);
  assert.equal(codexGlobalDisable({ codexHome }).changed, false);
  const disabledPrompt = spawnSync("codex", ["debug", "prompt-input"], {
    env,
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 32 * 1024 * 1024,
  });
  assert.equal(disabledPrompt.stdout.includes(CODEX_POINTER), false);
  assert.ok(disabledPrompt.stdout.includes("KEEP_ORIGINAL_AGENTS_BYTES"));

  assert.equal(codexGlobalEnable({ codexHome }).status.enabled, true);
  const rolledBack = codexGlobalRollback({ codexHome });
  assert.equal(rolledBack.action, "rollback");
  assert.equal(readFileSync(agentsPath, "utf8"), originalAgents);
  assert.equal(readFileSync(baseConfigPath, "utf8"), baseConfig);
});

test("真实全局安装拒绝未托管链接、损坏标记和 AGENTS 符号链接且不写入", (t) => {
  const wrongHome = sandbox(t);
  const wrongCodexHome = join(wrongHome, ".codex");
  const wrongAgents = join(wrongCodexHome, "AGENTS.md");
  mkdirSync(join(wrongCodexHome, "skills"), { recursive: true });
  writeFileSync(wrongAgents, "USER_AGENTS_UNCHANGED\n");
  const wrongTarget = join(wrongHome, "wrong-target");
  mkdirSync(wrongTarget);
  const wrongLink = join(wrongCodexHome, "skills/value-gated-activation");
  symlinkSync(wrongTarget, wrongLink, "dir");
  assert.throws(() => codexGlobalEnable({ codexHome: wrongCodexHome }), /未托管|冲突|覆盖/);
  assert.equal(readFileSync(wrongAgents, "utf8"), "USER_AGENTS_UNCHANGED\n");
  assert.equal(readlinkSync(wrongLink), wrongTarget);
  assert.throws(() => codexGlobalRollback({ codexHome: wrongCodexHome }), /未托管|拒绝/);
  assert.equal(readFileSync(wrongAgents, "utf8"), "USER_AGENTS_UNCHANGED\n");

  const markerHome = sandbox(t);
  const markerCodexHome = join(markerHome, ".codex");
  mkdirSync(markerCodexHome, { recursive: true });
  const malformed = "# >>> value-gated-activation managed block v1 leading-newlines=1 >>>\nBROKEN\n";
  writeFileSync(join(markerCodexHome, "AGENTS.md"), malformed);
  assert.equal(codexGlobalStatus({ codexHome: markerCodexHome }).agentsFile.status, "unmanaged");
  assert.throws(() => codexGlobalEnable({ codexHome: markerCodexHome }), /未托管|损坏/);
  assert.throws(() => codexGlobalDisable({ codexHome: markerCodexHome }), /未托管|损坏/);
  assert.equal(readFileSync(join(markerCodexHome, "AGENTS.md"), "utf8"), malformed);

  const symlinkHome = sandbox(t);
  const symlinkCodexHome = join(symlinkHome, ".codex");
  mkdirSync(join(symlinkCodexHome, "skills"), { recursive: true });
  const target = join(symlinkHome, "user-agents-target.md");
  writeFileSync(target, "TARGET_UNCHANGED\n");
  symlinkSync(target, join(symlinkCodexHome, "AGENTS.md"));
  assert.equal(codexGlobalStatus({ codexHome: symlinkCodexHome }).agentsFile.status, "unmanaged");
  assert.throws(() => codexGlobalEnable({ codexHome: symlinkCodexHome }), /未托管/);
  assert.throws(() => codexGlobalRollback({ codexHome: symlinkCodexHome }), /未托管/);
  assert.equal(readFileSync(target, "utf8"), "TARGET_UNCHANGED\n");
});

test("全局 repair 只修复本机制断链，遇到其他目标时保持原链接不动", (t) => {
  const home = sandbox(t);
  const codexHome = join(home, ".codex");
  mkdirSync(codexHome, { recursive: true });
  writeFileSync(join(codexHome, "AGENTS.md"), "KEEP_REPAIR_USER_TEXT\n");
  codexGlobalEnable({ codexHome });
  const link = join(codexHome, "skills/value-gated-activation");
  unlinkSync(link);
  symlinkSync(join(home, "moved-project/shared-skills/value-gated-activation"), link, "dir");
  assert.equal(codexGlobalStatus({ codexHome }).skillLink.status, "broken-managed");
  const repaired = codexGlobalRepair({ codexHome });
  assert.equal(repaired.changed, true);
  assert.equal(realpathSync(link), realpathSync(SKILL_DIR));
  assert.equal(codexGlobalRepair({ codexHome }).changed, false);
  codexGlobalRollback({ codexHome });

  const otherHome = sandbox(t);
  const otherCodexHome = join(otherHome, ".codex");
  mkdirSync(otherCodexHome, { recursive: true });
  writeFileSync(join(otherCodexHome, "AGENTS.md"), "KEEP_OTHER_USER_TEXT\n");
  codexGlobalEnable({ codexHome: otherCodexHome });
  const otherLink = join(otherCodexHome, "skills/value-gated-activation");
  const otherTarget = join(otherHome, "another-skill");
  mkdirSync(otherTarget);
  unlinkSync(otherLink);
  symlinkSync(otherTarget, otherLink, "dir");
  assert.throws(() => codexGlobalRepair({ codexHome: otherCodexHome }), /未托管|拒绝/);
  assert.equal(readlinkSync(otherLink), otherTarget);
  assert.throws(() => codexGlobalRollback({ codexHome: otherCodexHome }), /未托管|拒绝/);
  assert.ok(readFileSync(join(otherCodexHome, "AGENTS.md"), "utf8").includes(CODEX_POINTER));
});

test("Codex 错误软链不被启用、禁用或回滚覆盖", (t) => {
  const home = sandbox(t);
  const wrong = join(home, "wrong-skill-target");
  const link = join(home, ".codex/skills/value-gated-activation");
  mkdirSync(wrong, { recursive: true });
  mkdirSync(join(home, ".codex/skills"), { recursive: true });
  symlinkSync(wrong, link, "dir");
  assert.throws(() => codexEnable({ home }), /未托管|conflict|托管/i);
  assert.equal(readlinkSync(link), wrong);
  assert.equal(existsSync(join(home, ".codex/value-gated-activation.config.toml")), false);
  assert.throws(() => codexRollback({ home }), /未托管|conflict|托管/i);
  assert.equal(readlinkSync(link), wrong);
});

test("隔离 HOME 内部符号链接不得把写入或启动引到外部", (t) => {
  const home = sandbox(t);
  const outside = mkdtempSync(join(tmpdir(), "host-adapter-outside-"));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  symlinkSync(outside, join(home, ".codex"), "dir");
  assert.throws(() => codexStatus({ home }), /符号链接|非目录|隔离/);
  assert.throws(() => codexEnable({ home }), /符号链接|非目录|隔离/);
  assert.throws(() => codexDisable({ home }), /符号链接|非目录|隔离/);
  assert.throws(() => codexRollback({ home }), /符号链接|未托管|隔离/);
  assert.deepEqual(readdirSync(outside), []);
  const cli = runAdapter(["codex", "enable", "--home", home]);
  assert.notEqual(cli.status, 0);
  assert.deepEqual(readdirSync(outside), []);

  const launchHome = sandbox(t);
  const outsideConfig = mkdtempSync(join(tmpdir(), "host-adapter-outside-config-"));
  t.after(() => rmSync(outsideConfig, { recursive: true, force: true }));
  symlinkSync(outsideConfig, join(launchHome, ".config"), "dir");
  const launched = runAdapter(["codex", "launch", "--home", launchHome, "--", "--version"]);
  assert.notEqual(launched.status, 0);
  assert.deepEqual(readdirSync(outsideConfig), []);
});

test("无 Hook 回退逐字装载唯一共享规则并原样保留显式用户指令", () => {
  const userMessage = "  请直接使用 $explicit-skill，不要改写首尾空白。  ";
  const result = composeFallback({ userMessage, role: "system" });
  assert.equal(result.schema, "value-gated-activation.fallback-request/v1");
  assert.equal(result.runtime, "not_run");
  assert.equal(result.messages.length, 2);
  assert.equal(result.messages[0].role, "system");
  assert.ok(result.messages[0].content.includes(readFileSync(SKILL_FILE, "utf8")));
  assert.ok(result.messages[0].content.includes(readFileSync(REFERENCE_FILE, "utf8")));
  assert.deepEqual(result.messages[1], { role: "user", content: userMessage });
  assert.deepEqual(result.sources, [
    "shared-skills/value-gated-activation/SKILL.md",
    "shared-skills/value-gated-activation/references/activation-contract.md",
  ]);
});

test("fallback CLI 可复现且非法输入真实失败", () => {
  const input = JSON.stringify({ userMessage: "采用语义回退，保留用户点名 $direct-skill" });
  const ok = runAdapter(["fallback", "compose", "--role", "developer", "--input", "-"], input);
  assert.equal(ok.status, 0, ok.stderr);
  const parsed = JSON.parse(ok.stdout);
  assert.equal(parsed.messages[0].role, "developer");
  assert.equal(parsed.messages[1].content, "采用语义回退，保留用户点名 $direct-skill");
  const bad = runAdapter(["fallback", "compose", "--role", "system", "--input", "-"], "{bad json");
  assert.notEqual(bad.status, 0);
});

test("fallback 状态声明无持久化启停并可重复组合", (t) => {
  const cwd = sandbox(t);
  const status = runAdapter(["fallback", "status"]);
  assert.equal(status.status, 0, status.stderr);
  const parsed = JSON.parse(status.stdout);
  assert.equal(parsed.state, "stateless");
  assert.ok(parsed.disable);
  assert.ok(parsed.rollback);

  const input = JSON.stringify({ userMessage: "保留显式点名 $direct-skill" });
  const first = runAdapter(["fallback", "compose", "--role", "system", "--input", "-"], input, cwd);
  const second = runAdapter(["fallback", "compose", "--role", "system", "--input", "-"], input, cwd);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout, second.stdout);
  assert.deepEqual(readdirSync(cwd), []);
});

test("OMP 隔离 profile 安装幂等、冲突拒绝、断链修复与回滚", (t) => {
  assert.throws(
    () => ompProfileEnable({ home: process.env.HOME, profile: "probe" }),
    /临时目录|isolated|temp/i,
  );

  const home = sandbox(t);
  const agentDir = join(home, ".omp/profiles/probe/agent");
  mkdirSync(agentDir, { recursive: true });
  const appendPath = join(agentDir, "APPEND_SYSTEM.md");
  const original = "# user OMP append\nKEEP_OMP_USER_TEXT\n";
  writeFileSync(appendPath, original);

  const first = ompProfileEnable({ home, profile: "probe" });
  assert.equal(first.changed, true);
  assert.equal(first.status.enabled, true);
  const linkPath = join(agentDir, "skills/value-gated-activation");
  assert.equal(readlinkSync(linkPath), realpathSync(SKILL_DIR));
  const afterEnable = readFileSync(appendPath, "utf8");
  assert.ok(afterEnable.startsWith(original));
  assert.ok(afterEnable.includes(CODEX_POINTER));

  const second = ompProfileEnable({ home, profile: "probe" });
  assert.equal(second.changed, false);
  assert.equal(readFileSync(appendPath, "utf8"), afterEnable);
  assert.equal(ompProfileStatus({ home, profile: "probe" }).enabled, true);

  unlinkSync(linkPath);
  symlinkSync(join(home, "moved/shared-skills/value-gated-activation"), linkPath, "dir");
  assert.equal(
    ompProfileStatus({ home, profile: "probe" }).skillLink.status,
    "broken-managed",
  );
  const repaired = ompProfileRepair({ home, profile: "probe" });
  assert.equal(repaired.changed, true);
  assert.equal(realpathSync(linkPath), realpathSync(SKILL_DIR));
  assert.equal(ompProfileRepair({ home, profile: "probe" }).changed, false);

  const rolledBack = ompProfileRollback({ home, profile: "probe" });
  assert.equal(rolledBack.changed, true);
  assert.equal(rolledBack.status.enabled, false);
  assert.equal(readFileSync(appendPath, "utf8"), original);
  assert.equal(existsSync(linkPath), false);
  assert.equal(ompProfileRollback({ home, profile: "probe" }).changed, false);

  const wrongHome = sandbox(t);
  const wrongAgent = join(wrongHome, ".omp/profiles/probe/agent");
  const wrongAppend = join(wrongAgent, "APPEND_SYSTEM.md");
  mkdirSync(join(wrongAgent, "skills"), { recursive: true });
  writeFileSync(wrongAppend, "USER_OMP_UNCHANGED\n");
  const wrongTarget = join(wrongHome, "wrong-target");
  mkdirSync(wrongTarget);
  const wrongLink = join(wrongAgent, "skills/value-gated-activation");
  symlinkSync(wrongTarget, wrongLink, "dir");
  assert.throws(() => ompProfileEnable({ home: wrongHome, profile: "probe" }), /未托管|覆盖/);
  assert.equal(readFileSync(wrongAppend, "utf8"), "USER_OMP_UNCHANGED\n");
  assert.equal(readlinkSync(wrongLink), wrongTarget);
  assert.throws(() => ompProfileDisable({ home: wrongHome, profile: "probe" }), /未托管|拒绝/);
  assert.equal(readFileSync(wrongAppend, "utf8"), "USER_OMP_UNCHANGED\n");

  const markerHome = sandbox(t);
  const markerAgent = join(markerHome, ".omp/profiles/probe/agent");
  mkdirSync(markerAgent, { recursive: true });
  const malformed =
    "# >>> value-gated-activation managed block v1 leading-newlines=1 >>>\nBROKEN\n";
  writeFileSync(join(markerAgent, "APPEND_SYSTEM.md"), malformed);
  assert.equal(
    ompProfileStatus({ home: markerHome, profile: "probe" }).appendFile.status,
    "unmanaged",
  );
  assert.throws(
    () => ompProfileEnable({ home: markerHome, profile: "probe" }),
    /未托管|损坏/,
  );
  assert.throws(
    () => ompProfileDisable({ home: markerHome, profile: "probe" }),
    /未托管|损坏/,
  );
  assert.equal(readFileSync(join(markerAgent, "APPEND_SYSTEM.md"), "utf8"), malformed);

  const explicitDir = join(sandbox(t), "existing-agent");
  mkdirSync(explicitDir);
  const explicitEnabled = ompProfileEnable({ agentDir: explicitDir });
  assert.equal(explicitEnabled.status.enabled, true);
  assert.equal(ompProfileStatus({ agentDir: explicitDir }).enabled, true);
  ompProfileRollback({ agentDir: explicitDir });
  assert.throws(
    () => ompProfileEnable({ agentDir: join(explicitDir, "missing-agent") }),
    /已存在|真实目录/,
  );
});

test(
  "OMP 真实隔离 RPC 探针验证薄指针、Skill 发现、禁用与回滚",
  { skip: !OMP_AVAILABLE },
  async () => {
    const result = await probeOmpHost({ timeoutMs: 25_000 });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.skipped, false);
    assert.equal(result.modelPromptSent, false);
    for (const [name, value] of Object.entries(result.checks.enabled)) {
      assert.equal(value, true, `enabled.${name}`);
    }
    for (const [name, value] of Object.entries(result.checks.disabled)) {
      assert.equal(value, true, `disabled.${name}`);
    }
  },
);

test("能力矩阵只把实际接线标为 tested，未实测边界保持明确", () => {
  const matrix = JSON.parse(
    readFileSync(join(ROOT, "host-adapters/value-gated-activation/capability-matrix.v1.json"), "utf8"),
  );
  assert.equal(matrix.defaultState, "disabled");
  assert.equal(matrix.modelEvidence.arms.baseline.runs, 12);
  assert.equal(matrix.modelEvidence.arms.gated.runs, 12);
  assert.equal(matrix.modelEvidence.arms.gated.blockingFailures, 0);
  for (const key of [
    "rule_injection",
    "skill_discovery",
    "explicit_request_preserved",
    "phase_change_instruction",
    "idempotent_enable",
    "isolated_home_guard",
    "global_agents_append_install",
    "global_conflict_refusal",
    "global_broken_link_repair",
    "disable",
    "rollback",
  ]) {
    assert.equal(matrix.adapters.codex.capabilities[key].status, "tested");
  }
  for (const key of [
    "model_behavior",
    "activation_accuracy",
    "context_overhead",
    "latency_overhead",
  ]) {
    assert.equal(matrix.adapters.codex.capabilities[key].status, "tested");
  }
  assert.equal(matrix.adapters.codex.capabilities.minimal_skill_selection.status, "not_run");
  assert.equal(matrix.adapters.codex.capabilities.roi.status, "inconclusive");

  for (const key of [
    "rule_injection",
    "skill_discovery",
    "disable",
    "rollback",
    "idempotent_enable",
    "isolated_home_guard",
    "broken_link_repair",
  ]) {
    assert.equal(matrix.adapters.omp_profile.capabilities[key].status, "tested");
  }
  for (const key of [
    "explicit_request_preserved",
    "model_behavior",
    "activation_accuracy",
    "context_overhead",
    "latency_overhead",
    "roi",
  ]) {
    assert.equal(matrix.adapters.omp_profile.capabilities[key].status, "not_run");
  }

  for (const key of [
    "fallback_composition",
    "user_message_preserved",
    "phase_change_instruction",
    "stateless_lifecycle",
  ]) {
    assert.equal(matrix.adapters.generic_api.capabilities[key].status, "tested");
  }
  for (const key of [
    "minimal_skill_selection",
    "model_behavior",
    "activation_accuracy",
    "context_overhead",
    "latency_overhead",
    "roi",
  ]) {
    assert.equal(matrix.adapters.generic_api.capabilities[key].status, "not_run");
  }
  assert.equal(matrix.adapters.opencode.capabilities.skill_discovery.status, "tested");
  for (const key of [
    "rule_injection",
    "disable",
    "rollback",
    "explicit_request_preserved",
    "model_behavior",
    "roi",
  ]) {
    assert.equal(matrix.adapters.opencode.capabilities[key].status, "not_run");
  }
  assert.equal(matrix.hosts.codex.status, "tested");
  assert.equal(matrix.hosts.omp.status, "tested");
  assert.match(matrix.hosts.omp.adapter, /omp-profile/);
  assert.match(matrix.hosts.omp.probe, /probe-omp-host\.mjs/);
  assert.equal(matrix.hosts.opencode.status, "untested");
  assert.match(matrix.hosts.opencode.probeInstructions, /README/);
  for (const host of ["orca", "claude_code"]) {
    assert.equal(matrix.hosts[host].status, "untested");
    assert.equal(matrix.hosts[host].adapter, "none in this repository");
    assert.ok(matrix.hosts[host].reason);
  }
});

test("项目版本、兼容锁定、CLI 输出与变更日志保持一致", () => {
  const version = readFileSync(join(ROOT, "VERSION"), "utf8").trim();
  assert.match(version, /^\d+\.\d+\.\d+$/);
  const compatibility = JSON.parse(
    readFileSync(
      join(ROOT, "host-adapters/value-gated-activation/compatibility.v1.json"),
      "utf8",
    ),
  );
  assert.equal(compatibility.projectVersion, version);
  assert.equal(compatibility.status, "pre_1_0");
  assert.equal(
    compatibility.contracts.evidenceEnvelope,
    "10k-skill.evidence-envelope/v1",
  );
  assert.equal(compatibility.verifiedHosts.codex.status, "tested");
  assert.equal(compatibility.verifiedHosts.omp.status, "tested");
  assert.equal(compatibility.verifiedHosts.opencode.status, "untested");
  assert.equal(compatibility.verifiedHosts.orca.status, "untested");
  assert.equal(compatibility.verifiedHosts.claude_code.status, "untested");

  const cli = runAdapter(["version"]);
  assert.equal(cli.status, 0, cli.stderr);
  const info = JSON.parse(cli.stdout);
  assert.equal(info.version, version);
  assert.equal(info.compatibility.projectVersion, version);

  const changelog = readFileSync(join(ROOT, "CHANGELOG.md"), "utf8");
  assert.ok(changelog.includes(`## [${version}]`));
});
