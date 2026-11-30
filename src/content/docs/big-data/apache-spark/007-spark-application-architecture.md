---
title: Spark Application Architecture
description: Understand Spark Core, APIs, PySpark internals, Driver, Executors and distributed task execution.
---

A Spark application follows a distributed execution model in which a central coordinating process manages multiple distributed execution processes.

The two most important components are:

- **Driver:** Coordinates the execution of a Spark application.
- **Executors:** Execute tasks and process data across the cluster.

The Driver communicates with Executors, schedules tasks, monitors execution and coordinates the completion of jobs.

## Spark Application Architecture Overview

A typical Spark application consists of the following components:

1. Spark Core Engine
2. Spark APIs
3. Application Driver
4. Executors
5. Cluster Manager

### Spark Core Engine

Spark Core is the fundamental execution engine of Apache Spark.

It provides the underlying distributed computing capabilities used by other Spark libraries and APIs.

**Responsibilities:**

- Distributed task scheduling and execution.
- Memory management and data caching.
- Fault tolerance through lineage information.
- Shuffle management.
- Communication between distributed processes.
- Resource coordination with the cluster manager.

Spark SQL, Structured Streaming, MLlib and GraphX build on Spark's underlying execution capabilities.

## Spark APIs

Spark provides APIs in multiple programming languages, allowing developers to build distributed applications using their preferred language.

The primary APIs include:

| API | Description |
|---|---|
| Scala API | Native API for Spark, since Spark is primarily implemented in Scala |
| Java API | Enables Spark application development using Java |
| Python API (PySpark) | Provides Python interfaces to Spark functionality |
| R API (SparkR) | Enables distributed data processing using R |

These APIs allow developers to use Spark functionality without directly implementing distributed execution logic.

### How PySpark Works Internally

Spark is primarily implemented in Scala and runs on the Java Virtual Machine (JVM).

PySpark provides a Python interface to Spark's underlying JVM-based execution engine.

The interaction can be understood through three components:

**1. Python API**

- Developers write Spark applications using Python.
- PySpark provides interfaces such as SparkSession and DataFrame.
- Python commands are translated into operations understood by Spark.

**2. Py4J Communication Layer**

- Py4J enables communication between the Python process and JVM.
- It allows Python applications to invoke JVM-based Spark functionality.
- The JVM handles Spark execution planning and coordination.

**3. Spark Core (JVM)**

- Executes distributed workloads.
- Schedules tasks across Executors.
- Manages memory, shuffle operations and fault tolerance.

For Python UDFs, Python worker processes execute user-defined Python functions on Executor nodes.

**Important:** PySpark does not execute Spark Core inside Python. Python provides the programming interface, while the underlying Spark engine performs distributed execution on the JVM.

## Application Driver

The Driver is the central coordinating process of a Spark application.

It is responsible for translating application operations into executable tasks and coordinating their execution across available Executors.

Every Spark application has its own Driver.

**Responsibilities:**

- Creates SparkSession and SparkContext.
- Converts application operations into execution plans.
- Creates and schedules jobs.
- Divides jobs into stages.
- Divides stages into tasks.
- Assigns tasks to available Executors.
- Monitors execution and handles failures.
- Coordinates application completion.

### Job, Stage and Task

Spark organizes distributed execution using three important concepts.

**Job**

A Job is created when an action is triggered on a DataFrame or RDD.

Examples include:
- count()
- collect()
- save()

**Stage**

A Job is divided into multiple stages based on shuffle boundaries.

A shuffle occurs when data needs to be redistributed across partitions.

**Task**

A Task is the smallest unit of execution in a Spark stage.

Each task processes a partition of data and runs on an Executor.

For example, consider a DataFrame containing 100 million records distributed across 100 partitions.

When an action triggers execution, Spark may create a job with multiple stages, each containing tasks corresponding to its partitions.

The Driver coordinates the execution of these tasks across Executors.

## Executors

An Executor is a process launched for a Spark application on a worker node.

Executors are responsible for performing the actual distributed data processing.

Each Spark application generally has its own set of Executors.

**Responsibilities:**

- Execute tasks assigned by the Driver.
- Process data partitions in parallel.
- Cache intermediate datasets in memory or on disk.
- Perform shuffle operations.
- Report task execution status to the Driver.
- Return results when required.

Executors continue running throughout the application lifecycle and are terminated when the application completes.

### Executor Resources

Each Executor is allocated CPU cores and memory.

For example:

| Executor | CPU Cores | Memory |
|---|---:|---:|
| Executor 1 | 2 | 4 GB |
| Executor 2 | 2 | 4 GB |
| Executor 3 | 2 | 4 GB |
| Executor 4 | 2 | 4 GB |

In this configuration:

- Total Executors: 4
- Total CPU Cores: 8
- Total Executor Memory: 16 GB

Assuming all cores are available and tasks are runnable, Spark can execute up to eight tasks concurrently.

## Executor Containers

When Spark runs on YARN, Executors are launched inside containers allocated by YARN.

The execution process is as follows:

1. The Driver requests Executor resources through the cluster manager.
2. YARN ResourceManager allocates containers on available worker nodes.
3. NodeManagers launch Executor processes inside those containers.
4. Executors register with the Driver.
5. The Driver schedules tasks on registered Executors.
6. Executors process data partitions and report execution status.

Each Executor runs within its allocated CPU and memory limits.

**Important distinction:**

- Container is a YARN resource allocation and execution environment.
- Executor is a Spark process running inside that environment.

## Spark Application Execution Flow

The following diagram illustrates the interaction between the Driver, Executors and cluster manager.

```mermaid
flowchart TD
    A["Spark Application"] --> B["Spark APIs"]
    B --> C["Spark Core / JVM"]
    C --> D["Application Driver"]
    D --> E["Cluster Manager"]
    E --> F["Allocate Executor Containers"]
    F --> G["Executor 1"]
    F --> H["Executor 2"]
    F --> I["Executor 3"]
    D --> J["Create Jobs, Stages and Tasks"]
    J --> G
    J --> H
    J --> I
    G --> K["Distributed Data Processing"]
    H --> K
    I --> K
    K --> L["Return Results / Write Output"]
    L --> D
```

### Step-by-Step Execution

**Step 1: Application Submission**

The developer submits a Spark application using Scala, Java, Python or R.

**Step 2: Driver Initialization**

The Driver initializes SparkSession and SparkContext and establishes the application execution environment.

**Step 3: Execution Planning**

The Driver builds execution plans based on the operations defined in the application.

**Step 4: Job Creation**

When an action is triggered, Spark creates a Job.

**Step 5: Stage Creation**

The Driver divides the Job into stages based on shuffle boundaries.

**Step 6: Task Scheduling**

Each Stage is divided into Tasks, which are scheduled across available Executors.

**Step 7: Distributed Execution**

Executors process data partitions in parallel using their allocated CPU and memory resources.

**Step 8: Result Collection**

Executors report task status and return required results to the Driver or write output to external storage.

**Step 9: Application Completion**

Once all Jobs complete, the Driver finishes the application and Executors are shut down.

## Driver vs Executor

| Feature | Driver | Executor |
|---|---|---|
| Purpose | Coordinates application execution | Executes distributed tasks |
| Responsibilities | Job and task scheduling | Data processing |
| Number | One per application | One or more per application |
| Runs on | Client or cluster node | Worker nodes |
| Memory | Driver memory | Executor memory |
| Communication | Coordinates Executors | Communicates with Driver |
| Lifecycle | Application lifecycle | Application lifecycle |

## Key Takeaways

- Spark Core provides the underlying distributed execution engine.
- Spark APIs allow developers to build applications using multiple programming languages.
- PySpark uses Py4J to communicate between Python and the JVM.
- The Driver coordinates application execution.
- Jobs are divided into stages, and stages are divided into tasks.
- Executors perform distributed data processing.
- In YARN, Executors run inside allocated containers.
- Multiple Executors enable parallel processing across worker nodes.

**Remember:** The Driver coordinates the work, Executors perform the work, and the cluster manager provides the resources required to execute the work.