#!/usr/bin/env python3
"""语言中立的证据 envelope v1 校验器（仅使用标准库）。

pass 结果必须由真实执行的成功检查与拒绝检查共同支撑；not_run 不得包含
已执行或通过检查。个人绝对路径与疑似秘密值会在 envelope 发布前被拒绝。
"""

from __future__ import annotations

import datetime as _dt
import json
import math
import re
import sys
from typing import Any

EVIDENCE_ENVELOPE_SCHEMA = "10k-skill.evidence-envelope/v1"

TOP_LEVEL_KEYS = {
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
}
CHECK_KEYS = {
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
}
RESULT_STATUSES = {"pass", "fail", "inconclusive", "not_run", "blocked"}
CHECK_STATUSES = {"pass", "fail", "not_run"}
EXPECTATIONS = {"success", "rejection"}
ISOLATIONS = {"temp-home", "temp-profile", "stateless", "none", "unknown"}
NETWORKS = {"denied", "loopback", "not_used", "unknown"}
SHA256_RE = re.compile(r"^[0-9a-f]{64}$")
ISO_DATE_RE = re.compile(
    r"^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})"
    r"(?:\.\d+)?(?:Z|[+-](\d{2}):(\d{2}))$"
)
SENSITIVE_KEY_RE = re.compile(
    r"(^|[_-])(api[_-]?key|secret|token|password|passwd|private[_-]?key|"
    r"auth[_-]?token|cookie|authorization|credential|access[_-]?key)([_-]|$)|"
    r"^(apiKey|authToken|accessToken|privateKey|clientSecret)$",
    re.IGNORECASE,
)
SECRET_VALUE_RES = [
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    re.compile(r"\bBearer\s+[A-Za-z0-9._~+/-]{8,}\b", re.IGNORECASE),
    re.compile(
        r"\b(?:sk|ghp|gho|ghu|ghs|github_pat|xoxb|xoxp|AKIA)[-_A-Za-z0-9]{10,}\b"
    ),
    re.compile(
        r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b"
    ),
]
PERSONAL_PATH_RES = [
    re.compile(r"(?:^|[^A-Za-z0-9._-])\x2fUsers\x2f[^/\s]+\x2f"),
    re.compile(r"(?:^|[^A-Za-z0-9._-])\x2fhome\x2f[^/\s]+\x2f"),
    re.compile(r"[A-Za-z]:\\Users\\[^\\\s]+\\"),
]
REDACTED_VALUES = {"[redacted]", "<redacted>", "redacted", "null"}


def _is_plain_object(value: Any) -> bool:
    return isinstance(value, dict)


def _is_non_empty_string(value: Any) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _is_sha256(value: Any) -> bool:
    return isinstance(value, str) and bool(SHA256_RE.fullmatch(value))


def _is_iso_date(value: Any) -> bool:
    if not isinstance(value, str):
        return False
    match = ISO_DATE_RE.fullmatch(value)
    if not match or int(match.group(4)) > 23:
        return False
    try:
        _dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return False
    return True


def _is_integer(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _reject_unknown_fields(obj: dict, allowed: set[str], field: str, errors: list[str]) -> None:
    for key in obj:
        if key not in allowed:
            errors.append(f"{field}.{key} is not allowed by envelope v1")


def _require_fields(obj: dict, fields: list[str], field: str, errors: list[str]) -> None:
    for key in fields:
        if key not in obj:
            errors.append(f"{field}.{key} is required")


def _scan_sensitive_strings(value: Any, field: str, errors: list[str]) -> None:
    if isinstance(value, str):
        if value.strip() not in REDACTED_VALUES:
            if any(pattern.search(value) for pattern in SECRET_VALUE_RES):
                errors.append(
                    f"{field} contains a secret-like value; redact it before building evidence"
                )
            if any(pattern.search(value) for pattern in PERSONAL_PATH_RES):
                errors.append(
                    f"{field} contains a personal absolute path; use a relative path or placeholder"
                )
        return
    if isinstance(value, list):
        for index, item in enumerate(value):
            _scan_sensitive_strings(item, f"{field}[{index}]", errors)
        return
    if isinstance(value, dict):
        for key, item in value.items():
            _scan_sensitive_strings(item, f"{field}.{key}", errors)


def _validate_scalar_object(value: Any, field: str, errors: list[str]) -> None:
    if not isinstance(value, dict):
        errors.append(f"{field} must be an object of scalar values")
        return
    for key, item in value.items():
        scalar = isinstance(item, (str, bool, int, float)) and not (
            isinstance(item, float) and not math.isfinite(item)
        )
        if not scalar:
            errors.append(f"{field}.{key} must be a finite string, number, or boolean")
        if (
            SENSITIVE_KEY_RE.search(str(key))
            and str(item).strip() not in REDACTED_VALUES
        ):
            errors.append(
                f"{field}.{key} has a secret-like key with a non-redacted value; omit it or use [redacted]"
            )


def _validate_check(check: Any, index: int, seen_ids: set[str], errors: list[str]) -> None:
    field = f"checks[{index}]"
    if not isinstance(check, dict):
        errors.append(f"{field} must be an object")
        return
    _reject_unknown_fields(check, CHECK_KEYS, field, errors)
    _require_fields(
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
    )
    check_id = check.get("id")
    if not _is_non_empty_string(check_id):
        errors.append(f"{field}.id must be a non-empty string")
    elif check_id in seen_ids:
        errors.append(f"{field}.id must be unique: {check_id}")
    else:
        seen_ids.add(check_id)
    if check.get("expect") not in EXPECTATIONS:
        errors.append(f"{field}.expect must be success or rejection")
    if check.get("status") not in CHECK_STATUSES:
        errors.append(f"{field}.status must be pass, fail, or not_run")
    if not isinstance(check.get("executed"), bool):
        errors.append(f"{field}.executed must be boolean")
    exit_code = check.get("exitCode")
    if exit_code is not None and not _is_integer(exit_code):
        errors.append(f"{field}.exitCode must be an integer or null")
    for key in ("startedAt", "finishedAt"):
        item = check.get(key)
        if item is not None and not _is_iso_date(item):
            errors.append(f"{field}.{key} must be an ISO timestamp or null")
    duration = check.get("durationMs")
    if duration is not None and (
        isinstance(duration, bool)
        or not isinstance(duration, (int, float))
        or not math.isfinite(duration)
        or duration < 0
    ):
        errors.append(f"{field}.durationMs must be a non-negative finite number or null")
    for key in ("stdoutSha256", "stderrSha256"):
        item = check.get(key)
        if item is not None and not _is_sha256(item):
            errors.append(
                f"{field}.{key} must be a 64-character lowercase SHA-256 or null"
            )

    status = check.get("status")
    if status == "not_run":
        clean_not_run = (
            check.get("executed") is False
            and check.get("exitCode") is None
            and check.get("startedAt") is None
            and check.get("finishedAt") is None
            and check.get("durationMs") is None
            and check.get("stdoutSha256") is None
            and check.get("stderrSha256") is None
        )
        if not clean_not_run:
            errors.append(
                f"{field} is not_run and must have executed=false with null exitCode, "
                "timestamps, durationMs, and hashes"
            )
        return

    if status in ("pass", "fail"):
        if check.get("executed") is not True:
            errors.append(f"{field} is executed and must set executed=true")
        if not _is_integer(check.get("exitCode")):
            errors.append(f"{field} is executed and must record an integer exitCode")
        started = check.get("startedAt")
        finished = check.get("finishedAt")
        if not _is_iso_date(started) or not _is_iso_date(finished):
            errors.append(
                f"{field} is executed and must record valid startedAt and finishedAt timestamps"
            )
        if (
            isinstance(duration, bool)
            or not isinstance(duration, (int, float))
            or not math.isfinite(duration)
            or duration < 0
        ):
            errors.append(f"{field} is executed and must record a non-negative durationMs")
        if not _is_sha256(check.get("stdoutSha256")) or not _is_sha256(
            check.get("stderrSha256")
        ):
            errors.append(f"{field} is executed and must record stdoutSha256 and stderrSha256")
        if _is_iso_date(started) and _is_iso_date(finished):
            left = _dt.datetime.fromisoformat(started.replace("Z", "+00:00"))
            right = _dt.datetime.fromisoformat(finished.replace("Z", "+00:00"))
            if left > right:
                errors.append(f"{field}.startedAt must not be after finishedAt")

    if status == "pass":
        if check.get("expect") == "success" and check.get("exitCode") != 0:
            errors.append(f"{field} claims pass for success but exitCode is not 0")
        if check.get("expect") == "rejection" and check.get("exitCode") == 0:
            errors.append(
                f"{field} claims pass for rejection but exitCode is 0; "
                "a real rejection must exit non-zero"
            )


def validate_evidence_envelope(data: Any) -> dict[str, Any]:
    errors: list[str] = []
    if not _is_plain_object(data):
        return {
            "ok": False,
            "schema": EVIDENCE_ENVELOPE_SCHEMA,
            "errors": ["root must be a JSON object"],
        }
    _reject_unknown_fields(data, TOP_LEVEL_KEYS, "root", errors)
    _require_fields(
        data,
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
    )
    if data.get("schema") != EVIDENCE_ENVELOPE_SCHEMA:
        errors.append(f"schema must equal {EVIDENCE_ENVELOPE_SCHEMA}")
    if not _is_non_empty_string(data.get("envelopeId")):
        errors.append("envelopeId must be a non-empty string")
    if not _is_iso_date(data.get("createdAt")):
        errors.append("createdAt must be an ISO timestamp")

    producer = data.get("producer")
    if _is_plain_object(producer):
        _reject_unknown_fields(producer, {"name", "version"}, "producer", errors)
        if not _is_non_empty_string(producer.get("name")):
            errors.append("producer.name must be non-empty")
        if not _is_non_empty_string(producer.get("version")):
            errors.append("producer.version must be non-empty")
    else:
        errors.append("producer must be an object")

    subject = data.get("subject")
    if _is_plain_object(subject):
        _reject_unknown_fields(
            subject, {"kind", "id", "ruleVersion", "ruleSha256"}, "subject", errors
        )
        if subject.get("kind") not in ("decision", "verification"):
            errors.append("subject.kind must be decision or verification")
        if not _is_non_empty_string(subject.get("id")):
            errors.append("subject.id must be non-empty")
        if not _is_non_empty_string(subject.get("ruleVersion")):
            errors.append("subject.ruleVersion must be non-empty")
        if not _is_sha256(subject.get("ruleSha256")):
            errors.append("subject.ruleSha256 must be 64-character lowercase SHA-256")
    else:
        errors.append("subject must be an object")

    host = data.get("host")
    if _is_plain_object(host):
        _reject_unknown_fields(
            host, {"name", "version", "isolation", "network"}, "host", errors
        )
        _require_fields(host, ["name", "version", "isolation", "network"], "host", errors)
        if not _is_non_empty_string(host.get("name")):
            errors.append("host.name must be non-empty")
        if host.get("version") is not None and not _is_non_empty_string(host.get("version")):
            errors.append("host.version must be a non-empty string or null")
        if host.get("isolation") not in ISOLATIONS:
            errors.append("host.isolation must be temp-home, temp-profile, stateless, none, or unknown")
        if host.get("network") not in NETWORKS:
            errors.append("host.network must be denied, loopback, not_used, or unknown")
    else:
        errors.append("host must be an object")

    input_block = data.get("input")
    if _is_plain_object(input_block):
        _reject_unknown_fields(input_block, {"summary", "sha256"}, "input", errors)
        if not _is_non_empty_string(input_block.get("summary")):
            errors.append("input.summary must be non-empty")
        if not _is_sha256(input_block.get("sha256")):
            errors.append("input.sha256 must be 64-character lowercase SHA-256")
    else:
        errors.append("input must be an object")

    command = data.get("command")
    if _is_plain_object(command):
        _reject_unknown_fields(command, {"argv", "cwd", "env"}, "command", errors)
        argv = command.get("argv")
        if (
            not isinstance(argv, list)
            or len(argv) == 0
            or not all(_is_non_empty_string(item) for item in argv)
        ):
            errors.append("command.argv must be a non-empty array of non-empty strings")
        if not _is_non_empty_string(command.get("cwd")):
            errors.append("command.cwd must be non-empty")
        _validate_scalar_object(command.get("env"), "command.env", errors)
    else:
        errors.append("command must be an object")

    _validate_scalar_object(data.get("environment"), "environment", errors)

    checks = data.get("checks")
    if not isinstance(checks, list):
        errors.append("checks must be an array")
        checks = []
    else:
        seen_ids: set[str] = set()
        for index, check in enumerate(checks):
            _validate_check(check, index, seen_ids, errors)

    result = data.get("result")
    if _is_plain_object(result):
        _reject_unknown_fields(
            result, {"status", "summary", "notRunReason"}, "result", errors
        )
        _require_fields(result, ["status", "summary", "notRunReason"], "result", errors)
        status = result.get("status")
        if status not in RESULT_STATUSES:
            errors.append("result.status must be pass, fail, inconclusive, not_run, or blocked")
        if not _is_non_empty_string(result.get("summary")):
            errors.append("result.summary must be non-empty")
        reason = result.get("notRunReason")
        if reason is not None and not isinstance(reason, str):
            errors.append("result.notRunReason must be a string or null")
        if status == "not_run":
            if not _is_non_empty_string(reason):
                errors.append("result.notRunReason must be non-empty when result.status is not_run")
            for check in checks:
                if (
                    not isinstance(check, dict)
                    or check.get("status") != "not_run"
                    or check.get("executed") is not False
                    or check.get("exitCode") is not None
                ):
                    errors.append(
                        "result.status not_run cannot contain executed or pass/fail checks; "
                        "forged pass or execution is rejected"
                    )
                    break
        elif status == "pass":
            if reason is not None:
                errors.append("result.notRunReason must be null when result.status is pass")
            if len(checks) == 0:
                errors.append("result.status pass requires executed checks")
            if any(
                not isinstance(check, dict)
                or check.get("status") != "pass"
                or check.get("executed") is not True
                for check in checks
            ):
                errors.append(
                    "result.status pass requires every check to be executed and pass; "
                    "not_run or failed checks cannot be promoted"
                )
            has_success = any(
                isinstance(check, dict)
                and check.get("expect") == "success"
                and check.get("status") == "pass"
                and check.get("exitCode") == 0
                for check in checks
            )
            has_rejection = any(
                isinstance(check, dict)
                and check.get("expect") == "rejection"
                and check.get("status") == "pass"
                and _is_integer(check.get("exitCode"))
                and check.get("exitCode") != 0
                for check in checks
            )
            if not has_success:
                errors.append("result.status pass requires an executed success check with exitCode 0")
            if not has_rejection:
                errors.append(
                    "result.status pass requires an executed rejection check with a non-zero exitCode"
                )
        elif status == "blocked":
            if not _is_non_empty_string(reason):
                errors.append("result.notRunReason must be non-empty when result.status is blocked")
    else:
        errors.append("result must be an object")

    if "artifacts" in data:
        artifacts = data.get("artifacts")
        if not isinstance(artifacts, list):
            errors.append("artifacts must be an array")
        else:
            for index, artifact in enumerate(artifacts):
                field = f"artifacts[{index}]"
                if not isinstance(artifact, dict):
                    errors.append(f"{field} must be an object")
                    continue
                _reject_unknown_fields(
                    artifact, {"path", "sha256", "mediaType"}, field, errors
                )
                path = artifact.get("path")
                if not _is_non_empty_string(path):
                    errors.append(f"{field}.path must be non-empty")
                elif (
                    path.startswith("/")
                    or path.startswith("~")
                    or ".." in re.split(r"[\\/]", path)
                ):
                    errors.append(
                        f"{field}.path must be relative and must not contain personal or parent segments"
                    )
                if not _is_sha256(artifact.get("sha256")):
                    errors.append(f"{field}.sha256 must be 64-character lowercase SHA-256")
                if "mediaType" in artifact and not _is_non_empty_string(
                    artifact.get("mediaType")
                ):
                    errors.append(f"{field}.mediaType must be a non-empty string when present")

    if "rollback" in data:
        rollback = data.get("rollback")
        if not isinstance(rollback, dict):
            errors.append("rollback must be an object")
        else:
            _reject_unknown_fields(rollback, {"command", "verified"}, "rollback", errors)
            _require_fields(rollback, ["command", "verified"], "rollback", errors)
            if rollback.get("command") is not None and not _is_non_empty_string(
                rollback.get("command")
            ):
                errors.append("rollback.command must be a non-empty string or null")
            if rollback.get("verified") is not None and not isinstance(
                rollback.get("verified"), bool
            ):
                errors.append("rollback.verified must be boolean or null")

    if "extensions" in data and not _is_plain_object(data.get("extensions")):
        errors.append("extensions must be an object when present")

    _scan_sensitive_strings(data, "root", errors)

    return {
        "ok": len(errors) == 0,
        "schema": EVIDENCE_ENVELOPE_SCHEMA,
        "errors": errors,
    }


def _reject_json_constant(value: str) -> None:
    raise ValueError(f"invalid JSON constant: {value}")


def main(argv: list[str]) -> int:
    if len(argv) != 2 or argv[0] != "validate":
        print(
            json.dumps(
                {
                    "ok": False,
                    "schema": EVIDENCE_ENVELOPE_SCHEMA,
                    "errors": ["usage: python3 scripts/evidence_envelope.py validate <file|->"],
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 2
    try:
        if argv[1] == "-":
            raw = sys.stdin.read()
        else:
            with open(argv[1], "r", encoding="utf-8") as handle:
                raw = handle.read()
        # 标准 JSON 不接受 NaN/Infinity；与 Node JSON.parse 保持一致，避免非有限值藏进扩展字段。
        result = validate_evidence_envelope(
            json.loads(raw, parse_constant=_reject_json_constant)
        )
    except Exception as error:  # noqa: BLE001 - 命令行必须输出机器可读的失败结果
        result = {
            "ok": False,
            "schema": EVIDENCE_ENVELOPE_SCHEMA,
            "errors": [str(error)],
        }
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result["ok"] else 2


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
