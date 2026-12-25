---
title: Final Project and Cheat Sheet
description: Deploy a production-style MongoDB and Mongo Express application that combines namespaces, Secrets, ConfigMaps, a StatefulSet, persistent storage, probes and Ingress, then keep a kubectl, minikube and Helm cheat sheet at hand.
---

This final project combines everything from the course into one production-style deployment of the MongoDB and Mongo Express application. After the project you will find a cheat sheet of the commands you will use every day.

## Project goal

Deploy a **production-style** version of the MongoDB and Mongo Express application that uses **everything** you learned:

| Lesson | Concept used in the project |
| --- | --- |
| [Namespaces](../../phase-3-deploying-applications/08-namespaces/) | A dedicated **Namespace** `bitnoria` |
| [MongoDB and Mongo Express](../../phase-3-deploying-applications/07-project-mongodb-mongo-express/) | A **Secret** for credentials and a **ConfigMap** for the database address |
| [StatefulSets](../../phase-4-packaging-and-storage/12-statefulsets/) | MongoDB as a **StatefulSet** with a **headless Service** |
| [Volumes](../../phase-4-packaging-and-storage/11-volumes/) | **Persistent storage** through `volumeClaimTemplates` (dynamic provisioning) |
| [YAML configuration](../../phase-2-getting-started/06-yaml-configuration/) | **Labels and selectors**, resource **requests and limits**, a **readiness probe** |
| [Services](../13-services/) | A **ClusterIP** Service for the web UI (no NodePort or LoadBalancer) |
| [Ingress](../../phase-3-deploying-applications/09-ingress/) | **Ingress** at `http://admin.bitnoria.local` |

![Final project architecture inside the bitnoria namespace: the browser reaches the bitnoria-ingress Ingress, which routes to mongo-express-service and the mongo-express Deployment. Mongo Express connects to mongodb-0.mongodb-headless:27017, the mongodb-0 StatefulSet Pod, which stores data on PVC data-mongodb-0 provisioned by the standard StorageClass. A ConfigMap and a Secret configure the Pods.](../images/kubernetes-capstone-architecture.svg)

## Prerequisites

```
minikube status                       # cluster running
minikube addons enable ingress        # Ingress controller
```

## The manifests

Create a folder called `capstone` and save the six files below into it. They are numbered in the order they must be applied.

### Namespace

```yaml title="00-namespace.yaml"
apiVersion: v1
kind: Namespace
metadata:
  name: bitnoria
```

### Secret

The Secret uses `stringData`, so you can write plain text. Kubernetes encodes it for you.

```yaml title="01-secret.yaml"
apiVersion: v1
kind: Secret
metadata:
  name: mongodb-secret
  namespace: bitnoria
type: Opaque
stringData:                  # plain text here; Kubernetes stores it base64-encoded
  mongo-root-username: admin
  mongo-root-password: Bitnoria2026  # avoid @ : / in passwords used inside URLs
```

### ConfigMap

The ConfigMap points to the StatefulSet Pod's **stable DNS name**:

```yaml title="02-configmap.yaml"
apiVersion: v1
kind: ConfigMap
metadata:
  name: mongodb-configmap
  namespace: bitnoria
data:
  # Stable DNS name of the first StatefulSet Pod via the headless Service
  database_url: mongodb-0.mongodb-headless.bitnoria.svc.cluster.local
```

### MongoDB StatefulSet and headless Service

The StatefulSet sets resource requests and limits, a readiness probe and per-Pod storage:

```yaml title="03-mongodb-statefulset.yaml"
apiVersion: v1
kind: Service
metadata:
  name: mongodb-headless
  namespace: bitnoria
spec:
  clusterIP: None
  selector:
    app: mongodb
  ports:
    - name: mongo
      port: 27017
      targetPort: 27017
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: mongodb
  namespace: bitnoria
spec:
  serviceName: mongodb-headless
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
              name: mongo
          env:
            - name: MONGO_INITDB_ROOT_USERNAME
              valueFrom:
                secretKeyRef:
                  name: mongodb-secret
                  key: mongo-root-username
            - name: MONGO_INITDB_ROOT_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: mongodb-secret
                  key: mongo-root-password
          resources:
            requests:
              cpu: 100m
              memory: 256Mi
            limits:
              cpu: 500m
              memory: 512Mi
          readinessProbe:
            exec:
              command: ["mongosh", "--quiet", "--eval", "db.adminCommand('ping')"]
            initialDelaySeconds: 10
            periodSeconds: 10
          volumeMounts:
            - name: data
              mountPath: /data/db
  volumeClaimTemplates:
    - metadata:
        name: data
      spec:
        accessModes: ["ReadWriteOnce"]
        resources:
          requests:
            storage: 1Gi
```

:::note
A **readiness probe** controls when a Pod receives Service traffic. The Pod is added to the Service's endpoints only once the probe succeeds, which here means MongoDB answers `ping`.
:::

### Mongo Express Deployment and Service

```yaml title="04-mongo-express.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: mongo-express
  namespace: bitnoria
spec:
  replicas: 1
  selector:
    matchLabels:
      app: mongo-express
  template:
    metadata:
      labels:
        app: mongo-express
    spec:
      containers:
        - name: mongo-express
          image: mongo-express:1.0.2
          ports:
            - containerPort: 8081
          env:
            - name: ME_CONFIG_MONGODB_ADMINUSERNAME
              valueFrom:
                secretKeyRef:
                  name: mongodb-secret
                  key: mongo-root-username
            - name: ME_CONFIG_MONGODB_ADMINPASSWORD
              valueFrom:
                secretKeyRef:
                  name: mongodb-secret
                  key: mongo-root-password
            - name: ME_CONFIG_MONGODB_SERVER
              valueFrom:
                configMapKeyRef:
                  name: mongodb-configmap
                  key: database_url
            # Build the connection string from the variables above
            - name: ME_CONFIG_MONGODB_URL
              value: "mongodb://$(ME_CONFIG_MONGODB_ADMINUSERNAME):$(ME_CONFIG_MONGODB_ADMINPASSWORD)@$(ME_CONFIG_MONGODB_SERVER):27017/"
            - name: ME_CONFIG_BASICAUTH_USERNAME
              value: admin
            - name: ME_CONFIG_BASICAUTH_PASSWORD
              value: pass
          resources:
            requests:
              cpu: 50m
              memory: 128Mi
            limits:
              cpu: 250m
              memory: 256Mi
---
apiVersion: v1
kind: Service
metadata:
  name: mongo-express-service
  namespace: bitnoria
spec:
  selector:
    app: mongo-express
  ports:
    - name: http
      port: 8081
      targetPort: 8081
```

### Ingress

```yaml title="05-ingress.yaml"
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: bitnoria-ingress
  namespace: bitnoria
spec:
  ingressClassName: nginx
  rules:
    - host: admin.bitnoria.local
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: mongo-express-service
                port:
                  number: 8081
```

## Deploy everything with one command

`kubectl apply` on a folder processes the files in **alphabetical order**, which is why they are numbered. Run this from the folder that contains `capstone`:

```
kubectl apply -f capstone/
```

You should see something like:

```
namespace/bitnoria created
secret/mongodb-secret created
configmap/mongodb-configmap created
service/mongodb-headless created
statefulset.apps/mongodb created
deployment.apps/mongo-express created
service/mongo-express-service created
ingress.networking.k8s.io/bitnoria-ingress created
```

## Check that everything is running

```
kubectl get all,pvc,ingress -n bitnoria
```

After about 60 seconds, you should see something like:

```
NAME                                 READY   STATUS    RESTARTS   AGE
pod/mongo-express-6f7c9b8d4d-kx2pq   1/1     Running   0          60s
pod/mongodb-0                        1/1     Running   0          60s

NAME                            TYPE        CLUSTER-IP      EXTERNAL-IP   PORT(S)     AGE
service/mongo-express-service   ClusterIP   10.103.18.77    <none>        8081/TCP    60s
service/mongodb-headless        ClusterIP   None            <none>        27017/TCP   60s

NAME                            READY   UP-TO-DATE   AVAILABLE   AGE
deployment.apps/mongo-express   1/1     1            1           60s

NAME                                       DESIRED   CURRENT   READY   AGE
replicaset.apps/mongo-express-6f7c9b8d4d   1         1         1       60s

NAME                       READY   AGE
statefulset.apps/mongodb   1/1     60s

NAME                                   STATUS   VOLUME          CAPACITY   ACCESS MODES   STORAGECLASS
persistentvolumeclaim/data-mongodb-0   Bound    pvc-9c1e...     1Gi        RWO            standard

NAME                                         CLASS   HOSTS                  ADDRESS        PORTS
ingress.networking.k8s.io/bitnoria-ingress   nginx   admin.bitnoria.local   192.168.49.2   80
```

:::tip
If `mongo-express` restarted once or twice while `mongodb-0` was starting, that's fine. It retries until the database is ready.
:::

## Open it in the browser

Add an entry to your hosts file, as you did in the [Ingress lesson](../../phase-3-deploying-applications/09-ingress/):

```
192.168.49.2  admin.bitnoria.local     # Linux (use `minikube ip`)
127.0.0.1     admin.bitnoria.local     # macOS/Windows + run `minikube tunnel`
```

Open **http://admin.bitnoria.local** and log in with **admin / pass**. The Mongo Express dashboard appears.

## Prove the data persists

1. In the UI, create the database **`bitnoria`**, then the collection **`courses`**, then add the document `{ "title": "Kubernetes for Beginners" }`.
2. Delete the database Pod:

   ```
   kubectl delete pod mongodb-0 -n bitnoria
   kubectl get pod mongodb-0 -n bitnoria -w      # wait for 1/1 Running, then press Ctrl+C
   ```

3. Refresh the UI. **The `bitnoria` database and your document are still there.** `mongodb-0` came back with the **same name**, the **same DNS name** (so the ConfigMap is still correct) and the **same PVC**.

Check from the command line too:

```
kubectl exec -n bitnoria mongodb-0 -- mongosh -u admin -p Bitnoria2026 --quiet \
  --eval 'db.getSiblingDB("bitnoria").courses.find()'
```

You should see something like:

```
[ { _id: ObjectId('...'), title: 'Kubernetes for Beginners' } ]
```

## Cleanup

```
kubectl delete namespace bitnoria       # deletes everything inside it, including the PVC
```

## Stretch goals

1. **Turn it into a Helm chart:** package the `capstone` folder as a chart with values for the password, storage size and host. See [Helm](../../phase-4-packaging-and-storage/10-helm/).
2. **HTTPS:** add a TLS Secret and a `tls:` section to the Ingress, as shown in the [Ingress lesson](../../phase-3-deploying-applications/09-ingress/).
3. **ResourceQuota:** limit the `bitnoria` namespace to 4 Pods and 2 Gi of memory. See [Namespaces](../../phase-3-deploying-applications/08-namespaces/).
4. **Scale MongoDB to 3** and configure a replica set (`--replSet rs0` and `rs.initiate()`), or try the MongoDB Community Operator.

## Kubernetes cheat sheet

### Cluster and context

```
kubectl cluster-info
kubectl get nodes -o wide
kubectl config get-contexts
kubectl config use-context <ctx>
kubectl config set-context --current --namespace=<ns>
```

### Get, describe, explain

```
kubectl get pods|deploy|sts|svc|ing|cm|secret|pv|pvc [-n ns | -A] [-o wide|yaml|json]
kubectl get pods --show-labels -l app=web
kubectl describe <type> <name>
kubectl explain deployment.spec.strategy
kubectl api-resources
```

### Create, apply, delete

```
kubectl apply -f file.yaml | -f folder/
kubectl delete -f file.yaml
kubectl create deployment web --image=nginx --replicas=3
kubectl create configmap cfg --from-literal=k=v --from-file=app.conf
kubectl create secret generic s --from-literal=password=xyz
kubectl create deployment web --image=nginx --dry-run=client -o yaml > web.yaml   # generate YAML
```

### Deployments

```
kubectl scale deploy web --replicas=5
kubectl set image deploy/web nginx=nginx:1.27
kubectl rollout status|history|undo deploy/web
kubectl rollout restart deploy/web
```

### Debugging

```
kubectl logs <pod> [-c container] [-f] [--previous]
kubectl exec -it <pod> -- sh
kubectl port-forward svc/<svc> 8080:80
kubectl get events --sort-by=.lastTimestamp
kubectl run tmp -it --rm --image=busybox:1.36 --restart=Never -- sh   # throwaway debug Pod
kubectl top pods          # needs: minikube addons enable metrics-server
```

### Minikube

```
minikube start|stop|delete|status|ip|ssh|dashboard
minikube service <svc> [--url]
minikube tunnel
minikube addons enable ingress|metrics-server|dashboard
```

### Helm

```
helm repo add <name> <url> && helm repo update
helm install <rel> <chart> -f values.yaml --set k=v [-n ns --create-namespace]
helm upgrade --install <rel> <chart>
helm list -A ; helm history <rel> ; helm rollback <rel> <rev> ; helm uninstall <rel>
helm template <rel> ./chart ; helm lint ./chart
```

### DNS names

```
<service>                                   same namespace
<service>.<namespace>                       cross-namespace
<service>.<namespace>.svc.cluster.local     fully qualified
<pod>.<headless-svc>.<namespace>.svc.cluster.local   StatefulSet Pod
```

### Pod status: the first command to run

| Status | Run |
| --- | --- |
| `Pending` | `kubectl describe pod` and read the Events (resources, PVC, node selector) |
| `ImagePullBackOff` | Check the image name and tag, and `imagePullSecrets` |
| `CrashLoopBackOff` | `kubectl logs <pod> --previous` |
| `CreateContainerConfigError` | A ConfigMap or Secret, or one of its keys, is missing |
| `Running` but not `READY` | The readiness probe is failing. Run `kubectl describe pod` |

## Course complete

You now know how to:

- Explain the Kubernetes architecture and its core components.
- Run a local cluster and use kubectl confidently.
- Write Deployments, Services, ConfigMaps, Secrets, Ingress, PVs, PVCs, StorageClasses and StatefulSets.
- Organize a cluster with Namespaces.
- Package and deploy applications with Helm.
- Deploy a persistent, Ingress-exposed, multi-tier application.

### Where to go next

- **Production topics:** RBAC, NetworkPolicies, resource requests and limits, liveness, readiness and startup probes, and the HorizontalPodAutoscaler.
- **Managed Kubernetes:** deploy this project on EKS, GKE or AKS.
- **GitOps and CI/CD:** Argo CD or Flux, plus a pipeline that builds images and deploys Helm charts.
- **Observability:** Prometheus and Grafana (the `kube-prometheus-stack` Helm chart), and Loki for logs.
- **Certification:** CKAD (developer), then CKA (administrator), then CKS (security).

## Key takeaways

- A production-style application combines a Namespace, Secrets, ConfigMaps, a StatefulSet with a headless Service, persistent storage, probes, a ClusterIP Service and Ingress.
- Numbered manifest files let `kubectl apply -f folder/` create resources in the right order.
- A StatefulSet Pod keeps its name, DNS name and PVC across restarts, so configuration that points at it stays valid and data survives.
- Deleting the Namespace removes everything inside it in one step.

## Official documentation

- [Kubernetes documentation](https://kubernetes.io/docs/home/)
- [kubectl Quick Reference](https://kubernetes.io/docs/reference/kubectl/quick-reference/)
- [Configure Liveness, Readiness and Startup Probes](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/)
- [Resource Management for Pods and Containers](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)
