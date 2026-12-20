---
title: Overall Architecture
description: How Tandemn coordinates fleet planning and deployment across Kubernetes clusters.
sidebar:
  label: Overall Architecture
  order: 0
---

Tandemn coordinates inference deployments across an existing fleet of Kubernetes clusters. **Koi decides where workloads should run. Tandemn System turns those decisions into deployment resources in each cluster.** Your serving framework manages the workloads, and Kubernetes schedules their pods on GPU nodes.

## Where Tandemn runs

Install the [control plane](/architecture/tandemn-system/control-plane/) in a designated Kubernetes cluster and a [Tandemn operator](/architecture/tandemn-system/cluster-operator/) in every cluster that runs inference. The control plane sees the fleet as a whole. Each operator watches its own cluster’s Kubernetes API and manages only the workloads assigned there.

Your existing gateway continues to route inference requests to the serving endpoints. Neither Koi nor the Tandemn operator sits in the request path.

## Reference architecture

<a href="/diagrams/tandemn-reference-architecture-light.svg" class="dark:sl-hidden"><img src="/diagrams/tandemn-reference-architecture-light.svg" alt="Jobs, federated metrics and the global resource map feed Koi. GitOps delivers separate cluster plans to the operators in clusters A and B. Each operator reconciles local serving resources and reports state back." /></a>
<a href="/diagrams/tandemn-reference-architecture-dark.svg" class="light:sl-hidden"><img src="/diagrams/tandemn-reference-architecture-dark.svg" alt="Jobs, federated metrics and the global resource map feed Koi. GitOps delivers separate cluster plans to the operators in clusters A and B. Each operator reconciles local serving resources and reports state back." /></a>

Follow the **green arrows** from Koi through GitOps to the worker clusters. The **blue arrows** return cluster state, and the **red arrows** return serving metrics through the existing monitoring system.

:::note[Current implementation]
The dashed arrows mark two planned integrations. Koi validates plans but does not yet publish them to GitOps. The operator can reconcile a `ClusterPlan` already present in Kubernetes, but it does not yet submit cluster snapshots to the resource map service. The sequence below describes the complete reference architecture.
:::

## From a fleet plan to running workloads

### 1. Koi produces a fleet-wide plan

At the start of a [planning tick](/architecture/koi/loop/), Koi combines [job requirements](/reference/job/) with the latest global resource map and serving metrics. It checks proposed placements against available capacity, workload objectives and the cost of changing running deployments.

The resulting `GlobalPlan` describes which jobs to start, keep, move or defer. For jobs that will run, it specifies the desired **ranks**. A rank describes a portion of a job’s deployment, including its target cluster, node type, GPU parallelism and scaling limits.

### 2. The control plane distributes the plan by cluster

The control plane groups the desired ranks by destination. Through [GitOps](/architecture/tandemn-system/plan-delivery/), it updates a cluster-scoped `ClusterPlan` object in each target cluster’s Kubernetes API.

Each revision lists the **complete set of ranks that should run in that cluster**. This lets the local operator determine what to create, what to retain and what to remove. A job can span clusters, but each operator sees only its share of the job.

### 3. Each operator reconciles its local ranks

The operator watches for changes to its `ClusterPlan`. It matches desired ranks to managed resources by job ID and rank ID. For a new rank, it combines the placement settings from Koi with a local `InferenceProfile` that supplies runtime details such as container images and pod settings.

The current adapter creates one NVIDIA `DynamoGraphDeployment` per rank for online vLLM serving. The operator records the resolved profile and resource references in plan status so it can recover after a restart or recreate a missing resource.

### 4. The serving framework starts and scales the workload

The Dynamo operator creates the frontend, planner and worker resources. Kubernetes schedules the worker pods on nodes that match the requested instance type and have enough GPUs. The vLLM workers load the model and serve requests through the existing serving stack.

Tandemn sets the minimum and maximum number of **chains**, the groups of workers needed to run a model replica. Dynamo adjusts the active count within those limits. This lets the cluster respond to local demand between fleet planning ticks.

### 5. Each cluster reports deployment progress

Clusters reconcile independently. A validated fleet plan alone cannot tell you which deployments are serving. Inspect the conditions on each cluster’s `ClusterPlan` for the current revision.

| Condition | What it confirms |
| --- | --- |
| `Applied` | The operator has applied the desired serving resources. Workers may still be starting. |
| `Ready` | All desired ranks report readiness and cleanup of removed ranks is complete. |

If a cluster has not reached readiness, its per-rank conditions identify which part of the rollout needs attention. See [Per-Cluster Operator](/architecture/tandemn-system/cluster-operator/#reading-plan-status) for the reconciliation details.

## How the next plan uses observed state

Two independent signals return to the control plane.

- **Capacity and workload status.** Each operator submits a `ClusterResourceMap`. The [resource map service](/architecture/tandemn-system/resource-map/) combines the latest active snapshots into the `GlobalResourceMap` that Koi reads on the next tick.
- **Serving performance.** The fleet’s monitoring system collects engine and GPU metrics. Koi queries those measurements and [compares observed behavior with its predictions](/architecture/koi/cusum/).

Koi uses both signals to decide whether to retain a placement or revise it. A new plan updates the same cluster objects. Scaling bounds can change in place. A change to the execution configuration requires a new rank ID, and the operator removes resources for ranks dropped from the plan.
