---
title: "Spark Submit – Running Applications on a Spark Cluster"
---

## What is Spark Submit?

`spark-submit` is a command-line utility used to submit and execute Spark applications on a cluster.

**It allows us to:**
- Submit Java, Scala, Python, and R applications.
- Specify the cluster manager.
- Configure driver and executor resources.
- Choose deployment mode.
- Pass application configurations and arguments.

### Basic Syntax

```
spark-submit \
  --class com.bitnoria.SparkApplication \
  --master <master-url> \
  --deploy-mode <client|cluster> \
  --driver-memory 2G \
  --executor-memory 4G \
  --executor-cores 2 \
  application.jar
```

## How Do You Run a Spark Job on a Cluster?

**Step 1: Develop the application**

Write your Spark application using Java, Scala, or Python.

**Step 2: Package the application**

For Java/Scala, generate a JAR file.

```
mvn clean package
```

**Step 3: Submit the application**

```
spark-submit \
  --class com.bitnoria.EmployeeAnalytics \
  --master spark://master-node:7077 \
  --deploy-mode cluster \
  --executor-memory 4G \
  --executor-cores 2 \
  target/EmployeeAnalytics.jar
```

**Step 4: Spark execution flow**

1. Submit application to cluster manager.
2. Allocate cluster resources.
3. Launch the Spark Driver.
4. Launch Executors on worker nodes.
5. Driver schedules tasks.
6. Executors process data in parallel.

## Where Is Your Spark Cluster?

A Spark cluster is a collection of machines that work together to execute distributed data-processing applications.

**Common environments:**

| Environment | Spark Platform |
|---|---|
| On-premises | Spark Standalone / YARN |
| AWS | Amazon EMR |
| GCP | Google Cloud Dataproc |
| Azure | Azure HDInsight / managed Spark platforms |
| Kubernetes | Spark on Kubernetes |

**Cluster Components:**

- **Master / Cluster Manager:** Manages resource allocation.
- **Worker Nodes:** Provide compute resources.
- **Driver:** Coordinates application execution.
- **Executors:** Execute tasks and process data.

## What Is Deploy Mode in Spark?

Deploy mode determines where the Spark Driver runs.

Spark supports two primary deployment modes:

### A. Client Mode

- Driver runs on the machine from which the application is submitted.
- Executors run on cluster worker nodes.
- Driver logs are available in the submission terminal.
- Suitable for development and debugging.

```
--deploy-mode client
```

![Client Mode](./images/spark-client-mode.svg)

### B. Cluster Mode

- Driver runs inside the cluster.
- Executors run on worker nodes.
- Driver logs are accessed through cluster management tools.
- Suitable for production workloads.

```
--deploy-mode cluster
```

![Cluster mode spark submit](./images/cluster-mode-spark.svg)

### Client Mode vs Cluster Mode

| Feature | Client | Cluster |
|---|---|---|
| Driver location | Submission machine | Cluster |
| Executors | Worker nodes | Worker nodes |
| Debugging | Easier | Requires cluster logs |
| Production usage | Less common | Common |
| Submission machine dependency | Must remain available for driver | Not required after submission |

## What Is Master in Spark Submit?

`--master` specifies the cluster manager or execution environment where Spark runs.

| Master | Description |
|---|---|
| `local` | Runs using one local thread. |
| `local[*]` | Uses all available logical CPU cores locally. |
| `spark://host:7077` | Spark Standalone cluster. |
| `yarn` | Hadoop YARN cluster. |
| `k8s://https://host:port` | Kubernetes cluster. |

### Examples

```
--master local[*]
```

```
--master spark://master-node:7077
```

```
--master yarn
```

**Remember:**
- `--master` → Where to run the application.
- `--deploy-mode` → Where to run the driver.

## How Do You Configure Memory and CPU?

Spark requires memory and CPU resources for the Driver and Executors.

| Configuration | Purpose |
|---|---|
| `--driver-memory` | Memory allocated to the Driver. |
| `--executor-memory` | Heap memory allocated to each Executor. |
| `--executor-cores` | CPU cores per Executor. |
| `--num-executors` | Number of Executors requested, where supported. |

### Example

```
spark-submit \
  --driver-memory 4G \
  --executor-memory 4G \
  --executor-cores 2 \
  --num-executors 4 \
  application.jar
```

### Why Do We Configure These?

- Avoid OutOfMemory errors.
- Improve parallel processing.
- Reduce excessive garbage collection.
- Avoid unnecessary disk spilling.
- Optimize cluster resource utilization.

**Example resource calculation:**

For 4 executors, each with 4 GB memory and 2 cores:

- Total executor heap memory = 16 GB.
- Total executor cores = 8.
- Number of executors = 4.

*Note: Additional memory overhead is required beyond executor heap memory.*

## How to Update Spark Configurations?

Spark configurations can be passed through `--conf`.

**Syntax:**

```
--conf spark.configuration.property=value
```

### A. Broadcast Join Threshold

**Configuration:**

```properties
spark.sql.autoBroadcastJoinThreshold
```

- Defines the maximum estimated table size considered for automatic broadcast joins.
- Default: 10 MB in commonly used Spark versions.
- Helps control automatic broadcast join selection.

**Increase threshold to 20 MB:**

```
--conf spark.sql.autoBroadcastJoinThreshold=20m
```

**Disable automatic broadcasting:**

```
--conf spark.sql.autoBroadcastJoinThreshold=-1
```

### B. Broadcast Timeout

**Configuration:**

```properties
spark.sql.broadcastTimeout
```

- Maximum time Spark waits for a broadcast exchange.
- Default: 300 seconds.
- Useful when broadcast operations take longer than expected.

**Increase timeout to 600 seconds:**

```
--conf spark.sql.broadcastTimeout=600
```

### C. Dynamic Memory / Resource Allocation

**Configuration:**

```properties
spark.dynamicAllocation.enabled
```

Dynamic Allocation automatically increases or decreases the number of executors based on workload requirements.

**Enable Dynamic Allocation:**

```bash
--conf spark.dynamicAllocation.enabled=true \
--conf spark.dynamicAllocation.minExecutors=2 \
--conf spark.dynamicAllocation.initialExecutors=4 \
--conf spark.dynamicAllocation.maxExecutors=10
```

**Important configurations:**

| Configuration | Purpose |
|---|---|
| `spark.dynamicAllocation.enabled` | Enables dynamic allocation. |
| `spark.dynamicAllocation.minExecutors` | Minimum executor count. |
| `spark.dynamicAllocation.initialExecutors` | Initial executor count. |
| `spark.dynamicAllocation.maxExecutors` | Maximum executor count. |
| `spark.dynamicAllocation.executorIdleTimeout` | Time before an idle executor is removed. |
| `spark.dynamicAllocation.schedulerBacklogTimeout` | Time before requesting additional executors for pending tasks. |

**Why use Dynamic Allocation?**

- Releases idle executors.
- Allocates additional executors when workload increases.
- Improves resource utilization.
- Helps multiple applications share cluster resources.

Note: Dynamic Allocation requires a compatible shuffle-preservation mechanism, such as shuffle tracking or an external shuffle service.

## Complete Spark Submit Example

```
spark-submit \
  --class com.bitnoria.EmployeeAnalytics \
  --master yarn \
  --deploy-mode cluster \
  --driver-memory 4G \
  --executor-memory 4G \
  --executor-cores 2 \
  --conf spark.dynamicAllocation.enabled=true \
  --conf spark.dynamicAllocation.minExecutors=2 \
  --conf spark.dynamicAllocation.initialExecutors=4 \
  --conf spark.dynamicAllocation.maxExecutors=10 \
  --conf spark.sql.autoBroadcastJoinThreshold=20m \
  --conf spark.sql.broadcastTimeout=600 \
  application.jar
```

## Quick Revision

| Question | Answer |
|---|---|
| What is spark-submit? | Utility to submit Spark applications. |
| What is master? | Specifies the cluster manager. |
| What is deploy mode? | Determines Driver location. |
| Client mode? | Driver runs on submission machine. |
| Cluster mode? | Driver runs inside the cluster. |
| Driver memory? | Memory allocated to Driver. |
| Executor memory? | Heap memory allocated to each Executor. |
| Executor cores? | CPU cores assigned to each Executor. |
| Dynamic Allocation? | Automatically adjusts executor count. |
| Broadcast threshold? | Maximum estimated table size for automatic broadcasting. |
| Broadcast timeout? | Maximum time allowed for broadcast exchange. |
| What is `--conf`? | Used to pass Spark configuration properties. |

## Key Takeaways

- `spark-submit` launches Spark applications.
- `--master` specifies the cluster manager.
- `--deploy-mode` determines Driver placement.
- Driver coordinates execution; Executors process data.
- Memory and CPU configurations control resource allocation.
- Dynamic Allocation adjusts executor count based on workload.
- `--conf` allows runtime configuration customization.

### Official References

- [Spark – Submitting Applications](https://spark.apache.org/docs/latest/submitting-applications.html)
- [Spark – Configuration](https://spark.apache.org/docs/latest/configuration.html)