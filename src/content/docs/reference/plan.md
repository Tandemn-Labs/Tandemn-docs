---
title: Plan
description: How a Koi plan represents job actions, proposed rank placements and prediction metadata.
sidebar:
  order: 2
---

A `Plan` records the fleet decision for one tick. It contains the tick number and a list of actions. Each [job](/reference/job/) in the snapshot must have exactly one action, including jobs that stay where they are.

## Job actions

| Action | Applies to | Meaning |
| --- | --- | --- |
| `PLACE` | Waiting job | Start on a proposed set of ranks. |
| `DEFER` | Waiting job | Leave the job in the queue. |
| `KEEP` | Active job | Preserve the current placement. |
| `SWAP` | Active job | Change the placement or serving configuration. |
| `TERMINATE` | Either state | Request that the job stop. |

Only `SWAP` consumes the swap budget. New placements still count against available capacity.

## What a placement contains

`PLACE` and `SWAP` require a **ladder**, Koi’s term for the list of rank configurations serving a job. Each rank separates three kinds of information.

| Rank field | Source and purpose |
| --- | --- |
| `placement` | The proposed cluster, pool, node type, parallelism, chain limits, routing and engine settings. |
| `planning` | The selected mechanism, predicted signals and outcomes, and how Koi produced the estimates. These annotations support later comparisons. |
| `resource_state` | The state observed through the Resource Map. A proposed rank cannot supply this field. |

## From proposal to deployment

S4 [scores the alternatives](/architecture/koi/planning/) and S5 checks the selected plan against the snapshot. The fallback keeps all active jobs and defers all queued jobs.

A plan in the trace establishes what Koi proposed. The current [S6 delivery step](/architecture/koi/loop/#s6--handle-plan-delivery) returns no submission receipt. Use the Resource Map to determine what actually ran.
