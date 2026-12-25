---
title: Kubernetes Ingress
description: Route external HTTP and HTTPS traffic into a Kubernetes cluster with Ingress rules and an Ingress controller, including host and path routing, a default backend and TLS.
---

In this lesson you will learn:

- Why Ingress is better than an external Service for production.
- How to write Ingress rules for **hosts** and **paths**.
- What an **Ingress Controller** is and why you need one.
- Where traffic enters a cloud cluster compared with a bare-metal cluster.
- How to configure Ingress in minikube, including a **default backend**, **path and host routing** and **TLS**.

## External Service vs Ingress

Without Ingress, users reach your app through an external Service on a node IP and port, such as `http://192.168.49.2:30000`. This works for testing, but end users want `https://my-app.com`, not an IP and port.

With Ingress, the browser calls `https://my-app.com`, the Ingress routes the request to the app's Service, and the Service forwards it to the Pods. The app's Service becomes **internal** (ClusterIP). Ingress handles the domain, paths and HTTPS.

![External Service vs Ingress: without Ingress the browser calls a NodePort or LoadBalancer Service by IP and port; with Ingress the browser calls https://my-app.com, the Ingress routes to an internal ClusterIP Service, which forwards to the Pods](../images/kubernetes-external-service-vs-ingress.svg)

## Example: External Service vs Ingress YAML

**External Service:**

```yaml
apiVersion: v1
kind: Service
metadata:
  name: myapp-external-service
spec:
  selector:
    app: myapp
  type: LoadBalancer
  ports:
    - protocol: TCP
      port: 8080
      targetPort: 8080
      nodePort: 30010
```

**Ingress and internal Service:**

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: myapp-ingress
spec:
  ingressClassName: nginx
  rules:
    - host: myapp.com                  # 1. requests for this domain...
      http:                            # 2. ...over HTTP (the protocol to the Service, not the browser)
        paths:
          - path: /                    # 3. ...for this URL path...
            pathType: Prefix
            backend:
              service:
                name: myapp-internal-service   # 4. ...go to this Service
                port:
                  number: 8080
---
apiVersion: v1
kind: Service
metadata:
  name: myapp-internal-service
spec:
  selector:
    app: myapp
  ports:                               # no type = ClusterIP, no nodePort
    - protocol: TCP
      port: 8080
      targetPort: 8080
```

Rules for `host`:

- It must be a **valid domain name**.
- DNS for that domain must point to the **entry point of your cluster** (the Ingress controller's IP, or a load balancer in front of it).

`pathType` values:

- `Prefix`: matches the path and everything under it (`/shop`, `/shop/cart`).
- `Exact`: matches only that exact path.
- `ImplementationSpecific`: behavior depends on the controller.

## The Ingress Controller

An **Ingress resource is only a set of rules.** Something has to read those rules and route traffic. That is the **Ingress Controller**:

- A Pod (or set of Pods) running in your cluster.
- It watches all Ingress resources, applies their rules, and does the actual routing.
- It is the **entry point** for HTTP(S) traffic into the cluster.

Popular controllers: **ingress-nginx** (Kubernetes community), Traefik, HAProxy, Contour, Kong, AWS Load Balancer Controller and GKE Ingress. See the [full list](https://kubernetes.io/docs/concepts/services-networking/ingress-controllers/).

:::note
The newer **Gateway API** (`Gateway`, `HTTPRoute`) is the successor to Ingress with richer routing. The concepts you learn here carry over directly.
:::

## Where traffic enters: cloud vs bare metal

![Cluster entry point: on a cloud provider the browser reaches a cloud load balancer created for you, which forwards to the Ingress controller; on bare metal a proxy server with a public IP is the only entry and forwards to the Ingress controller, then the Service and the Pods](../images/kubernetes-ingress-cloud-vs-bare-metal.svg)

**Cloud (EKS, GKE, AKS):** the cloud creates a load balancer automatically in front of the Ingress controller. You get an entry point with almost no setup.

**Bare metal or on-premises:** you have to provide an entry point yourself. Options:

- An external **proxy server** (hardware or software, such as HAProxy or nginx) with a public IP, which forwards to the Ingress controller. The cluster nodes stay private, which is the most secure option.
- **MetalLB**, which gives you LoadBalancer Services on bare metal.
- NodePort or hostNetwork on the controller (simple, but less flexible).

## Hands-on lab: Ingress on minikube

### Step 1: Install the Ingress controller (ingress-nginx)

```
minikube addons enable ingress
```

You should see something like:

```text
💡  ingress is an addon maintained by Kubernetes. For any concerns contact minikube on GitHub.
    ▪ Using image registry.k8s.io/ingress-nginx/controller:v1.10.1
    ▪ Using image registry.k8s.io/ingress-nginx/kube-webhook-certgen:v1.4.1
🔎  Verifying ingress addon...
🌟  The 'ingress' addon is enabled
```

```
kubectl get pods -n ingress-nginx
```

Wait until the controller is `Running`. You should see something like:

```text
NAME                                        READY   STATUS      RESTARTS   AGE
ingress-nginx-admission-create-x7d9l        0/1     Completed   0          60s
ingress-nginx-admission-patch-2kq5m         0/1     Completed   0          60s
ingress-nginx-controller-768f948f8f-6zgmt   1/1     Running     0          60s
```

### Step 2: Expose the Kubernetes Dashboard through Ingress

```
minikube addons enable dashboard
kubectl get all -n kubernetes-dashboard
```

You should see something like:

```text
NAME                                             READY   STATUS    RESTARTS   AGE
pod/dashboard-metrics-scraper-b5fc48f67-9z4tw    1/1     Running   0          40s
pod/kubernetes-dashboard-779776cb65-ht5sd        1/1     Running   0          40s

NAME                                TYPE        CLUSTER-IP      PORT(S)    AGE
service/dashboard-metrics-scraper   ClusterIP   10.99.17.170    8000/TCP   40s
service/kubernetes-dashboard        ClusterIP   10.110.236.95   80/TCP     40s
```

The dashboard Service is **internal only**. Create an Ingress for it:

```yaml title="dashboard-ingress.yaml"
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: dashboard-ingress
  namespace: kubernetes-dashboard     # same namespace as the Service
spec:
  ingressClassName: nginx
  rules:
    - host: dashboard.com
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: kubernetes-dashboard
                port:
                  number: 80
```

```
kubectl apply -f dashboard-ingress.yaml
kubectl get ingress -n kubernetes-dashboard --watch
```

The ADDRESS appears after about 30 seconds (press Ctrl+C to stop watching). You should see something like:

```text
NAME                CLASS   HOSTS           ADDRESS        PORTS   AGE
dashboard-ingress   nginx   dashboard.com                  80      5s
dashboard-ingress   nginx   dashboard.com   192.168.49.2   80      35s
```

### Step 3: Map the domain to the cluster (local DNS)

There is no real DNS for `dashboard.com` yet, so add an entry to your **hosts file**.

| OS | Hosts file | IP to use |
| --- | --- | --- |
| **Linux** | `/etc/hosts` | The output of `minikube ip` (for example `192.168.49.2`) |
| **macOS / Windows (Docker driver)** | macOS: `/etc/hosts` · Windows: `C:\Windows\System32\drivers\etc\hosts` (edit as Administrator) | `127.0.0.1`, and run **`minikube tunnel`** in a separate terminal |

Add these lines:

```text
# Linux example
192.168.49.2  dashboard.com bitnoria.local shop.bitnoria.local blog.bitnoria.local secure.bitnoria.local

# macOS/Windows example
127.0.0.1     dashboard.com bitnoria.local shop.bitnoria.local blog.bitnoria.local secure.bitnoria.local
```

On macOS and Windows only, keep this running in a separate terminal (it may ask for your password):

```
minikube tunnel
```

You should see something like:

```text
✅  Tunnel successfully started
📌  NOTE: Please do not close this terminal as this process must stay alive for the tunnel to be accessible ...
❗  The service/ingress dashboard-ingress requires privileged ports to be exposed: [80 443]
🔑  sudo permission will be asked for it.
🏃  Starting tunnel for service dashboard-ingress.
```

Now open **http://dashboard.com** in your browser. The Kubernetes Dashboard loads.

### Step 4: The default backend

```
kubectl describe ingress dashboard-ingress -n kubernetes-dashboard
```

You should see something like:

```text
Name:             dashboard-ingress
Namespace:        kubernetes-dashboard
Address:          192.168.49.2
Ingress Class:    nginx
Default backend:  <default>
Rules:
  Host           Path  Backends
  ----           ----  --------
  dashboard.com
                 /   kubernetes-dashboard:80 (10.244.0.15:9090)
```

Requests that match **no rule** go to the **default backend**. With ingress-nginx, that is a plain `404 Not Found` page:

```
curl -i http://dashboard.com/ -H "Host: does-not-exist.com"
```

You should see something like:

```text
HTTP/1.1 404 Not Found
...
<center><h1>404 Not Found</h1></center>
<hr><center>nginx</center>
```

To show a **custom error page**, add `spec.defaultBackend` pointing to your own Service:

```yaml
spec:
  defaultBackend:
    service:
      name: custom-404-service
      port:
        number: 80
```

### Step 5: Routing use cases

![Ingress routing: the browser calls my-app.com, the Ingress applies host and path rules, sending path / to my-app-service and path /api to api-service, each forwarding to its own Pods](../images/kubernetes-ingress-routing.svg)

Deploy two demo apps, `shop` and `blog`. Each one uses `hashicorp/http-echo` to return a line of text:

```yaml title="apps.yaml"
# Two tiny demo web apps used to test Ingress routing.
# hashicorp/http-echo simply returns the text passed in -text.
apiVersion: apps/v1
kind: Deployment
metadata:
  name: shop
spec:
  replicas: 1
  selector:
    matchLabels:
      app: shop
  template:
    metadata:
      labels:
        app: shop
    spec:
      containers:
        - name: shop
          image: hashicorp/http-echo:1.0
          args: ["-text=Welcome to the Bitnoria SHOP", "-listen=:5678"]
          ports:
            - containerPort: 5678
---
apiVersion: v1
kind: Service
metadata:
  name: shop-service
spec:
  selector:
    app: shop
  ports:
    - port: 80
      targetPort: 5678
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: blog
spec:
  replicas: 1
  selector:
    matchLabels:
      app: blog
  template:
    metadata:
      labels:
        app: blog
    spec:
      containers:
        - name: blog
          image: hashicorp/http-echo:1.0
          args: ["-text=Welcome to the Bitnoria BLOG", "-listen=:5678"]
          ports:
            - containerPort: 5678
---
apiVersion: v1
kind: Service
metadata:
  name: blog-service
spec:
  selector:
    app: blog
  ports:
    - port: 80
      targetPort: 5678
```

```
kubectl apply -f apps.yaml
kubectl get pods
```

You should see something like:

```text
NAME                    READY   STATUS    RESTARTS   AGE
blog-6c9f7b8d9-4vtrm    1/1     Running   0          10s
shop-7d4b9c8f5-qk2ld    1/1     Running   0          10s
```

#### Use case 1: one domain, multiple paths

Route `bitnoria.local/shop` and `bitnoria.local/blog` to different Services:

```yaml title="path-ingress.yaml"
# Use case 1: ONE host, MULTIPLE paths
#   bitnoria.local/shop -> shop-service
#   bitnoria.local/blog -> blog-service
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: path-ingress
spec:
  ingressClassName: nginx
  rules:
    - host: bitnoria.local
      http:
        paths:
          - path: /shop
            pathType: Prefix
            backend:
              service:
                name: shop-service
                port:
                  number: 80
          - path: /blog
            pathType: Prefix
            backend:
              service:
                name: blog-service
                port:
                  number: 80
```

```
kubectl apply -f path-ingress.yaml
curl http://bitnoria.local/shop
curl http://bitnoria.local/blog
```

You should see:

```text
Welcome to the Bitnoria SHOP
Welcome to the Bitnoria BLOG
```

#### Use case 2: multiple sub-domains

Route `shop.bitnoria.local` and `blog.bitnoria.local` to different Services:

```yaml title="host-ingress.yaml"
# Use case 2: MULTIPLE sub-domains (hosts)
#   shop.bitnoria.local -> shop-service
#   blog.bitnoria.local -> blog-service
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: host-ingress
spec:
  ingressClassName: nginx
  rules:
    - host: shop.bitnoria.local
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: shop-service
                port:
                  number: 80
    - host: blog.bitnoria.local
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: blog-service
                port:
                  number: 80
```

```
kubectl apply -f host-ingress.yaml
curl http://shop.bitnoria.local
curl http://blog.bitnoria.local
```

You should see:

```text
Welcome to the Bitnoria SHOP
Welcome to the Bitnoria BLOG
```

### Step 6: Configure a TLS certificate (HTTPS)

Create a self-signed certificate. In production you would use a real certificate authority, usually automated with **cert-manager** and Let's Encrypt.

```
openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
  -keyout tls.key -out tls.crt -subj "/CN=secure.bitnoria.local"

kubectl create secret tls bitnoria-tls --cert=tls.crt --key=tls.key
```

You should see:

```text
secret/bitnoria-tls created
```

The Secret created this way has `type: kubernetes.io/tls` with the keys `tls.crt` and `tls.key`. As YAML it looks like this:

```yaml
apiVersion: v1
kind: Secret
metadata:
  name: bitnoria-tls
  namespace: default          # must be the SAME namespace as the Ingress
type: kubernetes.io/tls
data:
  tls.crt: <base64-encoded cert>
  tls.key: <base64-encoded key>
```

Reference it from the Ingress:

```yaml title="tls-ingress.yaml"
# Use case 3: HTTPS with a TLS certificate
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: tls-ingress
spec:
  ingressClassName: nginx
  tls:
    - hosts:
        - secure.bitnoria.local
      secretName: bitnoria-tls
  rules:
    - host: secure.bitnoria.local
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: shop-service
                port:
                  number: 80
```

```
kubectl apply -f tls-ingress.yaml
curl -k https://secure.bitnoria.local
curl -kv https://secure.bitnoria.local 2>&1 | grep "subject:"
```

You should see something like:

```text
Welcome to the Bitnoria SHOP
*  subject: CN=secure.bitnoria.local
```

The `-k` flag tells curl to accept the self-signed certificate. A browser shows a warning for the same reason.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Ingress `ADDRESS` stays empty | The controller isn't running: `kubectl get pods -n ingress-nginx` |
| `curl: Could not resolve host` | The hosts file entry is missing or misspelled |
| Connection timeout on macOS/Windows | `minikube tunnel` isn't running, or the hosts file points to `minikube ip` instead of `127.0.0.1` |
| `503 Service Temporarily Unavailable` | The backend Service has no endpoints. Check the selector and labels |
| `404` for a valid host | Wrong `path` or `pathType`, or the Ingress is in a different namespace from the Service |
| Ingress ignored | `ingressClassName: nginx` is missing and there is no default IngressClass |

### Cleanup

```
kubectl delete -f tls-ingress.yaml -f host-ingress.yaml -f path-ingress.yaml -f apps.yaml -f dashboard-ingress.yaml
kubectl delete secret bitnoria-tls
rm tls.key tls.crt
# Remove the entries you added to your hosts file
```

## Check your understanding

1. You created an Ingress, but its `ADDRESS` column stays empty. What is the most likely cause?
2. Which Service type should the app behind an Ingress use?
3. In which namespace must the TLS Secret live?

<details>
<summary>Answers</summary>

1. No Ingress controller is running (or `ingressClassName` doesn't match one). An Ingress is only rules; the controller applies them.
2. `ClusterIP`. The Ingress is the only entry point, so the app Service stays internal.
3. In the same namespace as the Ingress that references it.

</details>

## Key takeaways

- **Ingress is the rules. The Ingress Controller applies them.** You need both.
- Behind Ingress, app Services stay internal (**ClusterIP**).
- Route by **host** (sub-domains) and by **path**, and add HTTPS with a `kubernetes.io/tls` Secret in the same namespace.
- In the cloud you get a load balancer automatically. On bare metal you provide the entry point.

**Next:** [Helm: The Kubernetes Package Manager](../../phase-4-packaging-and-storage/10-helm/).

## Official documentation

- [Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/)
- [Ingress controllers](https://kubernetes.io/docs/concepts/services-networking/ingress-controllers/)
- [Set up Ingress on Minikube with the NGINX Ingress Controller](https://kubernetes.io/docs/tasks/access-application-cluster/ingress-minikube/)
- [Gateway API](https://kubernetes.io/docs/concepts/services-networking/gateway/)
