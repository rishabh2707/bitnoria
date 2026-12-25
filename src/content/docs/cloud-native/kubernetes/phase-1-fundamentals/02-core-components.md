---
title: Core Kubernetes Components
description: Learn the main Kubernetes building blocks (Node, Pod, Service, Ingress, ConfigMap, Secret, Volume, Deployment and StatefulSet) and how they fit together.
---

Kubernetes has dozens of object types, but in practice you will use a small core set most of the time. This lesson introduces them through one story: deploying a **web app that talks to a database**.

## Node and Pod

- A **Node** is a machine (physical or virtual) in the cluster. Your containers run on nodes.
- A **Pod** is the **smallest unit you deploy** in Kubernetes. It wraps one or more containers that share a network IP and storage.

![A node running two Pods: my-app with IP 10.244.0.5 and db running a mongo container with IP 10.244.0.6](../images/kubernetes-node-and-pods.svg)

Key facts about Pods:

- A Pod is an **abstraction over a container**. You work with Kubernetes objects and do not deal with Docker directly, so the container runtime can be swapped.
- The usual pattern is **one main application container per Pod**. Extra "sidecar" or helper containers are optional.
- Each Pod gets its **own internal IP address**, and Pods talk to each other using these IPs.

:::caution
**Pods are ephemeral.** When a Pod dies (crash, node failure, out of memory), its replacement gets a **new IP**. Anything that used the old IP breaks. This is the problem the next component solves.
:::

## Service

A **Service** gives a set of Pods a **permanent IP address and DNS name**, and **load-balances** traffic across them.

![The my-app Pod reaches the db Pod through db-service, which has a stable IP and DNS name](../images/kubernetes-service-stable-ip.svg)

- A Service's lifecycle is **independent of the Pods behind it**. Pods can die and be recreated, and the Service IP stays the same.
- **Internal Service** (type `ClusterIP`, the default): reachable only from inside the cluster. Use it for databases and internal APIs.
- **External Service** (type `NodePort` or `LoadBalancer`): reachable from outside the cluster. Use it for public front ends.

## Ingress

An external Service exposes your app at something like `http://192.168.49.2:30001`, which is fine for testing but not for production. You want `https://my-app.com`.

**Ingress** is an HTTP/HTTPS router. It accepts traffic for a domain name and path and forwards it to the right internal Service.

![Ingress routing: requests for my-app.com/ go to my-app-service and requests for /api go to api-service](../images/kubernetes-ingress-routing.svg)

## ConfigMap and Secret

Your app needs the database address. If you hard-code `DB_URL=mongodb-service` into the image, changing it means rebuild → push → redeploy.

- A **ConfigMap** stores **non-confidential** configuration as key-value pairs (URLs, feature flags, config files). Pods read it as environment variables or as files.
- A **Secret** stores **sensitive** data (passwords, tokens, certificates). It works like a ConfigMap.

:::caution
Secret values are only **base64-encoded, not encrypted**, by default. Anyone who can read Secrets in the namespace can decode them. In production, turn on **encryption at rest** for etcd, restrict access with **RBAC**, or use an external secret manager (Vault, AWS Secrets Manager, Sealed Secrets, External Secrets Operator).
:::

## Volume

When a database Pod restarts, any data written inside the container is **lost**. A **Volume** attaches storage to a Pod:

- **Local:** a disk on the same node
- **Remote:** cloud disks (AWS EBS, GCP Persistent Disk, Azure Disk) or network storage (NFS)

Think of a volume as an **external hard drive plugged into the cluster**.

:::note
**Kubernetes does not manage data persistence for you.** You choose where the data lives, and you are responsible for backing it up and replicating it.
:::

## Deployment: blueprint for stateless Pods

To avoid downtime you run **several replicas** of your app, ideally on different nodes. The Service load-balances across them.

You do not create Pods by hand. You create a **Deployment**, which is a **blueprint**: "run 3 replicas of this Pod template." The Deployment:

- Creates and maintains the requested number of Pods (through a ReplicaSet)
- Replaces failed Pods automatically
- Runs **rolling updates** and **rollbacks**
- Scales up or down when you change `replicas`

![A Deployment with replicas: 3 manages a ReplicaSet, which manages three Pods](../images/kubernetes-deployment-replicaset-pod.svg)

The layers of abstraction are **Deployment → ReplicaSet → Pod → Container**. In day-to-day work you only touch the Deployment.

## StatefulSet: for databases and stateful apps

Can you replicate a database Pod with a Deployment? **No.** Database replicas share state and must coordinate who writes where, or data becomes inconsistent.

A **StatefulSet** is like a Deployment for **stateful** applications (MongoDB, MySQL, PostgreSQL, Elasticsearch, Kafka). It provides:

- Stable, predictable Pod names (`mongo-0`, `mongo-1`, ...)
- Stable network identity (a DNS name per Pod)
- Its own persistent storage per Pod
- Ordered startup, scaling and deletion

:::tip
In practice, many teams run databases **outside** Kubernetes (for example managed AWS RDS or MongoDB Atlas) and keep only stateless apps in the cluster, because StatefulSets are harder to operate. Phase 4 covers StatefulSets in detail.
:::

## The complete picture

![Complete application: traffic from the internet enters through an Ingress, reaches the my-app Service and two my-app Pods managed by a Deployment (reading a ConfigMap and Secret), which talk to a db Service in front of a db Pod managed by a StatefulSet with a persistent Volume](../images/kubernetes-application-overview.svg)

## Check your understanding

1. Why do we put a Service in front of Pods instead of using Pod IPs directly?
2. Where would you store an API endpoint URL? Where would you store a database password?
3. Is a Kubernetes Secret encrypted by default?
4. Why should you not run a database with a Deployment of 3 replicas?
5. What is the smallest deployable unit in Kubernetes?

<details>
<summary>Show answers</summary>

1. Pod IPs change whenever a Pod is recreated. A Service gives a stable IP and DNS name and load-balances across Pods.
2. The URL goes in a ConfigMap. The password goes in a Secret.
3. No. It is base64-encoded. Turn on encryption at rest and restrict access with RBAC.
4. Database replicas share state. A Deployment's interchangeable Pods with no stable identity or per-replica storage would corrupt or split the data. Use a StatefulSet or an external managed database.
5. The Pod.

</details>

## Key takeaways

| Component | One-line purpose |
| --- | --- |
| Pod | Runs your container(s). Ephemeral. |
| Service | Stable IP and DNS name, plus load balancing |
| Ingress | Routes external HTTP(S) by domain and path |
| ConfigMap | Non-secret configuration |
| Secret | Sensitive configuration (base64, not encrypted by default) |
| Volume | Persistent storage that survives Pod restarts |
| Deployment | Blueprint and manager for **stateless** Pods |
| StatefulSet | Blueprint and manager for **stateful** Pods |

**Next:** [Kubernetes Architecture](../03-architecture/).

## Official documentation

- [Pods](https://kubernetes.io/docs/concepts/workloads/pods/)
- [Service](https://kubernetes.io/docs/concepts/services-networking/service/)
- [ConfigMaps](https://kubernetes.io/docs/concepts/configuration/configmap/) and [Secrets](https://kubernetes.io/docs/concepts/configuration/secret/)
- [Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) and [StatefulSets](https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/)
