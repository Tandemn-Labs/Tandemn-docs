---
title: Koi Loop
description: How Koi observes running jobs, learns from predictions, and proposes and validates a fleet plan in one tick.
sidebar:
  label: Planning Loop
  order: 1
---

Each planning cycle, or **tick**, starts with a snapshot of the fleet. Koi compares running jobs with their predictions, learns from the differences, and uses that feedback to propose a plan for the same fleet.

The states share a `TickContext`. **The cluster snapshot stays fixed throughout the tick.** The evidence and planning parameters can change before Koi chooses a plan.

- **S0–S1** establish which jobs are running, where they run and how they performed.
- **S2–S3** compare measurements with predictions and update what the planner has learned.
- **S4–S5** propose a fleet plan, check its feasibility and allow one repair.
- **S6–S7** handle delivery and tracing, then wait for the next tick.

## S0 — Freeze the fleet snapshot

Koi assigns or reuses the tick’s UTC observation window, clears per-tick planning caches and reads the Resource Map. The snapshot captures jobs, rank placements and available resources.

S0 checks earlier deployment requests against the current fleet and flags configurations previously observed to serve no traffic despite a backlog. It reuses a cached rank prediction only when its deployment features still match. This prevents S2 from judging a changed placement against an old prediction.

S1 uses the snapshot to select ranks and the saved window to select samples.

## S1 — Collect rank observations

For each rank with a running or degraded serving chain, Koi collects engine and GPU measurements. It groups observations by job and rank and builds an index of the deployed configuration. S2 uses three kinds of information together.

| Signal | What it describes | Signals and settings |
| --- | --- | --- |
| X | The deployed configuration | GPU type and parallelism |
| V | Internal behavior | Queue depth |
| Y | Workload outcomes | Throughput and latency |

S1 preserves partial-field flags and empty rank entries so S2 can distinguish missing telemetry from a measured zero.

## S2 — Compare observations with predictions

S2 reconciles job statuses against the snapshot. For each rank with samples, it filters out measurements that cannot be fairly compared with the plan, then subtracts predicted values from observed values.

A [mechanism](/architecture/koi/mechanisms/) describes how a configuration affects internal behavior and workload outcomes. S2 checks the committed mechanism and other applicable mechanisms. It uses [CUSUM](/architecture/koi/cusum/) to test V and Y separately. When enough inputs are available, the two verdicts produce a quadrant label from Q1 to Q4.

S2 also checks whether the relationships represented by individual causal edges hold across environments. This test uses earlier evidence and runs once per observable edge per tick, even when several mechanisms share that edge.

S2 saves **one evidence row per rank with samples** for S3. A rank without samples still contributes to health coverage.

## S3 — Update learning state

S3 turns the evidence into feedback for the planner. The order matters.

1. Check whether observed outcomes fell inside the uncertainty bands saved when the placement was chosen. Then add comparable prediction errors to history.
2. Update confidence in each mechanism and its edges. A partial observation can still provide evidence of divergence even when S2 could not assign a quadrant.
3. Use recent prediction accuracy, uncertainty coverage and the previous tick’s accepted swap rate, when available, to update planning parameters.

S4 reads the updated [Slow State](/architecture/koi/slowloop/) immediately. S3 also recalibrates CUSUM thresholds every 100 ticks by default. Those thresholds first affect S2 on a later tick.

## S4 — Propose a fleet plan

The planner uses S0’s snapshot, S2’s evidence and S3’s updated parameters to evaluate placements. It considers which queued jobs to place or defer and which active jobs to keep or move. The swap budget limits how many jobs can move, while the switching penalty affects whether each move is worthwhile.

S4 [compares candidate plans](/architecture/koi/planning/) and passes the winner to S5. If no proposal survives scoring, S4 supplies a keep-all plan. On a repair pass, it also receives the specific violations from S5. It reuses the same snapshot and learning state, so a repair does not collect telemetry or count evidence twice.

## S5 — Validate the plan

S5 checks [plan](/reference/plan/) coverage, permitted actions, configured tenant policies, capacity, rank configurations, traffic allocation, service objectives and the swap budget. The result determines which state runs next.

| Result | Next step |
| --- | --- |
| The plan is feasible | Pass it to S6. |
| The first candidate violates a constraint | Send the violations to S4 for one repair, then check the revised plan in S5. |
| S4 returns no candidate, or the repair fails validation | Build a fallback that keeps active jobs and defers queued jobs. Pass it to S6. |

## S6 — Handle plan delivery

**The current runner stops short of deploying the plan.** Its submission step returns no receipt. S6 records the tick trace when tracing is configured and proceeds to S7. A validated plan in the trace therefore does not establish that the fleet changed.

Only an acknowledged submission would populate the deployment and prediction records that S0 checks on the next tick. It would also supply the swap count for S3. Without a submission, S3 leaves the switching penalty unchanged because the swap rate is unknown.

## S7 — Finish the tick

S7 subtracts the time already spent in S0–S6 from the configured interval. It waits only for the remaining time and can exit early on shutdown. If the tick ran over, Koi records the overrun and skips the wait.

If the service continues, the next tick starts at S0 with a fresh snapshot. The evidence, confidence and planning parameters carry forward.

## ABORT — Handle an unexpected failure

An unhandled exception in S0–S6 ends the normal sequence. Koi records the failure, attempts to build a keep-all fallback for the trace and waits out the remaining interval. The abort handler never submits that fallback.

This differs from a validation failure in S5, where Koi can still repair the plan or pass a fallback through S6.

## Where to investigate a decision

Start with the tick, job and rank in the trace. Follow the same identifiers across stages to distinguish a measurement problem from a planning decision.

| Question | First place to look |
| --- | --- |
| Why is a metric missing? | Compare `FederatedTelemetry` output with S2’s list of unusable fields. |
| Why did confidence change? | Match the `EvidenceRow` to the mechanism and edge updates in S3’s confidence diagnostics. |
| Why did a move lose? | Compare the swap gain against keeping the current placement, then check the fleet score and swap budget. |
| Why did the plan fall back? | Check whether the planning harness found a scoreable proposal before looking for S5 validation violations or an abort. |
