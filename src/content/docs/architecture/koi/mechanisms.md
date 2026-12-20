---
title: Mechanisms and Evidence
description: How Koi selects relationships to test and learns from a rank’s measurements.
sidebar:
  order: 2
---

A **mechanism** describes how workload or deployment inputs can affect internal signals and outcomes. The candidate graph lists possible relationships. A mechanism groups related edges and specifies when they apply.

## One mechanism, five edges

The `queueing_under_burst` mechanism connects three workload and serving inputs (X) to queue depth (V), then connects queue depth to two outcomes (Y). Each arrow represents a hypothesis Koi can evaluate.

<img src="/diagrams/koi-mechanism.svg" alt="Arrival rate, peak-to-mean ratio and the sequence limit feed queue depth, which affects first-token latency and SLO margin." class="dark:sl-hidden" />
<img src="/diagrams/koi-mechanism-dark.svg" alt="Arrival rate, peak-to-mean ratio and the sequence limit feed queue depth, which affects first-token latency and SLO margin." class="light:sl-hidden" />

The mechanism’s scope calls for an online job with a peak-to-mean ratio **greater than 2**. The other inputs are the request arrival rate and the engine’s maximum sequence count.

## Which mechanisms does S2 test?

The mechanism registry checks active mechanisms against the deployed configuration and workload. S2 also includes the mechanism selected for the rank if it still exists in the registry. This lets Koi check an earlier decision even if its mechanism is no longer active.

S2 then requires all X inputs referenced by the scope, conditions and edges. Missing X skips the mechanism. Missing telemetry has a different effect. Koi can evaluate the available signals while leaving the overall verdict incomplete.

## Two questions about the same evidence

| Question | Test | Result |
| --- | --- | --- |
| Did this rank behave as predicted? | [CUSUM](/architecture/koi/cusum/) checks the current window’s prediction errors for V and Y separately. | A quadrant per mechanism when enough inputs are available. |
| Do prediction errors differ across environments? | Invariant causal prediction (ICP) compares earlier residuals for the variable at the end of each observable edge. | Accept, reject or undecided per edge. |

A backlog makes online first-token latency ineligible for comparison in S2. Koi can still test queue depth. If it diverges, S3 can reduce confidence in the mechanism even though the missing latency prevents a complete quadrant.

### Reading an ICP result

Koi groups earlier samples by market, provider, region, zone and accelerator model. The default test needs at least three environments with 15 residual samples each. It compares group means using a one-way ANOVA. A p-value below 0.05 yields reject, above 0.95 yields accept, and everything in between stays undecided. Insufficient data also yields undecided. An acceptance alone cannot establish causation.

## What carries forward?

S2 writes one evidence row per rank with samples. The row ties the tick, job and rank to observations, predictions, residuals, mechanism verdicts and edge results. Several mechanisms can share the same row and reuse one ICP result for the same edge.

S3 updates confidence separately for each mechanism and its edges. A shared edge can therefore receive several updates from one test. See [how confidence changes](/architecture/koi/slowloop/#how-confidence-changes) for the increments and [plan selection](/architecture/koi/planning/) for how uncertainty affects exploration.
