---
title: Job Intent
description: Submit an online workload to Koi with POST /job.
sidebar:
  order: 0
---

Describe the model you want to run, the requests you expect, and the targets you need to meet. Koi uses that intent and the [Resource Map](/reference/resource-map/) to evaluate placements. The resulting [plan](/reference/plan/) records what Koi proposes to do with the job.

## Prerequisites

- Set `KOI_URL` to the base URL of your Koi API without a trailing slash.
- Have a model ID registered in Koi. Replace `example-model` with that ID in each request you submit.
- Install `curl` to run the commands below.

## How a job request is structured

Send a JSON document to `POST /job`. The outer fields identify the workload and model. Inside `spec.job_intent`, describe the size of a typical request and the goal for the workload.

| Field | What to specify |
| --- | --- |
| `kind` | `online` for a service with latency targets. Batch jobs (`batch`) are **coming soon**. |
| `spec.model_id` | Registered model ID |
| `spec.job_intent` | Average input and output lengths, plus the targets for your job kind |
| `spec.kubernetes_labels` | Optional Kubernetes labels as string key-value pairs |

Start with the online example below. See the [field reference](#field-reference) for defaults and validation rules.

## Submit an online job

Suppose you want to serve **10 concurrent streams**. A typical request contains 200 input tokens and generates 100 output tokens. Your P99 latency targets are 500 ms to the first token and 50 ms per subsequent output token.

Save this request as `job.json`.

```json
{
  "kind": "online",
  "spec": {
    "model_id": "example-model",
    "job_intent": {
      "isl_token_avg": 200,
      "osl_token_avg": 100,
      "max_concurrent_streaming": 10,
      "target_p99_ttft_ms": 500,
      "target_p99_tpot_ms": 50
    }
  }
}
```

| Workload characteristic | Fields in `spec.job_intent` | How Koi uses them |
| --- | --- | --- |
| Request size | `isl_token_avg`, `osl_token_avg` | Model the average input and output sequence lengths in tokens per request. |
| Traffic | `max_concurrent_streaming` | Keep the specified number of streams active during replay. |
| Latency | `target_p99_ttft_ms`, `target_p99_tpot_ms` | Evaluate time to first token and time per output token against the 99th-percentile targets in milliseconds. |

Submit the file to Koi.

```sh
curl -i -H 'Content-Type: application/json' --data-binary @job.json "$KOI_URL/job"
```

A successful submission returns **202 Accepted** with a generated job ID. The job is queued for planning.

```json
{"job_id": "53623c75-e275-48ac-9687-4ceba009ec06", "status": "queued"}
```

Each successful submission creates a separate job. To try the arrival rate example below, replace the contents of `job.json` and run the same command.

## Model traffic by arrival rate

If you know how often requests arrive, replace `max_concurrent_streaming` with `request_arrival_rate`. The number of active streams now depends on how long each request takes.

This example keeps the same request size and latency targets. It models **25 requests per second** on average with a `Bursty` arrival pattern. A peak-to-mean ratio of 2 raises the peak rate to 50 requests per second.

```json
{
  "kind": "online",
  "spec": {
    "model_id": "example-model",
    "job_intent": {
      "isl_token_avg": 200,
      "osl_token_avg": 100,
      "target_p99_ttft_ms": 500,
      "target_p99_tpot_ms": 50,
      "request_arrival_rate": 25,
      "request_arrival_pattern": "Bursty",
      "peak_to_mean_ratio": 2
    }
  }
}
```

:::note
Choose one traffic model. Koi rejects requests that set both concurrency and arrival rate. Only arrival-rate workloads can specify `request_arrival_pattern` or `peak_to_mean_ratio`.
:::

## Batch jobs (coming soon)

This preview shows how a batch request uses a token budget and a deadline in place of online traffic and latency targets.

This batch has **1 million tokens to process in two hours**. The input and output averages still describe a single request. The budget covers the entire job.

```json
{
  "kind": "batch",
  "spec": {
    "model_id": "example-model",
    "job_intent": {
      "isl_token_avg": 200,
      "osl_token_avg": 100,
      "total_token_budget": 1000000,
      "deadline_hrs": 2
    }
  }
}
```

## Field reference

Send numbers and booleans as JSON values without quotes. The fields below belong in `spec.job_intent` unless otherwise specified.

### Online traffic and latency

| Field | Meaning | Default |
| --- | --- | --- |
| `target_p99_ttft_ms` | P99 time to first token in ms, greater than zero | Required |
| `target_p99_tpot_ms` | P99 time per output token in ms, greater than zero | Required |
| `max_concurrent_streaming` | Positive integer number of simultaneous streams | 10 if no rate is set |
| `request_arrival_rate` | Average requests per second, greater than zero | Omitted |
| `request_arrival_pattern` | `Poisson`, `Constant`, `Bursty`, or `Diurnal` | `Poisson` |
| `peak_to_mean_ratio` | Peak rate divided by average rate, at least 1 | 1 for `Poisson`, 2 otherwise |

### Batch budget and deadline (coming soon)

Set `total_token_budget` to a positive integer and `deadline_hrs` to a positive number of hours. Both are required for batch jobs and forbidden for online jobs.

### Shared workload settings

Both required averages must be positive and fall within their respective bounds, inclusive. For example, to model an average input of 12,000 tokens, raise `isl_token_max` to at least 12,000 in the same request.

| Optional field | Meaning and accepted values | Default |
| --- | --- | --- |
| `isl_token_min`, `isl_token_max` | Input length bounds in tokens | 1, 8,000 |
| `osl_token_min`, `osl_token_max` | Output length bounds in tokens | 1, 4,000 |
| `isl_distribution_type`, `osl_distribution_type` | Length distribution for each side. Choose `Constant`, `Uniform`, `Normal`, `LogNormal`, or `Exponential` | `LogNormal` for each |
| `workload_prefix_concentration` | Prefix concentration from 0 to 1 | 0 |
| `shared_prefix_length_avg` | Average shared prefix length in tokens, at least 0 | 500 |
| `multi_turn_ratio` | Fraction of multi-turn traffic from 0 to 1 | 0.5 |
| `is_session_affinity` | Whether to request session affinity | `true` |
| `priority_class` | `HIGH`, `STANDARD`, or `LOW` | `STANDARD` |

Minimum lengths can be zero. Maximum lengths must be positive.

Put optional Kubernetes labels alongside `model_id` in `spec`, for example `"kubernetes_labels": {"team": "research"}`. Use valid Kubernetes label keys and string values.

## Troubleshooting

Build new requests from the submission examples. Koi rejects unknown fields, including `spec.engine_config`, `spec.extra_args`, `spec.job_intent.scheduling_policy`, and `spec.job_intent.router_policy`.

- **422 Unprocessable Entity** — Check `detail` for validation errors or an unknown model ID. If both traffic fields have values, the validation message includes `request_arrival_rate and max_concurrent_streaming are mutually exclusive`. Remove one and resubmit.
- **503 Service Unavailable** — Koi is shutting down or the database is unavailable. Retry when the service recovers.
