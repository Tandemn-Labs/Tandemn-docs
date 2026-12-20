---
title: Prediction and Plan Selection
description: How Koi estimates rank performance, compares fleet plans and checks the winning proposal.
sidebar:
  order: 5
---

A faster configuration for one job can leave too little capacity for another. In S4, Koi compares **whole fleet plans**. The planning agent proposes alternatives, prediction tools estimate how they would perform, and the validator checks what the fleet can run.

## Predict a placement

A candidate combines a [job](/reference/job/) with a proposed placement on a particular GPU and serving configuration. Koi first checks whether the configuration is supported and whether the model can fit in memory. A known memory failure rules out that candidate before simulation.

The prediction pipeline then builds two estimates for each rank.

| Estimate | How Koi builds it | Where it goes |
| --- | --- | --- |
| Internal signals (V) | The primary predictor supplies estimates. Analytical models add memory and parallelism signals. | S2 can compare them with telemetry for the deployed configuration. |
| Workload outcomes (Y) | The Direct AIC predictor estimates throughput and latency. Performance measurements and optional predictors can supplement the estimate. | The scorer compares outcomes with workload goals and accounts for uncertainty. |

The prediction composer calibrates estimates using prior evidence, then recomputes derived outcomes such as cost per token and latency margin. It records which sources contributed and what changed during calibration. A throughput estimate by itself cannot verify a latency target under queueing.

## Compare the alternatives

The planner can run several bounded attempts against the same snapshot. Each produces a proposed [plan](/reference/plan/). Koi checks proposals for feasibility and independently scores the proposed placements. The agent’s own estimates are advisory.

| Score component | What it rewards or penalizes |
| --- | --- |
| Objective score | The largest weighted, normalized gap from the reference point matters most. This keeps a large miss on one objective visible. |
| Service value | A bonus accounts for the value of serving work after its cost. Unserved demand from queued jobs incurs a priority-weighted penalty. |
| Expected information gain | A placement can earn credit for testing uncertain [mechanisms and edges](/architecture/koi/mechanisms/) when the observations would be informative. |
| Risk and switching | Predicted risk of missing service targets and the cost of changing a running deployment reduce the score. |

The [slow state](/architecture/koi/slowloop/) sets the exploration incentive, switching penalty and swap budget. The budget is a hard limit. A high score cannot override it.

### How swaps affect the fleet score

For a `SWAP`, Koi subtracts the score of keeping the current deployment from the proposed score. The fleet total includes this incremental gain (`swap_gain_over_keep`). Koi also subtracts the penalty for unserved demand across queued jobs.

## Select and validate

Koi discards proposals with missing scores for placement actions or a non-finite total. It selects the highest aggregate score among the remaining proposals and attaches the winning rank predictions. If none survive, the planner keeps active jobs and defers queued jobs.

S5 validates the result against the frozen snapshot. A failed check can send the violations back to S4 for one repair. See the [planning loop](/architecture/koi/loop/#s5--validate-the-plan) for the fallback and delivery paths.
