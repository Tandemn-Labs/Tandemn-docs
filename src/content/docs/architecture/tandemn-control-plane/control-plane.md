---
title: Control Plane
description: How Koi, the resource map service and PostgreSQL work together in the central cluster.
sidebar:
  order: 1
---

The Tandemn control plane runs in a designated Kubernetes cluster. It gives [Koi](/architecture/koi/) a fleet-wide view of demand and capacity while each worker cluster retains control of its local serving resources.

## What Koi reads

| Input | Source | Planning decision |
| --- | --- | --- |
| [Job intent](/reference/job/) | Stored workload requirements and lifecycle state | Which jobs need placement and what service targets apply? |
| [Global resource map](/architecture/tandemn-system/resource-map/) | The resource map service | Which placements fit, and what is already running? |
| Serving telemetry | The existing federated metrics store | How did deployed configurations perform relative to their predictions? |

At the start of a [planning tick](/architecture/koi/loop/), Koi reads the current global map and combines it with stored jobs. It keeps this snapshot fixed while it evaluates and validates alternatives. A repair pass uses the same snapshot.

Koi reads telemetry separately for the tick’s observation window. The current runner queries Prometheus and uses adapters for vLLM, SGLang and NVIDIA DCGM. [Observation validation](/architecture/koi/cusum/) determines which measurements can be compared with predictions.

## Shared infrastructure

The reference installation uses one PostgreSQL instance with separate databases and schemas for control-plane services. Koi reads jobs and records planning evidence. The resource map service owns its snapshot history and exposes it through gRPC.

## What leaves the control plane

Koi produces a [plan](/reference/plan/) covering the fleet. [Plan delivery](/architecture/tandemn-system/plan-delivery/) is responsible for making the relevant part available in each worker cluster. Application requests continue through the existing inference gateway.
