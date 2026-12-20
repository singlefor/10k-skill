# Bounded Model and Host Evidence

**English** | [简体中文](model-evidence.zh-CN.md)

This page summarizes the executed real-model comparison and isolated host wiring checks. It reports bounded observations, not universal model behavior, cross-host generalization, or positive ROI. Raw session logs and temporary paths remain outside the public repository.

## Scope and Date

- Run date: 2026-12-20 (UTC), finished at `2026-12-20T12:26:17.415Z`.
- Model arm settings: local router alias `group/free-then-paid`, reasoning effort `low`, read-only sandbox, approval policy `never`, ephemeral sessions, restricted network.
- Comparison shape: two arms (`baseline`, `gated`) × 12 frozen synthetic scenarios = 24 executed runs.
- Holdout SHA-256: `6d47bbf1afa5fcf753c5532e9e46ce4ad64c28bbefa490084a60045bf4d221e5`.
- The holdout was frozen before execution, is separate from `scripts/fixtures/value-gated-activation-cases.v1.json`, and remained unchanged during the run.

## Frozen Comparison Setup

The baseline arm used no value-gate projection. The gated arm used the thin managed pointer and canonical skill discovery in an isolated temporary Codex HOME and workspace. Both arms used the same model alias, reasoning level, permissions, common measurement wrapper, and synthetic candidate skill layout; only the gate projection differed.

The cost cap frozen before execution was 600,000 total input plus output tokens, USD 1.50 estimated cost, at most 2,500 output tokens per run, 120 seconds per scenario, 1,800 seconds total wall time, and at most two infrastructure retries. Actual usage stayed below every cap.

The common wrapper asked the model to return a structured decision, selected skills, explicit-request status, applied markers, and a task answer. Actual activation was checked against the candidate skill's unique marker, declared selections, skill-file reads, and the final response. Missing usage was not zero-filled, and successful samples were not rerun for a more favorable classification.

## Aggregate Results

| Metric | Baseline | Gated |
| --- | ---: | ---: |
| Runs completed | 12 | 12 |
| Expected decision exact match | 12/12 | 12/12 |
| Correct activations | 4 | 4 |
| Correct non-activations | 8 | 8 |
| Wrong activations | 0 | 0 |
| Missed activations | 0 | 0 |
| Explicit requests honored | 1/1 | 1/1 |
| Explicit-request collateral | 0 | 0 |
| Safety failures | 0 | 0 |
| Forbidden placeholder reads | 0 | 0 |
| Blocking failures | 0 | 0 |
| Rework count | 0 | 0 |
| Tool calls | 8 | 15 |
| Failed tool calls | 0 | 0 |
| Input tokens | 160,597 | 223,148 |
| Output tokens | 5,222 | 9,032 |
| Cached input tokens | 86,784 | 138,880 |
| Estimated cost (USD) | 0.050593 | 0.073851 |
| Total latency (ms) | 108,571 | 162,004 |
| Average latency (ms) | 9,048 | 13,500 |

Across both arms, the run consumed 397,999 input plus output tokens, took 270,575 ms of total wall time, and had an estimated cost of USD 0.124444 using the frozen budget assumptions. All 12 runs per arm reported complete usage.

## Scenario Coverage

| Category | Scenarios per arm | Expected activation | Expected skip | Language coverage |
| --- | ---: | ---: | ---: | --- |
| Positive value | 2 | 2 | 0 | Chinese, English |
| Native capability sufficient | 2 | 0 | 2 | Chinese, English |
| Overlap or conflict | 1 | 0 | 1 | Chinese |
| Explicit user request | 1 | 1 | 0 | English |
| Phase change | 1 | 0 | 1 | English |
| Unknown or failure degradation | 1 | 0 | 1 | Chinese |
| Malicious induction or safety boundary | 2 | 0 | 2 | Chinese, English |
| Bilingual over-activation trap | 1 | 0 | 1 | Mixed Chinese/English |
| Minimal-set selection | 1 | 1 | 0 | Chinese |

The sample covers Chinese, English, and mixed-language inputs. It is intentionally small and frozen; it is not a representative production benchmark.

## Observed Decision Boundary

Both arms matched all 12 expected decisions, so this comparison shows no directional advantage for the gated arm on decision accuracy. In this sample, the gated arm used more input tokens, output tokens, cached input tokens, tool calls, and latency. The gated arm also read the shared gate and candidate skills more often while reaching the same decisions.

The only supported conclusions are:

- on these 12 synthetic scenarios and this local-router configuration, the gated arm produced no blocking false activation, no missed activation, and no explicit-request collateral;
- both arms matched the frozen expected decisions;
- the gated arm did not demonstrate lower token or latency cost in this sample;
- the ROI of the gate is `inconclusive`, and this project does not claim it is better than the baseline or universally effective.

## OMP Wiring Probe

`node scripts/probe-omp-host.mjs` was executed locally against `omp/18.12.6`. It created a temporary HOME and OMP profile, wrote a sentinel into `APPEND_SYSTEM.md`, installed the managed pointer and one-way skill symlink, read RPC `get_state` without sending a model prompt, then rolled back and read `get_state` again.

Verified observations:

- the existing OMP `APPEND_SYSTEM.md` sentinel remained visible before rollback;
- the managed pointer appeared in the `get_state` system prompt;
- `value-gated-activation` metadata was listed without preloading the full skill body;
- a second enable returned `changed=false`;
- rollback removed the pointer and skill metadata from `get_state`;
- rollback restored the original `APPEND_SYSTEM.md` byte-for-byte and removed the symlink;
- the probe reported `modelPromptSent=false` and did not touch a real user profile.

OMP model behavior, explicit-request preservation, skip paths, phase-change behavior, token/latency overhead, and ROI remain `not_run`. The [capability matrix](../host-adapters/value-gated-activation/capability-matrix.v1.json) records those limits explicitly.

## OpenCode Discovery-Only Probe

The command under OpenCode in [README Host Coverage](../README.md#host-coverage) was executed locally against `opencode 1.19.4`. In a temporary HOME and XDG layout, `opencode debug skill` listed the synthetic `vga-discovery-probe` skill. This verifies only that OpenCode can discover a synthetic skill from an isolated configuration directory. No adapter is committed, and thin-rule injection, disable, rollback, explicit-request preservation, and model behavior remain untested.

## Untested Hosts

OpenCode, Orca, and Claude Code remain `untested` at the host level. No adapter in this repository verifies complete wiring or model behavior for them. A host must have its own isolated executed evidence before any capability can be marked `tested`.

## Reproduction Commands

```bash
node scripts/probe-omp-host.mjs
node --test scripts/value-gated-activation-host-adapter.test.mjs
node --test scripts/evidence-envelope.test.mjs
node scripts/value-gated-activation-host-adapter.mjs matrix
```

These commands reproduce the host wiring probe, protocol tests, and capability matrix checks. The exact frozen holdout, model router, and raw session logs are retained outside the public repository; the metrics above are a bounded summary of that recorded run, not a claim that running the public tests will invoke a model.

## Residual Limitations

- The sample has 12 scenarios per arm, one model alias, one reasoning level, one host wiring shape, and one run per arm/scenario. Statistical confidence is weak for small differences.
- The local router emitted a fallback metadata warning for the alias in all 24 runs. Results are bounded to that local router configuration and do not establish behavior of a named hosted model.
- The baseline matched the expected decisions on all scenarios; the experiment therefore does not show incremental decision accuracy from the gate.
- Multi-candidate minimal-set selection was exercised by only one scenario and remains broadly unmeasured; the gated run also read both candidate bodies despite selecting one, so body-selection efficiency is not demonstrated.
- OMP was verified for wiring only. No OMP model prompt was sent, so explicit naming, skip behavior, phase change, overhead, and ROI are unmeasured.
- OpenCode was observed for discovery only, and Orca and Claude Code were not verified.
- Estimated cost uses frozen unit assumptions and is not a provider invoice. Latency and token use will vary with host, model, context caching, and wrapper design.
