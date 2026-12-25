---
title: Deploying Stateful Apps with StatefulSets
description: Understand stateful vs stateless applications, how StatefulSets give Pods stable names, ordered lifecycles, per-Pod storage and DNS, and verify each guarantee with a 3-replica lab.
---

Deployments are perfect for stateless applications, but databases need something more: each replica must keep its own identity and its own data. This lesson introduces the StatefulSet and verifies every guarantee it makes.

## Stateful vs stateless applications

| | Stateless | Stateful |
| --- | --- | --- |
| Keeps data between requests? | No. Each request is independent | Yes. It stores and depends on state |
| Examples | Node.js and Java web APIs, nginx, frontends | MongoDB, MySQL, PostgreSQL, Elasticsearch, Kafka, Redis |
| Replicas | Identical and interchangeable | Each has its own identity and data |
| Kubernetes object | **Deployment** | **StatefulSet** |

A typical setup: a **stateless** Node.js application receives a request and forwards it to a **stateful** MongoDB, which stores the data.

## Deployment vs StatefulSet

Both manage Pods from a template, both can be scaled, and both can use volumes. The difference is **identity**:

| | Deployment Pods | StatefulSet Pods |
| --- | --- | --- |
| Names | Random hash: `web-7c79c4bf97-x2kqz` | **Ordinal index**: `web-0`, `web-1`, `web-2` |
| Created and deleted | In any order, all at once | **In order**: 0 → 1 → 2. Scale-down in reverse: 2 → 1 → 0 |
| Storage | Usually one shared PVC, or none | **One PVC per Pod** (`volumeClaimTemplates`) |
| Network identity | Only through the Service | **Own DNS name per Pod** |
| On reschedule | New name, new identity | **Same name, same storage, same DNS** |

## Why databases need identity

Replicated databases can't let every replica write at once, because that would make the data inconsistent.

![StatefulSet replication: the application writes to mongo-0, the primary, which replicates to mongo-1 and mongo-2, the read-only secondaries. Each Pod has its own PVC: data-mongo-0, data-mongo-1 and data-mongo-2.](../images/kubernetes-statefulset-replication.svg)

- Only **one Pod, the primary,** accepts writes. The **secondaries** replicate from it and serve reads.
- Each replica keeps **its own copy** of the data on **its own** volume. They don't share storage.
- A new replica (`mongo-3`) first **clones** data from the previous Pod, then joins continuous replication.
- Even if *all* Pods die, the data is still on the PVs. When `mongo-1` comes back, it gets **the same PVC (`data-mongo-1`)**. That is what "sticky identity" means.

:::note
Sticky identity only protects you across node failures if the storage is **remote**. With node-local storage, a Pod that moves to another node can't reach its old data.
:::

## Pod identity: name and DNS

Each StatefulSet Pod gets:

1. A **predictable name**: `$(statefulset name)-$(ordinal)`, for example `mongo-0`, `mongo-1`.
2. An **individual DNS name** through a **headless Service**:
   `$(pod name).$(headless service name).$(namespace).svc.cluster.local`,
   for example `mongo-0.mongo-headless.default.svc.cluster.local`.

When a Pod restarts, its **IP changes** but its **name and DNS name stay the same**. So the primary is always reachable at `mongo-0.mongo-headless`.

## Ordered operations

- **Scale up:** `web-1` is created only after `web-0` is **Running and Ready**.
- **Scale down or delete:** the highest ordinal goes first (`web-2`, then `web-1`).
- This protects data while replication is being set up.
- You can turn ordering off with `podManagementPolicy: Parallel` if your application doesn't need it.

## Stateful apps are hard

Kubernetes gives you **building blocks**. It does **not** configure database replication for you. You, or an **Operator** or Helm chart, still have to:

- Configure clustering and replication (replica set initialization, primary election).
- Manage backups and restores.
- Handle upgrades and failover.

:::tip
Many teams run databases on **managed services** such as AWS RDS, Cloud SQL or MongoDB Atlas, or use **Operators** such as the MongoDB Community Operator, CloudNativePG or Strimzi for Kafka that automate this work. Containers are best suited to stateless workloads. Use StatefulSets when you need them, and know what they do and don't handle.
:::

## Hands-on lab: a 3-replica StatefulSet

The manifest below creates:

- A **headless Service** `web-headless` (`clusterIP: None`).
- A StatefulSet `web` with 3 nginx replicas.
- A `volumeClaimTemplate`, so each Pod gets its **own** 100 Mi PVC.
- An init container that writes the Pod's identity into its own volume, **once**.

```yaml title="statefulset.yaml"
# Headless Service: gives every StatefulSet Pod its own DNS name
#   web-0.web-headless.default.svc.cluster.local
apiVersion: v1
kind: Service
metadata:
  name: web-headless
spec:
  clusterIP: None          # <- this makes it headless
  selector:
    app: web
  ports:
    - port: 80
      name: http
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: web
spec:
  serviceName: web-headless   # links the StatefulSet to the headless Service
  replicas: 3
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      initContainers:
        # Write the Pod's own identity into its persistent volume, only once.
        - name: init-identity
          image: busybox:1.36
          command:
            - sh
            - -c
            - |
              if [ ! -f /data/index.html ]; then
                echo "I am $(hostname), created at $(date -u +%H:%M:%S)" > /data/index.html
              fi
          volumeMounts:
            - name: data
              mountPath: /data
      containers:
        - name: nginx
          image: nginx:1.25
          ports:
            - containerPort: 80
              name: http
          volumeMounts:
            - name: data
              mountPath: /usr/share/nginx/html
  # Each Pod gets its OWN PVC: data-web-0, data-web-1, data-web-2
  volumeClaimTemplates:
    - metadata:
        name: data
      spec:
        accessModes: ["ReadWriteOnce"]
        resources:
          requests:
            storage: 100Mi
```

### Step 1: Watch the ordered creation

Open a **second terminal** and run:

```
kubectl get pods -l app=web -w
```

In the first terminal, apply the manifest:

```
kubectl apply -f statefulset.yaml
```

You should see something like this in the watch terminal. Note the strict order:

```
NAME    READY   STATUS            RESTARTS   AGE
web-0   0/1     Pending           0          0s
web-0   0/1     Init:0/1          0          1s
web-0   0/1     PodInitializing   0          3s
web-0   1/1     Running           0          5s
web-1   0/1     Pending           0          0s      ← starts only after web-0 is Ready
web-1   0/1     Init:0/1          0          1s
web-1   1/1     Running           0          4s
web-2   0/1     Pending           0          0s      ← starts only after web-1 is Ready
web-2   0/1     Init:0/1          0          1s
web-2   1/1     Running           0          4s
```

### Step 2: One PVC per Pod

```
kubectl get pvc
```

You should see something like:

```
NAME         STATUS   VOLUME                                     CAPACITY   ACCESS MODES   STORAGECLASS
data-web-0   Bound    pvc-0a1b...                                100Mi      RWO            standard
data-web-1   Bound    pvc-2c3d...                                100Mi      RWO            standard
data-web-2   Bound    pvc-4e5f...                                100Mi      RWO            standard
```

The PVC names follow the pattern `<template name>-<pod name>`.

### Step 3: Individual DNS names

```
kubectl run dns -it --rm --image=busybox:1.36 --restart=Never -- sh -c \
 'for i in 0 1 2; do wget -qO- web-$i.web-headless; done; nslookup web-headless'
```

You should see something like:

```
I am web-0, created at 10:15:01
I am web-1, created at 10:15:06
I am web-2, created at 10:15:10
Server:    10.96.0.10
Address:   10.96.0.10:53

Name:      web-headless.default.svc.cluster.local
Address:   10.244.0.31
Name:      web-headless.default.svc.cluster.local
Address:   10.244.0.32
Name:      web-headless.default.svc.cluster.local
Address:   10.244.0.33
```

- Each Pod is reachable by its **own stable DNS name**.
- The headless Service name returns **all Pod IPs**, not a single cluster IP. The next lesson covers this in depth.

### Step 4: Sticky identity and storage

Delete a Pod and check what comes back:

```
kubectl get pod web-1 -o wide          # note the IP
kubectl delete pod web-1
kubectl get pod web-1 -o wide          # wait until Running
kubectl exec web-1 -- cat /usr/share/nginx/html/index.html
```

You should see something like:

```
NAME    READY   STATUS    IP            NODE
web-1   1/1     Running   10.244.0.32   minikube
pod "web-1" deleted
NAME    READY   STATUS    IP            NODE
web-1   1/1     Running   10.244.0.35   minikube      ← new IP, SAME name

I am web-1, created at 10:15:06                     ← SAME data (original timestamp)
```

The replacement Pod got **the same name** and **the same PVC** (`data-web-1`), so it found its original file. The init container saw that the file already existed and did not overwrite it.

### Step 5: Ordered scale-down

```
kubectl scale statefulset web --replicas=1
kubectl get pods -l app=web -w
```

You should see something like:

```
web-2   1/1     Terminating   0          5m    ← highest ordinal first
web-1   1/1     Terminating   0          2m    ← then the next one
```

Now check the claims:

```
kubectl get pvc
```

**All 3 PVCs still exist.** Kubernetes keeps them on purpose, so no data is lost. Scale back up with `kubectl scale statefulset web --replicas=3`, and `web-1` and `web-2` reattach to their old data.

## Cleanup

```
kubectl delete -f statefulset.yaml
# PVCs are NOT deleted automatically, which protects your data. Delete them explicitly:
kubectl delete pvc -l app=web
```

:::tip
You can automate PVC cleanup with `spec.persistentVolumeClaimRetentionPolicy`, for example `{ whenDeleted: Delete, whenScaled: Retain }`. It is enabled by default since Kubernetes 1.27.
:::

## Check your understanding

1. What are the names of the Pods of a StatefulSet called `kafka` with 3 replicas?
2. Which DNS name always points to the first replica of `kafka` (headless Service `kafka-hs`, namespace `streaming`)?
3. Why are StatefulSet PVCs not deleted when you scale down?
4. Does a StatefulSet set up MongoDB replication for you?

<details>
<summary>Answers</summary>

1. `kafka-0`, `kafka-1`, `kafka-2`.
2. `kafka-0.kafka-hs.streaming.svc.cluster.local`.
3. To protect the data. When you scale up again, each Pod reattaches to its own PVC.
4. No. It gives stable identity and storage, but setting up replication is your job, or the job of an Operator or Helm chart.

</details>

## Key takeaways

- Use a **Deployment** for stateless applications and a **StatefulSet** for stateful ones.
- StatefulSet Pods get **stable names, an ordered lifecycle, their own PVC and their own DNS name**.
- A **headless Service** (`clusterIP: None`) provides the per-Pod DNS names.
- StatefulSets give you building blocks. Replication, backups and failover are still your responsibility.

**Next:** [Kubernetes Services in Depth](../../phase-5-networking-and-capstone/13-services/).

## Official documentation

- [StatefulSets](https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/)
- [StatefulSet basics tutorial](https://kubernetes.io/docs/tutorials/stateful-application/basic-stateful-set/)
- [Headless Services](https://kubernetes.io/docs/concepts/services-networking/service/#headless-services)
