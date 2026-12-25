---
title: Kubernetes Architecture
description: Learn what runs on worker nodes and the control plane, and trace what happens inside the cluster when you run kubectl apply.
---

A Kubernetes cluster has two kinds of machines: **control plane** nodes, which make decisions, and **worker** nodes, which run your applications.

![Kubernetes cluster architecture: a control plane with API Server, Scheduler, Controller Manager and etcd; three worker nodes, each running kubelet, kube-proxy, a container runtime and Pods](../images/kubernetes-cluster-architecture.svg)

## Worker nodes: where the work happens

Every worker node runs **three processes**:

| Process | Responsibility |
| --- | --- |
| **Container runtime** | Pulls images and runs containers. Today this is usually **containerd** or **CRI-O**. Images built with Docker run fine on both. |
| **kubelet** | The Kubernetes agent on the node. It receives Pod specs from the API server, tells the runtime to start the containers, mounts volumes, assigns resources and reports node and Pod health back. |
| **kube-proxy** | Implements **Services** on the node. It programs network rules (iptables/IPVS) so traffic sent to a Service IP reaches a healthy Pod. |

:::note
Kubernetes v1.24 removed *dockershim*, so Docker Engine is no longer used directly as the node runtime. Nothing changes for you, because your Docker images still work.
:::

## Control plane: the brain of the cluster

The control plane decides **what** should run **where**, and keeps it that way.

### API Server (kube-apiserver)

- The **single entry point** to the cluster. kubectl, dashboards, CI/CD pipelines and even other cluster components all talk to it.
- **Authenticates and authorizes** every request (the cluster gatekeeper).
- Validates requests and stores the result in etcd.

### Scheduler (kube-scheduler)

- Watches for new Pods that are not yet assigned to a node.
- Picks the **best node** based on resource requests (CPU/memory), affinity rules, taints and tolerations, and so on.

:::caution
The scheduler only **decides**. The **kubelet** on the chosen node actually starts the Pod.
:::

### Controller Manager (kube-controller-manager)

- Runs the **reconciliation loops** (controllers): Deployment, ReplicaSet, Node, Job, Endpoint and more.
- Detects drift. If a Pod dies, the ReplicaSet controller sees "2 running, want 3" and asks for a new Pod, which then goes back to the scheduler.

### etcd

- A distributed, consistent **key-value store**. It is the cluster's **source of truth**.
- Every object (Pods, Services, Secrets, ...) and every state change is stored here.
- The scheduler and controllers make decisions based on what is in etcd.

:::caution
etcd holds **cluster state**, not **application data**. Your MongoDB records live in volumes, not etcd. **Back up etcd.** If you lose it without a backup, you lose the cluster's configuration.
:::

### Cloud Controller Manager (optional)

On cloud providers, this component connects Kubernetes to the cloud API. It creates load balancers for `LoadBalancer` Services and manages cloud routes and nodes.

## What happens on kubectl apply

Here is what happens inside the cluster when you run `kubectl apply -f deployment.yaml`:

![Request flow for kubectl apply: kubectl sends the YAML to the API server, which authenticates, authorizes and validates it and stores it in etcd; the Deployment and ReplicaSet controllers create a ReplicaSet and Pods; the scheduler assigns nodes; the kubelet starts the containers and reports status](../images/kubernetes-apply-request-flow.svg)

1. **kubectl → API Server:** authenticate, authorize, validate.
2. **API Server → etcd:** store the Deployment object.
3. **Deployment controller:** sees the new Deployment and creates a ReplicaSet.
4. **ReplicaSet controller:** sees the ReplicaSet wants 3 Pods and creates 3 Pod objects.
5. **Scheduler:** sees unscheduled Pods and assigns each one to a node.
6. **kubelet on each node:** sees a Pod assigned to it; the runtime pulls the image and starts the container.
7. **kubelet → API Server → etcd:** reports the Pod status as Running.

## High availability for production

- **Control plane:** run **3 or 5** control plane nodes. The API server is load-balanced, and etcd is distributed and uses Raft consensus, so an odd number keeps a quorum.
- **Worker nodes:** as many as your workload needs. Add nodes to scale.
- Control plane nodes need relatively few resources. Worker nodes need more because they run your apps.

Adding a node to a cluster:

1. Provision a new server.
2. Install the container runtime, kubelet and kube-proxy.
3. Join it to the cluster (for example `kubeadm join ...`).

Managed services (EKS/GKE/AKS) run the control plane for you, so you manage only worker nodes, or none with serverless options.

## Hands-on: inspect a real control plane

:::note
Do this lab **after** the next lesson, once you have a minikube cluster running. Minikube runs the control plane and the worker role on a single node.
:::

```
kubectl get nodes -o wide
```

You should see something like:

```
NAME       STATUS   ROLES           AGE   VERSION   INTERNAL-IP    OS-IMAGE             CONTAINER-RUNTIME
minikube   Ready    control-plane   5m    v1.30.0   192.168.49.2   Ubuntu 22.04.4 LTS   docker://26.1.1
```

The control plane components themselves run as Pods in the `kube-system` namespace:

```
kubectl get pods -n kube-system
```

You should see something like:

```
NAME                               READY   STATUS    RESTARTS   AGE
coredns-7db6d8ff4d-8xkzq           1/1     Running   0          5m
etcd-minikube                      1/1     Running   0          5m
kube-apiserver-minikube            1/1     Running   0          5m
kube-controller-manager-minikube   1/1     Running   0          5m
kube-proxy-vh9tm                   1/1     Running   0          5m
kube-scheduler-minikube            1/1     Running   0          5m
storage-provisioner                1/1     Running   0          5m
```

You can see every component from this lesson: `etcd`, `kube-apiserver`, `kube-controller-manager`, `kube-scheduler`, `kube-proxy`, and `coredns` for cluster DNS.

Ask the API server where it is running:

```
kubectl cluster-info
```

You should see something like:

```
Kubernetes control plane is running at https://127.0.0.1:55000
CoreDNS is running at https://127.0.0.1:55000/api/v1/namespaces/kube-system/services/kube-dns:dns/proxy
```

Check the node's capacity, as the scheduler sees it:

```
kubectl describe node minikube | grep -A 6 "Allocatable"
```

You should see something like this (values depend on your machine):

```
Allocatable:
  cpu:                2
  ephemeral-storage:  61202244Ki
  memory:             3912412Ki
  pods:               110
```

## Check your understanding

1. Which three processes run on every worker node?
2. Which component decides which node a Pod runs on, and which component actually starts it?
3. Where is the cluster state stored?
4. Why are production control planes typically 3 or 5 nodes and not 2 or 4?
5. Does etcd store your application's database records?

<details>
<summary>Show answers</summary>

1. The container runtime, kubelet and kube-proxy.
2. The scheduler decides. The kubelet on the chosen node starts it.
3. In etcd.
4. etcd needs a majority (quorum) to stay available. An odd number tolerates the same number of failures as the next even number, for less cost.
5. No. Application data lives in volumes. etcd stores only cluster object state.

</details>

## Key takeaways

- **Worker node:** container runtime, kubelet, kube-proxy.
- **Control plane:** API Server (entry point and gatekeeper), Scheduler (placement), Controller Manager (reconciliation), etcd (state).
- Everything goes through the API server, and etcd is the source of truth.

**Next:** [Local Setup with Minikube and kubectl](../../phase-2-getting-started/04-local-setup/).

## Official documentation

- [Cluster architecture](https://kubernetes.io/docs/concepts/architecture/)
- [Kubernetes components](https://kubernetes.io/docs/concepts/overview/components/)
- [Operating etcd clusters for Kubernetes](https://kubernetes.io/docs/tasks/administer-cluster/configure-upgrade-etcd/)
