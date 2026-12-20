---
title: Job Intent
description: What Koi needs to plan an online or batch workload and how it interprets job status.
sidebar:
  order: 0
---

A job describes the workload and its goals. Koi combines that intent with the [Resource Map](/reference/resource-map/) to decide where the job could run. A [plan](/reference/plan/) records the proposed action for the job.

## Workload intent

The submission schema identifies the workload type in `kind` and the model in `spec.model_id`. The `spec.job_intent` object carries workload characteristics and service goals.

| Input | Planning meaning |
| --- | --- |
| `online` | Serve incoming requests within the 99th-percentile time-to-first-token and time-per-output-token targets, both in milliseconds. |
| `batch` | Complete a token budget by the deadline. Use `total_token_budget` and `deadline_hrs` in the job intent. |
| Both kinds | Input and output token lengths describe the workload. Priority affects the cost of leaving work unserved. Optional `spec.engine_config` supplies serving settings. |

**Submission status.** Koi’s HTTP `POST /job` currently returns `501 Not Implemented`. The runner reads stored jobs when it builds the tick snapshot.

## Which jobs can move?

The snapshot translates stored lifecycle values into two planning states. The distinction matters when interpreting a trace.

| Stored status | Planner state | Usual choices |
| --- | --- | --- |
| `queued` | Waiting | Place or defer |
| `pending` or `running` | Active | Keep or swap |

In particular, the planner’s pending-job list contains **queued** jobs. A stored job marked `pending` already counts toward the active population, even if it has no serving samples yet.
