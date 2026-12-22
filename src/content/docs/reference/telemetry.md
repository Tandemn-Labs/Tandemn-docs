---
title: Federated Telemetry
description: The time series Koi reads and the rank observations FederatedTelemetry returns for each planning window.
sidebar:
  order: 3
---

The [Resource Map](/reference/resource-map/) tells Koi where a workload runs. Telemetry tells Koi how it performed. For each observation window, [`FederatedTelemetry`](https://github.com/Tandemn-Labs/tandemn-koi/blob/main/src/system/infra/federated_telemetry.py) combines serving engine and GPU measurements into **one observation record per serving rank**.

## How Koi collects telemetry

At each planning tick, Koi combines serving engine and GPU measurements into two dictionaries of time series for validation.

- **[V](#v-fields-for-runtime-conditions)** describes conditions while serving requests, including queue depth, cache pressure and GPU activity.
- **[Y](#y-fields-for-performance-outcomes)** measures the result, including latency, throughput and the margin against the job’s latency target.

For one cluster, Koi can read Prometheus directly. For multiple clusters, the reference topology uses [Thanos Query](https://thanos.io/tip/components/query.md/) as the single endpoint. You operate the scrape and federation layers. Koi has no separate Thanos client or cluster endpoint list.

```text
east · vLLM   + DCGM → Prometheus → Thanos Sidecar ─┐
                                                  ├→ Thanos Query ← Koi
west · SGLang + DCGM → Prometheus → Thanos Sidecar ─┘
```

## Where Koi queries metrics

[Stage S1](https://github.com/Tandemn-Labs/tandemn-koi/blob/156a8187ec3aabe2a3a76c39382447c9de187929/src/orchestrator/fsm_states.py#L412-L423) starts collection for the planning tick. [`PrometheusReader.query_range`](https://github.com/Tandemn-Labs/tandemn-koi/blob/156a8187ec3aabe2a3a76c39382447c9de187929/src/system/infra/metrics/backends/prometheus.py#L133-L155) sends the HTTP request. The steps between them determine which ranks and metrics Koi queries.

1. **Select ranks.** S1 passes the frozen snapshot and saved observation window to [`FederatedTelemetry.collect_telemetry`](https://github.com/Tandemn-Labs/tandemn-koi/blob/156a8187ec3aabe2a3a76c39382447c9de187929/src/system/infra/federated_telemetry.py#L41-L76). It groups ranks with running chains by cluster and source.
2. **Select measurements.** The [vLLM](https://github.com/Tandemn-Labs/tandemn-koi/blob/156a8187ec3aabe2a3a76c39382447c9de187929/src/system/infra/metrics/adapters/vllm.py#L20-L69), [SGLang](https://github.com/Tandemn-Labs/tandemn-koi/blob/156a8187ec3aabe2a3a76c39382447c9de187929/src/system/infra/metrics/adapters/sglang.py#L20-L70) and [DCGM](https://github.com/Tandemn-Labs/tandemn-koi/blob/156a8187ec3aabe2a3a76c39382447c9de187929/src/system/infra/metrics/adapters/dcgm.py#L20-L55) adapters load their PromQL profiles and map query results to the V and Y fields below.
3. **Build and send queries.** [`collect_measurements`](https://github.com/Tandemn-Labs/tandemn-koi/blob/156a8187ec3aabe2a3a76c39382447c9de187929/src/system/infra/metrics/backends/prometheus.py#L211-L255) inserts cluster, job and rank filters into each expression. It batches ranks within the group and calls the reader once per measurement. The reader sends `query`, `start`, `end` and `step` to `POST /api/v1/query_range` on the Prometheus or Thanos Query endpoint shared by all adapters in [`build_runner`](https://github.com/Tandemn-Labs/tandemn-koi/blob/156a8187ec3aabe2a3a76c39382447c9de187929/src/orchestrator/runner.py#L238-L246).

## Match metrics to the Resource Map

Koi groups ranks by cluster and source. It selects the serving adapter from `runtime.engine` and uses DCGM for GPU measurements. The Prometheus queries filter source series using three labels.

| Label | Resource Map field | Example |
| --- | --- | --- |
| `cluster_id` | `cluster.cluster_id` | `east` |
| `job_id` | `jobs[].job_id` | `chat` |
| `rank_id` | `jobs[].ranks[].rank_id` | `r0` |

Both engine and GPU series carry these labels. Koi uses `vllm` and `sglang` as engine names. A node label alone cannot identify which rank owns a device on a shared node.

## Telemetry inputs

| Stage | Expected data |
| --- | --- |
| Source metrics | Engine and device series with cluster, job and rank identity. Histograms retain bucket boundaries (`le`). SGLang uses `instance` for replica identity and `mode` for cache tiers. Device series remain distinct until aggregation. |
| Query result | At most one time series per requested rank per measurement, labeled only with `job_id` and `rank_id`. The query filters by cluster before aggregation. Each series has equally long arrays of Unix timestamps in seconds and numeric values. |
| Rank observation | A `RankObservations` record keyed by `(job_id, rank_id)` with V and Y values in the units below. The collector combines engine and GPU fields and derives `slo_margin` from the job target. |

The frozen planning snapshot supplies placement, engine and chain state. The [job intent](/reference/job-intent/) supplies performance targets. Koi includes ranks with at least one running chain, even when their observations are empty. Each window has timezone-aware bounds with `start < end`. Koi keeps samples in `(start, end]` so consecutive windows count each boundary once.

## Observation field reference

All individual V and Y keys are optional. To reproduce the built-in coverage, supply the nine vLLM engine V fields (eight for SGLang), six device V fields and three measured Y fields. The fourth Y field is derived. Missing or partial fields limit which mechanisms Koi can validate.

The [metric interfaces](https://github.com/Tandemn-Labs/tandemn-koi/blob/main/src/system/infra/metrics/base.py) define the record structure. [ObservedV and ObservedY](https://github.com/Tandemn-Labs/tandemn-koi/blob/main/src/core/telemetry_models.py) define the available metric names.

| Field | Type | Meaning |
| --- | --- | --- |
| `v` | `ObservedV` | Runtime conditions such as queue depth, KV cache utilization and GPU memory usage. |
| `y` | `ObservedY` | Outcomes such as latency in milliseconds, throughput in tokens per second and relative SLO margin. |
| `timestamps` | `dict[str, np.ndarray]` | One timestamp array per reported metric, aligned with that metric’s values. |
| `partial_fields` | `set[str]` | Metric names affected by incomplete query results. [Observation validation](/architecture/koi/cusum/) excludes these fields from comparisons. |
| `warnings`, `infos` | `tuple[str, ...]` | Diagnostics from collection and individual queries. |

Omit unavailable metrics. If two adapters report the same field for one rank or an adapter returns an unrequested rank, the collector raises `MetricQueryError`. A missing adapter produces a warning. Replica coverage checks and observed cost per token on shared nodes remain unimplemented.

Use one-dimensional NumPy `float64` arrays of finite numbers with strictly increasing Unix timestamps in seconds. Fields can have different sample times. Preserve measured zeros and omit missing points. The Prometheus reader drops non-finite samples and reports them separately. Query warnings mark the affected field partial.

## V fields for runtime conditions

Each row describes **one sample for one rank**. The default query step is 10 seconds. A rate or percentile looks back from each sample time, so a five-minute calculation can use data from before the planning window. Express fractions on a 0–1 scale. For ratios of rates, sum each side across the rank before dividing and omit samples with a zero denominator.

### Serving engine

The tables omit the `vllm:` and `sglang:` prefixes. See the [vLLM queries](https://github.com/Tandemn-Labs/tandemn-koi/blob/main/src/system/infra/metrics/profiles/vllm_promql.json) and [SGLang queries](https://github.com/Tandemn-Labs/tandemn-koi/blob/main/src/system/infra/metrics/profiles/sglang_promql.json) for exact PromQL. For SGLang gauges, take the maximum per `instance` before combining replicas. This also collapses priority breakdowns for request counts.

| V field | Rank measurement | vLLM input | SGLang input |
| --- | --- | --- | --- |
| `live_batch_size` | Sum of running requests | `num_requests_running` | `num_running_reqs` |
| `depth_req_q` | Sum of waiting requests | `num_requests_waiting` | `num_queue_reqs` |
| `kv_cache_util` | Mean KV pool usage, fraction | `kv_cache_usage_perc` | `full_token_usage` (full attention) |
| `kvcache_hit_rate` | Cache hit fraction over 5 min | Rate of `prefix_cache_hits_total` divided by rate of `prefix_cache_queries_total` | Use `prefill_effective_tokens_total` rates. Divide device, host and storage hits combined by hits plus input tokens. |
| `input_length_observed` | Mean input tokens/request over 5 min | `request_prompt_tokens` | `prompt_tokens_histogram` |
| `output_length_observed` | Mean output tokens/request over 5 min | `request_generation_tokens` | `generation_tokens_histogram` |
| `prefill_iteration_counts_per_second` | Sum of 1 min rates, observations/s | `request_prefill_time_seconds_count` | `time_to_first_token_seconds_count` |
| `decode_itr_counts_per_second` | Sum of 1 min rates, observations/s | `request_decode_time_seconds_count` | `request_time_per_output_token_seconds_count` |
| `pd_inbalance` | Prefill time divided by decode time, ratio of 5 min rates | `request_prefill_time_seconds_sum` and `request_decode_time_seconds_sum` | Omit for SGLang v0.5.21 |

For both length fields, divide the histogram’s `_sum` rate by its `_count` rate. SGLang needs token histograms enabled. The two iteration fields use request observations as proxies for scheduler iterations. SGLang’s decode count excludes aborted requests and outputs shorter than two tokens.

### GPU devices

The [DCGM queries](https://github.com/Tandemn-Labs/tandemn-koi/blob/main/src/system/infra/metrics/profiles/dcgm_promql.json) calculate each value per device, then take the **mean across reporting devices** in the rank. The table omits the `DCGM_FI_` prefix.

| V field | Per-device calculation | Unit |
| --- | --- | --- |
| `gpu_mem_used_fraction` | `DEV_FB_USED / (DEV_FB_USED + DEV_FB_FREE + DEV_FB_RESERVED)` | Fraction |
| `vram_headroom_gb` | `DEV_FB_FREE` in MiB divided by 1024 | GiB |
| `sm_utilization` | `PROF_SM_ACTIVE` | Fraction |
| `mem_bandwidth_utilization` | `PROF_DRAM_ACTIVE` | Fraction |
| `pcie_tput_observed` | `PROF_PCIE_TX_BYTES + PROF_PCIE_RX_BYTES` | Bytes/s |
| `nvlink_tput_observed` | `PROF_NVLINK_TX_BYTES + PROF_NVLINK_RX_BYTES` | Bytes/s |

DCGM already reports transfer rates. Adding transmit and receive values gives bidirectional throughput without applying another `rate()`.

## Y fields for performance outcomes

Both engines expose latency histograms in seconds. For each histogram, sum five-minute bucket rates across the rank by bucket boundary (`le`), calculate the 99th percentile, then multiply by 1,000. Averaging replica percentiles gives a different result.

| Y field | Input and calculation | Unit |
| --- | --- | --- |
| `p99_ttft_ms` | Time to first token from `time_to_first_token_seconds_bucket` | ms |
| `p99_tpot_ms` | Time per output token from `request_time_per_output_token_seconds_bucket` | ms/token |
| `throughput_token_per_sec` | vLLM sums 1 min rates of `generation_tokens_total`. SGLang sums instantaneous `gen_throughput` gauges after taking the maximum per instance. | Output tokens/s |
| `slo_margin` | Koi derives `(target - p99_ttft_ms) / target` when the job’s `target_p99_ttft_ms` is positive and finite. It inherits TTFT timestamps and partial status. | Signed fraction, negative when over target |

### Fields without a built-in source

The V schema also allows `activation_mem_pressure`, `expert_inbalance`, `comm_overhead_pct`, `pipeline_bubble_fraction`, `per_tok_comm_bytes`, `kv_pressure_score` and `dispatch_overhead_ms`. The Y schema allows `cost_per_token`. The default collector leaves these fields absent. Use the exact schema spellings, including `pd_inbalance` and `expert_inbalance`.
