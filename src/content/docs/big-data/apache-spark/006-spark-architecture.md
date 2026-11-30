---
title: Spark Cluster Architecture
description: Understand Spark clusters, YARN resource management, worker nodes, containers and distributed execution.
---

Apache Spark is a distributed computing engine that processes large datasets across multiple machines.

A **Spark Cluster** is a group of interconnected machines that work together to execute distributed applications. Instead of processing an entire dataset on a single machine, Spark distributes computation across multiple worker nodes, enabling parallel processing.

When Spark runs on **Hadoop YARN**, YARN manages cluster resources, while Spark manages application execution.

## 1. Spark Cluster Overview

A typical Spark cluster running on YARN consists of the following components:

| Component | Responsibility |
|---|---|
| ResourceManager (RM) | Manages resources across the cluster |
| NodeManager (NM) | Manages containers on individual worker nodes |
| ApplicationMaster (AM) | Coordinates application-level resource allocation |
| Container | Provides allocated CPU and memory resources |
| Spark Driver | Coordinates Spark application execution |
| Spark Executors | Execute distributed tasks |

### Cluster Architecture on YARN

YARN follows a master–worker resource management architecture:

- **Master – ResourceManager:** Manages and allocates resources across the cluster.
- **Workers – NodeManagers:** Manage local resources and execute containers.
- **Application Components:** Spark Driver and Executors run inside allocated containers, depending on the deployment mode.

## 2. ResourceManager – Cluster-Level Resource Management

The YARN ResourceManager (RM) is the central resource management component of the cluster.

It coordinates with NodeManagers to track available resources and allocate them to applications.

**Key responsibilities:**

- Tracks available CPU and memory across worker nodes.
- Allocates resources to submitted applications.
- Schedules applications based on resource availability and scheduling policies.
- Coordinates container allocation.
- Manages application-level resource scheduling.

**Important:** The ResourceManager does not execute Spark tasks. It only manages cluster resources.

## 3. Worker Nodes – NodeManager

A Worker Node is a physical or virtual machine that contributes CPU and memory resources to the cluster.

Each worker node runs a YARN NodeManager (NM), which manages the resources and containers on that machine.

**Key responsibilities:**

- Launches and manages containers.
- Monitors container resource utilization.
- Reports node health and available resources to the ResourceManager.
- Monitors container execution and handles termination.

Worker nodes host Spark Executors and may also host the ApplicationMaster and Driver, depending on the deployment mode.

## 4. YARN Containers

A YARN container is a resource allocation on a worker node that provides the computing resources required to run an application process.

A container typically defines:

- **Memory:** Allocated memory for the process.
- **CPU:** Allocated virtual CPU cores.
- **Execution Environment:** Resources and configuration required to launch the process.

For example, YARN might allocate the following containers:

| Container | Memory | CPU Cores | Purpose |
|---|---:|---:|---|
| Container 1 | 2 GB | 1 | ApplicationMaster |
| Container 2 | 4 GB | 2 | Spark Executor |
| Container 3 | 4 GB | 2 | Spark Executor |
| Container 4 | 4 GB | 2 | Spark Executor |

The actual allocation depends on Spark configuration and available cluster resources.

**Important:** A YARN container is not necessarily a Docker container. It represents a resource allocation and execution environment managed by YARN.

## 5. ApplicationMaster

The ApplicationMaster (AM) is a YARN application-specific process responsible for coordinating resource allocation for an application.

Every YARN application has its own ApplicationMaster.

**Key responsibilities:**

- Registers the application with the ResourceManager.
- Requests resources for application execution.
- Negotiates container allocations.
- Coordinates container launches through NodeManagers.
- Monitors the application's resource allocation and lifecycle.

### ApplicationMaster vs Spark Driver

Although these components work together, they have different responsibilities:

| ApplicationMaster | Spark Driver |
|---|---|
| Part of YARN resource management | Part of Spark application execution |
| Requests and negotiates resources | Creates and schedules Spark jobs and tasks |
| Coordinates Executor container allocation | Coordinates Executor execution |
| Manages YARN application lifecycle | Manages Spark application lifecycle |

Their relationship depends on the deployment mode.

**YARN Cluster Mode:**

![Apache Spark Cluster Mode](./images/spark-cluster-mode.svg)
- The Spark Driver runs inside the ApplicationMaster container.
- The ApplicationMaster performs YARN resource coordination.
- The Driver coordinates Spark application execution.

**YARN Client Mode:**
![Apache Spark Client Mode](./images/spark-client-mode.svg)
- The Spark Driver runs in the client process, outside the YARN cluster.
- The ApplicationMaster runs inside a separate YARN container.
- The ApplicationMaster requests and coordinates Executor containers.

## 6. Spark Cluster Execution Flow

```mermaid
flowchart TD
    A["Spark Application Submission"] --> B["YARN ResourceManager"]
    B --> C["Allocate ApplicationMaster Container"]
    C --> D["Launch ApplicationMaster"]
    D --> E["Request Executor Resources"]
    E --> B
    B --> F["Allocate Executor Containers"]
    F --> G["Worker Node 1 - NodeManager"]
    F --> H["Worker Node 2 - NodeManager"]
    G --> I["Launch Spark Executor"]
    H --> J["Launch Spark Executor"]
    I --> K["Distributed Execution"]
    J --> K
```

The following sequence illustrates how a Spark application is deployed and executed on YARN.

1. **Application Submission:** The user submits a Spark application to YARN.
2. **ApplicationMaster Allocation:** The ResourceManager allocates a container for the ApplicationMaster.
3. **ApplicationMaster Launch:** A NodeManager launches the ApplicationMaster inside the allocated container.
4. **Resource Negotiation:** The ApplicationMaster registers with the ResourceManager and requests Executor resources.
5. **Container Allocation:** The ResourceManager allocates containers on available worker nodes.
6. **Executor Launch:** NodeManagers launch Spark Executors inside their allocated containers.
7. **Distributed Execution:** The Spark Driver schedules tasks, and Executors process data partitions in parallel.
8. **Application Completion:** Executors and application resources are released when execution finishes.

## 7. Key Takeaways

- **ResourceManager:** Manages cluster-wide resources.
- **NodeManager:** Manages containers on individual worker nodes.
- **Container:** Provides allocated CPU and memory for application processes.
- **ApplicationMaster:** Coordinates YARN resource allocation for an application.
- **Spark Driver:** Coordinates application execution and task scheduling.
- **Spark Executors:** Execute distributed tasks and process data.

**Remember:** YARN manages cluster resources and container allocation, whereas Spark manages distributed application execution.