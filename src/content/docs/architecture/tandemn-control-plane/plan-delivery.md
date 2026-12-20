---
title: Plan Delivery
description: How a fleet-wide decision becomes desired state in each Kubernetes cluster.
sidebar:
  order: 3
---

The reference architecture uses GitOps to deliver a fleet-wide decision as separate Kubernetes resources. Each worker cluster receives only its assigned ranks.

## From GlobalPlan to ClusterPlan

| Boundary | Responsibility |
| --- | --- |
| Koi → control plane | Validate the fleet [plan](/reference/plan/) against the frozen snapshot, including capacity and swap limits. |
| Control plane → GitOps | Group desired ranks by destination cluster and publish each cluster’s `ClusterPlan`. |
| GitOps → Kubernetes API | Reconcile the cluster-scoped plan object in the target cluster. |
| Kubernetes API → local operator | Let the [operator](/architecture/tandemn-system/cluster-operator/) reconcile changes to that object against the resources it owns. |

## Updating a deployment

A plan revision updates the same `ClusterPlan` object. Its rank list describes the complete desired set for that cluster. Removing a rank requests cleanup of its managed resources. An empty list requests removal of all ranks owned by that plan.

Local reconciliation proceeds independently in each cluster. Check the plan’s `Applied` and `Ready` conditions to distinguish accepted resources from workloads that are ready to serve.

## Current delivery boundary

Koi’s [S6 delivery step](/architecture/koi/loop/#s6--handle-plan-delivery) does not yet publish the validated plan to GitOps. The operator can reconcile a `ClusterPlan` already present in Kubernetes. A planning trace alone cannot establish that the cluster received or applied a revision.
