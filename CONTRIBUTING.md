# Contributing

**English** | [简体中文](CONTRIBUTING.zh-CN.md)

Read [README.md](README.md), the [maintenance policy](docs/maintenance.md), and [SECURITY.md](SECURITY.md) before changing behavior. This project is intentionally small; prefer extending the existing rule, adapter, schema, and tests over adding a platform layer.

## Development Requirements

- Node.js 20 or newer; the verified local version is recorded in `host-adapters/value-gated-activation/compatibility.v1.json`.
- Python 3.9 or newer is optional for using the project, and is used to cross-check the evidence-envelope validator in CI.
- Host-specific tests skip when that host CLI is unavailable. An actual probe must run on the target host before any capability is marked `tested`.

## Design Rules

- Keep `shared-skills/value-gated-activation/SKILL.md` as the only canonical rule body and its reference as the only operational reference.
- Adapters may project a thin pointer, read status, and compose verbatim messages; they must not invent a second value formula, keyword router, or ranking scheme.
- Preserve explicit user requests and independent safety, permission, sandbox, legal, and repository gates.
- Fail closed on unknown metadata, adapter failure, malformed markers, unmanaged targets, and ambiguous ownership. Never overwrite a foreign link or user file.
- Keep changes scoped to one problem. Do not add background services, automatic publishing, automatic self-modification, telemetry, or secret storage.
- Comments for non-obvious logic should be in Simplified Chinese and explain the reason for permissions, rollback, atomicity, idempotency, and fail-closed behavior.

## Documentation Rules

- Keep paired English and Simplified Chinese entries in sync. Commands, protocol values, paths, and identifiers must remain identical; headings and code blocks are checked.
- State only this project's own goals, design, workflow, usage, and reproducible evidence. Do not add comparison narratives, inspiration claims, or temporary outside research about other projects or products; required host commands, protocol values, paths, and identifiers may remain.
- Never commit real secrets, tokens, cookies, private keys, personal absolute paths, internal state or ledger files, or raw user configuration.
- Distinguish implemented-and-verified, implemented-but-unmeasured, and planned work. Do not turn a vision such as “10K = unlimited” into a measured performance promise.
- Link to the closest maintained specification and update existing specs before creating a new one.

## Testing

```bash
node --test scripts/*.test.mjs
node scripts/check-repo-boundary.mjs
node scripts/check-bilingual-docs.mjs
node scripts/probe-omp-host.mjs
node scripts/value-gated-activation-host-adapter.mjs matrix
```

Add both a success path and a real rejection/failure path for permission, lifecycle, conflict, rollback, validation, or protocol changes. Do not weaken an assertion to make a test pass. If a test depends on a host CLI, keep the skip explicit and document the untested boundary rather than faking a result.

## Host and Evidence Claims

- Mark a capability `tested` only after an isolated real observation covers the claimed scope. Discovery alone is not thin-rule injection, lifecycle control, or model compliance.
- Probes must use temporary HOME/profile/XDG directories and must not modify real user configuration or workspace data. Probes that send no model prompt must say so.
- Record real model runs with frozen holdout, expectations, rubric, permissions, cost cap, and hashes before execution. Keep the holdout separate from contract fixtures and record every wrong, missed, or explicit-request-collateral case.
- If model output or usage was not obtained, keep the state `not_run`; never substitute static checks, self-review, or zero-filled usage.
- Keep raw session logs and temporary paths outside the public repository. Publish bounded aggregate results, hashes, commands, and limitations.

## Versioning and Release

Update [CHANGELOG.md](CHANGELOG.md), `VERSION`, and `host-adapters/value-gated-activation/compatibility.v1.json` when versioned behavior or contracts change. Follow the deprecation and migration rules in the [maintenance policy](docs/maintenance.md). Maintainers decide whether and when to commit, tag, push, or publish; automated checks do not publish or approve a release.

## Review Checklist

1. The closest specification is updated and prior specs keep their replacement relationship.
2. Shared-rule logic is not duplicated in an adapter or domain skill.
3. Success and real-rejection tests cover the change.
4. English and Simplified Chinese docs have matching structure and commands.
5. No secret, personal absolute path, internal ledger/state, absolute symlink, or outside comparison research is present.
6. Capability-matrix status matches the actual observed evidence and `not_run` items remain explicit.
7. Version, compatibility, and changelog entries match when required.
