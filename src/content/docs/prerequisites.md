---
title: Pre-requisites
---

## Prepare Kubernetes clusters

Use a CPU-only Kubernetes cluster with internet access for the control plane and one or more GPU-enabled Kubernetes clusters for inference. The control plane must be able to communicate with the inference clusters.

- **NVIDIA Dynamo:** The initial inference framework. A pinned version will be listed here.
- **llm-d:** Coming soon.
- **AIBrix:** Coming soon.

## Install GitOps

## Install Federated Metrics

## Install the Global Router

Coming soon.

## Install the Batched Driver (optional)

Coming soon.

## Configuration

Recommended defaults for each component will be listed here.

## Testing

A planned smoke-test executable will run in the control plane and report `GREEN` when all component checks pass.
