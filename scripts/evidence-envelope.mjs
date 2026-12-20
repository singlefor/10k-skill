#!/usr/bin/env node
/**
 * 语言中立的证据 envelope v1 最小校验器。
 * pass 必须由真实执行的成功与拒绝检查共同支撑；未执行只能声明 not_run，不能伪造 pass 或执行证据。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const EVIDENCE_ENVELOPE_SCHEMA = "10k-skill.evidence-envelope/v1";

const TOP_LEVEL_KEYS = new Set([
  "schema",
  "envelopeId",
  "createdAt",
  "producer",
  "subject",
  "host",
  "input",
  "command",
  "environment",
  "checks",
  "result",
  "artifacts",
  "rollback",
  "extensions",
]);
const CHECK_KEYS = new Set([
  "id",
  "expect",
  "status",
  "executed",
  "exitCode",
  "startedAt",
  "finishedAt",
  "durationMs",
  "stdoutSha256",
  "stderrSha256",
]);
const RESULT_STATUSES = new Set(["pass", "fail", "inconclusive", "not_run", "blocked"]);
const CHECK_STATUSES = new Set(["pass", "fail", "not_run"]);
const EXPECTATIONS = new Set(["success", "rejection"]);
const ISOLATIONS = new Set(["temp-home", "temp-profile", "stateless", "none", "unknown"]);
const NETWORKS = new Set(["denied", "loopback", "not_used", "unknown"]);
const SHA256_RE = /^[0-9a-f]{64}$/;
const ISO_DATE_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-](\d{2}):(\d{2}))$/;
const SENSITIVE_KEY_RE =
  /(^|[_-])(api[_-]?key|secret|token|password|passwd|private[_-]?key|auth[_-]?token|cookie|authorization|credential|access[_-]?key)([_-]|$)|^(apiKey|authToken|accessToken|privateKey|clientSecret)$/i;
const SECRET_VALUE_RES = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bBearer\s+[A-Za-z0-9._~+/-]{8,}\b/i,
  /\b(?:sk|ghp|gho|ghu|ghs|github_pat|xoxb|xoxp|AKIA)[-_A-Za-z0-9]{10,}\b/,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
];
const PERSONAL_PATH_RES = [
  /(?:^|[^A-Za-z0-9._-])\/Users\/[^/\s]+\//,
  /(?:^|[^A-Za-z0-9._-])\/home\/[^/\s]+\//,
  /[A-Za-z]:\\Users\\[^\\\s]+\\/,
];
const REDACTED_VALUES = new Set(["[redacted]", "<redacted>", "redacted", "null"]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isSha256(value) {
  return typeof value === "string" && SHA256_RE.test(value);
}

function isIsoDate(value) {
  if (typeof value !== "string") return false;
  const match = ISO_DATE_RE.exec(value);
  if (!match) return false;
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number);
  const offsetHour = match[7] === undefined ? 0 : Number(match[7]);
  const offsetMinute = match[8] === undefined ? 0 : Number(match[8]);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return (
    year >= 1 &&
    year <= 9999 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInMonth[month - 1] &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59 &&
    offsetHour <= 23 &&
    offsetMinute <= 59
  );
}

function rejectUnknownFields(object, allowed, field, errors) {
  for (const key of Object.keys(object)) {
    if (!allowed.has(key)) errors.push(`${field}.${key} is not allowed by envelope v1`);
  }
}

function requireFields(object, fields, field, errors) {
  for (const key of fields) {
    if (!(key in object)) errors.push(`${field}.${key} is required`);
  }
}

function scanSensitiveStrings(value, field, errors) {
  if (typeof value === "string") {
    if (!REDACTED_VALUES.has(value.trim())) {
      if (SECRET_VALUE_RES.some((pattern) => pattern.test(value))) {
        errors.push(`${field} contains a secret-like value; redact it before building evidence`);
      }
      if (PERSONAL_PATH_RES.some((pattern) => pattern.test(value))) {
        errors.push(`${field} contains a personal absolute path; use a relative path or placeholder`);
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => scanSensitiveStrings(item, `${field}[${index}]`, errors));
    return;
  }
  if (isPlainObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      scanSensitiveStrings(item, `${field}.${key}`, errors);
    }
  }
}

function validateScalarObject(value, field, errors) {
  if (!isPlainObject(value)) {
    errors.push(`${field} must be an object of scalar values`);
    return;
  }
  for (const [key, item] of Object.entries(value)) {
    if (!["string", "number", "boolean"].includes(typeof item) ||
        (typeof item === "number" && !Number.isFinite(item))) {
      errors.push(`${field}.${key} must be a finite string, number, or boolean`);
    }
    if (SENSITIVE_KEY_RE.test(key) && !REDACTED_VALUES.has(String(item).trim())) {
      errors.push(`${field}.${key} has a secret-like key with a non-redacted value; omit it or use [redacted]`);
    }
  }
}

function validateCheck(check, index, seenIds, errors) {
  const field = `checks[${index}]`;
  if (!isPlainObject(check)) {
    errors.push(`${field} must be an object`);
    return;
  }
  rejectUnknownFields(check, CHECK_KEYS, field, errors);
  requireFields(
    check,
    [
      "id",
      "expect",
      "status",
      "executed",
      "exitCode",
      "startedAt",
      "finishedAt",
      "durationMs",
      "stdoutSha256",
      "stderrSha256",
    ],
    field,
    errors,
  );
  if (!isNonEmptyString(check.id)) errors.push(`${field}.id must be a non-empty string`);
  else if (seenIds.has(check.id)) errors.push(`${field}.id must be unique: ${check.id}`);
  else seenIds.add(check.id);
  if (!EXPECTATIONS.has(check.expect)) {
    errors.push(`${field}.expect must be success or rejection`);
  }
  if (!CHECK_STATUSES.has(check.status)) {
    errors.push(`${field}.status must be pass, fail, or not_run`);
  }
  if (typeof check.executed !== "boolean") errors.push(`${field}.executed must be boolean`);
  if (check.exitCode !== null && !Number.isInteger(check.exitCode)) {
    errors.push(`${field}.exitCode must be an integer or null`);
  }
  for (const key of ["startedAt", "finishedAt"]) {
    if (check[key] !== null && !isIsoDate(check[key])) {
      errors.push(`${field}.${key} must be an ISO timestamp or null`);
    }
  }
  if (
    check.durationMs !== null &&
    (typeof check.durationMs !== "number" || !Number.isFinite(check.durationMs) || check.durationMs < 0)
  ) {
    errors.push(`${field}.durationMs must be a non-negative finite number or null`);
  }
  for (const key of ["stdoutSha256", "stderrSha256"]) {
    if (check[key] !== null && !isSha256(check[key])) {
      errors.push(`${field}.${key} must be a 64-character lowercase SHA-256 or null`);
    }
  }

  if (check.status === "not_run") {
    const cleanNotRun =
      check.executed === false &&
      check.exitCode === null &&
      check.startedAt === null &&
      check.finishedAt === null &&
      check.durationMs === null &&
      check.stdoutSha256 === null &&
      check.stderrSha256 === null;
    if (!cleanNotRun) {
      errors.push(
        `${field} is not_run and must have executed=false with null exitCode, timestamps, durationMs, and hashes`,
      );
    }
    return;
  }

  if (check.status === "pass" || check.status === "fail") {
    if (check.executed !== true) errors.push(`${field} is executed and must set executed=true`);
    if (!Number.isInteger(check.exitCode)) errors.push(`${field} is executed and must record an integer exitCode`);
    if (!isIsoDate(check.startedAt) || !isIsoDate(check.finishedAt)) {
      errors.push(`${field} is executed and must record valid startedAt and finishedAt timestamps`);
    }
    if (typeof check.durationMs !== "number" || !Number.isFinite(check.durationMs) || check.durationMs < 0) {
      errors.push(`${field} is executed and must record a non-negative durationMs`);
    }
    if (!isSha256(check.stdoutSha256) || !isSha256(check.stderrSha256)) {
      errors.push(`${field} is executed and must record stdoutSha256 and stderrSha256`);
    }
    if (isIsoDate(check.startedAt) && isIsoDate(check.finishedAt) &&
        Date.parse(check.startedAt) > Date.parse(check.finishedAt)) {
      errors.push(`${field}.startedAt must not be after finishedAt`);
    }
  }

  if (check.status === "pass") {
    if (check.expect === "success" && check.exitCode !== 0) {
      errors.push(`${field} claims pass for success but exitCode is not 0`);
    }
    if (check.expect === "rejection" && check.exitCode === 0) {
      errors.push(`${field} claims pass for rejection but exitCode is 0; a real rejection must exit non-zero`);
    }
  }
}

export function validateEvidenceEnvelope(input) {
  const errors = [];
  if (!isPlainObject(input)) {
    return { ok: false, schema: EVIDENCE_ENVELOPE_SCHEMA, errors: ["root must be a JSON object"] };
  }
  rejectUnknownFields(input, TOP_LEVEL_KEYS, "root", errors);
  requireFields(
    input,
    [
      "schema",
      "envelopeId",
      "createdAt",
      "producer",
      "subject",
      "host",
      "input",
      "command",
      "environment",
      "checks",
      "result",
    ],
    "root",
    errors,
  );
  if (input.schema !== EVIDENCE_ENVELOPE_SCHEMA) {
    errors.push(`schema must equal ${EVIDENCE_ENVELOPE_SCHEMA}`);
  }
  if (!isNonEmptyString(input.envelopeId)) errors.push("envelopeId must be a non-empty string");
  if (!isIsoDate(input.createdAt)) errors.push("createdAt must be an ISO timestamp");

  if (isPlainObject(input.producer)) {
    rejectUnknownFields(input.producer, new Set(["name", "version"]), "producer", errors);
    if (!isNonEmptyString(input.producer.name)) errors.push("producer.name must be non-empty");
    if (!isNonEmptyString(input.producer.version)) errors.push("producer.version must be non-empty");
  } else {
    errors.push("producer must be an object");
  }

  if (isPlainObject(input.subject)) {
    rejectUnknownFields(
      input.subject,
      new Set(["kind", "id", "ruleVersion", "ruleSha256"]),
      "subject",
      errors,
    );
    if (!["decision", "verification"].includes(input.subject.kind)) {
      errors.push("subject.kind must be decision or verification");
    }
    if (!isNonEmptyString(input.subject.id)) errors.push("subject.id must be non-empty");
    if (!isNonEmptyString(input.subject.ruleVersion)) {
      errors.push("subject.ruleVersion must be non-empty");
    }
    if (!isSha256(input.subject.ruleSha256)) {
      errors.push("subject.ruleSha256 must be 64-character lowercase SHA-256");
    }
  } else {
    errors.push("subject must be an object");
  }

  if (isPlainObject(input.host)) {
    rejectUnknownFields(
      input.host,
      new Set(["name", "version", "isolation", "network"]),
      "host",
      errors,
    );
    if (!isNonEmptyString(input.host.name)) errors.push("host.name must be non-empty");
    if (input.host.version !== null && !isNonEmptyString(input.host.version)) {
      errors.push("host.version must be a non-empty string or null");
    }
    if (!ISOLATIONS.has(input.host.isolation)) {
      errors.push("host.isolation must be temp-home, temp-profile, stateless, none, or unknown");
    }
    if (!NETWORKS.has(input.host.network)) {
      errors.push("host.network must be denied, loopback, not_used, or unknown");
    }
  } else {
    errors.push("host must be an object");
  }

  if (isPlainObject(input.input)) {
    rejectUnknownFields(input.input, new Set(["summary", "sha256"]), "input", errors);
    if (!isNonEmptyString(input.input.summary)) errors.push("input.summary must be non-empty");
    if (!isSha256(input.input.sha256)) {
      errors.push("input.sha256 must be 64-character lowercase SHA-256");
    }
  } else {
    errors.push("input must be an object");
  }

  if (isPlainObject(input.command)) {
    rejectUnknownFields(
      input.command,
      new Set(["argv", "cwd", "env"]),
      "command",
      errors,
    );
    if (
      !Array.isArray(input.command.argv) ||
      input.command.argv.length === 0 ||
      !input.command.argv.every(isNonEmptyString)
    ) {
      errors.push("command.argv must be a non-empty array of non-empty strings");
    }
    if (!isNonEmptyString(input.command.cwd)) errors.push("command.cwd must be non-empty");
    validateScalarObject(input.command.env, "command.env", errors);
  } else {
    errors.push("command must be an object");
  }

  validateScalarObject(input.environment, "environment", errors);

  if (!Array.isArray(input.checks)) {
    errors.push("checks must be an array");
  } else {
    const seenIds = new Set();
    input.checks.forEach((check, index) => validateCheck(check, index, seenIds, errors));
  }

  if (isPlainObject(input.result)) {
    rejectUnknownFields(
      input.result,
      new Set(["status", "summary", "notRunReason"]),
      "result",
      errors,
    );
    if (!RESULT_STATUSES.has(input.result.status)) {
      errors.push("result.status must be pass, fail, inconclusive, not_run, or blocked");
    }
    if (!isNonEmptyString(input.result.summary)) errors.push("result.summary must be non-empty");
    if (
      input.result.notRunReason !== null &&
      typeof input.result.notRunReason !== "string"
    ) {
      errors.push("result.notRunReason must be a string or null");
    }
    const checks = Array.isArray(input.checks) ? input.checks : [];
    if (input.result.status === "not_run") {
      if (!isNonEmptyString(input.result.notRunReason)) {
        errors.push("result.notRunReason must be non-empty when result.status is not_run");
      }
      const executedCheck = checks.find(
        (check) =>
          !isPlainObject(check) ||
          check.status !== "not_run" ||
          check.executed !== false ||
          check.exitCode !== null,
      );
      if (executedCheck) {
        errors.push(
          "result.status not_run cannot contain executed or pass/fail checks; forged pass or execution is rejected",
        );
      }
    } else if (input.result.status === "pass") {
      if (input.result.notRunReason !== null) {
        errors.push("result.notRunReason must be null when result.status is pass");
      }
      if (checks.length === 0) {
        errors.push("result.status pass requires executed checks");
      }
      const nonPassing = checks.find(
        (check) =>
          !isPlainObject(check) ||
          check.status !== "pass" ||
          check.executed !== true,
      );
      if (nonPassing) {
        errors.push(
          "result.status pass requires every check to be executed and pass; not_run or failed checks cannot be promoted",
        );
      }
      const hasSuccess = checks.some(
        (check) => isPlainObject(check) && check.expect === "success" && check.status === "pass" && check.exitCode === 0,
      );
      const hasRejection = checks.some(
        (check) => isPlainObject(check) && check.expect === "rejection" && check.status === "pass" && Number.isInteger(check.exitCode) && check.exitCode !== 0,
      );
      if (!hasSuccess) errors.push("result.status pass requires an executed success check with exitCode 0");
      if (!hasRejection) {
        errors.push(
          "result.status pass requires an executed rejection check with a non-zero exitCode",
        );
      }
    } else if (input.result.status === "blocked") {
      if (!isNonEmptyString(input.result.notRunReason)) {
        errors.push("result.notRunReason must be non-empty when result.status is blocked");
      }
    }
  } else {
    errors.push("result must be an object");
  }

  if (input.artifacts !== undefined) {
    if (!Array.isArray(input.artifacts)) {
      errors.push("artifacts must be an array");
    } else {
      input.artifacts.forEach((artifact, index) => {
        const field = `artifacts[${index}]`;
        if (!isPlainObject(artifact)) {
          errors.push(`${field} must be an object`);
          return;
        }
        rejectUnknownFields(artifact, new Set(["path", "sha256", "mediaType"]), field, errors);
        if (!isNonEmptyString(artifact.path)) {
          errors.push(`${field}.path must be non-empty`);
        } else if (
          artifact.path.startsWith("/") ||
          artifact.path.startsWith("~") ||
          artifact.path.split(/[\\/]/).includes("..")
        ) {
          errors.push(`${field}.path must be relative and must not contain personal or parent segments`);
        }
        if (!isSha256(artifact.sha256)) {
          errors.push(`${field}.sha256 must be 64-character lowercase SHA-256`);
        }
        if (artifact.mediaType !== undefined && !isNonEmptyString(artifact.mediaType)) {
          errors.push(`${field}.mediaType must be a non-empty string when present`);
        }
      });
    }
  }

  if (input.rollback !== undefined) {
    if (!isPlainObject(input.rollback)) {
      errors.push("rollback must be an object");
    } else {
      rejectUnknownFields(input.rollback, new Set(["command", "verified"]), "rollback", errors);
      if (
        input.rollback.command !== null &&
        !isNonEmptyString(input.rollback.command)
      ) {
        errors.push("rollback.command must be a non-empty string or null");
      }
      if (
        input.rollback.verified !== null &&
        typeof input.rollback.verified !== "boolean"
      ) {
        errors.push("rollback.verified must be boolean or null");
      }
    }
  }

  if (input.extensions !== undefined && !isPlainObject(input.extensions)) {
    errors.push("extensions must be an object when present");
  }

  scanSensitiveStrings(input, "root", errors);

  return {
    ok: errors.length === 0,
    schema: EVIDENCE_ENVELOPE_SCHEMA,
    errors,
  };
}

function printJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function main(argv) {
  try {
    if (argv[0] !== "validate" || !argv[1] || argv.length !== 2) {
      throw new Error("usage: node scripts/evidence-envelope.mjs validate <file|->");
    }
    const raw = argv[1] === "-" ? readFileSync(0, "utf8") : readFileSync(argv[1], "utf8");
    const parsed = JSON.parse(raw);
    const result = validateEvidenceEnvelope(parsed);
    printJson(result);
    return result.ok ? 0 : 2;
  } catch (error) {
    printJson({
      ok: false,
      schema: EVIDENCE_ENVELOPE_SCHEMA,
      errors: [error.message],
    });
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2));
}
