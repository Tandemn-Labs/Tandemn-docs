---
title: Resource Map
description: The cluster and fleet schemas Koi uses to interpret capacity, workload state and placement.
sidebar:
  order: 1
---

The Resource Map tells Koi where workloads run and how much capacity each node can offer. [Federated Telemetry](/reference/telemetry/) tells Koi how those workloads perform. At the start of each planning tick, Koi freezes **one fleet snapshot** for all placement decisions.

## How Koi reads the Resource Map

The [Resource Map Service](/architecture/tandemn-control-plane/resource-map/) combines two levels of information.

- **[Cluster snapshot](#cluster-snapshot-schema)** — Each publisher reports the cluster’s capacity, allocations, workloads, network topology and installed software in a complete `ClusterResourceMap`.
- **[Fleet snapshot](#fleet-snapshot-schema)** — TDCP stores reports in PostgreSQL and returns the latest unexpired report for each cluster in a `GlobalResourceMap`. Its vector clock identifies the exact report versions included.

```text
east publisher  →  SubmitClusterRM  ──┐
                                      ├──→  TDCP ResourceMapService  ←  GetCurrGlobalRM  ←  Koi
west publisher  →  SubmitClusterRM  ──┘
```

## Where Koi queries the Resource Map

[Stage S0](https://github.com/Tandemn-Labs/tandemn-koi/blob/156a8187ec3aabe2a3a76c39382447c9de187929/src/orchestrator/fsm_states.py#L359-L374) captures the planning inputs before stage S1 collects telemetry. The [runner](https://github.com/Tandemn-Labs/tandemn-koi/blob/156a8187ec3aabe2a3a76c39382447c9de187929/src/orchestrator/runner.py#L517-L522) creates the gRPC client and sets a 10-second timeout for the current fleet read.

1. **Read the fleet.** [`snapshot_resource_map`](https://github.com/Tandemn-Labs/tandemn-koi/blob/156a8187ec3aabe2a3a76c39382447c9de187929/src/system/infra/resource_map.py#L212-L225) calls `GetCurrGlobalRM` with an empty request once per tick. It caches a copy of `response.global_resource_map` so later reads in that tick see the same fleet.
2. **Match observations to placements.** [`snapshot_resource_state`](https://github.com/Tandemn-Labs/tandemn-koi/blob/156a8187ec3aabe2a3a76c39382447c9de187929/src/system/infra/resource_map.py#L227-L325) joins observed jobs and ranks with stored [job intents](/reference/job-intent/), placements and model and hardware catalogs. The resulting `GlobalPlanningSnapshot` supplies the cluster and runtime for each rank.
3. **Evaluate capacity.** During [plan](/reference/plan/) evaluation, [`_physical`](https://github.com/Tandemn-Labs/tandemn-koi/blob/156a8187ec3aabe2a3a76c39382447c9de187929/src/system/infra/resource_map.py#L413-L422) subtracts bound allocations on each node. [`_remaining`](https://github.com/Tandemn-Labs/tandemn-koi/blob/156a8187ec3aabe2a3a76c39382447c9de187929/src/system/infra/resource_map.py#L463-L532) accounts for unbound pods and future chains before Koi considers new demand.

## Match the Resource Map to jobs and telemetry

| Record | Matching fields | What Koi expects |
| --- | --- | --- |
| Managed rank | `job_id`, `rank_id` | An existing Koi job and rank placement in the reporting cluster. Unknown IDs can fail the lookup. |
| Placement target | `cluster_id`, `pool_id`, `node_type_id` | Each pod requirement references a node type in a pool within that cluster. |
| Bound pod | `job_id`, `rank_id`, `chain_id`, `pod_index` | The allocation identifies one pod in a chain. Its index selects the rank’s ordered pod requirement. Unmanaged pods use the `external` IDs described below. |
| [Telemetry series](/reference/telemetry/#match-metrics-to-the-resource-map) | `cluster_id`, `job_id`, `rank_id` | Engine and GPU labels match the placement. The built-in adapters use `runtime.engine` values `vllm` and `sglang`. At least one chain must be `WORKLOAD_PHASE_RUNNING` for collection. |

Koi reads job and rank phases to reconcile status, with running taking precedence over pending (unbound or starting), then failed. If a previously pending or running job disappears and all its placement clusters are present, Koi can mark it finished. A partial inventory published as a complete snapshot can therefore end a job in Koi’s view.

## Resource Map inputs

The [TDCP service contract](https://github.com/Tandemn-Labs/tdcp/blob/master/resource-map/proto/tandemn/resourcemap/v1alpha1/resource_map_service.proto) defines three RPCs. **Koi only calls `GetCurrGlobalRM` during planning.** The other two RPCs handle cluster reporting and historical reads.

| RPC | Request | Response |
| --- | --- | --- |
| `SubmitClusterRM` | `SubmitClusterRMRequest.cluster_resource_map` with one complete cluster | Empty `SubmitClusterRMResponse` after acceptance. |
| `GetCurrGlobalRM` | Empty `GetCurrGlobalRMRequest` | `GetCurrGlobalRMResponse.global_resource_map` containing all current clusters. |
| `GetPastGlobalRM` | `GetPastGlobalRMRequest.vector_clock` | `GetPastGlobalRMResponse.global_resource_map` at exactly those versions. Fail the whole request with `NOT_FOUND` if any version is missing. |

TDCP orders complete reports by each cluster’s durable `logical_counter`. A report with the highest previously accepted counter returns `ALREADY_EXISTS`. A lower counter returns `FAILED_PRECONDITION`. Each report requires a nonempty cluster ID without NUL characters and a valid `collected_at` timestamp.

## Fleet snapshot schema

Koi expects a present [`GlobalResourceMap`](https://github.com/Tandemn-Labs/tdcp/blob/master/resource-map/proto/tandemn/resourcemap/v1alpha1/global_resource_map.proto) even when the fleet is empty. The service evaluates membership at one read time. Each cluster can have a different collection time.

| Field | Protobuf type | Meaning |
| --- | --- | --- |
| `cluster_resource_maps` | `repeated ClusterResourceMap` | Latest accepted report for each unexpired cluster, sorted by unique `cluster.cluster_id`. |
| `vector_clock` | `map<string, uint64>` | Exactly the included cluster IDs, each mapped to its report’s `logical_counter`. |

Timeouts use server acceptance time. When a cluster expires, its snapshot and clock entry disappear together. TDCP retains history and the highest accepted counter. Rejoining requires a higher counter. Historical reads ignore expiry. An empty fleet has an empty list and an empty clock.

## Cluster snapshot schema

Each [`ClusterResourceMap`](https://github.com/Tandemn-Labs/tdcp/blob/master/resource-map/proto/tandemn/resourcemap/v1alpha1/resource_map.proto) describes one cluster in full. Its capacity and workload records describe the same deployment from two perspectives.

| Infrastructure source | `ClusterResourceMap` fields | Mapping |
| --- | --- | --- |
| Cluster registration | `cluster` | Assign a stable global `cluster_id`. Include provider and region for placement context. |
| Observation time and publisher state | `collected_at`, `logical_counter`, `current_tick` | Record the collection timestamp, a durable per-cluster report version and the latest plan tick seen. These advance independently. |
| Node inventory and scheduler bindings | `capacity_pools` | Group existing machines by pool and node type. Count idle and busy nodes. Group bound pods by physical node before dropping node names. |
| Workload controller and pod state | `jobs` | Group managed work by job, rank and chain. Include desired pod shapes, actual chains, logical pods, status and runtime. |
| Network inventory | `fabrics`, `links` | When available, map fabric IDs and directed connectivity within the cluster. |
| Software inventory and API discovery | `installed_components`, `api_resources` | Report software versions and supported resource kinds and versions. |

## Field reference

The [TDCP `tandemn.resourcemap.v1alpha1` protobuf files](https://github.com/Tandemn-Labs/tdcp/tree/master/resource-map/proto/tandemn/resourcemap/v1alpha1) define the wire contract. Cluster and job IDs are global. Pool IDs are local to a cluster, node type IDs to a pool, rank IDs to a job, and chain IDs to a rank.

### Snapshot identity

| Field | Meaning |
| --- | --- |
| `cluster_resource_maps`, `vector_clock` | The fleet reports and a map from each included `cluster.cluster_id` to its `logical_counter`. |
| `cluster` | `cluster_id` plus descriptive `display_name`, `provider`, and `region`. |
| `collected_at` | Valid protobuf timestamp recording when the cluster was observed. Snapshot order follows the logical counter. |
| `logical_counter` | Version of this cluster report. A publisher must increase it across restarts and leadership changes. |
| `current_tick` | Latest plan tick seen by the cluster. Seeing the tick does not establish that the plan was reconciled. Check observed rank and pod state for that. |

### Capacity and occupancy

| Message | Fields and interpretation |
| --- | --- |
| `CapacityPool` | `id` and `node_types`. A cluster can use one `default` pool. Optional `min_nodes`, `max_nodes`, and `max_accelerators` are configured pool-wide bounds, not current capacity. |
| `NodeType` | `id`, `instance_type`, `accelerator_model`, `accelerators_per_node`, and `total_count` describe the group and its existing nodes, including occupied ones. `price_per_node_hour` is a string. `availability_model` is `UNSPECIFIED`, `ON_DEMAND`, `INTERRUPTIBLE`, `QUEUED`, `RESERVED`, or `FIXED_ASSET` (each with the `AVAILABILITY_MODEL_` prefix). The optional `fabric_id` identifies a fabric in this cluster. `intra_node_interconnect` describes connectivity within a node. |
| `NodeOccupancy`, `PodAllocation` | Each `in_use` entry lists allocations on one node. `total_count − len(in_use)` gives the number of idle nodes before pending demand and reservations. Each allocation identifies `job_id`, `rank_id`, `chain_id`, and `pod_index`, with an `accelerator_count` assigned to that pod. For external pods, all three IDs are `external` and `pod_index` can be `0`. |
| `AutoscalingReservation` | Under a node type’s `reserved_for_autoscaling`, `job_id` and `rank_id` identify the workload. `additional_chains` tells you how many copies of each matching `pod_requirements` entry to reserve on this target. The reservation repeats those requirements from the rank. |

### Observed workload

| Message | Fields and interpretation |
| --- | --- |
| `JobState` | `job_id`, `workload_kind`, `ranks`, and `status`. Kind is `WORKLOAD_KIND_ONLINE`, `WORKLOAD_KIND_BATCH`, or `WORKLOAD_KIND_UNSPECIFIED`; this is the cluster’s observation of the job. |
| `RankState` | `rank_id`, `runtime` (framework and engine names and versions), the ordered `pod_requirements` for one chain, `min_chains`, `max_chains`, observed `chains`, and `status`. |
| `PodRequirement` | `pool_id`, `node_type_id`, and `accelerator_count` for one pod. Use the list to determine the footprint of a chain. |
| `ChainState`, `PodState` | `chain_id` and one `pods` entry per rank requirement, including pods not yet created. `pod_index` is the zero-based index into `pod_requirements`. Chain and pod entries both expose `status`. |
| `WorkloadStatus` | `phase`, `reason`, and `message`. The protobuf phases are `WORKLOAD_PHASE_UNSPECIFIED`, `WORKLOAD_PHASE_UNBOUND` (not bound), `WORKLOAD_PHASE_STARTING` (bound but not ready), `WORKLOAD_PHASE_RUNNING` (ready or running), and `WORKLOAD_PHASE_FAILED` (error after binding). Use `in_use` to confirm capacity is allocated. |

### Topology and capabilities

| Message | Fields and interpretation |
| --- | --- |
| `Fabric` | `id` referenced by a node type, `transport`, `rdma_ready`, and optional `bandwidth_per_node_bps` and `round_trip_latency_ns`. |
| `FabricLink` | Directed link from `from_fabric_id` to `to_fabric_id`, with optional `bandwidth_bps` and `round_trip_latency_ns`. |
| `InstalledComponent`, `ApiResource` | Installed software `name` and `version`, and Kubernetes resource `group`, `kind`, and `served_versions`. |

<details>
<summary>Protobuf field types by message</summary>

| Message | Fields and types |
| --- | --- |
| `ClusterResourceMap` | `cluster` (ClusterIdentity), `collected_at` (google.protobuf.Timestamp), `logical_counter` (uint64), `current_tick` (uint64), `capacity_pools` (repeated CapacityPool), `jobs` (repeated JobState), `fabrics` (repeated Fabric), `links` (repeated FabricLink), `installed_components` (repeated InstalledComponent), `api_resources` (repeated ApiResource) |
| `ClusterIdentity` | `cluster_id` (string), `display_name` (string), `provider` (string), `region` (string) |
| `Fabric` | `id` (string), `transport` (string), `rdma_ready` (bool), `bandwidth_per_node_bps` (optional uint64), `round_trip_latency_ns` (optional uint64) |
| `FabricLink` | `from_fabric_id` (string), `to_fabric_id` (string), `bandwidth_bps` (optional uint64), `round_trip_latency_ns` (optional uint64) |
| `InstalledComponent` | `name` (string), `version` (string) |
| `ApiResource` | `group` (string), `kind` (string), `served_versions` (repeated string) |
| `CapacityPool` | `id` (string), `min_nodes` (optional uint32), `max_nodes` (optional uint32), `max_accelerators` (optional uint32), `node_types` (repeated NodeType) |
| `NodeType` | `id` (string), `instance_type` (string), `accelerator_model` (string), `accelerators_per_node` (uint32), `total_count` (uint32), `price_per_node_hour` (string), `availability_model` (AvailabilityModel), `fabric_id` (optional string), `intra_node_interconnect` (string), `in_use` (repeated NodeOccupancy), `reserved_for_autoscaling` (repeated AutoscalingReservation) |
| `NodeOccupancy` | `allocations` (repeated PodAllocation) |
| `PodAllocation` | `job_id` (string), `rank_id` (string), `chain_id` (string), `pod_index` (uint32), `accelerator_count` (uint32) |
| `AutoscalingReservation` | `job_id` (string), `rank_id` (string), `additional_chains` (uint32), `pod_requirements` (repeated PodRequirement) |
| `JobState` | `job_id` (string), `workload_kind` (WorkloadKind), `ranks` (repeated RankState), `status` (WorkloadStatus) |
| `RankState` | `rank_id` (string), `runtime` (RuntimeConfig), `pod_requirements` (repeated PodRequirement), `min_chains` (uint32), `max_chains` (uint32), `chains` (repeated ChainState), `status` (WorkloadStatus) |
| `RuntimeConfig` | `framework` (string), `framework_version` (string), `engine` (string), `engine_version` (string) |
| `PodRequirement` | `pool_id` (string), `node_type_id` (string), `accelerator_count` (uint32) |
| `ChainState` | `chain_id` (string), `pods` (repeated PodState), `status` (WorkloadStatus) |
| `PodState` | `pod_index` (uint32), `status` (WorkloadStatus) |
| `WorkloadStatus` | `phase` (WorkloadPhase), `reason` (string), `message` (string) |

</details>

## How Koi checks whether a pod fits

Koi identifies a placement target by cluster, pool, and node type. Each `in_use` entry represents one anonymous node. Koi subtracts allocations from each node separately because a pod’s full accelerator requirement must fit on a single node. A chain with multiple pods can span nodes.

A managed allocation identifies the job, rank, and chain in `jobs`. Its `pod_index` selects the corresponding entry in the rank’s ordered `pod_requirements`. That list describes the footprint of one complete chain.

| Demand | Where to find it | How it affects placement |
| --- | --- | --- |
| Bound pod | An allocation in `node_types[].in_use[].allocations` | Subtract its accelerator count on that node, even if the pod is starting or draining. The matching `jobs` entry describes the same allocation. |
| Unbound pod in an existing chain | The chain’s `pods` entry and the rank’s matching `pod_requirements` | Fit its requirement into the remaining capacity on one node. The logical pod can be reported before a Kubernetes pod exists. |
| Future autoscaling chain | `node_types[].reserved_for_autoscaling` | Leave room for `additional_chains` copies of the reservation’s pod requirements. These are demands on the remaining capacity and do not designate specific machines. They exclude chains already listed on the rank, including unbound ones. |

For each target and nonfailed rank, Koi reserves the larger of the explicit future chain count and `max_chains` minus the number of distinct committed chains. Committed chains include listed chains and any still-bound chain IDs, including draining chains omitted from the list. Koi uses the rank’s matching pod requirements for this calculation. Keep the reservation’s copy in sync.

### Example of fragmented capacity

Suppose a node type has two 8-GPU nodes. Each has one allocation using 5 GPUs. That leaves 6 GPUs free across the two nodes, but only 3 on either node. A single pod requiring 4 GPUs cannot fit. A chain of two 3-GPU pods can fit, one per node, provided no pending pods or reservations need that space.
