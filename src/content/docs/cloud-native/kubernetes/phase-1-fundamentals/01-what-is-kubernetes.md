---
title: What is Kubernetes?
description: Understand what Kubernetes is, why container orchestration exists, and how its declarative reconciliation model works.
---

**Phase 1 – Fundamentals.** The goal of this phase is to understand what Kubernetes is and how it is built. By the end you will know why container orchestration exists, what the core components (Pod, Service, Ingress, ConfigMap, Secret, Volume, Deployment and StatefulSet) do, and how the control plane and worker nodes cooperate to run your applications.

## Kubernetes in one sentence

**Kubernetes (K8s) is an open-source container orchestration platform. It automates deploying, scaling, healing and networking containerized applications across a group of machines.**

Google built it from more than ten years of experience running containers at scale with an internal system called *Borg*. It was open-sourced in 2014 and is now maintained by the **Cloud Native Computing Foundation (CNCF)**.

The short name **K8s** comes from the letter count: K + 8 letters (`ubernete`) + s.

## The problem: from monoliths to microservices

![Monolith vs microservices: one large application containing UI, auth, cart and payment is split into many small services, each running in its own container](../images/kubernetes-monolith-vs-microservices.svg)

Software moved from one big application to many small, independent **microservices**. Containers (Docker) became the natural way to package each service.

That brought a new problem: a real application can have **hundreds or thousands of containers** spread over many servers. Managing them by hand or with shell scripts quickly gets out of control:

- Which server should this container run on?
- What happens when a container crashes at 3 AM?
- How do containers find and talk to each other when their IPs keep changing?
- How do I roll out version 2 without downtime?
- How do I scale from 3 to 30 copies during a traffic spike?

A **container orchestration tool** answers all of these questions automatically.

## What an orchestration tool gives you

| Feature | What it means | Kubernetes object |
| --- | --- | --- |
| **High availability** | The app stays reachable with little or no downtime | Deployment replicas, Services |
| **Scalability** | Add or remove copies quickly to match load | `replicas`, HorizontalPodAutoscaler |
| **Self-healing / disaster recovery** | Crashed containers restart, failed nodes are replaced, state is backed up | Controllers, etcd |
| **Service discovery and load balancing** | A stable name and IP in front of changing containers | Service, DNS |
| **Automated rollouts and rollbacks** | Zero-downtime updates, one-command undo | Deployment strategy |
| **Configuration and secrets management** | Keep configuration out of images | ConfigMap, Secret |
| **Storage orchestration** | Attach local or cloud disks to containers | PersistentVolume, StorageClass |
| **Declarative configuration** | You describe the *desired state*; Kubernetes makes it real | YAML manifests |

## Declarative vs imperative: the core idea

This idea comes up in every lesson, so it is worth learning now.

- **Imperative:** "Start 3 containers on server A." You give the steps.
- **Declarative:** "I want 3 copies of this app running." You describe the result.

Kubernetes is **declarative**. It runs a constant **reconciliation loop**:

![Reconciliation loop: Kubernetes compares the desired state from your YAML with the actual state of the cluster and takes action (create, delete, restart) until they match](../images/kubernetes-reconciliation-loop.svg)

If you ask for 3 replicas and one crashes, Kubernetes sees that *actual (2) ≠ desired (3)* and starts a new one. You do nothing.

## Where Kubernetes runs

- **Local, for learning:** minikube, kind, Docker Desktop, k3d
- **Managed cloud:** Amazon EKS, Google GKE, Azure AKS, DigitalOcean DOKS, Linode LKE
- **Self-managed:** kubeadm, k3s, Rancher, OpenShift, on bare metal or VMs

:::tip
The YAML you write in this course runs almost unchanged on all of them.
:::

## Check your understanding

1. What does "K8s" stand for, and why the 8?
2. Name three problems that appear when you run hundreds of containers by hand.
3. What is the difference between declarative and imperative configuration?
4. You declared 5 replicas and a node with 2 of them dies. What does Kubernetes do?

<details>
<summary>Show answers</summary>

1. Kubernetes. There are 8 letters between the K and the s.
2. Any three of: placement/scheduling, restarting failed containers, service discovery as IPs change, scaling, zero-downtime updates.
3. Imperative gives step-by-step commands. Declarative describes the desired end state and lets the system work out how to reach it.
4. It notices that only 3 replicas are running and schedules 2 new Pods on healthy nodes, bringing the count back to 5.

</details>

## Key takeaways

- Kubernetes orchestrates containers: it schedules, scales, heals and connects them.
- It exists because microservices produce more containers than people can manage by hand.
- You **declare desired state** in YAML, and Kubernetes keeps reconciling the cluster toward it.

**Next:** [Core Kubernetes Components](../02-core-components/).

## Official documentation

- [Overview of Kubernetes](https://kubernetes.io/docs/concepts/overview/)
- [Kubernetes objects](https://kubernetes.io/docs/concepts/overview/working-with-objects/)
- [Controllers](https://kubernetes.io/docs/concepts/architecture/controller/)
