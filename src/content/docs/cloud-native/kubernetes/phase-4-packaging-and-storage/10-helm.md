---
title: "Helm: The Kubernetes Package Manager"
description: Use Helm 3 to install, upgrade and roll back charts, and build your own reusable chart with templates and values for multiple environments.
---

**Phase 4 – Packaging and Storage.** The goal of this phase is to package applications and keep their data safe. By the end you will be able to install and build Helm charts, persist data with PersistentVolumes, PersistentVolumeClaims and StorageClasses, and run stateful applications such as databases with StatefulSets.

In this lesson you will learn:

- What Helm and Helm **charts** are.
- How to use Helm as a **templating engine** with `values.yaml`.
- Three use cases for Helm.
- The structure of a chart.
- How to install, upgrade, roll back and uninstall **releases**.
- What changed from Helm 2 (Tiller) to Helm 3.

## Helm as a package manager

Deploying something like Elasticsearch or Prometheus by hand means writing a StatefulSet, ConfigMaps, Secrets, Services, RBAC users and permissions: easily 10 or more YAML files. Many people need exactly the same setup.

**Helm** is the **package manager for Kubernetes**, in the same way `apt`, `yum`, `brew` or `npm` are for other systems. It installs a whole application with one command.

A **Helm chart** is a **bundle of YAML files**, packaged and versioned, that you can:

- **Create** for your own apps.
- **Publish** to a Helm repository or an OCI registry.
- **Download and use** from others.

To find charts, browse **[Artifact Hub](https://artifacthub.io)** (the public chart index) or run `helm search hub <name>`.

Commonly used charts include databases (MongoDB, PostgreSQL, Redis), monitoring (Prometheus, Grafana), logging (Elasticsearch, Loki), ingress controllers, cert-manager and Argo CD.

Companies also run **private** repositories (Harbor, Artifactory, or ECR, ACR and GAR as OCI registries) to share charts internally.

## Helm as a templating engine

Imagine 10 microservices with almost identical Deployment and Service YAML. Only the name, image, version and ports differ.

Instead of copying YAML 10 times, write **one template** with placeholders and fill them from **values**:

```yaml title="templates/deployment.yaml"
metadata:
  name: {{ .Values.name }}
spec:
  containers:
    - name: {{ .Values.container.name }}
      image: {{ .Values.container.image }}
      ports:
        - containerPort: {{ .Values.container.port }}
```

```yaml title="values.yaml"
name: my-app
container:
  name: my-app-container
  image: my-app-image:1.0
  port: 9001
```

`.Values` is an object built from **`values.yaml`**, plus any `-f file.yaml`, plus `--set key=value` on the command line.

Templating is especially useful in **CI/CD pipelines**: the same templates, with values generated per build or per environment.

## Three use cases for Helm

1. **Install third-party software** in one command (`helm install my-redis bitnami/redis`).
2. **Template your own apps** so you don't repeat yourself across microservices.
3. **Deploy the same app to several environments.** Package it once, then install it to dev, staging and prod with different values files.

![One chart, many environments: the bitnoria-app chart is installed with values-dev.yaml to the dev cluster, values-staging.yaml to the staging cluster and values-prod.yaml to the prod cluster](../images/helm-one-chart-many-environments.svg)

## Chart structure

```text
mychart/
├── Chart.yaml          # metadata: name, version, description, dependencies
├── values.yaml         # DEFAULT values for the templates
├── charts/             # dependencies (sub-charts)
├── templates/          # the actual Kubernetes YAML templates
│   ├── deployment.yaml
│   ├── service.yaml
│   ├── _helpers.tpl    # reusable named template snippets
│   └── NOTES.txt       # message printed after install
└── .helmignore         # files to leave out of the package
```

When you run `helm install`, Helm combines **templates and values**, renders plain Kubernetes YAML, and sends it to the API server.

## Values injection: order of precedence

From lowest to highest priority:

1. `values.yaml` (the chart defaults)
2. `-f my-values.yaml`
3. `--set key=value`

```
helm install myapp ./mychart -f my-values.yaml --set replicaCount=5
```

Only the keys you override change. Everything else keeps its default.

## Release management: Helm 2 vs Helm 3

A **release** is one installed instance of a chart, with a name you choose. Each `upgrade` creates a new **revision**, and you can roll back to any earlier revision.

| | Helm 2 (obsolete) | Helm 3 (current) |
| --- | --- | --- |
| Architecture | Client and a **Tiller** server running inside the cluster | **Client only** |
| Security | Tiller had broad cluster permissions, a big security risk | Uses **your** kubeconfig and RBAC permissions |
| Release state | Stored by Tiller | Stored as **Secrets** in the release namespace |

:::note
Helm 2 reached end of life in 2020. **Use Helm 3.** If an older tutorial mentions `helm init` or Tiller, skip that part.
:::

## Hands-on lab

### Step 1: Install Helm 3

| OS | Command |
| --- | --- |
| macOS | `brew install helm` |
| Windows | `winget install Helm.Helm` or `choco install kubernetes-helm` |
| Linux | `curl https://raw.githubusercontent.com/helm/helm/main/scripts/get-helm-3 \| bash` |

```
helm version
```

You should see something like:

```text
version.BuildInfo{Version:"v3.15.2", GitCommit:"...", GitTreeState:"clean", GoVersion:"go1.22.4"}
```

### Step 2: Install a public chart

This lab uses **podinfo**, a small, well-maintained demo web app chart.

```
helm repo add podinfo https://stefanprodan.github.io/podinfo
helm repo update
helm search repo podinfo
```

You should see something like:

```text
"podinfo" has been added to your repositories
...Successfully got an update from the "podinfo" chart repository
Update Complete. ⎈Happy Helming!⎈

NAME             CHART VERSION   APP VERSION   DESCRIPTION
podinfo/podinfo  6.7.0           6.7.0         Podinfo Helm chart for Kubernetes
```

Look at the values you can configure **before** installing:

```
helm show values podinfo/podinfo | head -20
```

Install it with overridden values:

```
helm install my-podinfo podinfo/podinfo --set replicaCount=2 --set ui.message="Hello Bitnoria"
```

You should see something like:

```text
NAME: my-podinfo
LAST DEPLOYED: ...
NAMESPACE: default
STATUS: deployed
REVISION: 1
NOTES:
1. Get the application URL by running these commands:
  echo "Visit http://127.0.0.1:8080 to use your application"
  kubectl -n default port-forward deploy/my-podinfo 8080:9898
```

```
kubectl get pods
kubectl port-forward deploy/my-podinfo 8080:9898
# open http://localhost:8080: the UI says "Hello Bitnoria"
```

You should see something like:

```text
NAME                          READY   STATUS    RESTARTS   AGE
my-podinfo-6b9c7d7f5d-9kq4x   1/1     Running   0          20s
my-podinfo-6b9c7d7f5d-tzp2m   1/1     Running   0          20s
```

### Step 3: Manage the release lifecycle

```
helm list
helm upgrade my-podinfo podinfo/podinfo --set replicaCount=3 --set ui.message="Upgraded!"
helm history my-podinfo
```

You should see something like:

```text
NAME        NAMESPACE  REVISION  UPDATED   STATUS    CHART          APP VERSION
my-podinfo  default    1         ...       deployed  podinfo-6.7.0  6.7.0

Release "my-podinfo" has been upgraded. Happy Helming!
...
REVISION  UPDATED  STATUS      CHART          APP VERSION  DESCRIPTION
1         ...      superseded  podinfo-6.7.0  6.7.0        Install complete
2         ...      deployed    podinfo-6.7.0  6.7.0        Upgrade complete
```

Roll back:

```
helm rollback my-podinfo 1
kubectl get pods
```

You should see:

```text
Rollback was a success! Happy Helming!
```

You are back to **2** Pods, and `helm history` now shows revision 3 as "Rollback to 1".

Check where Helm 3 stores release state:

```
kubectl get secrets -l owner=helm
```

You should see something like:

```text
NAME                               TYPE                 DATA   AGE
sh.helm.release.v1.my-podinfo.v1   helm.sh/release.v1   1      5m
sh.helm.release.v1.my-podinfo.v2   helm.sh/release.v1   1      3m
sh.helm.release.v1.my-podinfo.v3   helm.sh/release.v1   1      1m
```

```
helm uninstall my-podinfo
```

You should see:

```text
release "my-podinfo" uninstalled
```

### Step 4: Build your own chart

Now build a chart called `bitnoria-webapp`. It deploys nginx with a custom HTML page from a ConfigMap, a Service and an optional Ingress. Create this folder layout:

```text
bitnoria-webapp/
├── Chart.yaml
├── values.yaml
├── .helmignore
└── templates/
    ├── _helpers.tpl
    ├── configmap.yaml
    ├── deployment.yaml
    ├── service.yaml
    ├── ingress.yaml
    └── NOTES.txt
```

:::tip
To scaffold a new chart from scratch, run `helm create mychart`. It generates a larger example chart you can trim down.
:::

```yaml title="bitnoria-webapp/Chart.yaml"
apiVersion: v2
name: bitnoria-webapp
description: A simple reusable web app chart from the Bitnoria Kubernetes course
type: application
version: 0.1.0        # version of the CHART
appVersion: "1.25"    # version of the APP it deploys
```

```yaml title="bitnoria-webapp/values.yaml"
# Default values for bitnoria-webapp.
# Override with:  --set key=value   or   -f my-values.yaml

replicaCount: 2

image:
  repository: nginx
  tag: "1.25"
  pullPolicy: IfNotPresent

containerPort: 80

service:
  type: ClusterIP
  port: 80

message: "Hello from a Helm chart!"

ingress:
  enabled: false
  host: webapp.bitnoria.local
```

```text title="bitnoria-webapp/.helmignore"
.git/
```

Named templates in `_helpers.tpl` keep names and labels consistent across every file:

```text title="bitnoria-webapp/templates/_helpers.tpl"
{{/* Full name: <release>-<chart> */}}
{{- define "webapp.fullname" -}}
{{- printf "%s-%s" .Release.Name .Chart.Name | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{/* Common labels */}}
{{- define "webapp.labels" -}}
app.kubernetes.io/name: {{ .Chart.Name }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version }}
{{- end -}}

{{/* Selector labels */}}
{{- define "webapp.selectorLabels" -}}
app.kubernetes.io/name: {{ .Chart.Name }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}
```

```yaml title="bitnoria-webapp/templates/configmap.yaml"
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ include "webapp.fullname" . }}-html
  labels:
    {{- include "webapp.labels" . | nindent 4 }}
data:
  index.html: |
    <html><body>
    <h1>{{ .Values.message }}</h1>
    <p>Release: {{ .Release.Name }} | Chart: {{ .Chart.Name }}-{{ .Chart.Version }}</p>
    </body></html>
```

```yaml title="bitnoria-webapp/templates/deployment.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ include "webapp.fullname" . }}
  labels:
    {{- include "webapp.labels" . | nindent 4 }}
spec:
  replicas: {{ .Values.replicaCount }}
  selector:
    matchLabels:
      {{- include "webapp.selectorLabels" . | nindent 6 }}
  template:
    metadata:
      labels:
        {{- include "webapp.selectorLabels" . | nindent 8 }}
      annotations:
        # Restart Pods automatically when the ConfigMap content changes
        checksum/config: {{ include (print $.Template.BasePath "/configmap.yaml") . | sha256sum }}
    spec:
      containers:
        - name: {{ .Chart.Name }}
          image: "{{ .Values.image.repository }}:{{ .Values.image.tag }}"
          imagePullPolicy: {{ .Values.image.pullPolicy }}
          ports:
            - containerPort: {{ .Values.containerPort }}
          volumeMounts:
            - name: html
              mountPath: /usr/share/nginx/html
      volumes:
        - name: html
          configMap:
            name: {{ include "webapp.fullname" . }}-html
```

```yaml title="bitnoria-webapp/templates/service.yaml"
apiVersion: v1
kind: Service
metadata:
  name: {{ include "webapp.fullname" . }}
  labels:
    {{- include "webapp.labels" . | nindent 4 }}
spec:
  type: {{ .Values.service.type }}
  selector:
    {{- include "webapp.selectorLabels" . | nindent 4 }}
  ports:
    - port: {{ .Values.service.port }}
      targetPort: {{ .Values.containerPort }}
```

The Ingress template is **conditional**. It is only rendered when `ingress.enabled` is `true`:

```yaml title="bitnoria-webapp/templates/ingress.yaml"
{{- if .Values.ingress.enabled }}
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: {{ include "webapp.fullname" . }}
  labels:
    {{- include "webapp.labels" . | nindent 4 }}
spec:
  ingressClassName: nginx
  rules:
    - host: {{ .Values.ingress.host }}
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: {{ include "webapp.fullname" . }}
                port:
                  number: {{ .Values.service.port }}
{{- end }}
```

```text title="bitnoria-webapp/templates/NOTES.txt"
🎉 {{ .Chart.Name }} deployed as release "{{ .Release.Name }}" in namespace "{{ .Release.Namespace }}".

Replicas: {{ .Values.replicaCount }}   Image: {{ .Values.image.repository }}:{{ .Values.image.tag }}

Test it:
  kubectl port-forward svc/{{ include "webapp.fullname" . }} 8080:{{ .Values.service.port }}
  curl http://localhost:8080
```

Built-in objects you can use in templates:

| Object | Example |
| --- | --- |
| `.Values` | `{{ .Values.replicaCount }}` |
| `.Release` | `{{ .Release.Name }}`, `{{ .Release.Namespace }}` |
| `.Chart` | `{{ .Chart.Name }}`, `{{ .Chart.Version }}` |
| Functions | `quote`, `default`, `upper`, `nindent`, `toYaml`, `sha256sum` |

### Step 5: Lint and render locally

Nothing is sent to the cluster in this step. Run these commands from the folder that contains `bitnoria-webapp/`:

```
helm lint ./bitnoria-webapp
helm template demo ./bitnoria-webapp --set replicaCount=1 | head -30
```

You should see something like:

```text
==> Linting ./bitnoria-webapp
[INFO] Chart.yaml: icon is recommended

1 chart(s) linted, 0 chart(s) failed

---
# Source: bitnoria-webapp/templates/configmap.yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: demo-bitnoria-webapp-html
  labels:
    app.kubernetes.io/name: bitnoria-webapp
    app.kubernetes.io/instance: demo
...
```

`helm template` is the best way to **debug** templates: you see exactly the YAML that would be applied.

### Step 6: Install to a dev environment with default values

```
helm install dev ./bitnoria-webapp
kubectl port-forward svc/dev-bitnoria-webapp 8080:80
curl http://localhost:8080
```

You should see something like:

```text
🎉 bitnoria-webapp deployed as release "dev" in namespace "default".
...
<html><body>
<h1>Hello from a Helm chart!</h1>
<p>Release: dev | Chart: bitnoria-webapp-0.1.0</p>
</body></html>
```

### Step 7: Install the same chart as prod with a values file

Create an override file next to the chart folder:

```yaml title="values-prod.yaml"
# Example override file for a "production" install
replicaCount: 3
message: "Bitnoria PRODUCTION"
service:
  type: NodePort
```

```
helm install prod ./bitnoria-webapp -f values-prod.yaml --namespace prod --create-namespace
kubectl get pods,svc -n prod
```

You should see something like:

```text
NAME                                        READY   STATUS    RESTARTS   AGE
pod/prod-bitnoria-webapp-7f8c9d6b5d-2xk9p   1/1     Running   0          15s
pod/prod-bitnoria-webapp-7f8c9d6b5d-8hj4q   1/1     Running   0          15s
pod/prod-bitnoria-webapp-7f8c9d6b5d-wq7zn   1/1     Running   0          15s

NAME                           TYPE       CLUSTER-IP     EXTERNAL-IP   PORT(S)        AGE
service/prod-bitnoria-webapp   NodePort   10.97.12.143   <none>        80:31456/TCP   15s
```

One chart, two environments, different configuration.

### Step 8: Package the chart for sharing

```
helm package ./bitnoria-webapp
```

You should see something like:

```text
Successfully packaged chart and saved it to: .../bitnoria-webapp-0.1.0.tgz
```

You can now push this `.tgz` to a chart repository or an OCI registry, for example `helm push bitnoria-webapp-0.1.0.tgz oci://registry.example.com/charts`.

### Cleanup

```
helm uninstall dev
helm uninstall prod -n prod
kubectl delete namespace prod
rm bitnoria-webapp-0.1.0.tgz
```

## Helm command summary

| Command | Purpose |
| --- | --- |
| `helm repo add NAME URL` / `helm repo update` | Add and refresh repositories |
| `helm search repo\|hub KEYWORD` | Find charts |
| `helm show values CHART` | See configurable values |
| `helm install RELEASE CHART [-f values.yaml] [--set k=v]` | Install |
| `helm upgrade [--install] RELEASE CHART` | Upgrade (or install if missing) |
| `helm list [-A]` | List releases |
| `helm history RELEASE` / `helm rollback RELEASE REV` | History and rollback |
| `helm uninstall RELEASE` | Remove |
| `helm create NAME` | Scaffold a chart |
| `helm lint` / `helm template` | Validate and render locally |
| `helm package` / `helm push` | Package and publish |

## Check your understanding

1. You install a chart with `-f values-prod.yaml --set replicaCount=5`, and `values-prod.yaml` sets `replicaCount: 3`. How many replicas do you get?
2. Where does Helm 3 store the history of a release?
3. How do you see the rendered YAML of a chart without installing it?

<details>
<summary>Answers</summary>

1. 5. `--set` has the highest priority, above `-f` files and the chart's `values.yaml`.
2. In Secrets of type `helm.sh/release.v1` in the release's namespace (`kubectl get secrets -l owner=helm`).
3. `helm template RELEASE CHART`. Add `-f` or `--set` to preview overrides.

</details>

## Key takeaways

- Helm is both a **package manager** (charts) and a **templating engine** (templates plus values).
- Override values with `-f` and `--set`. `--set` wins.
- Every install or upgrade is a **revision**, and `helm rollback` takes you back.
- **Helm 3 has no Tiller.** It uses your kubeconfig permissions and stores state in Secrets.

**Next:** [Persisting Data with Volumes](../11-volumes/).

## Official documentation

- [Helm documentation](https://helm.sh/docs/)
- [Charts](https://helm.sh/docs/topics/charts/)
- [Chart template guide](https://helm.sh/docs/chart_template_guide/)
- [Helm commands](https://helm.sh/docs/helm/)
