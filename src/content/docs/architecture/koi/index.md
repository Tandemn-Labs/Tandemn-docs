---
title: Overview
sidebar:
  label: Planner Overview
  order: 0
---

Koi is Tandemn’s fleet-wide planner for inference workloads. It evaluates online and batch jobs across available clusters, cloud providers, regions, and accelerator types, then proposes placements and serving configurations that balance performance, cost, and workload requirements.

### Full planning loop

About every five minutes, Koi takes a snapshot of the fleet. It compares running jobs with earlier predictions, then uses what it learns to plan against that same snapshot.

<a href="/diagrams/tandemn-full-loop.svg" class="dark:sl-hidden"><img src="/diagrams/tandemn-full-loop.svg" alt="Koi observes the fleet in S0–S1, learns in S2–S3, plans and validates in S4–S5, then records the outcome and waits in S6–S7. Validation allows one repair before the next tick." /></a>
<a href="/diagrams/tandemn-full-loop-dark.svg" class="light:sl-hidden"><img src="/diagrams/tandemn-full-loop-dark.svg" alt="Koi observes the fleet in S0–S1, learns in S2–S3, plans and validates in S4–S5, then records the outcome and waits in S6–S7. Validation allows one repair before the next tick." /></a>

**A repair stays within the same tick.** If a plan fails validation, S5 sends the violations back to S4 once. If the revised plan still fails or no candidate is available, Koi keeps active jobs in place and defers queued jobs in the fallback plan.

**The next tick starts with fresh observations.** Koi carries forward evidence and learned parameters, then checks the fleet again. See [Koi Loop](/architecture/koi/loop/) for each state’s inputs, outputs and failure paths.

### Simplified view

Koi combines [job requirements](/reference/job/), the [Resource Map](/reference/resource-map/) and observed performance into one fleet-wide [plan](/reference/plan/).

<img src="/diagrams/planner-as-a-blackbox-light.svg" alt="Jobs, the live resource map and metrics feed Koi. It produces a GlobalPlan and refreshes its inputs on the next tick." class="dark:sl-hidden" />
<img src="/diagrams/planner-as-a-blackbox-dark.svg" alt="Jobs, the live resource map and metrics feed Koi. It produces a GlobalPlan and refreshes its inputs on the next tick." class="light:sl-hidden" />

The `GlobalPlan` describes where jobs should run and how each serving engine should be configured, including how to split work across GPUs. On the next tick, Koi checks what is actually running before planning again.

[Tandemn System](/architecture/tandemn-system/overview/) is responsible for applying plans through each cluster’s Kubernetes operator. The current Koi runner stops before submitting the plan.
