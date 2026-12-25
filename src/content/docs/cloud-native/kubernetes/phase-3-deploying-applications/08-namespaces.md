---
title: Organizing Components with Namespaces
description: Learn what Kubernetes namespaces are, why to use them, which resources are namespaced, how to reach Services across namespaces and how to limit resources with a ResourceQuota.
---

In this lesson you will learn:

- What a Namespace is, and the 4 default namespaces.
- How to create namespaces with the CLI and with YAML.
- 4 real-world reasons to use namespaces.
- Which resources can and cannot be shared across namespaces.
- How to access a Service in another namespace.
- How to change the active namespace with `kubectl` and with `kubens`.

## What is a Namespace?

A **Namespace** is a **virtual cluster inside a cluster**: a way to group and isolate resources. Names must be unique *within* a namespace but can repeat *across* namespaces.

![Namespaces: one cluster containing the database namespace (mongodb, mongodb-service), the frontend namespace (web-app, app-config) and the logging namespace (fluentd, elasticsearch)](../images/kubernetes-namespaces.svg)

## The default namespaces

```
kubectl get namespaces
```

You should see something like:

```text
NAME              STATUS   AGE
default           Active   2h
kube-node-lease   Active   2h
kube-public       Active   2h
kube-system       Active   2h
```

| Namespace | Purpose |
| --- | --- |
| `default` | Where your resources go if you don't specify a namespace |
| `kube-system` | Kubernetes system processes (API server, DNS, proxy...). **Don't create or modify anything here.** |
| `kube-public` | Publicly readable data, including a `cluster-info` ConfigMap readable without authentication |
| `kube-node-lease` | Node heartbeats (Lease objects) that tell the control plane a node is alive |

:::note
Minikube may also show `kubernetes-dashboard` if you enabled the dashboard. That is not a Kubernetes default.
:::

## Why use namespaces? Four use cases

1. **Group resources logically.** With everything in `default`, a large cluster becomes hard to navigate. Group by function: `database`, `monitoring`, `logging`, `elastic-stack`, `nginx-ingress`.
2. **Avoid conflicts between teams.** Two teams both deploy a Deployment called `my-app`. In the same namespace, the second one overwrites the first. With one namespace per team, both coexist.
3. **Share resources between environments.** Run `staging` and `development` in one cluster and reuse shared components such as an ingress controller or a monitoring stack. Blue/green deployments use `blue` and `green` namespaces.
4. **Limit access and resources.** Use **RBAC** so team A can only access namespace A. Use **ResourceQuota** to cap CPU, memory and Pod count per namespace, so one team can't starve the cluster.

## Characteristics of namespaces

**Namespaced resources** (each namespace has its own): Pods, Deployments, Services, ConfigMaps, Secrets, Ingress, PVCs and more.

- You **cannot use a ConfigMap or Secret from another namespace**. Each namespace needs its own copy.
- You **can reach a Service in another namespace** through DNS, using `<service-name>.<namespace>`:

```text
mongodb-service.database                          # short form
mongodb-service.database.svc.cluster.local        # fully qualified domain name (FQDN)
```

**Cluster-wide resources** (not in any namespace): Nodes, PersistentVolumes, StorageClasses, Namespaces themselves, ClusterRoles.

```
kubectl api-resources --namespaced=false   # cluster-wide
kubectl api-resources --namespaced=true    # namespaced
```

## Hands-on lab

### Step 1: Create a namespace with the CLI

```
kubectl create namespace my-namespace
kubectl get namespace my-namespace
```

You should see something like:

```text
namespace/my-namespace created

NAME           STATUS   AGE
my-namespace   Active   3s
```

### Step 2: Create resources in a namespace

**Option A: the CLI flag.** Reuse `mongo-configmap.yaml` from the previous lesson:

```
kubectl apply -f mongo-configmap.yaml --namespace=my-namespace
kubectl get configmap -n my-namespace
```

You should see something like:

```text
configmap/mongodb-configmap created

NAME                DATA   AGE
kube-root-ca.crt    1      30s
mongodb-configmap   1      2s
```

**Option B: in the YAML.** This is recommended, because the file documents itself:

```yaml
metadata:
  name: mongodb-configmap
  namespace: my-namespace
```

:::caution
`kubectl get pods` without `-n` shows **only the active namespace** (usually `default`). Use `-n <ns>` for one namespace or `-A` for all namespaces.
:::

### Step 3: Cross-namespace access

The following file creates a `database` namespace with MongoDB, and a `frontend` namespace with a ConfigMap that points to `mongodb-service.database`:

```yaml title="namespaces-demo.yaml"
apiVersion: v1
kind: Namespace
metadata:
  name: database
---
apiVersion: v1
kind: Namespace
metadata:
  name: frontend
---
# A ConfigMap that lives in the "frontend" namespace
# and points to a Service in the "database" namespace
apiVersion: v1
kind: ConfigMap
metadata:
  name: app-config
  namespace: frontend
data:
  db_url: mongodb-service.database
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: mongodb
  namespace: database
spec:
  replicas: 1
  selector:
    matchLabels:
      app: mongodb
  template:
    metadata:
      labels:
        app: mongodb
    spec:
      containers:
        - name: mongodb
          image: mongo:7.0
          ports:
            - containerPort: 27017
---
apiVersion: v1
kind: Service
metadata:
  name: mongodb-service
  namespace: database
spec:
  selector:
    app: mongodb
  ports:
    - port: 27017
      targetPort: 27017
```

```
kubectl apply -f namespaces-demo.yaml
kubectl get all -n database
```

You should see something like:

```text
namespace/database created
namespace/frontend created
configmap/app-config created
deployment.apps/mongodb created
service/mongodb-service created

NAME                           READY   STATUS    RESTARTS   AGE
pod/mongodb-7b9f8d6c4b-l2xkq   1/1     Running   0          30s

NAME                      TYPE        CLUSTER-IP      EXTERNAL-IP   PORT(S)     AGE
service/mongodb-service   ClusterIP   10.105.44.210   <none>        27017/TCP   30s
...
```

Test DNS resolution **from the frontend namespace**:

```
kubectl run dns-test -n frontend --image=busybox:1.36 -it --rm --restart=Never -- nslookup mongodb-service.database
```

You should see something like:

```text
Server:    10.96.0.10
Address:   10.96.0.10:53

Name:      mongodb-service.database.svc.cluster.local
Address:   10.105.44.210

pod "dns-test" deleted
```

The Pod in `frontend` resolved the Service in `database`.

Now try the short name **without** the namespace:

```
kubectl run dns-test -n frontend --image=busybox:1.36 -it --rm --restart=Never -- nslookup mongodb-service
```

You should see something like:

```text
** server can't find mongodb-service.frontend.svc.cluster.local: NXDOMAIN
```

The short name only resolves inside the Service's **own namespace**.

### Step 4: Limit resources with a ResourceQuota

```yaml title="resource-quota.yaml"
apiVersion: v1
kind: ResourceQuota
metadata:
  name: frontend-quota
  namespace: frontend
spec:
  hard:
    pods: "5"
    requests.cpu: "1"
    requests.memory: 1Gi
    limits.cpu: "2"
    limits.memory: 2Gi
```

```
kubectl apply -f resource-quota.yaml
kubectl describe resourcequota frontend-quota -n frontend
```

You should see something like:

```text
Name:            frontend-quota
Namespace:       frontend
Resource         Used  Hard
--------         ----  ----
limits.cpu       0     2
limits.memory    0     2Gi
pods             0     5
requests.cpu     0     1
requests.memory  0     1Gi
```

:::note
With a CPU and memory quota in place, every new Pod in `frontend` **must** declare `resources.requests` and `resources.limits`, or it is rejected.
:::

### Step 5: Change the active namespace

**With plain kubectl:**

```
kubectl config set-context --current --namespace=database
kubectl get pods                         # now shows the database namespace
kubectl config view --minify | grep namespace
```

You should see something like:

```text
Context "minikube" modified.

NAME                       READY   STATUS    RESTARTS   AGE
mongodb-7b9f8d6c4b-l2xkq   1/1     Running   0          2m

    namespace: database
```

**With kubens** (part of [kubectx](https://github.com/ahmetb/kubectx)):

```
# install
brew install kubectx                  # macOS
sudo apt install kubectx              # Debian/Ubuntu
winget install ahmetb.kubectx         # Windows (kubectx and kubens)

kubens               # lists namespaces, highlights the active one
kubens default       # switch back
```

You should see something like:

```text
Context "minikube" modified.
Active namespace is "default".
```

### Cleanup

Deleting a namespace **deletes everything inside it**:

```
kubectl delete namespace database frontend my-namespace
```

## Check your understanding

1. A Pod in namespace `shop` needs a Secret that lives in `shared`. Can it use it directly?
2. What DNS name does a Pod in `frontend` use to reach the Service `redis` in `cache`?
3. Are PersistentVolumes namespaced?
4. Which namespace should you never deploy your apps into?

<details>
<summary>Answers</summary>

1. No. Secrets and ConfigMaps can only be used inside their own namespace. Copy the Secret into `shop`.
2. `redis.cache` (or `redis.cache.svc.cluster.local`).
3. No. PersistentVolumes are cluster-wide. PersistentVolumeClaims are namespaced.
4. `kube-system`.

</details>

## Key takeaways

- Namespaces group, isolate and limit resources inside one cluster.
- ConfigMaps and Secrets are **not shared** across namespaces. Services **are reachable** with `service.namespace`.
- Nodes, PersistentVolumes and StorageClasses are cluster-wide.
- Switch the namespace with `kubectl config set-context --current --namespace=X` or `kubens X`.

**Next:** [Kubernetes Ingress](../09-ingress/).

## Official documentation

- [Namespaces](https://kubernetes.io/docs/concepts/overview/working-with-objects/namespaces/)
- [DNS for Services and Pods](https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/)
- [Resource quotas](https://kubernetes.io/docs/concepts/policy/resource-quotas/)
