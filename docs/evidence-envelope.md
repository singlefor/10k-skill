# Evidence Envelope v1

**English** | [简体中文](evidence-envelope.zh-CN.md)

This page documents the versioned, language-neutral envelope for decisions and verification results. The [JSON Schema](../schemas/evidence-envelope.v1.schema.json) defines the structural shape; the independent [JavaScript](../scripts/evidence-envelope.mjs) and [Python](../scripts/evidence_envelope.py) validators also enforce cross-field and semantic rules.

Automated consistency tests verify that the schema's structural fields, required fields, and enumerations agree with the JavaScript validator; semantic validation remains authoritative in the JavaScript and Python validators.

## Purpose

The envelope provides one small, auditable shape for recording what was tested, under which command and environment, and whether the observed result supports the claimed status. It is intended for core decisions, installer and host checks, and isolated model evidence. It does not replace raw logs, test runners, or owner review, and it is not a workflow platform.

The schema identifier is `10k-skill.evidence-envelope/v1`. The protocol is language-neutral: JavaScript and Python validators implement the same cross-field rules independently.

## Protocol Fields

| Field | Meaning |
| --- | --- |
| `schema` | Fixed envelope schema identifier |
| `envelopeId`, `createdAt` | Unique record label and ISO timestamp |
| `producer` | Producing tool name and version |
| `subject` | `decision` or `verification` kind, subject ID, rule version, and rule SHA-256 |
| `host` | Host name and version, isolation mode, and network mode |
| `input` | Non-empty input summary and SHA-256 |
| `command` | Non-empty `argv`, working directory, and scalar environment values |
| `environment` | Additional scalar environment facts |
| `checks` | Executed success or rejection checks with exit code, timestamps, duration, and stdout/stderr SHA-256 |
| `result` | Overall status, summary, and required reason when not executed or blocked |
| `artifacts` | Optional relative paths with SHA-256 and media type |
| `rollback` | Optional rollback command and verified flag |
| `extensions` | Optional non-normative metadata object |

Check expectations are `success` or `rejection`. Result statuses are `pass`, `fail`, `inconclusive`, `not_run`, and `blocked`.

## Validity Rules

- A `pass` result requires at least one executed success check with exit code `0` and one executed rejection check with a non-zero exit code. Every check in a `pass` envelope must itself be executed and `pass`.
- A rejection check only passes when the command actually exits non-zero; exit code `0` is rejected. A success check with a non-zero exit code is also rejected.
- An executed check must include an integer exit code, valid start and finish timestamps, non-negative duration, and 64-character lowercase SHA-256 hashes for both stdout and stderr.
- A `not_run` result requires a non-empty `notRunReason` and cannot contain executed, `pass`, or `fail` checks. Check entries marked `not_run` must set `executed=false` and `null` for exit code, timestamps, duration, and hashes.
- `blocked` also requires a non-empty reason. `inconclusive` records an executed observation that does not support a directional claim.
- Unknown fields are rejected at the top level and inside nested objects. Artifact paths must be relative and must not contain parent segments.
- Missing required fields, calendar-invalid timestamps, non-standard JSON constants, and explicit `null` where the Schema does not allow it are rejected. Omitted optional objects and Schema-permitted nullable values remain valid.
- Personal absolute paths, secret-like values, and non-redacted values under sensitive environment keys are rejected before publication. Redaction placeholders such as `[redacted]` may be used for omitted values.

The validators are deliberately strict about forged state: a caller cannot promote `not_run` to `pass`, can not invent a zero-exit rejection, and cannot omit hashes for an executed check.

## Validator Usage

```bash
node scripts/evidence-envelope.mjs validate scripts/fixtures/evidence-envelope-valid.v1.json
node scripts/evidence-envelope.mjs validate scripts/fixtures/evidence-envelope-not-run.v1.json
python3 scripts/evidence_envelope.py validate scripts/fixtures/evidence-envelope-valid.v1.json
python3 scripts/evidence_envelope.py validate scripts/fixtures/evidence-envelope-not-run.v1.json
```

Each validator prints a JSON object with `ok`, `schema`, and `errors`, returns exit code `0` for a valid envelope, and returns non-zero for invalid input or parse errors. Both validators can read a file path or `-` for standard input.

## Fixtures and Examples

[evidence-envelope-valid.v1.json](../scripts/fixtures/evidence-envelope-valid.v1.json) is a static structural example whose command outputs come from deterministic adapter success and empty-message rejection runs. [evidence-envelope-not-run.v1.json](../scripts/fixtures/evidence-envelope-not-run.v1.json) demonstrates an unexecuted model claim that must remain `not_run`.

The JavaScript test suite executes the adapter for a real success path and a real rejection path, constructs an envelope from those observed exit codes and output hashes, and validates it with both implementations. It also verifies that both validators reject forged passes, executed checks inside `not_run`, zero-exit rejections, missing fields or hashes, disallowed `null`, invalid dates, non-standard JSON constants, personal paths, secret-like values, sensitive environment keys, and unknown fields; positive cases protect omitted optional fields, allowed nullable values, and leap days.

```bash
node --test scripts/evidence-envelope.test.mjs
```

## Storage and Privacy

Envelopes may be committed as public evidence when they contain only synthetic inputs, relative paths, aggregate metrics, and non-sensitive command metadata. Do not store real user configuration, secrets, access tokens, personal absolute paths, full raw session logs, or internal state and ledger records in the public repository. Keep raw model outputs and host logs outside the public repository and publish only bounded summaries and reproducible commands.

Input and rule hashes identify what was exercised without copying sensitive content. Output hashes prove recorded output identity for the producer; they do not independently prove the producer's honesty.

## Relationship to Real Runs

The envelope records the result of a run; it does not create one. A static fixture can validate the protocol without being evidence that a model obeyed the rule. Follow the frozen comparison protocol in [maintenance.md](maintenance.md) and report bounded results as described in [model-evidence.md](model-evidence.md).

## Limitations

- The validators enforce structure, cross-field invariants, and basic privacy filters; they do not re-execute commands or verify that an artifact hash matches external data.
- Hash algorithms and schema rules are fixed for v1. A future version requires explicit migration and compatibility notes.
- Python is optional for using the project; the Python validator is provided for a second independent implementation and CI cross-check.
- An envelope cannot establish universal model behavior, cross-host generalization, or positive ROI from a small sample.
