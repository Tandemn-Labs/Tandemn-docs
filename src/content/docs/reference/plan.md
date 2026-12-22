---
title: Plan
description: The ClusterPlan resource and desired rank configuration for one cluster.
sidebar:
  order: 2
---

A [`ClusterPlan`](https://github.com/Tandemn-Labs/cluster-operator/blob/3646da3d12d15805eebcd5335e13631c3b6e4d84/config/crd/bases/planner.tandemn.com_clusterplans.yaml) describes the **complete set of ranks a cluster should run**. The operator matches ranks by `job-id` and `rank-id`. Omitting a previously listed rank requests its removal.

## Example plan

```json
{
  "apiVersion": "planner.tandemn.com/v1alpha1",
  "kind": "ClusterPlan",
  "metadata": { "name": "east" },
  "spec": {
    "plan-id": 42,
    "cluster-id": "east",
    "ranks": [
      {
        "type": "online",
        "job-id": "chat",
        "rank-id": "r0",
        "pool-id": "default",
        "node-type-id": "h100-8",
        "model": "Qwen/Qwen3-32B",
        "min-chains": 1,
        "max-chains": 2,
        "parallelism": { "tp": 4, "pp": 1, "same-node": true },
        "executors": {
          "engine": "vllm",
          "engine-version": "0.33.0",
          "framework": "nvidia-dynamo",
          "engine-args": { "max-model-len": "32000" }
        }
      }
    ]
  }
}
```

## Plan schema

| Field | Type | Meaning |
| --- | --- | --- |
| `metadata.name` | String | Stable name of the cluster-scoped resource across revisions |
| `spec.plan-id` | Nonnegative integer | Plan revision |
| `spec.cluster-id` | String | Destination cluster in the [Resource Map](/reference/resource-map/) |
| `spec.ranks` | Array | All desired ranks, including unchanged ones. An empty array requests removal of all ranks managed by this plan. |

## Rank schema

Each entry in `spec.ranks` has the following [fields](https://github.com/Tandemn-Labs/cluster-operator/blob/3646da3d12d15805eebcd5335e13631c3b6e4d84/api/v1alpha1/clusterplan_types.go#L47-L125). All are required unless marked optional.

| Field | Type | Meaning |
| --- | --- | --- |
| `type` | String | `online` or `batch` |
| `job-id`, `rank-id` | String | Together identify the rank |
| `pool-id`, `node-type-id` | String | Capacity pool and node type within the cluster |
| `model` | String | Model identifier |
| `min-chains`, `max-chains` | Nonnegative integers | Replica bounds. Batch workloads use equal bounds. |
| `parallelism.tp`, `parallelism.pp` | Positive integers | Tensor and pipeline parallelism per chain |
| `parallelism.same-node` | Boolean | Whether the entire chain must fit on one node. False requires `pp` greater than 1. |
| `executors.engine`, `executors.engine-version` | String | Inference engine and version |
| `executors.framework` | Optional string | Serving framework |
| `executors.engine-args` | Optional string map | Long flag names without leading dashes. An empty value represents a bare flag. |
