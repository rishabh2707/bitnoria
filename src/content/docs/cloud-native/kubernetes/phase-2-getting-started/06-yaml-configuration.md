---
title: Kubernetes YAML Configuration Files
description: Learn the three parts of every Kubernetes manifest, how labels and selectors connect objects, and how Service ports map to container ports.
---

In this lesson you will learn:

- The **three parts** of every Kubernetes configuration file.
- How to read and write Deployment and Service YAML.
- How **labels and selectors** connect Deployments, Pods and Services.
- How **port**, **targetPort** and **containerPort** relate to each other.
- How to check that a Service is connected to the right Pods.

## The three parts of a configuration file

```yaml
apiVersion: apps/v1          # which API version
kind: Deployment             # which object type
metadata:                    # 1. METADATA: name, labels, namespace
  name: nginx-deployment
  labels:
    app: nginx
spec:                        # 2. SPECIFICATION: your desired state
  replicas: 2
  ...
# status:                    # 3. STATUS: added and updated by Kubernetes, never written by you
```

| Part | Who writes it | Contents |
| --- | --- | --- |
| `metadata` | You | `name`, `labels`, `namespace`, `annotations` |
| `spec` | You | Desired state. The fields depend on `kind` |
| `status` | **Kubernetes** | Actual state, continuously updated |

Kubernetes compares **spec (desired)** with **status (actual)**. When they differ, controllers act. That is the reconciliation loop, and the status data comes from **etcd**.

Common `apiVersion` values:

| kind | apiVersion |
| --- | --- |
| Pod, Service, ConfigMap, Secret, Namespace, PersistentVolume(Claim) | `v1` |
| Deployment, StatefulSet, ReplicaSet, DaemonSet | `apps/v1` |
| Ingress | `networking.k8s.io/v1` |
| StorageClass | `storage.k8s.io/v1` |

:::tip
If you are unsure, use `kubectl api-resources` or `kubectl explain deployment.spec.template`.
:::

## YAML format rules

- **Indentation matters.** Use spaces only, never tabs. Two spaces is the convention.
- Use `key: value` for maps and `- item` for lists.
- Store config files **with your application code** (or in a dedicated Git repository). This is the *Infrastructure as Code* approach.
- Use a validator or editor extension, for example the VS Code "YAML" extension by Red Hat with the Kubernetes schema.

## The Pod template: a blueprint inside a blueprint

A Deployment's `spec.template` is **a full Pod configuration** with its own `metadata` and `spec`:

```yaml
spec:                    # Deployment spec
  replicas: 2
  template:              # Pod blueprint
    metadata:
      labels:
        app: nginx
    spec:                # Pod spec
      containers:
        - name: nginx
          image: nginx:1.25
          ports:
            - containerPort: 80
```

## Labels and selectors: how objects find each other

![Labels and selectors: the Deployment owns Pods labelled app: nginx, and the Service selects the same Pods by the app: nginx label](../images/kubernetes-labels-and-selectors.svg)

- **Labels** are key-value tags you attach to any object (`app: nginx`, `env: prod`, `tier: frontend`).
- The **Deployment's `selector.matchLabels`** must match the **Pod template labels**, or Kubernetes rejects the file.
- The **Service's `selector`** picks *which Pods* receive its traffic, by label.

## Ports: three numbers, one path

![Service ports: a client calls the Service on port 8080, which forwards to targetPort 80, the containerPort of the Pod](../images/kubernetes-service-ports.svg)

| Field | Where | Meaning |
| --- | --- | --- |
| `port` | Service | The port the **Service** listens on |
| `targetPort` | Service | The port on the **Pod** to forward to. Must match the containerPort |
| `containerPort` | Pod template | The port the **container** listens on (informational, but good practice) |

## Hands-on lab: nginx Deployment and Service

### Step 1: Write the files

```yaml title="nginx-deployment.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: nginx-deployment
  labels:
    app: nginx
spec:
  replicas: 2
  selector:
    matchLabels:
      app: nginx
  template:
    metadata:
      labels:
        app: nginx
    spec:
      containers:
        - name: nginx
          image: nginx:1.25
          ports:
            - containerPort: 80
```

```yaml title="nginx-service.yaml"
apiVersion: v1
kind: Service
metadata:
  name: nginx-service
spec:
  selector:
    app: nginx
  ports:
    - protocol: TCP
      port: 8080
      targetPort: 80
```

### Step 2: Apply

```
kubectl apply -f nginx-deployment.yaml
kubectl apply -f nginx-service.yaml
```

You should see something like:

```text
deployment.apps/nginx-deployment created
service/nginx-service created
```

### Step 3: Check the result

```
kubectl get pod -o wide
kubectl get service
```

You should see something like:

```text
NAME                                READY   STATUS    RESTARTS   AGE   IP           NODE
nginx-deployment-6b7f675859-8hqzn   1/1     Running   0          30s   10.244.0.7   minikube
nginx-deployment-6b7f675859-tw9cl   1/1     Running   0          30s   10.244.0.8   minikube

NAME            TYPE        CLUSTER-IP      EXTERNAL-IP   PORT(S)    AGE
kubernetes      ClusterIP   10.96.0.1       <none>        443/TCP    30m
nginx-service   ClusterIP   10.101.84.162   <none>        8080/TCP   25s
```

### Step 4: Check that the Service found the Pods

```
kubectl describe service nginx-service
```

You should see something like:

```text
Name:              nginx-service
Namespace:         default
Selector:          app=nginx
Type:              ClusterIP
IP:                10.101.84.162
Port:              <unset>  8080/TCP
TargetPort:        80/TCP
Endpoints:         10.244.0.7:80,10.244.0.8:80
```

**`Endpoints` lists exactly the two Pod IPs** from Step 3, on port 80. The selector worked.

```
kubectl get endpoints nginx-service
```

You should see something like:

```text
NAME            ENDPOINTS                     AGE
nginx-service   10.244.0.7:80,10.244.0.8:80   1m
```

:::tip
If `Endpoints` shows `<none>`, the Service selector does not match any Pod labels. Check them with `kubectl get pods --show-labels`.
:::

### Step 5: Look at the status part

```
kubectl get deployment nginx-deployment -o yaml
```

At the bottom you should see the `status` that Kubernetes added, something like:

```yaml
status:
  availableReplicas: 2
  conditions:
  - type: Available
    status: "True"
    reason: MinimumReplicasAvailable
  - type: Progressing
    status: "True"
    reason: NewReplicaSetAvailable
  observedGeneration: 1
  readyReplicas: 2
  replicas: 2
  updatedReplicas: 2
```

### Step 6: Call the Service from inside the cluster

```
kubectl run curl --image=curlimages/curl -it --rm --restart=Never -- curl -s nginx-service:8080
```

You should see something like:

```html
<!DOCTYPE html>
<html>
<head>
<title>Welcome to nginx!</title>
...
pod "curl" deleted
```

The Service name `nginx-service` resolved through cluster DNS, and port 8080 was forwarded to port 80 on one of the Pods.

You can also reach it from your laptop:

```
kubectl port-forward service/nginx-service 8080:8080
# open http://localhost:8080 in your browser, then press Ctrl+C
```

### Cleanup

```
kubectl delete -f nginx-deployment.yaml -f nginx-service.yaml
```

## Check your understanding

Change `targetPort: 80` to `targetPort: 81` and apply. Run `curl` again. What happens, and why?

<details>
<summary>Answer</summary>

The request fails (`Connection refused`). The Service forwards to port 81 on the Pods, but nginx only listens on port 80. `targetPort` must match the port the container actually listens on.

</details>

## Key takeaways

- Every manifest has **metadata**, **spec** and an auto-generated **status**.
- The `template` inside a Deployment is a Pod blueprint.
- **Labels and selectors** connect a Deployment to its Pods, and a Service to the same Pods.
- The Service **port** forwards to the **targetPort**, which must equal the container's **containerPort**.
- `kubectl describe service` and its **Endpoints** field confirm the connection.

**Next:** [Project: MongoDB and Mongo Express](../../phase-3-deploying-applications/07-project-mongodb-mongo-express/).

## Official documentation

- [Objects in Kubernetes](https://kubernetes.io/docs/concepts/overview/working-with-objects/)
- [Labels and selectors](https://kubernetes.io/docs/concepts/overview/working-with-objects/labels/)
- [Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)
- [Service](https://kubernetes.io/docs/concepts/services-networking/service/)
