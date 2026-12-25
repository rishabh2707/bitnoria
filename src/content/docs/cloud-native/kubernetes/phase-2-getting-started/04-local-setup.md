---
title: Local Setup with Minikube and kubectl
description: Install Docker, kubectl and minikube on Windows, macOS or Linux, then start, check, stop and delete a local Kubernetes cluster.
---

**Phase 2 – Getting Started.** The goal of this phase is to get a working cluster on your laptop and become comfortable driving it. By the end you will have minikube and kubectl installed, know the everyday kubectl commands for creating, inspecting, debugging and deleting objects, and be able to read and write Kubernetes YAML configuration files.

## What is minikube?

A production cluster has several control plane and worker nodes, which is expensive and too much for learning. **Minikube** runs a **complete one-node Kubernetes cluster** on your laptop. The control plane and worker processes share a single node, which runs as a Docker container or a small VM.

![Minikube setup: your laptop runs Docker (or a VM driver), which hosts a single minikube node containing the control plane components, the worker components and your Pods](../images/kubernetes-minikube-setup.svg)

## What is kubectl?

**kubectl** is the Kubernetes **command-line tool**. It sends requests to the **API server**, so you use it for everything: creating, reading, updating and deleting objects, debugging and more.

kubectl works with **any** cluster (minikube, EKS, GKE, AKS). Which cluster it talks to is set in `~/.kube/config`.

:::note
There are three ways to talk to the API server: a UI (dashboard), the API directly, or the CLI (**kubectl**, the most powerful).
:::

## Step 1: Install a driver (Docker recommended)

Minikube needs a **driver** to create its node. The **Docker driver** is the easiest choice on every OS.

| OS | Install |
| --- | --- |
| **Windows** | Install [Docker Desktop](https://docs.docker.com/desktop/install/windows-install/) with the WSL 2 backend |
| **macOS** | Install [Docker Desktop](https://docs.docker.com/desktop/install/mac-install/) (Intel or Apple Silicon) |
| **Linux** | Install Docker Engine: `curl -fsSL https://get.docker.com \| sh` then `sudo usermod -aG docker $USER && newgrp docker` |

Check it:

```
docker version
```

You should see both a `Client:` and a `Server:` section. If `Server` shows an error, Docker is not running. Start Docker Desktop.

## Step 2: Install kubectl

**macOS (Homebrew)**

```
brew install kubectl
```

**Linux (x86-64)**

```
curl -LO "https://dl.k8s.io/release/$(curl -L -s https://dl.k8s.io/release/stable.txt)/bin/linux/amd64/kubectl"
sudo install -o root -g root -m 0755 kubectl /usr/local/bin/kubectl
```

**Windows (PowerShell, using winget)**

```
winget install -e --id Kubernetes.kubectl
```

Check it:

```
kubectl version --client
```

You should see something like:

```
Client Version: v1.30.2
Kustomize Version: v5.0.4-0.20230601165947-6ce0bf390ce3
```

## Step 3: Install minikube

**macOS**

```
brew install minikube
```

**Linux (x86-64)**

```
curl -LO https://storage.googleapis.com/minikube/releases/latest/minikube-linux-amd64
sudo install minikube-linux-amd64 /usr/local/bin/minikube && rm minikube-linux-amd64
```

**Windows (PowerShell)**

```
winget install -e --id Kubernetes.minikube
```

Check it:

```
minikube version
```

You should see something like:

```
minikube version: v1.33.1
commit: 5883c09216182566a63dff4c326a6fc9ed2982ff
```

:::tip
Minikube also includes its own kubectl: `minikube kubectl -- get pods`. Installing kubectl separately is still recommended.
:::

## Hands-on: start your first cluster

### Start the cluster

```
minikube start --driver=docker --cpus=2 --memory=4096
```

The first run downloads about 400 MB and takes a few minutes. You should see something like:

```
😄  minikube v1.33.1 on Darwin 14.5 (arm64)
✨  Using the docker driver based on user configuration
📌  Using Docker Desktop driver with root privileges
👍  Starting "minikube" primary control-plane node in "minikube" cluster
🚜  Pulling base image v0.0.44 ...
🔥  Creating docker container (CPUs=2, Memory=4096MB) ...
🐳  Preparing Kubernetes v1.30.0 on Docker 26.1.1 ...
    ▪ Generating certificates and keys ...
    ▪ Booting up control plane ...
    ▪ Configuring RBAC rules ...
🔗  Configuring bridge CNI (Container Networking Interface) ...
🔎  Verifying Kubernetes components...
    ▪ Using image gcr.io/k8s-minikube/storage-provisioner:v5
🌟  Enabled addons: storage-provisioner, default-storageclass
🏄  Done! kubectl is now configured to use "minikube" cluster and "default" namespace by default
```

The last line is important: minikube **configured kubectl for you**.

### Check the cluster

```
minikube status
```

You should see something like:

```
minikube
type: Control Plane
host: Running
kubelet: Running
apiserver: Running
kubeconfig: Configured
```

```
kubectl get nodes
```

You should see something like:

```
NAME       STATUS   ROLES           AGE   VERSION
minikube   Ready    control-plane   60s   v1.30.0
```

Check which cluster kubectl is pointing at:

```
kubectl config current-context
```

You should see:

```
minikube
```

### Useful minikube commands

| Command | What it does |
| --- | --- |
| `minikube stop` | Stops the cluster and keeps its state |
| `minikube start` | Starts it again |
| `minikube delete` | Deletes the cluster completely |
| `minikube dashboard` | Opens the Kubernetes web UI |
| `minikube ip` | Prints the node IP |
| `minikube addons list` | Lists optional add-ons (ingress, metrics-server, ...) |
| `minikube service <name>` | Opens a NodePort/LoadBalancer Service in your browser |
| `minikube ssh` | Opens a shell inside the minikube node |

:::tip
Now go back and do the [hands-on lab in Kubernetes Architecture](../../phase-1-fundamentals/03-architecture/#hands-on-inspect-a-real-control-plane).
:::

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `Exiting due to PROVIDER_DOCKER_NOT_RUNNING` | Start Docker Desktop and wait until it shows "running" |
| `Exiting due to RSRC_INSUFFICIENT_CORES` | Give Docker Desktop at least 2 CPUs (Settings → Resources) |
| `kubectl: connection refused` / `localhost:8080` | The cluster is stopped. Run `minikube start` |
| Wrong cluster in `current-context` | `kubectl config use-context minikube` |
| Corrupted or stuck cluster | `minikube delete && minikube start` |
| Behind a corporate proxy | Set `HTTP_PROXY`, `HTTPS_PROXY` and `NO_PROXY=localhost,127.0.0.1,192.168.49.0/24,10.96.0.0/12` before `minikube start` |

## Key takeaways

- **minikube** gives you a real one-node cluster for learning.
- **kubectl** is the CLI that talks to *any* cluster's API server.
- `minikube start --driver=docker` is all it takes. kubectl is configured automatically.

**Next:** [Essential kubectl Commands](../05-kubectl-commands/).

## Official documentation

- [minikube start](https://minikube.sigs.k8s.io/docs/start/)
- [Install kubectl](https://kubernetes.io/docs/tasks/tools/)
- [minikube drivers](https://minikube.sigs.k8s.io/docs/drivers/)
- [Organizing cluster access using kubeconfig files](https://kubernetes.io/docs/concepts/configuration/organize-cluster-access-kubeconfig/)
