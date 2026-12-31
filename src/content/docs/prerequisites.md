---
title: Pre-requisites
---

## Prepare Kubernetes clusters

Use a CPU-only Kubernetes cluster with internet access for the control plane and one or more GPU-enabled Kubernetes clusters for inference. The control plane must be able to communicate with the inference clusters.

- **NVIDIA Dynamo:** The initial inference framework. A pinned version will be listed here.
- **llm-d:** Coming soon.
- **AIBrix:** Coming soon.

## Install the GitOps layer
In order to ensure that the planner (Koi) can handoff generated cluster plans to specific inference clusters that you are setting up. GitOps enables plan versioning and quick rollbacks. If you already run a GitOps controller for your inference clusters, skip this install. Our reference setup uses Argo CD. For each inference cluster that needs Argo CD, set `CTX` to that cluster’s kubeconfig context and run:

```bash
CTX='your-inference-cluster-context'

helm repo add argo https://argoproj.github.io/argo-helm
helm repo update argo

helm install argocd argo/argo-cd \
  --kube-context "${CTX:?}" \
  --namespace argocd \
  --create-namespace \
  --version 10.21.2 \
  --wait \
  --timeout 10m

kubectl --context "${CTX:?}" --namespace argocd get pods
```

Chart `10.21.2` installs Argo CD `v3.6.7`. 

## Install Federated Metrics

## Install the Global Router

Coming soon.

## Install the Batched Driver (optional)

Coming soon.

## Configuration

Recommended defaults for each component will be listed here.

## Testing

A planned smoke-test executable will run in the control plane and report `GREEN` when all component checks pass.
