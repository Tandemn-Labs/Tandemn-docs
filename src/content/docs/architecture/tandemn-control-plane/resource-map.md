---
title: Resource Map Service
description: How TDCP orders cluster reports and serves current and historical fleet snapshots.
sidebar:
  order: 2
---

The resource map service combines independently collected cluster snapshots into a `GlobalResourceMap`. Each cluster reports its own capacity, topology and workload state. Koi freezes the result of a current read for the duration of a planning tick.

## TDCP gRPC contract

| Call | Behavior |
| --- | --- |
| `SubmitClusterRM` | Accept a complete replacement snapshot for one cluster. |
| `GetCurrGlobalRM` | Return the latest accepted snapshot of each cluster that has not timed out. |
| `GetPastGlobalRM` | Retrieve exactly the cluster IDs and snapshot counters in a requested vector clock. |

## Ordering and retries

A snapshot’s identity is the cluster ID and its logical counter. The reporting operator must keep that counter increasing across restarts and leadership changes. Collection timestamps do not determine ordering.

- A higher counter advances the cluster’s latest snapshot.
- Identical content at the latest counter succeeds as a retry without refreshing the acceptance time. Different content at that counter returns `ALREADY_EXISTS`.
- An older counter returns `FAILED_PRECONDITION`.

## Current and historical views

The service uses its own acceptance times to exclude stale clusters from current reads. A timeout preserves the cluster’s history and highest accepted counter. The cluster must submit a higher counter to reappear.

A global read returns a consistent set of snapshots and their counters, called the **vector clock**. The clusters may have collected their data at different times. A historical read uses the requested counters even if fleet membership has changed. If a requested snapshot is unavailable, the call returns `NOT_FOUND` rather than a partial fleet view.

The TDCP protocol defines these calls. Koi uses `GetCurrGlobalRM` today. The [cluster operator](/architecture/tandemn-system/cluster-operator/) does not yet publish snapshots. See the [Resource Map reference](/reference/resource-map/) for the message fields.
