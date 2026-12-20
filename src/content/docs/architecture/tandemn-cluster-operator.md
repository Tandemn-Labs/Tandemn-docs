---
title: Tandemn Cluster Operator
description: How a Tandemn Kubernetes operator turns local rank specifications into serving resources.
sidebar:
  order: 4
---

Each worker cluster runs its own Tandemn operator. It watches the local `ClusterPlan` and reconciles each rank independently using the pair `(job-id, rank-id)`. A rank describes where a workload runs, how it uses GPUs and how many serving chains it may run.

## How reconciliation works

1. **Resolve the execution profile.** For a new rank, the operator looks for a unique `InferenceProfile` matching framework, engine and engine version in the workload namespace. If none matches, it checks the default profile. Ambiguous matches or an incompatible default block the rank.
2. **Record the configuration.** The operator saves the resolved profile in plan status before creating resources. Existing ranks retain that configuration when profiles change.
3. **Apply the serving resource.** The initial adapter manages one NVIDIA `DynamoGraphDeployment` per rank for online vLLM serving with prefill and decoding together. Dynamo manages the pods, services and worker scaling.
4. **Clean up removed ranks.** The operator deletes resources it owns for ranks removed from the desired set and tracks outstanding cleanup in status.

## What can change in place?

Tandemn sets the minimum and maximum chain counts. Dynamo chooses the current replica count within those bounds. Updating the bounds preserves the rank identity. Changing the execution configuration requires a new rank ID.

## Reading plan status

| Condition | What it tells you |
| --- | --- |
| `Applied` | The operator has applied the desired resources. Cleanup of removed ranks can still be in progress. |
| `Ready` | All desired ranks report readiness for the current generation and cleanup is complete. |

Inspect the individual rank conditions when the plan is not ready. A resource can exist before its workers are ready to serve.

The reference architecture also assigns cluster-wide capacity and status reporting to this operator. That [resource map reporting path](/architecture/tandemn-system/resource-map/) is separate from Kubernetes plan status and is not yet implemented in the operator.
