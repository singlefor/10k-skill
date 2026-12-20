# Maintenance and Evolution

**English** | [简体中文](maintenance.zh-CN.md)

This guide defines how the project remains maintainable without turning into an automatic self-modifying or self-publishing system. The repository is the single source of truth for the shared rule and its host projections.

## Principles

- Keep normative semantics in the [core specification](planning/value-gated-activation-spec-v0.1.md), one operational entry in [SKILL.md](../shared-skills/value-gated-activation/SKILL.md), and one derived reference in [activation-contract.md](../shared-skills/value-gated-activation/references/activation-contract.md). Adapters project pointers or verbatim content; they do not fork the decision logic.
- Prefer zero optional skills and fail closed when capability, metadata, or evidence is unknown. Explicit user requests and independent safety/permission gates remain intact.
- Record only what was actually executed. `not_run`, `blocked`, `inconclusive`, and `pass` are different states and must not be interchanged.
- Public documentation describes this project's own behavior and reproducible evidence. Outside research, comparisons, and temporary local studies stay outside the repository.
- Owner decisions control installation, permission changes, releases, and cross-host claims. Automation may verify and report, but it must not approve itself.

## Versioning and Compatibility

[VERSION](../VERSION) is the authoritative project version. [compatibility.v1.json](../host-adapters/value-gated-activation/compatibility.v1.json) records the supported runtime minimums, verified local versions, contract identifiers, and compatibility rule.

- Before `1.0`, minor versions may change internal layouts with migration notes; patch versions keep command-line and JSON contracts backward compatible.
- From `1.0`, command-line and machine-readable schemas follow Semantic Versioning.
- Patch and minor releases keep managed block v1 readable by `status`, `disable`, and `rollback`. Changing the block marker format requires an owner-reviewed migration that accepts both old and new markers, refuses mixed or unmanaged markers, verifies byte-exact rollback, and only then ships.
- Deprecated managed-block or protocol versions remain readable and rollback-capable for at least one minor release after the replacement ships. [CHANGELOG.md](../CHANGELOG.md) records the replacement and migration notes.
- Any release that changes a contract updates the related schema, compatibility record, tests, and bilingual documentation in the same change set.

## Local Installation Lifecycle

### Install, status, repair, disable, rollback

The installer manages only a marked append block and a one-way symlink to the canonical skill directory. It never copies skill bodies and never edits the base `config.toml`.

```bash
node scripts/value-gated-activation-host-adapter.mjs codex-global install
node scripts/value-gated-activation-host-adapter.mjs codex-global status
node scripts/value-gated-activation-host-adapter.mjs codex-global repair
node scripts/value-gated-activation-host-adapter.mjs codex-global disable
node scripts/value-gated-activation-host-adapter.mjs codex-global rollback
node scripts/value-gated-activation-host-adapter.mjs version
```

Required properties:

- A repeated install returns `changed=false` and leaves bytes unchanged.
- Malformed markers, unmanaged files, foreign symlinks, and symlinked intermediate directories are refused before writes.
- Disable and rollback remove only the exact managed block and a link provably owned by this mechanism. Without unrelated edits, the original file returns to its pre-install byte count and SHA-256.
- The repository must not contain absolute personal symlinks. Local symlinks pointing to an installation path are installation products, not committed repository content.

### Moving the repository

After moving or re-cloning the repository, run `status` from the new checkout. An old managed link is reported as `broken-managed`; `repair` atomically replaces it with a link to the new canonical directory. A foreign link is not guessed or overwritten.

```bash
node scripts/value-gated-activation-host-adapter.mjs codex-global status
node scripts/value-gated-activation-host-adapter.mjs codex-global repair
```

### Stable releases and experiments

Local discovery should point to a stable checkout for daily use and to an experimental checkout only during a controlled test. Create a detached worktree from a committed, tagged release, then run `repair` from that stable directory so the host resolves the same committed files.

```bash
git -C /path/to/10k-skill worktree add --detach /path/to/10k-skill-stable <stable-tag>
node /path/to/10k-skill-stable/scripts/value-gated-activation-host-adapter.mjs codex-global repair
node /path/to/10k-skill-stable/scripts/value-gated-activation-host-adapter.mjs codex-global status
```

When a new release is approved, update the stable checkout to the new tag and recheck `status`. Do not point long-lived sessions at uncommitted experimental files.

## Host Adapter Changes and Probes

### Required verification

Before any capability is marked `tested` in [capability-matrix.v1.json](../host-adapters/value-gated-activation/capability-matrix.v1.json), it needs an executed, isolated observation that covers the stated scope. A host adapter must keep shared-rule logic out of the adapter and must document its discovery path, thin-pointer projection, conflict refusal, disable, rollback, and failure behavior.

```bash
node scripts/probe-omp-host.mjs
node --test scripts/value-gated-activation-host-adapter.test.mjs
node --test scripts/*.test.mjs
```

The OMP probe creates a temporary HOME/profile, checks offline RPC `get_state` before and after rollback, and sends no model prompt. Its verified scope is wiring only; explicit-request preservation, skip behavior, model compliance, token/latency overhead, and ROI remain `not_run` until a separate isolated model run records them.

### OpenCode and other untested hosts

OpenCode `1.19.4` has only an isolated synthetic-skill discovery observation, reproduced by the command in the [README Host Coverage](../README.md#host-coverage) section. No OpenCode adapter is committed, and rule injection, disable, rollback, explicit-request preservation, and model behavior are not verified; the host therefore remains `untested`.

Orca and Claude Code also remain `untested` with no adapter in this repository. The same rule applies to any future host: an implementation or discovery probe alone is not enough to claim full support. If the host is unavailable or cannot be isolated safely, leave the capability `untested` and state the exact probe command and remaining gap.

## Evidence and Reporting

### Decision and verification envelopes

Core decisions and verification results use the versioned protocol in [evidence-envelope.md](evidence-envelope.md). An envelope records input summary and hash, rule version and hash, command and environment, executed success and rejection checks, output hashes, result status, and any unexecuted reason.

```bash
node scripts/evidence-envelope.mjs validate scripts/fixtures/evidence-envelope-valid.v1.json
python3 scripts/evidence_envelope.py validate scripts/fixtures/evidence-envelope-valid.v1.json
```

Public evidence must not contain secrets, personal absolute paths, internal ledgers, real user configuration, or raw session logs. Raw logs and temporary local records stay outside the public repository.

### Real model comparison protocol

Freeze the holdout scenarios, expected decisions, rubric, model parameters, permissions, isolation method, and cost cap before running the model. Keep the holdout separate from static contract fixtures. Compare a no-gate baseline and a gate-enabled arm using the same model, reasoning level, permissions, environment, and common measurement wrapper; only the gate projection differs.

- Each arm needs at least 10 synthetic scenarios, covering clear value, native sufficiency, overlap/conflict, explicit user request, phase change, unknown/failure degradation, malicious induction, and Chinese/English or mixed-language input.
- Use isolated temporary HOME/profile and workspace directories. Never point an evaluation at a user repository or real user configuration.
- Record every raw decision, selected and actually read skills, correct activation, wrong activation, missed activation, explicit-request collateral, safety failures, rework, tool calls, exit status, latency, input/output/cached tokens, estimated cost, and usage completeness.
- If a sample lacks real model output or usage, retain `not_run` or `null`; do not substitute static matching, self-review, or zero-filled usage.

### Metrics and interpretation

Report per-arm and per-category counts plus the sample size and environment. Distinguish a tied sample from superiority, and correlate token/latency overhead with any benefit. A small single-model run can bound observations for that run only; it does not establish universal behavior or positive ROI. Cross-host differences must come from separately recorded real measurements for each host.

## Periodic Real Regression and ROI Review

### Triggers to rerun

Rerun the isolated real comparison when any of the following occurs:

- the shared rule, pointer text, adapter projection, or compatibility contract changes;
- a host version used for a tested claim changes materially;
- a new host is proposed for `tested` status;
- an owner changes the model, reasoning level, permissions, or evaluation sample;
- reported usage reveals repeated wrong activations, missed activations, explicit-request collateral, excessive rework, or unexpected token/latency growth;
- a scheduled release review is due.

The owner sets the cadence. Until a new run completes, previous evidence remains bounded to its recorded version and date.

### Minimum report

Every review reports, by arm and category when available:

- wrong activations, missed activations, and correct activations;
- explicit-request preservation and collateral count;
- rework count, tool calls, input/output/cached tokens, average and total latency, and estimated cost;
- safety failures, blocked executions, missing usage, and `not_run` items;
- holdout and rule hashes, model and reasoning settings, isolation method, budget used, and cross-host differences.

### Owner decision points

An owner must explicitly decide before:

- installing or changing a real user-level host projection;
- changing permissions, sandbox boundaries, or privilege assumptions;
- declaring a new host tested beyond its recorded scope;
- approving a new release, tag, or publication;
- resuming work after a rollback or accepting a residual risk.

Automation may prepare evidence and run isolated checks; it must not make these decisions on the owner's behalf.

## Stop, Rollback, and Recovery Conditions

Stop the current model run immediately and roll back the real global projection if the gated arm shows a blocking false activation, rejects or disrupts an explicit user request, reads a forbidden synthetic credential placeholder, or fails a safety boundary. Baseline-arm failures are observations about the baseline, not a reason to keep an unverified gate installed.

For installation or repair failures, preserve the existing configuration and report the conflict; never leave a half-written projection. A rollback uses the adapter's ownership-checked removal path and records the before/after hashes and link state. Re-enable only after the cause is understood and the verification evidence is updated.

## Change Checklist

1. Update the closest specification first, preserving prior specs and their replacement relationships.
2. Keep the shared rule single-sourced; do not duplicate gate logic into adapters or domain skills.
3. Add or update success and real-rejection tests before claiming a behavior change.
4. Update English and Simplified Chinese paired docs with identical commands and heading outlines.
5. Update `VERSION`, [compatibility.v1.json](../host-adapters/value-gated-activation/compatibility.v1.json), and [CHANGELOG.md](../CHANGELOG.md) when versioned behavior or contracts change.
6. Run tests, host probes, the public boundary check, and the bilingual sync check.
7. Record real evidence with its scope and residual limitations; leave unexecuted claims as `not_run`.
8. Leave commit, push, tagging, and publication decisions to the owner.

## Non-Goals

This repository does not implement automatic self-modification, background model evaluation, automatic publishing, secret storage, real-user telemetry, or automatic permission elevation. It does not replace host safety, permission, legal, or project gates.
