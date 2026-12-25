---
title: Persisting Data with Volumes
description: Learn how PersistentVolumes, PersistentVolumeClaims and StorageClasses give Pods durable storage, mount ConfigMaps and Secrets as files, and prove that MongoDB data survives a Pod restart.
---

In the MongoDB project, your data disappeared when the Pod restarted. This lesson fixes that. You will learn how Kubernetes separates *requesting* storage from *providing* it, and you will prove that data survives a Pod being deleted.

## The problem

**By default, Kubernetes provides no data persistence.** Container file systems are ephemeral: when a container restarts, anything it wrote is gone.

Real data needs storage that meets three requirements:

1. It **does not depend on the Pod lifecycle**, so it survives restarts and rescheduling.
2. It is **available on every node**, because the Pod may restart on a different one.
3. It **survives a node or cluster crash**, which means it lives outside the cluster.

Storage is also useful for other things, such as a directory for application config files or uploaded files shared between Pods.

## PersistentVolume (PV)

A **PersistentVolume** is a piece of storage in the cluster. It is a cluster-wide resource created from real physical storage:

- The backend can be a local disk on a node, an NFS server, or cloud storage such as AWS EBS, GCP Persistent Disk or Azure Disk.
- Kubernetes only provides the **interface**. You decide which storage backend to use, and you are responsible for it: backups, replication and availability.
- PVs are **not namespaced**. They are available to the whole cluster.

```yaml
apiVersion: v1
kind: PersistentVolume
metadata:
  name: mongo-pv
spec:
  capacity:
    storage: 1Gi
  accessModes:
    - ReadWriteOnce
  persistentVolumeReclaimPolicy: Retain
  storageClassName: manual
  hostPath:              # the storage backend (here, a local node directory)
    path: /data/mongo-pv
```

A cloud-backed PV uses a CSI driver instead of `hostPath`:

```yaml
spec:
  csi:
    driver: ebs.csi.aws.com
    volumeHandle: vol-0abcd1234ef567890
```

**Access modes** describe how the volume can be mounted:

| Mode | Short | Meaning |
| --- | --- | --- |
| ReadWriteOnce | RWO | Read-write by **one node** |
| ReadOnlyMany | ROX | Read-only by many nodes |
| ReadWriteMany | RWX | Read-write by many nodes (NFS, EFS, CephFS) |
| ReadWriteOncePod | RWOP | Read-write by **one Pod** only |

The **reclaim policy** decides what happens after the PVC is deleted:

- `Retain` keeps the data, and an administrator cleans it up by hand.
- `Delete` deletes the underlying storage. This is the default for dynamic provisioning.

## Local vs remote volumes

| | Local (`hostPath`, `local`) | Remote (NFS, EBS, PD, Azure Disk) |
| --- | --- | --- |
| Tied to one node? | **Yes** | No |
| Survives a node crash? | **No** | Yes |
| Use for | Learning, caches, node-local workloads | **Databases and real data** |

:::tip
For database persistence, always use remote storage. `hostPath` is fine for learning on minikube, but the data is lost if the node goes away.
:::

## Who creates PVs, and when?

There are two roles:

- The **Kubernetes administrator** sets up and maintains the cluster and the storage.
- The **Kubernetes user or developer** deploys applications.

The administrator provisions the storage (an NFS server, cloud disks) and creates PVs **before** the applications that use them are deployed. The developer then **claims** storage with a PVC.

## PersistentVolumeClaim (PVC)

Applications don't reference PVs directly. They create a **claim** ("I need 1 Gi, RWO"), and Kubernetes binds it to a matching PV.

```yaml
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: mongo-pvc
spec:
  storageClassName: manual
  accessModes:
    - ReadWriteOnce
  resources:
    requests:
      storage: 1Gi
```

The Pod then references the **PVC**, not the PV:

```yaml
spec:
  containers:
    - name: mongodb
      image: mongo:7.0
      volumeMounts:
        - name: mongo-storage
          mountPath: /data/db
  volumes:
    - name: mongo-storage
      persistentVolumeClaim:
        claimName: mongo-pvc
```

:::caution
A PVC is **namespaced**. It must be in the **same namespace** as the Pod that uses it.
:::

## Levels of abstraction

![Storage layers: a Pod uses a PVC, the PVC is bound to a PersistentVolume, and the PV is backed by actual storage such as NFS, AWS EBS or a local disk. A StorageClass can create PVs on demand.](../images/kubernetes-volume-abstraction.svg)

Why so many layers? Developers don't care *where* the data is stored. They just ask for "1 Gi, fast, RWO". They never need to know the NFS server address or the cloud disk ID.

## ConfigMap and Secret as volumes

ConfigMaps and Secrets can be **mounted as files**. This is useful for config files such as `nginx.conf`, `prometheus.yml` or `mosquitto.conf`, and for certificates.

- They are **local** volumes created by Kubernetes, not by PVs or PVCs.
- Each key becomes a **file**, and the value becomes the file's content.
- Updates to the ConfigMap are synced to mounted files automatically, after a short delay. Environment variables are **not** updated.

There is also **`emptyDir`**: an empty, temporary directory that lives as long as the Pod. It is good for scratch space and for sharing files between containers in the same Pod.

:::note
A single Pod can mount **many volumes of different types** at the same time, for example a ConfigMap at `/etc/config`, a Secret at `/etc/certs`, and a PVC at `/data`.
:::

## StorageClass: dynamic provisioning

With hundreds of applications, administrators can't create PVs by hand. A **StorageClass** creates PVs **automatically** when a PVC asks for them.

```yaml
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: aws-fast
provisioner: ebs.csi.aws.com      # which storage backend
parameters:
  type: gp3
  iops: "3000"
reclaimPolicy: Delete
volumeBindingMode: WaitForFirstConsumer
```

The flow becomes: the Pod uses a PVC with `storageClassName: aws-fast`, the StorageClass creates a PV, and the PV is backed by a new EBS disk.

Most clusters have a **default StorageClass**, so a PVC without `storageClassName` gets dynamic storage automatically.

## Hands-on lab

Create a working folder for this lesson and save each YAML file below into it.

### Lab A: Static PV and PVC with MongoDB

#### 1. Create the PV and PVC

```yaml title="01-pv-pvc-static.yaml"
# STATIC provisioning: the admin creates the PV, the user claims it with a PVC.
apiVersion: v1
kind: PersistentVolume
metadata:
  name: mongo-pv
spec:
  capacity:
    storage: 1Gi
  accessModes:
    - ReadWriteOnce
  persistentVolumeReclaimPolicy: Retain
  storageClassName: manual
  hostPath:                 # local disk on the node - for learning ONLY
    path: /data/mongo-pv
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: mongo-pvc
spec:
  storageClassName: manual   # must match the PV
  accessModes:
    - ReadWriteOnce
  resources:
    requests:
      storage: 1Gi
```

```
kubectl apply -f 01-pv-pvc-static.yaml
kubectl get pv,pvc
```

You should see something like:

```
persistentvolume/mongo-pv created
persistentvolumeclaim/mongo-pvc created

NAME                        CAPACITY   ACCESS MODES   RECLAIM POLICY   STATUS   CLAIM               STORAGECLASS
persistentvolume/mongo-pv   1Gi        RWO            Retain           Bound    default/mongo-pvc   manual

NAME                              STATUS   VOLUME     CAPACITY   ACCESS MODES   STORAGECLASS
persistentvolumeclaim/mongo-pvc   Bound    mongo-pv   1Gi        RWO            manual
```

`STATUS` is `Bound`, which means the claim found a matching PV.

#### 2. Deploy MongoDB using the PVC

```yaml title="02-mongo-with-volume.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: mongodb
spec:
  replicas: 1
  strategy:
    type: Recreate          # never run 2 MongoDB Pods on the same volume at once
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
          volumeMounts:
            - name: mongo-storage
              mountPath: /data/db       # where MongoDB writes its data
      volumes:
        - name: mongo-storage
          persistentVolumeClaim:
            claimName: mongo-pvc
```

```
kubectl apply -f 02-mongo-with-volume.yaml
kubectl rollout status deployment mongodb
```

You should see something like:

```
deployment.apps/mongodb created
deployment "mongodb" successfully rolled out
```

#### 3. Write some data

```
kubectl exec -it deploy/mongodb -- mongosh --quiet --eval '
  db = db.getSiblingDB("bitnoria");
  db.students.insertOne({name: "Asha", course: "Kubernetes"});
  db.students.find()'
```

You should see something like:

```
[ { _id: ObjectId('66a1f...'), name: 'Asha', course: 'Kubernetes' } ]
```

#### 4. Delete the Pod

```
kubectl delete pod -l app=mongodb
kubectl get pods -w     # wait for the new Pod to be Running, then press Ctrl+C
```

You should see something like:

```
pod "mongodb-6d8f9b7c5-xk2lp" deleted
NAME                      READY   STATUS              RESTARTS   AGE
mongodb-6d8f9b7c5-pq8zt   0/1     ContainerCreating   0          2s
mongodb-6d8f9b7c5-pq8zt   1/1     Running             0          5s
```

#### 5. Read the data from the new Pod

```
kubectl exec -it deploy/mongodb -- mongosh --quiet --eval '
  db.getSiblingDB("bitnoria").students.find()'
```

You should see something like:

```
[ { _id: ObjectId('66a1f...'), name: 'Asha', course: 'Kubernetes' } ]
```

The data survived. A brand-new Pod mounted the same PV.

Optionally, look at the files on the minikube node:

```
minikube ssh -- ls /data/mongo-pv
```

You should see MongoDB data files such as `WiredTiger`, `collection-*.wt`, `index-*.wt` and `journal`.

### Lab B: Dynamic provisioning with a StorageClass

First, look at the StorageClass that minikube ships with:

```
kubectl get storageclass
```

You should see something like:

```
NAME                 PROVISIONER                RECLAIMPOLICY   VOLUMEBINDINGMODE   AGE
standard (default)   k8s.io/minikube-hostpath   Delete          Immediate           3h
```

Now create your own StorageClass and a PVC that uses it. No PV is written by hand:

```yaml title="03-storageclass-dynamic.yaml"
# DYNAMIC provisioning: the PVC asks a StorageClass, which creates the PV automatically.
# Minikube already ships a default StorageClass named "standard".
# This shows how you would define your own:
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: bitnoria-fast
provisioner: k8s.io/minikube-hostpath   # on AWS: ebs.csi.aws.com, GKE: pd.csi.storage.gke.io
reclaimPolicy: Delete
volumeBindingMode: Immediate
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: dynamic-pvc
spec:
  storageClassName: bitnoria-fast
  accessModes:
    - ReadWriteOnce
  resources:
    requests:
      storage: 500Mi
```

```
kubectl apply -f 03-storageclass-dynamic.yaml
kubectl get pvc dynamic-pvc
kubectl get pv
```

You should see something like:

```
storageclass.storage.k8s.io/bitnoria-fast created
persistentvolumeclaim/dynamic-pvc created

NAME          STATUS   VOLUME                                     CAPACITY   ACCESS MODES   STORAGECLASS
dynamic-pvc   Bound    pvc-3f1b2c9e-8a7d-4e21-9c55-1b2d3e4f5a6b   500Mi      RWO            bitnoria-fast

NAME                                       CAPACITY   RECLAIM POLICY   STATUS   CLAIM                 STORAGECLASS
mongo-pv                                   1Gi        Retain           Bound    default/mongo-pvc     manual
pvc-3f1b2c9e-8a7d-4e21-9c55-1b2d3e4f5a6b   500Mi      Delete           Bound    default/dynamic-pvc   bitnoria-fast
```

A PV named `pvc-<uid>` was **created automatically** by the StorageClass.

### Lab C: ConfigMap and Secret as files

```yaml title="04-configmap-secret-volume.yaml"
# ConfigMap and Secret mounted as FILES inside a container
apiVersion: v1
kind: ConfigMap
metadata:
  name: app-config-file
data:
  app.properties: |
    app.name=Bitnoria
    app.theme=dark
    app.max-users=100
---
apiVersion: v1
kind: Secret
metadata:
  name: app-secret-file
type: Opaque
stringData:                 # stringData = plain text, Kubernetes base64-encodes it for you
  api-key.txt: "super-secret-api-key-123"
---
apiVersion: v1
kind: Pod
metadata:
  name: config-volume-demo
spec:
  containers:
    - name: app
      image: busybox:1.36
      command: ["sh", "-c", "sleep 3600"]
      volumeMounts:
        - name: config
          mountPath: /etc/config
          readOnly: true
        - name: secret
          mountPath: /etc/secret
          readOnly: true
        - name: scratch
          mountPath: /tmp/scratch
  volumes:
    - name: config
      configMap:
        name: app-config-file
    - name: secret
      secret:
        secretName: app-secret-file
    - name: scratch
      emptyDir: {}            # temporary, lives as long as the Pod
```

```
kubectl apply -f 04-configmap-secret-volume.yaml
kubectl wait --for=condition=Ready pod/config-volume-demo
kubectl exec config-volume-demo -- ls /etc/config /etc/secret
kubectl exec config-volume-demo -- cat /etc/config/app.properties
kubectl exec config-volume-demo -- cat /etc/secret/api-key.txt
```

You should see something like:

```
/etc/config:
app.properties

/etc/secret:
api-key.txt

app.name=Bitnoria
app.theme=dark
app.max-users=100

super-secret-api-key-123
```

Each key became a file. Notice that the Secret is **decoded** inside the container.

To test live updates, change `app.theme=dark` to `app.theme=light` in the YAML, apply it again, wait up to 60 seconds, and `cat` the file again. It updates without a Pod restart.

## Cleanup

Run this from your lesson folder:

```
kubectl delete -f .
# The "Retain" policy kept the data on the node. Remove it manually:
minikube ssh -- sudo rm -rf /data/mongo-pv
```

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| PVC stuck in `Pending` | No matching PV (size, accessMode or storageClassName mismatch), or no default StorageClass. Run `kubectl describe pvc` |
| Pod `Pending` with "unbound PersistentVolumeClaims" | Fix the PVC first |
| `Multi-Attach error` | An RWO volume is being used by Pods on two nodes. Use `strategy: Recreate` or a StatefulSet |
| Data lost after `kubectl delete pvc` | The reclaim policy was `Delete`. Use `Retain` for important data |

## Key takeaways

- A **PV** is the storage (cluster-wide), a **PVC** is the request (namespaced), and a **StorageClass** creates PVs automatically.
- The chain is Pod → PVC → PV → real storage. Developers only deal with PVCs.
- Use **remote** storage for databases. Local `hostPath` is for learning only.
- ConfigMaps and Secrets can be mounted as **files**, and those files update live.

**Next:** [Deploying Stateful Apps with StatefulSets](../12-statefulsets/).

## Official documentation

- [Persistent Volumes](https://kubernetes.io/docs/concepts/storage/persistent-volumes/)
- [Storage Classes](https://kubernetes.io/docs/concepts/storage/storage-classes/)
- [Volumes](https://kubernetes.io/docs/concepts/storage/volumes/)
- [Configure a Pod to use a PersistentVolume for storage](https://kubernetes.io/docs/tasks/configure-pod-container/configure-persistent-volume-storage/)
