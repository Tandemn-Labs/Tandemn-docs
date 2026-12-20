---
title: CUSUM
description: How Koi detects sustained drift between predicted and observed behavior.
sidebar:
  label: Detecting Drift with CUSUM
  order: 3
---

Koi uses cumulative sum (CUSUM) to ask whether a deployed rank consistently behaves differently from its plan. It tests **V** (internal signals such as queue depth) separately from **Y** (outcomes such as output tokens per second). Each [mechanism](/architecture/koi/mechanisms/) selects its own signals from the same rank window.

<img src="/diagrams/koi-metrics.svg" alt="S2 compares S1 metric samples with S0 rank predictions. S3 learns from evidence and feeds recalibrated thresholds into later ticks." class="dark:sl-hidden" />
<img src="/diagrams/koi-metrics-dark.svg" alt="S2 compares S1 metric samples with S0 rank predictions. S3 learns from evidence and feeds recalibrated thresholds into later ticks." class="light:sl-hidden" />

## From Prometheus to a rank window

S0 freezes the planning snapshot and selects the observation window. S1 calls `FederatedTelemetry.collect_telemetry(snapshot=…, start=…, end=…)` for ranks with at least one running or degraded chain. Both timestamps must be timezone-aware and `start < end`.

| Boundary | Contract |
| --- | --- |
| Runner → adapters | Group rank keys by cluster and source. Call `collect(ranks, cluster_id=…, start=…, end=…, step_seconds=…)` for the serving engine (vLLM or SGLang) and DCGM. The default step is 10 seconds. |
| Adapters → PrometheusReader | `query_range(query, start=…, end=…, step_seconds=…)` sends PromQL via `POST /api/v1/query_range`. Adapters map the results to Koi metric names and units. |
| Collector → S2 | `ctx.telemetry[(job_id, rank_id)]` holds `RankObservations` with `v` and `y` sample arrays, timestamps per metric, `partial_fields`, warnings and info. The collector keeps samples in `(start, end]` to avoid counting a boundary twice. |

A missing adapter adds a warning. An unexpected rank key or duplicate metric for a rank raises `MetricQueryError`. A serving rank with no samples still counts toward health coverage but produces no evidence row.

## Which samples reach CUSUM?

S2 reads `rank.planning.predicted_v` and `predicted_y` from the snapshot. It removes partial fields before comparing predictions. For online jobs, the **maximum usable `depth_req_q` across the window** controls three outcomes.

| Queue maximum | `throughput_token_per_sec` | `p99_ttft_ms` and `p99_tpot_ms` |
| --- | --- | --- |
| Positive | Keep | Exclude |
| Zero or below | Exclude | Keep |
| Unknown, including partial queue data | Exclude | Exclude |

Any positive queue depth makes the whole throughput series eligible for comparison. The filter does not select individual timestamps. It also leaves other outcomes alone, including `slo_margin`, which the collector derives as `(target_ms - p99_ttft_ms) / target_ms` for a valid positive target. The margin inherits TTFT’s partial flag.

`TickRunner._residuals(observed, predicted)` subtracts by sample position, broadcasting scalar predictions and skipping absent or differently shaped predictions. It does no timestamp alignment. A new adapter must supply samples in the same order and units as the corresponding prediction.

## How S2 tests a variable

S2 resolves deployed features with `ctx.deployment_x.resolve(job_id, rank_id)`. It considers active matches and the committed mechanism, skips candidates missing required X features, then derives V and Y bundles from graph edges.

For residual sample `rₜ = observedₜ − predictedₜ`, `Cusum.compute_cusum_statistic()` maintains two one-sided accumulators:

```text
S⁺ₜ = max(0, S⁺ₜ₋₁ + rₜ − delta)
S⁻ₜ = min(0, S⁻ₜ₋₁ + rₜ + delta)
```

The upward accumulator tracks repeated positive residuals. The downward accumulator tracks repeated negative residuals. A variable fires on the first sample where `S⁺ > h` or `S⁻ < −h`. Reaching the threshold exactly does not fire the detector. The detector records the zero-based index of the first crossing. The detector continues calculating the remaining samples so diagnostics can retain both complete accumulator trajectories. One large sample can fire, but the accumulated form also detects smaller persistent shifts that do not cross a point threshold on their own.

`Cusum.cusum_per_v()` accepts either a scalar prediction or a trajectory. It broadcasts a scalar to the observation shape and rejects mismatched trajectory shapes. The name “per_v” is reused for both axes; S2 calls the same bundle routine for V and Y.

## From variables to a mechanism label

S2 uses [two independent tests](/architecture/koi/mechanisms/#two-questions-about-the-same-evidence). CUSUM compares current observations with predictions for each mechanism. Invariant causal prediction (ICP) checks individual edges against earlier evidence. S2 stores both results in the same rank record.

<a href="/diagrams/cusum.svg" class="dark:sl-hidden"><img src="/diagrams/cusum.svg" alt="V and Y bundle verdicts feed the quadrant classifier. ICP checks earlier evidence separately. Both paths write to the rank’s EvidenceRow." /></a>
<a href="/diagrams/cusum-dark.svg" class="light:sl-hidden"><img src="/diagrams/cusum-dark.svg" alt="V and Y bundle verdicts feed the quadrant classifier. ICP checks earlier evidence separately. Both paths write to the rank’s EvidenceRow." /></a>

Only the CUSUM path determines the quadrant.

1. For each available variable up to the first firing, `cusum_per_bundle()` reads its `(delta, h)` and calls `cusum_per_v()`.
2. A bundle is **DIVERGED** if any variable fires; it is **MATCHED** if none fire.
3. An empty bundle is treated as matched. A non-empty bundle with no usable variables is left unobserved (`None`), not treated as matched.
4. When the required axes are observable, `QuadrantValidator.classify_quadrant()` maps the V/Y pair to Q1–Q4:

| V verdict | Y verdict | Q label | Interpretation |
| --- | --- | --- | --- |
| matched | matched | Q1 | Mediators and outcomes match predictions |
| matched | diverged | Q2 | Outcomes diverge while mediators match |
| diverged | matched | Q3 | Mediators diverge while outcomes match |
| diverged | diverged | Q4 | Both axes diverge |

**A verdict can exist without a Q label.** If a mechanism requires both throughput and TTFT, online queue filtering alone prevents a complete Y bundle. S2 can still report a verdict for the usable subset. After two consecutive ticks with positive backlog and nonpositive mean throughput, S2 allows a divergent Y verdict to satisfy Y completeness. V must still be complete.

## Inspecting a decision

- **Evidence** — S2 calls `append_row(row)` once per nonempty rank. Compare `residuals_per_v` and `residuals_per_y` with `cusum_per_mechanism[id]` and `q_label_per_mechanism[id]`. If both verdicts are absent, S2 omits the verdict pair. Edge-level ICP results are independent of Q.
- **Diagnostics** — Check `ctx.mechanism_diagnostics` for `missing.v_unusable` and `missing.y_unusable`. The bundle test stops at the first firing variable. S2 separately recomputes traces for every usable variable under `cusum.V` and `cusum.Y`, including `s_plus`, `s_minus` and `first_fire_sample`.
- **Direct calls** — S2 calls `cusum_per_bundle(variables, obs_traj, hat_traj, params)` separately for each available axis. The standalone `Cusum.cusum_per_mechanism()` expects complete mappings and bypasses S2’s filtering. Missing keys can raise `KeyError`.

## Thresholds and recalibration

A cached SlowState parameter table takes precedence. If a variable has no cached pair, `TickRunner._resolve_cusum_params()` derives it from the current rank’s residuals. Both paths use `Cusum.cusum_params_per_v()`:

```text
delta = 0.5 × sigma
h     = 4.0 × sigma
```

Here `sigma` is the standard deviation of that variable’s residual history (or the current rank’s residuals during fallback). Empty history or `sigma < 1e-9` triggers the implementation’s small fallback pair `(0.01, 0.04)`.

On the configured meta cadence (100 ticks by default), S3 calls `SlowLoop.recalibrate_cusum_params()`. It builds V history from the EvidenceStore and Y history from DRO’s residual ring, passes each table to `Cusum.update_cusum_from_history()`, and stores the refreshed pairs in SlowState for later S2 ticks. The [slow loop](/architecture/koi/slowloop/#cusum-recalibration) uses the latest evidence tick and up to 200 prior ticks for V, and up to 200 rank-level errors per outcome for Y.

CUSUM accumulators are local to a detector call; they do not persist across ticks. Longer-term learning happens in S3 through confidence updates. A decided Q updates mechanism Beta confidence and its edges; when Q is unset but an axis diverged, the partial-divergence path updates the mechanism and eligible edges.
