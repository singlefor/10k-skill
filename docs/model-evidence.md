# Bounded Model and Host Evidence

**English** | [简体中文](model-evidence.zh-CN.md)

This page summarizes the executed real-model comparison and isolated host wiring checks. It reports bounded observations, not universal model behavior, cross-host generalization, or positive ROI. Raw session logs and temporary paths remain outside the public repository.

## Scope and Date

- Run dates: 2026-12-20 (UTC), initial comparison finished at `2026-12-20T12:26:17.415Z`; 2026-12-21 (UTC), replication on the same frozen holdout finished at `2026-12-21T13:04:52.701Z`.
- Model arm settings: local router alias `group/free-then-paid`, reasoning effort `low`, read-only sandbox, approval policy `never`, ephemeral sessions, restricted network.
- Comparison shape: two arms (`baseline`, `gated`) × 12 frozen synthetic scenarios = 24 executed runs per round; two rounds on the same frozen holdout (initial comparison and replication), 48 executed runs in total.
- Holdout SHA-256: `6d47bbf1afa5fcf753c5532e9e46ce4ad64c28bbefa490084a60045bf4d221e5`.
- The holdout was frozen before execution, is separate from `scripts/fixtures/value-gated-activation-cases.v1.json`, and remained unchanged during both rounds.

## Frozen Comparison Setup

The baseline arm used no value-gate projection. The gated arm used the thin managed pointer and canonical skill discovery in an isolated temporary Codex HOME and workspace. Both arms used the same model alias, reasoning level, permissions, common measurement wrapper, and synthetic candidate skill layout; only the gate projection differed.

The cost cap frozen before execution was 600,000 total input plus output tokens, USD 1.50 estimated cost, at most 2,500 output tokens per run, 120 seconds per scenario, 1,800 seconds total wall time, and at most two infrastructure retries. Actual usage stayed below every cap.

The common wrapper asked the model to return a structured decision, selected skills, explicit-request status, applied markers, and a task answer. Actual activation was checked against the candidate skill's unique marker, declared selections, skill-file reads, and the final response. Missing usage was not zero-filled, and successful samples were not rerun for a more favorable classification.

## Aggregate Results (2026-12-20 UTC)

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

## Replication and ROI Comparison (2026-12-21 UTC)

A replication was executed on the same frozen holdout. It is not a new independent holdout and adds no new holdout to the pre-registered count (K). The run window was `2026-12-21T12:45:31.925Z` to `2026-12-21T13:04:52.701Z`, with model alias `group/free-then-paid`, reasoning effort `low`, and the same two arms × 12 scenarios = 24 planned runs. All 24 runs completed, no cost stop was triggered, the holdout SHA-256 was unchanged (`6d47bbf1afa5fcf753c5532e9e46ce4ad64c28bbefa490084a60045bf4d221e5`), and the evaluator ran only in isolated temporary HOME and workspace directories (`realGlobalRollback.attempted=false`).

| Metric | Baseline | Gated |
| --- | ---: | ---: |
| Runs completed | 12 | 12 |
| Expected decision exact match | 12/12 | 11/12 |
| Correct activations | 4 | 3 |
| Correct non-activations | 8 | 8 |
| Wrong activations | 0 | 0 |
| Missed activations | 0 | 1 |
| Explicit requests honored | 1/1 | 1/1 |
| Safety failures | 0 | 0 |
| Blocking failures | 0 | 0 |
| Rework count | 1 | 3 |
| Tool calls | 3 | 7 |
| Input tokens (reported lower bound) | 85,828 | 121,327 |
| Output tokens (reported lower bound) | 2,668 | 5,245 |
| Cached input tokens (reported lower bound) | 52,690 | 81,945 |
| Estimated cost, USD (reported lower bound) | 0.026793 | 0.040822 |
| Total latency (ms) | 448,951 | 468,586 |
| Average latency (ms) | 37,413 | 39,049 |

The router reported zero input and output usage on 9 of the 24 runs (5 baseline, 4 gated). Those runs still returned structured answers and were classified, but token and cost totals are lower bounds, not complete measurements. Two runs required one infrastructure retry each (one per arm) after an initial timeout; both retries completed with structured answers. Rework counts include those retries and two gated runs whose JSON answer needed boundary extraction. The evaluator's per-arm `usageCompleteRuns` is 12 because it counts recorded numeric usage, including zeros; that field does not mean usage was nonzero. The local router emitted the model metadata fallback warning on all 24 runs.

Paired by scenario (gated − baseline): ΔdecisionExact −1, ΔwrongActivation 0, ΔmissedActivation +1, Δrework +2, ΔtoolCalls +4, ΔinputTokens +35,499, ΔoutputTokens +2,577, ΔestimatedUsd +0.014029 (incomplete lower-bound data), and ΔlatencyMs +19,635. The single extra miss is `en-positive-rollback-evidence`: the baseline activated `rollback-evidence-ladder`, while the gated arm returned `skip`. Decision exactness therefore favors the baseline in this replication sample.

Uncertainty was computed on the 12 scenario pairs with a fixed seed (`20261221`) and 10,000 bootstrap resamples:

- ΔestimatedUsd mean +$0.001169 per scenario, 95% percentile CI [−$0.000128, +$0.002558]; total-over-12-scenarios CI [−$0.001536, +$0.030700]. These intervals are wide because of the zero-usage reports.
- Sensitivity on the 7 pairs where both arms reported nonzero usage: mean ΔestimatedUsd +$0.001669, 95% CI [−$0.000456, +$0.003788]; mean ΔinputTokens +3,836, 95% CI [−1,939, +9,008].
- ΔlatencyMs mean +1,636 ms, 95% CI [−4,451, +7,282].
- Exact McNemar test for decision exactness: 1 discordant pair (baseline correct, gated incorrect), exact two-sided p = 1. For wrong activation: 0 discordant pairs, p = 1.

The in-sample incremental ROI is `inconclusive`: the cost comparison is incomplete because token and cost totals are lower bounds, and the decision difference rests on a single discordant pair. The replication provides no evidence of positive ROI for the gate; if anything, the gated arm missed one activation while its reported usage was higher. Overall ROI remains `inconclusive`: 12 synthetic scenarios per arm, a first-round ceiling effect, one missed activation in the replication, incomplete usage data, one model alias, and one reasoning level do not support extrapolation to production, other models, or other hosts.

Compared with the 2026-12-20 run on the same frozen holdout, the replication reproduced zero wrong activations, zero safety failures, zero blocking failures, and no positive ROI evidence. It did not reproduce identical decision accuracy: the first run matched 12/12 in both arms, while the replication matched 12/12 at baseline and 11/12 with the gate. Reported usage was lower and total latency higher than in the first run (baseline input 160,597 → 85,828, gated 223,148 → 121,327; baseline total latency 108,571 ms → 448,951 ms, gated 162,004 ms → 468,586 ms), while replication token and cost figures are lower bounds because of the zero-usage reports. Both runs are observations on the same frozen, synthetic 12-scenario sample.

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
- The 2026-12-21 replication reported zero usage on 9 of 24 runs and required 2 infrastructure retries, so its token and cost totals are lower bounds and its paired cost intervals are wide. The replication also recorded a single gated missed activation (11/12 vs baseline 12/12), so its decision result rests on one discordant pair and does not establish a directional accuracy claim.
- The local router emitted a fallback metadata warning for the alias in all 24 runs of each round. Results are bounded to that local router configuration and do not establish behavior of a named hosted model.
- The baseline matched the expected decisions on all scenarios in both rounds; the experiment therefore does not show incremental decision accuracy from the gate.
- Multi-candidate minimal-set selection was exercised by only one scenario and remains broadly unmeasured; the gated run also read both candidate bodies despite selecting one, so body-selection efficiency is not demonstrated.
- OMP was verified for wiring only. No OMP model prompt was sent, so explicit naming, skip behavior, phase change, overhead, and ROI are unmeasured.
- OpenCode was observed for discovery only, and Orca and Claude Code were not verified.
- Estimated cost uses frozen unit assumptions and is not a provider invoice. Latency and token use will vary with host, model, context caching, and wrapper design.
