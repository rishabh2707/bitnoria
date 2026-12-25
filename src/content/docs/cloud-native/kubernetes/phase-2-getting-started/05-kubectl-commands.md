---
title: Essential kubectl Commands
description: Create, edit, debug and delete Deployments with kubectl, see the Deployment, ReplicaSet and Pod layers in practice, and move to kubectl apply.
---

This lesson is hands-on. You need the running minikube cluster from the previous lesson.

## kubectl command structure

```
kubectl  <verb>   <resource-type>  [name]     [flags]
kubectl  get      pods             my-pod     -n default -o wide
kubectl  describe deployment       nginx-depl
kubectl  delete   service          my-svc
```

Common resource short names: `po` (pods), `deploy`, `rs` (replicasets), `svc` (services), `ns` (namespaces), `cm` (configmaps), `pv`, `pvc`, `ing` (ingress), `sts` (statefulsets).

## You don't create Pods directly

You *can* create a bare Pod, but in practice you almost always create a **Deployment**. It manages a **ReplicaSet**, which manages **Pods**, which run **containers**.

![Layers of abstraction: you edit the Deployment; it manages a ReplicaSet, which manages the Pods automatically](../images/kubernetes-deployment-replicaset-pod.svg)

## Step 1: Get the status of components

```
kubectl get nodes
kubectl get pods
kubectl get services
```

You should see something like:

```
NAME       STATUS   ROLES           AGE   VERSION
minikube   Ready    control-plane   10m   v1.30.0

No resources found in default namespace.

NAME         TYPE        CLUSTER-IP   EXTERNAL-IP   PORT(S)   AGE
kubernetes   ClusterIP   10.96.0.1    <none>        443/TCP   10m
```

The `kubernetes` Service is created by default and points to the API server.

## Step 2: Create a Deployment

```
kubectl create deployment nginx-depl --image=nginx
```

You should see:

```
deployment.apps/nginx-depl created
```

```
kubectl get deployment
kubectl get pod
```

The Pod shows `ContainerCreating` at first, then `Running` after a few seconds. You should see something like:

```
NAME         READY   UP-TO-DATE   AVAILABLE   AGE
nginx-depl   1/1     1            1           20s

NAME                          READY   STATUS    RESTARTS   AGE
nginx-depl-7c79c4bf97-x2kqz   1/1     Running   0          20s
```

## Step 3: See the layers of abstraction

```
kubectl get replicaset
```

You should see something like:

```
NAME                    DESIRED   CURRENT   READY   AGE
nginx-depl-7c79c4bf97   1         1         1       45s
```

Look at the names:

```
nginx-depl                   ← Deployment name
nginx-depl-7c79c4bf97        ← ReplicaSet = Deployment name + hash of the Pod template
nginx-depl-7c79c4bf97-x2kqz  ← Pod = ReplicaSet name + random ID
```

## Step 4: Edit the Deployment (a rolling update)

```
kubectl edit deployment nginx-depl
```

This opens the **live configuration** that Kubernetes generated, with many extra default fields. Find:

```yaml
    spec:
      containers:
      - image: nginx
```

Change it to `image: nginx:1.25`, then save and exit (`:wq` in vim).

You should see:

```
deployment.apps/nginx-depl edited
```

```
kubectl get pod
kubectl get replicaset
```

You should see something like:

```
NAME                          READY   STATUS    RESTARTS   AGE
nginx-depl-5c8bf76b5b-p7f9r   1/1     Running   0          15s

NAME                    DESIRED   CURRENT   READY   AGE
nginx-depl-5c8bf76b5b   1         1         1       15s
nginx-depl-7c79c4bf97   0         0         0       3m
```

**What happened:** The Deployment created a **new ReplicaSet** for the new template, started the new Pod, and then scaled the old ReplicaSet to 0. That is a **rolling update**. The old ReplicaSet is kept so you can roll back:

```
kubectl rollout history deployment nginx-depl
kubectl rollout undo deployment nginx-depl     # roll back to the previous version
```

:::tip
Set your preferred editor with `export KUBE_EDITOR="nano"` (or `code --wait`).
:::

## Step 5: Debug Pods

Create a MongoDB Deployment to have something to inspect:

```
kubectl create deployment mongo-depl --image=mongo:7.0
kubectl get pod
```

### Logs

Copy your Pod name from the output above:

```
kubectl logs mongo-depl-<hash>-<id>
```

MongoDB logs JSON lines. You should see one like this:

```
{"t":{"$date":"..."},"s":"I","c":"NETWORK","id":23016,"ctx":"listener","msg":"Waiting for connections","attr":{"port":27017,"ssl":"off"}}
```

### Describe

See events, the node, the IP and why a Pod is not starting:

```
kubectl describe pod mongo-depl-<hash>-<id>
```

At the bottom of the output you should see something like:

```
Events:
  Type    Reason     Age   From               Message
  ----    ------     ----  ----               -------
  Normal  Scheduled  60s   default-scheduler  Successfully assigned default/mongo-depl-6d6b7d8bdf-4kq2w to minikube
  Normal  Pulling    59s   kubelet            Pulling image "mongo:7.0"
  Normal  Pulled     30s   kubelet            Successfully pulled image "mongo:7.0"
  Normal  Created    30s   kubelet            Created container mongo
  Normal  Started    30s   kubelet            Started container mongo
```

:::note
The `Events` section is the **first place to look** when a Pod is stuck in `Pending`, `ImagePullBackOff` or `CrashLoopBackOff`.
:::

### Exec

Open a shell inside the container:

```
kubectl exec -it mongo-depl-<hash>-<id> -- /bin/bash
```

You should see something like:

```
root@mongo-depl-6d6b7d8bdf-4kq2w:/# mongosh --quiet --eval 'db.runCommand({ping:1})'
{ ok: 1 }
root@mongo-depl-6d6b7d8bdf-4kq2w:/# exit
```

:::tip
`kubectl logs deploy/mongo-depl` and `kubectl exec -it deploy/mongo-depl -- bash` pick a Pod for you, so you don't have to copy names.
:::

## Step 6: Delete Deployments

```
kubectl delete deployment mongo-depl
kubectl delete deployment nginx-depl
kubectl get pod
kubectl get replicaset
```

You should see:

```
deployment.apps "mongo-depl" deleted
deployment.apps "nginx-depl" deleted
No resources found in default namespace.
No resources found in default namespace.
```

Deleting the Deployment also deletes its ReplicaSets and Pods.

## Step 7: Work with configuration files

Typing every option on the command line doesn't scale. In practice you write a **YAML file** and run `kubectl apply`.

Create `nginx-deployment.yaml`:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: nginx-deployment
  labels:
    app: nginx
spec:
  replicas: 1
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

```
kubectl apply -f nginx-deployment.yaml
```

You should see:

```
deployment.apps/nginx-deployment created
```

Now change `replicas: 1` to `replicas: 2` in the file and apply again:

```
kubectl apply -f nginx-deployment.yaml
kubectl get pod
```

You should see something like:

```
deployment.apps/nginx-deployment configured

NAME                                READY   STATUS    RESTARTS   AGE
nginx-deployment-6b7f675859-8hqzn   1/1     Running   0          60s
nginx-deployment-6b7f675859-tw9cl   1/1     Running   0          4s
```

`apply` works out whether to **create** or **update** (`created` vs `configured`). This is the declarative approach from the first lesson.

Clean up:

```
kubectl delete -f nginx-deployment.yaml
```

## Command summary

| Task | Command |
| --- | --- |
| List resources | `kubectl get pods\|deploy\|rs\|svc\|all [-o wide]` |
| Create a Deployment | `kubectl create deployment NAME --image=IMAGE [--replicas=N]` |
| Edit live config | `kubectl edit deployment NAME` |
| Scale | `kubectl scale deployment NAME --replicas=3` |
| Change the image | `kubectl set image deployment/NAME CONTAINER=IMAGE:TAG` |
| Roll back | `kubectl rollout undo deployment/NAME` |
| Logs | `kubectl logs POD [-f] [-c CONTAINER] [--previous]` |
| Details and events | `kubectl describe pod POD` |
| Shell into a container | `kubectl exec -it POD -- /bin/sh` |
| Apply a file or folder | `kubectl apply -f FILE_OR_DIR` |
| Delete via file | `kubectl delete -f FILE` |
| Delete by name | `kubectl delete deployment NAME` |

## Troubleshooting

| Pod status | Meaning | Fix |
| --- | --- | --- |
| `ImagePullBackOff` / `ErrImagePull` | Image name or tag is wrong, or the registry is private | Check the image name and tag; add `imagePullSecrets` for a private registry |
| `CrashLoopBackOff` | The container starts and then exits repeatedly | `kubectl logs POD --previous` to see why it crashed |
| `Pending` | No node can fit the Pod | `kubectl describe pod` → Events (often insufficient CPU/memory) |
| `ContainerCreating` for a long time | Large image download, or a volume/Secret is missing | `kubectl describe pod` → Events |

## Exercise

1. Create a Deployment `web` with image `httpd:2.4` and 3 replicas, using only the CLI.
2. Scale it to 5 and watch with `kubectl get pods -w`.
3. Delete one Pod by hand. What happens, and why?
4. Delete the Deployment.

<details>
<summary>Show solution</summary>

```
kubectl create deployment web --image=httpd:2.4 --replicas=3
kubectl scale deployment web --replicas=5
kubectl get pods -w        # Ctrl+C to stop watching
kubectl delete pod <one-of-the-web-pods>
# A new Pod is created immediately: the ReplicaSet controller restores desired state (5)
kubectl delete deployment web
```

</details>

## Key takeaways

- `get`, `describe`, `logs` and `exec` are your everyday debugging tools.
- You manage **Deployments**. ReplicaSets and Pods are managed for you.
- Editing a Deployment creates a new ReplicaSet, which is a rolling update.
- Use **`kubectl apply -f`** with YAML files for everything real.

**Next:** [Kubernetes YAML Configuration Files](../06-yaml-configuration/).

## Official documentation

- [Command line tool (kubectl)](https://kubernetes.io/docs/reference/kubectl/)
- [kubectl quick reference](https://kubernetes.io/docs/reference/kubectl/quick-reference/)
- [Debug running Pods](https://kubernetes.io/docs/tasks/debug/debug-application/debug-running-pod/)
- [Performing a rolling update](https://kubernetes.io/docs/tutorials/kubernetes-basics/update/update-intro/)
