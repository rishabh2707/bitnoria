---
title: Kubernetes Services in Depth
description: Learn how ClusterIP, headless, NodePort and LoadBalancer Services route traffic to Pods, configure multi-port Services, and expose one backend through every Service type in a hands-on lab.
---

**Phase 5 – Networking and Capstone.** The goal of this phase is to master how traffic reaches your Pods and then put the whole course together. By the end you will know every Service type and when to use it, and you will have deployed a complete, production-style application in its own namespace with persistent storage, Secrets, a StatefulSet and Ingress.

## What is a Service, and why do you need one?

- Each Pod has its own IP, but Pods are **ephemeral**. When a Pod is recreated, it gets a new IP.
- A **Service** provides a **stable IP address and DNS name** that stays the same while Pods come and go.
- A Service also **load-balances** across all matching Pods.
- It decouples communication **inside** the cluster (application to database) and **from outside** (browser to application).

![A Service gives clients one stable IP and DNS name and load-balances requests across the Pods behind it, even as Pods are replaced and get new IPs.](../images/kubernetes-service-stable-ip.svg)

## Service types at a glance

| Type | Reachable from | Typical use |
| --- | --- | --- |
| **ClusterIP** (default) | Inside the cluster only | Internal APIs, databases, backends behind Ingress |
| **Headless** (`clusterIP: None`) | Inside, **directly to Pods** | StatefulSets, client-side load balancing, database clustering |
| **NodePort** | `<NodeIP>:<30000–32767>` | Quick testing, bare-metal setups |
| **LoadBalancer** | External IP of a cloud load balancer | Exposing a service publicly on a cloud provider |
| ExternalName | Not applicable | A DNS alias (CNAME) to an external hostname |

The external types **build on each other**: creating a LoadBalancer also creates a NodePort, and creating a NodePort also creates a ClusterIP.

![Service types build on each other: a LoadBalancer Service includes a NodePort, which includes a ClusterIP, which routes to the Pods.](../images/kubernetes-service-types.svg)

## ClusterIP: how routing works

Suppose a Pod calls `microservice-svc:3200`. DNS resolves the name to the Service's cluster IP (for example `10.96.12.34`), and the request is forwarded to an endpoint such as `10.244.0.7:3000`. Here is how Kubernetes decides where to send it:

1. **Which Pods?** The Service's **`selector`** matches Pod **labels**. A Pod must have **all** of the selector's labels.
2. **Which port?** The Service forwards to the **`targetPort`** on those Pods.
3. Kubernetes keeps an **EndpointSlice** (shown by `kubectl get endpoints`) that lists the current IP and port of every matching, **ready** Pod. kube-proxy uses it to route traffic.
4. Traffic is spread across endpoints, randomly or round-robin depending on the proxy mode.

A typical example of service-to-service communication: a `my-app` Pod calls `mongodb-service:27017` to reach the MongoDB container, and Prometheus calls `mongo-exporter-service:9216` to reach a metrics exporter container that runs in the same Pod as MongoDB.

## Multi-port Services

A Pod can listen on several ports, for example an **application port** and a **metrics port** for Prometheus scraping. One Service can expose both:

```yaml
spec:
  ports:
    - name: http          # names are MANDATORY when there is more than one port
      port: 80
      targetPort: 8080
    - name: metrics
      port: 9090
      targetPort: 9090
```

:::caution
When a Service has more than one port, every port must have a `name`. Without names the API server rejects the Service.
:::

## Headless Services

Sometimes a client needs to talk to **one specific Pod**, not a random one:

- **StatefulSets and databases:** the application must write to the **primary** Pod, and a new replica must clone from a **specific** Pod.
- **Client-side load balancing:** gRPC or Cassandra clients that need the full list of peers.

Setting **`clusterIP: None`** makes the Service **headless**:

- **No cluster IP** is allocated.
- A DNS lookup returns the **IP addresses of all the Pods** instead of one Service IP.
- With a StatefulSet, each Pod also gets its own DNS record: `pod-0.svc-name.namespace.svc.cluster.local`.

![ClusterIP vs headless: with ClusterIP, DNS returns one virtual IP and traffic is balanced across Pods; with a headless Service, DNS returns every Pod IP and the client connects directly to a chosen Pod.](../images/kubernetes-headless-vs-clusterip.svg)

:::tip
A common pattern is a StatefulSet with **two** Services: a normal ClusterIP Service for reads that can go to any replica, plus a headless Service for per-Pod access such as primary writes and replication.
:::

## NodePort

With a NodePort Service, the browser connects to `<any NodeIP>:30080`. The node forwards the request to the Service's ClusterIP, which sends it to a Pod.

- It opens a **static port on every worker node**. The port must be in the range **30000–32767**.
- Kubernetes automatically creates a ClusterIP behind it.

:::caution
NodePort is **not secure or convenient for production**. Clients connect directly to nodes, you must manage node IPs, the ports are non-standard, and there is no TLS.
:::

## LoadBalancer

With a LoadBalancer Service, the browser connects to a cloud load balancer with a public IP (for example `34.120.x.x:80`). The load balancer forwards to the NodePort on the nodes, which forwards to the ClusterIP and then the Pods.

- The **cloud provider** creates a native load balancer (AWS ELB or NLB, GCP Load Balancer, Azure Load Balancer) with a public IP.
- The NodePort is now meant to be reached **only through the load balancer**.

:::caution
Each LoadBalancer Service creates one cloud load balancer, and each one costs money. Twenty Services means twenty load balancers.
:::

## What to use in production

Put **one** LoadBalancer in front of the **Ingress controller**, keep every application Service as **ClusterIP**, and route by host and path with Ingress:

Internet → one LoadBalancer → Ingress controller → ClusterIP Services → Pods

## Hands-on lab: every Service type

The backend uses `traefik/whoami`, which replies with the **name of the Pod** that served the request, so you can *see* load balancing. A small sidecar listens on a second port (9090) to demonstrate multi-port Services.

Create a working folder for this lesson and save each YAML file below into it.

### Step 1: Deploy the backend

The Deployment runs 3 replicas, each with 2 ports:

```yaml title="backend.yaml"
# A backend app with TWO ports: 8080 (app) and 9090 (metrics)
# traefik/whoami prints the Pod name + IP that served the request.
apiVersion: apps/v1
kind: Deployment
metadata:
  name: whoami
spec:
  replicas: 3
  selector:
    matchLabels:
      app: whoami
  template:
    metadata:
      labels:
        app: whoami
    spec:
      containers:
        - name: whoami
          image: traefik/whoami:v1.10
          args: ["--port", "8080"]
          ports:
            - name: http
              containerPort: 8080
        - name: metrics            # sidecar exposing a second port
          image: hashicorp/http-echo:1.0
          args: ["-text=whoami_requests_total 42", "-listen=:9090"]
          ports:
            - name: metrics
              containerPort: 9090
```

```
kubectl apply -f backend.yaml
kubectl get pods -l app=whoami -o wide
```

You should see something like:

```
deployment.apps/whoami created

NAME                      READY   STATUS    RESTARTS   AGE   IP
whoami-6c9f9c7c8b-4vwlx   2/2     Running   0          15s   10.244.0.41
whoami-6c9f9c7c8b-hc8zq   2/2     Running   0          15s   10.244.0.42
whoami-6c9f9c7c8b-qm2rd   2/2     Running   0          15s   10.244.0.43
```

`READY 2/2` means each Pod has 2 containers: the application and the metrics sidecar.

### Step 2: ClusterIP with multiple ports

```yaml title="clusterip.yaml"
# 1) ClusterIP (default) - internal only, MULTI-PORT
apiVersion: v1
kind: Service
metadata:
  name: whoami-clusterip
spec:
  type: ClusterIP
  selector:
    app: whoami
  ports:
    - name: http            # names are REQUIRED when a Service has more than one port
      protocol: TCP
      port: 80
      targetPort: http      # can reference the containerPort by name
    - name: metrics
      protocol: TCP
      port: 9090
      targetPort: metrics
```

```
kubectl apply -f clusterip.yaml
kubectl get svc whoami-clusterip
kubectl get endpoints whoami-clusterip
```

You should see something like:

```
NAME               TYPE        CLUSTER-IP      EXTERNAL-IP   PORT(S)           AGE
whoami-clusterip   ClusterIP   10.106.77.120   <none>        80/TCP,9090/TCP   5s

NAME               ENDPOINTS                                                     AGE
whoami-clusterip   10.244.0.41:9090,10.244.0.42:9090,10.244.0.43:9090 + 3 more...   5s
```

Now watch load balancing in action. Call the Service 6 times:

```
kubectl run client -it --rm --image=curlimages/curl --restart=Never -- \
  sh -c 'for i in 1 2 3 4 5 6; do curl -s whoami-clusterip | grep Hostname; done; curl -s whoami-clusterip:9090'
```

You should see something like this (the order is random):

```
Hostname: whoami-6c9f9c7c8b-hc8zq
Hostname: whoami-6c9f9c7c8b-4vwlx
Hostname: whoami-6c9f9c7c8b-hc8zq
Hostname: whoami-6c9f9c7c8b-qm2rd
Hostname: whoami-6c9f9c7c8b-4vwlx
Hostname: whoami-6c9f9c7c8b-qm2rd
whoami_requests_total 42
```

Requests are **spread across all 3 Pods**, and the second port (9090) reaches the metrics container.

Endpoints follow the Pods automatically. Scale down and check again:

```
kubectl scale deployment whoami --replicas=1
kubectl get endpoints whoami-clusterip
```

You should see something like:

```
NAME               ENDPOINTS                           AGE
whoami-clusterip   10.244.0.41:9090,10.244.0.41:8080   2m
```

Only one Pod IP is left. Notice that Endpoints list the **target ports** (8080 and 9090), not the Service ports. Scale back up with `kubectl scale deployment whoami --replicas=3`.

### Step 3: Headless Service

```yaml title="headless.yaml"
# 2) Headless - no cluster IP, DNS returns the Pod IPs directly
apiVersion: v1
kind: Service
metadata:
  name: whoami-headless
spec:
  clusterIP: None
  selector:
    app: whoami
  ports:
    - name: http
      port: 80
      targetPort: http
```

```
kubectl apply -f headless.yaml
kubectl get svc whoami-headless
kubectl run dns -it --rm --image=busybox:1.36 --restart=Never -- nslookup whoami-headless
kubectl run dns -it --rm --image=busybox:1.36 --restart=Never -- nslookup whoami-clusterip
```

You should see something like:

```
NAME              TYPE        CLUSTER-IP   EXTERNAL-IP   PORT(S)   AGE
whoami-headless   ClusterIP   None         <none>        80/TCP    3s

# headless → ALL Pod IPs
Name:      whoami-headless.default.svc.cluster.local
Address:   10.244.0.41
Name:      whoami-headless.default.svc.cluster.local
Address:   10.244.0.42
Name:      whoami-headless.default.svc.cluster.local
Address:   10.244.0.43

# normal ClusterIP → ONE Service IP
Name:      whoami-clusterip.default.svc.cluster.local
Address:   10.106.77.120
```

This is the key difference: the headless Service has `CLUSTER-IP: None`, and DNS returns the **Pod IPs**.

### Step 4: NodePort

```yaml title="nodeport.yaml"
# 3) NodePort - opens a static port (30000-32767) on EVERY node
apiVersion: v1
kind: Service
metadata:
  name: whoami-nodeport
spec:
  type: NodePort
  selector:
    app: whoami
  ports:
    - name: http
      protocol: TCP
      port: 80
      targetPort: http
      nodePort: 30080
```

```
kubectl apply -f nodeport.yaml
kubectl get svc whoami-nodeport
```

You should see something like:

```
NAME              TYPE       CLUSTER-IP     EXTERNAL-IP   PORT(S)        AGE
whoami-nodeport   NodePort   10.98.201.14   <none>        80:30080/TCP   4s
```

`80:30080` means Service port 80 on the ClusterIP, and **port 30080 on every node**.

Access it:

```
# Linux (direct access to the node IP):
curl -s http://$(minikube ip):30080 | grep Hostname

# macOS / Windows with the Docker driver (opens a tunnel; keep it running):
minikube service whoami-nodeport --url
```

You should see something like:

```
Hostname: whoami-6c9f9c7c8b-qm2rd
```

With `--url`, minikube prints an address such as `http://127.0.0.1:52344`. Open it in a browser or with `curl`.

### Step 5: LoadBalancer

```yaml title="loadbalancer.yaml"
# 4) LoadBalancer - asks the cloud provider for an external load balancer
#    (builds on top of NodePort + ClusterIP)
apiVersion: v1
kind: Service
metadata:
  name: whoami-loadbalancer
spec:
  type: LoadBalancer
  selector:
    app: whoami
  ports:
    - name: http
      protocol: TCP
      port: 80
      targetPort: http
      nodePort: 30081
```

```
kubectl apply -f loadbalancer.yaml
kubectl get svc whoami-loadbalancer
```

You should see something like:

```
NAME                  TYPE           CLUSTER-IP     EXTERNAL-IP   PORT(S)        AGE
whoami-loadbalancer   LoadBalancer   10.99.45.201   <pending>     80:30081/TCP   3s
```

The external IP is `<pending>` because minikube is not a cloud. Notice that the Service **also has a ClusterIP and a NodePort (30081)**, which shows how the types build on each other.

To simulate a cloud load balancer, run this in a **separate terminal**:

```
minikube tunnel
```

Back in the first terminal:

```
kubectl get svc whoami-loadbalancer
curl -s http://<EXTERNAL-IP> | grep Hostname
```

You should see something like:

```
NAME                  TYPE           CLUSTER-IP     EXTERNAL-IP    PORT(S)        AGE
whoami-loadbalancer   LoadBalancer   10.99.45.201   127.0.0.1      80:30081/TCP   1m

Hostname: whoami-6c9f9c7c8b-4vwlx
```

:::note
On Linux, `EXTERNAL-IP` is usually the Service's ClusterIP, for example `10.99.45.201`. On EKS, GKE or AKS it is a real public IP or hostname.
:::

### Step 6: Compare all of them

```
kubectl get svc -o wide
```

You should see something like:

```
NAME                  TYPE           CLUSTER-IP      EXTERNAL-IP   PORT(S)           SELECTOR
kubernetes            ClusterIP      10.96.0.1       <none>        443/TCP           <none>
whoami-clusterip      ClusterIP      10.106.77.120   <none>        80/TCP,9090/TCP   app=whoami
whoami-headless       ClusterIP      None            <none>        80/TCP            app=whoami
whoami-loadbalancer   LoadBalancer   10.99.45.201    127.0.0.1     80:30081/TCP      app=whoami
whoami-nodeport       NodePort       10.98.201.14    <none>        80:30080/TCP      app=whoami
```

Four Services, **one** set of Pods. A Pod can be selected by any number of Services.

## Cleanup

Run this from your lesson folder, then stop `minikube tunnel` with Ctrl+C:

```
kubectl delete -f .
```

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `Endpoints: <none>` | The selector doesn't match the Pod labels, or the Pods aren't Ready. Run `kubectl get pods --show-labels` |
| Connection refused | `targetPort` doesn't match the port the container listens on |
| `spec.ports[1].name: Required value` | Multi-port Services need a `name` on every port |
| `provided port is not in the valid range` | `nodePort` must be between 30000 and 32767 |
| `EXTERNAL-IP <pending>` forever | Normal outside the cloud. Use `minikube tunnel` or MetalLB |

## Check your understanding

1. Which Service type would you use for a PostgreSQL database used only by applications in the cluster?
2. Why must multi-port Services name their ports?
3. What does DNS return for a headless Service?
4. Why not create a LoadBalancer Service for each of your 30 microservices?

<details>
<summary>Answers</summary>

1. ClusterIP. Add a headless Service if it is a replicated StatefulSet.
2. So that every port can be identified unambiguously, for example by Ingress, Endpoints and monitoring tools.
3. The IP addresses of all ready Pods (and per-Pod records for StatefulSets), not one virtual IP.
4. Each one creates a paid cloud load balancer. Use a single LoadBalancer for an Ingress controller and ClusterIP for the applications.

</details>

## Key takeaways

- **ClusterIP** is internal and stable, and it load-balances through selector → endpoints → targetPort.
- **Multi-port** Services must name every port.
- A **headless** Service (`clusterIP: None`) makes DNS return Pod IPs. It is used with StatefulSets.
- **NodePort** opens a port between 30000 and 32767 on every node. It is good for testing.
- **LoadBalancer** adds a cloud load balancer on top of NodePort and ClusterIP. Use one, in front of Ingress.

**Next:** [Final Project and Cheat Sheet](../14-final-project/).

## Official documentation

- [Service](https://kubernetes.io/docs/concepts/services-networking/service/)
- [DNS for Services and Pods](https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/)
- [EndpointSlices](https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/)
- [Virtual IPs and Service proxies](https://kubernetes.io/docs/reference/networking/virtual-ips/)
