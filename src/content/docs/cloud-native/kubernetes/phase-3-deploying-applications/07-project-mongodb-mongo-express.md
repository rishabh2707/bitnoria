---
title: "Project: MongoDB and Mongo Express"
description: Deploy a two-tier application on Kubernetes with MongoDB and Mongo Express, wired together with a Secret, a ConfigMap and internal and external Services.
---

**Phase 3 – Deploying Applications.** The goal of this phase is to deploy and organize real applications. By the end you will have deployed a database with a web UI using Secrets, ConfigMaps and Services, grouped resources into namespaces, and routed external traffic into the cluster with Ingress.

Time to build a real two-tier application. You will deploy a **MongoDB database** and **Mongo Express**, a web-based admin UI for MongoDB, and connect them the way production apps are connected.

In this lesson you will:

- Create a **Secret** and use it for credentials.
- Create a **ConfigMap** and use it for the database address.
- Expose a database with an **internal Service**.
- Expose a web app with an **external Service**.
- Debug how components connect inside the cluster.

## Architecture

![Project architecture: the browser reaches mongo-express-service (external LoadBalancer, nodePort 30000), which routes to the mongo-express Pod; mongo-express connects through the internal mongodb-service to the mongodb Pod. The ConfigMap supplies the database URL and the Secret supplies the credentials](../images/kubernetes-mongodb-mongo-express-architecture.svg)

**The request flow:** the browser calls the external Service, which forwards to the Mongo Express Pod. Mongo Express connects to the internal Service (whose DNS name comes from the ConfigMap), which forwards to the MongoDB Pod. Both Pods authenticate with credentials from the Secret.

You will create **4 files** in this order:

| # | File | Contains |
| --- | --- | --- |
| 1 | `mongo-secret.yaml` | Secret: DB username and password |
| 2 | `mongo.yaml` | MongoDB Deployment and internal Service |
| 3 | `mongo-configmap.yaml` | ConfigMap: DB server address |
| 4 | `mongo-express.yaml` | Mongo Express Deployment and external Service |

:::caution
**Order matters.** A Secret or ConfigMap must exist **before** a Pod that references it is created. Otherwise the Pod is stuck in `CreateContainerConfigError`.
:::

Start from a clean cluster:

```
kubectl get all
```

You should see only `service/kubernetes` listed.

## Step 1: Create the Secret

Secret values must be **base64-encoded**:

```
echo -n 'username' | base64
echo -n 'password' | base64
```

You should see:

```text
dXNlcm5hbWU=
cGFzc3dvcmQ=
```

:::caution
Always use `echo -n`. Without `-n`, a trailing newline is encoded too and the password will silently be wrong.
:::

```yaml title="mongo-secret.yaml"
apiVersion: v1
kind: Secret
metadata:
  name: mongodb-secret
type: Opaque
data:
  # echo -n 'username' | base64
  mongo-root-username: dXNlcm5hbWU=
  # echo -n 'password' | base64
  mongo-root-password: cGFzc3dvcmQ=
```

```
kubectl apply -f mongo-secret.yaml
kubectl get secret
```

You should see something like:

```text
secret/mongodb-secret created

NAME             TYPE     DATA   AGE
mongodb-secret   Opaque   2      5s
```

:::tip
The same Secret can be created imperatively: `kubectl create secret generic mongodb-secret --from-literal=mongo-root-username=username --from-literal=mongo-root-password=password`.
:::

:::danger
**Never commit real Secrets to Git.** This file is for learning only.
:::

## Step 2: MongoDB Deployment and internal Service

Check the [mongo image on Docker Hub](https://hub.docker.com/_/mongo): it listens on port **27017**, and the environment variables `MONGO_INITDB_ROOT_USERNAME` and `MONGO_INITDB_ROOT_PASSWORD` create the admin user.

`mongo.yaml` holds two objects in one file, separated by `---`:

```yaml title="mongo.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: mongodb-deployment
  labels:
    app: mongodb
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
          env:
            - name: MONGO_INITDB_ROOT_USERNAME
              valueFrom:
                secretKeyRef:
                  name: mongodb-secret         # Secret name
                  key: mongo-root-username     # key inside the Secret
            - name: MONGO_INITDB_ROOT_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: mongodb-secret
                  key: mongo-root-password
---
apiVersion: v1
kind: Service
metadata:
  name: mongodb-service
spec:
  selector:
    app: mongodb
  ports:
    - protocol: TCP
      port: 27017
      targetPort: 27017
```

No `type` is set, so the Service is **ClusterIP (internal)**. That is exactly what a database needs.

```
kubectl apply -f mongo.yaml
kubectl get all
```

You should see something like:

```text
deployment.apps/mongodb-deployment created
service/mongodb-service created

NAME                                      READY   STATUS    RESTARTS   AGE
pod/mongodb-deployment-6f9d8b8c5d-qz7lm   1/1     Running   0          40s

NAME                      TYPE        CLUSTER-IP     EXTERNAL-IP   PORT(S)     AGE
service/kubernetes        ClusterIP   10.96.0.1      <none>        443/TCP     1h
service/mongodb-service   ClusterIP   10.98.121.15   <none>        27017/TCP   40s

NAME                                 READY   UP-TO-DATE   AVAILABLE   AGE
deployment.apps/mongodb-deployment   1/1     1            1           40s

NAME                                            DESIRED   CURRENT   READY   AGE
replicaset.apps/mongodb-deployment-6f9d8b8c5d   1         1         1       40s
```

Check that the Service is attached to the Pod:

```
kubectl describe service mongodb-service | grep Endpoints
kubectl get pod -o wide
```

The Endpoint IP should match the Pod IP. You should see something like:

```text
Endpoints:         10.244.0.12:27017

NAME                                  READY   STATUS    IP            NODE
mongodb-deployment-6f9d8b8c5d-qz7lm   1/1     Running   10.244.0.12   minikube
```

## Step 3: Create the ConfigMap

The database address is simply the **Service name**. Cluster DNS resolves it.

```yaml title="mongo-configmap.yaml"
apiVersion: v1
kind: ConfigMap
metadata:
  name: mongodb-configmap
data:
  database_url: mongodb-service
```

```
kubectl apply -f mongo-configmap.yaml
```

You should see:

```text
configmap/mongodb-configmap created
```

## Step 4: Mongo Express Deployment and external Service

The [mongo-express image](https://hub.docker.com/_/mongo-express) listens on **8081** and reads its connection settings from `ME_CONFIG_*` environment variables.

```yaml title="mongo-express.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: mongo-express
  labels:
    app: mongo-express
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
            # 1) Read the DB credentials from the Secret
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
            # 2) Read the DB host (Service name) from the ConfigMap
            - name: ME_CONFIG_MONGODB_SERVER
              valueFrom:
                configMapKeyRef:
                  name: mongodb-configmap
                  key: database_url
            # 3) Build the connection string from the variables above
            #    $(VAR) expands env vars defined earlier in this list
            - name: ME_CONFIG_MONGODB_URL
              value: "mongodb://$(ME_CONFIG_MONGODB_ADMINUSERNAME):$(ME_CONFIG_MONGODB_ADMINPASSWORD)@$(ME_CONFIG_MONGODB_SERVER):27017/"
            # 4) Login for the mongo-express web UI itself
            - name: ME_CONFIG_BASICAUTH_USERNAME
              value: admin
            - name: ME_CONFIG_BASICAUTH_PASSWORD
              value: pass
---
apiVersion: v1
kind: Service
metadata:
  name: mongo-express-service
spec:
  selector:
    app: mongo-express
  type: LoadBalancer          # makes it an EXTERNAL Service
  ports:
    - protocol: TCP
      port: 8081
      targetPort: 8081
      nodePort: 30000         # port opened on the node (range 30000-32767)
```

What makes this Service **external**:

- `type: LoadBalancer` gives it an external IP. On a cloud provider this creates a real cloud load balancer.
- `nodePort` is the port opened on every node's IP. It must be in the range **30000–32767**.

:::note
Mongo Express 1.x has a built-in default for `ME_CONFIG_MONGODB_URL` that points at a host named `mongo`. Setting the URL explicitly, as above, makes sure it connects to `mongodb-service`.
:::

```
kubectl apply -f mongo-express.yaml
kubectl get pod
kubectl logs deploy/mongo-express
```

You should see something like:

```text
deployment.apps/mongo-express created
service/mongo-express-service created

NAME                                  READY   STATUS    RESTARTS   AGE
mongo-express-5bcd46fcff-9gq8w        1/1     Running   0          30s
mongodb-deployment-6f9d8b8c5d-qz7lm   1/1     Running   0          8m

Welcome to mongo-express 1.0.2
------------------------
Mongo Express server listening at http://0.0.0.0:8081
Server is open to allow connections from anyone (0.0.0.0)
```

If the logs show `Could not connect to database`, MongoDB was probably still starting. Mongo Express retries, or you can run `kubectl rollout restart deploy/mongo-express`.

## Step 5: Open the app in your browser

```
kubectl get service
```

You should see something like:

```text
NAME                    TYPE           CLUSTER-IP      EXTERNAL-IP   PORT(S)          AGE
kubernetes              ClusterIP      10.96.0.1       <none>        443/TCP          1h
mongo-express-service   LoadBalancer   10.104.53.200   <pending>     8081:30000/TCP   1m
mongodb-service         ClusterIP      10.98.121.15    <none>        27017/TCP        9m
```

Notice:

- `ClusterIP` Services have **no external IP**.
- The LoadBalancer shows `8081:30000`: Service port 8081, node port 30000.
- `EXTERNAL-IP` is `<pending>` because minikube has no cloud load balancer.

Ask minikube to open it:

```
minikube service mongo-express-service
```

You should see something like:

```text
|-----------|-----------------------|-------------|---------------------------|
| NAMESPACE |         NAME          | TARGET PORT |            URL            |
|-----------|-----------------------|-------------|---------------------------|
| default   | mongo-express-service |        8081 | http://192.168.49.2:30000 |
|-----------|-----------------------|-------------|---------------------------|
🎉  Opening service default/mongo-express-service in default browser...
```

:::note
On macOS and Windows with the Docker driver, minikube opens a tunnel and prints a `127.0.0.1:<random-port>` URL. **Keep that terminal open** while you use the app.
:::

Your browser opens. Log in with **`admin` / `pass`**, and you will see the Mongo Express dashboard listing the databases `admin`, `config` and `local`.

**Test the full chain:** create a database named `bitnoria-db` in the UI and add a collection `students`. Each click travels from the browser to `mongo-express-service`, then the mongo-express Pod, then `mongodb-service`, and finally the mongodb Pod.

:::tip
An alternative to `minikube service` is `minikube tunnel`. Run it in a separate terminal and it assigns a real `EXTERNAL-IP` to LoadBalancer Services.
:::

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `CreateContainerConfigError` | The Secret or ConfigMap is missing, or a key name is misspelled | Run `kubectl describe pod` and read the Events; apply the Secret and ConfigMap first |
| Mongo Express keeps restarting | It cannot reach the DB | Check that `database_url` equals the Service name; check `kubectl get endpoints mongodb-service` |
| `Authentication failed` | Base64 included a newline, or MongoDB was initialized with old credentials | Re-encode with `echo -n`; delete and recreate the mongodb Deployment |
| Browser can't connect | Tunnel closed | Keep the `minikube service` terminal open |

## Cleanup

```
kubectl delete -f mongo-express.yaml -f mongo-configmap.yaml -f mongo.yaml -f mongo-secret.yaml
```

:::caution
All data you created in MongoDB is gone, because the Pod used no volume. You will fix that in [Persisting Data with Volumes](../../phase-4-packaging-and-storage/11-volumes/).
:::

## Check your understanding

1. Change `database_url` in the ConfigMap to a wrong value and re-apply. Does Mongo Express notice by itself? What do you need to do?
2. Decode the Secret from the command line.

<details>
<summary>Answers</summary>

1. No. Environment variables are read only when the container **starts**. Run `kubectl rollout restart deployment mongo-express` to pick up ConfigMap changes. Mongo Express then fails, which proves it.
2. `kubectl get secret mongodb-secret -o jsonpath='{.data.mongo-root-password}' | base64 --decode`

</details>

## Key takeaways

- Pods reference configuration with `secretKeyRef` and `configMapKeyRef`.
- Apps reach a database through its **Service name** (DNS), never through a Pod IP.
- **Internal** means ClusterIP (the default). **External** means `LoadBalancer` or `NodePort`, with a `nodePort` in 30000–32767.
- Create Secrets and ConfigMaps **before** the Deployments that use them.

**Next:** [Organizing Components with Namespaces](../08-namespaces/).

## Official documentation

- [Secrets](https://kubernetes.io/docs/concepts/configuration/secret/)
- [ConfigMaps](https://kubernetes.io/docs/concepts/configuration/configmap/)
- [Define dependent environment variables](https://kubernetes.io/docs/tasks/inject-data-application/define-interdependent-environment-variables/)
- [Service types](https://kubernetes.io/docs/concepts/services-networking/service/#publishing-services-service-types)
