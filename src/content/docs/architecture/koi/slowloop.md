---
title: Slow State
description: How Koi turns rank evidence into confidence, exploration incentives, swap limits and uncertainty estimates during S3.
sidebar:
  label: Learning and Slow State
  order: 4
---

On every planning tick, **S3 updates the parameters that S4 uses to choose placements**. Koi calls this the slow loop because it learns from evidence across ticks. A single noisy rank can affect the current update, but recent history also shapes how much Koi explores and how many jobs it can move.

<img src="/diagrams/slow-loop.svg" alt="S3 sends evidence to DRO for outcome history, ConfidenceService for mechanism and edge metadata, and SlowLoop for planning parameters." class="dark:sl-hidden" />
<img src="/diagrams/slow-loop-dark.svg" alt="S3 sends evidence to DRO for outcome history, ConfidenceService for mechanism and edge metadata, and SlowLoop for planning parameters." class="light:sl-hidden" />

## What S3 changes

The runner coordinates three updates. The **distributionally robust optimization (DRO) history** keeps prediction errors for each outcome. **Confidence metadata** records how much evidence supports each mechanism and causal edge. **SlowState** holds the shared planning parameters, the signals that drove the update, and the [CUSUM](/architecture/koi/cusum/) threshold tables.

The order matters. S3 checks predictions against the uncertainty bands saved when Koi made the deployment decision. Only then does it add the current errors to history. This keeps an observation from influencing the band used to judge it.

## How feedback changes the plan

<img src="/diagrams/slow-state.svg" alt="SlowLoop combines evidence history with tick feedback. S4 reads scoring parameters, S5 checks the swap budget and later S2 ticks read CUSUM thresholds." class="dark:sl-hidden" />
<img src="/diagrams/slow-state-dark.svg" alt="SlowLoop combines evidence history with tick feedback. S4 reads scoring parameters, S5 checks the swap budget and later S2 ticks read CUSUM thresholds." class="light:sl-hidden" />

### Exploration and swap budget

A **Q1** means both the internal signals and workload outcomes matched predictions. Koi counts each decided rank–mechanism pair once. Unset labels contribute none.

1. Compute `q1_rate` over the current tick and up to 20 prior ticks. Divide the Q1 count by all decided pairs.
2. Compute each tick’s shortfall as `1 − q1_rate`. An empty window yields `q1_rate = None` and a shortfall of zero.
3. Average those rolling shortfalls over the current tick and up to 20 prior ticks. Koi calls this average `regret_slope`. It measures the size of the gap, even when the gap stays constant.

The windows overlap because each shortfall already includes earlier decisions. If no decisions exist anywhere in those windows, the zero average lowers the exploration incentive and selects the minimum swap budget.

### Switching cost

After an acknowledged plan submission, S6 records the number of SWAP actions for active jobs and the active job count. On the next tick, S3 divides the first count by the second. A submitted plan with no swaps yields zero if there were active jobs. An unsent plan or an empty active set yields `None`, which leaves the switching penalty unchanged. The current [S6 runner](/architecture/koi/loop/#s6--handle-plan-delivery) does not submit plans, so this feedback is unavailable.

The swap budget limits how many jobs can move. The switching penalty affects whether a particular move is worth its cost. They can rise together.

### Update rules and defaults

Over the first 500 ticks, Koi linearly lowers the target regret from 0.20 to 0.02 and the target swap rate from 20% to 5%. Both stay at their final values afterward. The following rules use the targets for the current tick.

| SlowState field | Update |
| --- | --- |
| `beta_t` · expected information gain incentive | Start at 0.5. Multiply by `exp(0.10 × (regret_slope − target_slope))` and clamp to [0.05, 2]. |
| `B_t` · swap budget | Allow 10 swaps when regret strictly exceeds its target. Allow 1 at or below target. |
| `lambda_swit` · switching penalty | Start at 0.05. When a rate exists, multiply by `exp(0.05 × (swap_rate − target_swap_rate))` and clamp to [0, 1]. |
| `epsilon_dro` · uncertainty radius | Start at 0.15. Increase by 5% below 88% coverage and decrease by 5% above 92%. Hold inside that interval, including both boundaries. Bounds are [0.02, 0.50]. |

## How S3 measures uncertainty

For each rank, S3 reads the saved DRO band and the objectives requested at decision time. If the objective list is absent, it uses the band’s keys. It then keeps only outcomes with comparable S2 residuals.

- A rank counts as covered only if **all** retained outcome means fall inside their bands.
- A missing band, no comparable objectives or a missing required observation can exclude a rank from the denominator. An invalid bound on an otherwise evaluable objective counts as a miss.
- With no evaluable ranks, S3 supplies the neutral target of 0.90 and records `has_signal = false`. Check this flag before interpreting 90% as measured coverage.

After measuring coverage, S3 appends one error per comparable rank and outcome to the DRO history, using the observed mean minus the scalar prediction. A rank can contribute an error even when it lacked a decision band.

## How confidence changes

For each decided pair, S3 updates the mechanism’s Beta distribution and then each of its edges. The mechanism uses the quadrant alone. An edge also uses its invariant causal prediction (ICP) result. Missing ICP results default to undecided. The table shows increments to the Beta distribution’s support count α or failure count β. These counts are separate from the exploration incentive `beta_t`.

| Quadrant | Mechanism | Edge accepted | Edge rejected | Edge undecided |
| --- | --- | --- | --- | --- |
| Q1 · both match | α +1 | α +1 | β +0.5 | α +0.1 |
| Q2 · Y diverges | α +0.5 | α +0.5 | β +0.75 | No change |
| Q3 · V diverges | β +1 | α +0.25 | β +1 | β +0.25 |
| Q4 · both diverge | β +1.5 | α +0.1 | β +1.5 | β +0.5 |

A shared edge can receive several updates in one tick, one for each mechanism that uses it. S2 can reuse a single ICP test across those updates.

**Partial divergence** also carries evidence. If Q is unset but an available axis diverged, S3 applies one third of the Q4 increments to the mechanism and observable edges on the divergent axes. This adds 0.5 to the mechanism’s failure count while leaving Q unset. The pair stays outside the Q1 denominator. With no divergence and no label, S3 skips the confidence update.

## Scoring references and weights

S3 recomputes `z_star_t` from up to 200 of the latest evidence **rows**. For throughput and SLO margin, it takes the highest observed mean plus 5% of the objective’s typical range. For other objectives, it takes the lowest mean minus that offset. An objective with no observations receives the fallback value `99999`.

Global weights `w_t` start equal. The current runner supplies no R2 indicator gradient, so the update preserves those weights. A caller requesting online or batch weights can still receive a predefined workload profile.

## CUSUM recalibration

Every 100 ticks by default, starting at tick 100, S3 replaces the two threshold tables after the regular update. The default history setting of 200 has different meanings for each axis.

| Axis | Source | History used per variable |
| --- | --- | --- |
| V · internal signals | Evidence store | Concatenated sub-tick residuals from the latest stored tick and up to 200 prior ticks |
| Y · outcomes | DRO history | Up to 200 recent rank-level errors for that objective, potentially several per tick |

For each variable, S3 sets the tolerance to half the residual standard deviation and the threshold to four times that deviation. Empty or nearly constant histories use `(0.01, 0.04)`. The next S2 reads these tables. Recalibration cannot change the verdicts already recorded this tick.

## Inspecting an update

| API or diagnostic | What to check |
| --- | --- |
| `anneal_targets(tick)` | Returns the swap and regret targets for this tick. |
| `slow_update_all(tick, observed_swap_rate, observed_coverage, r2_gradient, target_overrides)` | Mutates and returns the shared SlowState. S4 receives it as `ctx.new_slow_state`. |
| `recalibrate_cusum_params(window)` | Returns the V and Y parameter tables and stores both on the same state. |
| `ctx.slow_update_diagnostics` | Compare `inputs`, `before` and `after`. Inspect `dro.coverage` for the denominator and per-rank results, and `cusum_recalibration.ran` for the scheduled refresh. |
| `ctx.confidence_diagnostics` | Find the evidence row and mechanism. Check the quadrant, edge results and increments, or the partial-divergence flag and observable edges. |
