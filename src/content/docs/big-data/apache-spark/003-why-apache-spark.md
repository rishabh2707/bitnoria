---
title: Why Apache Spark?
description: Understand distributed processing, Apache Hadoop, Apache Spark, their architectural differences, and why Spark is widely used for Big Data processing.
---


In the previous section, we understood the challenges associated with Big Data and why traditional database systems and single-machine architectures struggle with large-scale data processing.
To address these challenges, distributed computing frameworks were introduced.

Two important technologies in this space are:
- Apache Hadoop
- Apache Spark

Let's understand how they work, what problems they solve, and why Apache Spark became a popular choice for modern data processing.

## 1. Introduction to Apache Hadoop

Apache Hadoop is an open-source framework designed to store and process massive datasets across a cluster of machines.
It introduced a distributed approach to data storage and processing, allowing organizations to work with datasets that were difficult to handle using a single machine.
Hadoop primarily consists of three important components:

### HDFS (Hadoop Distributed File System)

HDFS is a distributed file system that stores large datasets across multiple machines in a cluster.
Instead of storing an entire file on a single machine, HDFS divides files into blocks and distributes those blocks across different machines.
It also maintains multiple replicas of data blocks to protect against machine or disk failures.

**Key characteristics:**
- Distributed storage.
- Large file support.
- Data replication.
- Fault tolerance.
- High-throughput data access.

### MapReduce

MapReduce is a distributed programming model used to process large datasets across multiple machines.
It divides a large processing task into smaller tasks that can execute in parallel.
It primarily consists of two phases:

**Map Phase**

- Input data is divided into smaller splits.
- Multiple mapper tasks process these splits in parallel.
- Each mapper generates intermediate key-value pairs.

**Reduce Phase**

- Intermediate data is grouped by key.
- Reducer tasks process the grouped data.
- Final results are generated.

For example, consider counting the number of occurrences of each word in a collection of text files.

Input:

```text
File 1: Spark is fast
File 2: Spark is powerful
```

Map Phase:

```text
(Spark, 1)
(is, 1)
(fast, 1)
(Spark, 1)
(is, 1)
(powerful, 1)
```

Reduce Phase:

```text
(Spark, 2)
(is, 2)
(fast, 1)
(powerful, 1)
```

The final output contains the occurrence count of each word.

**Limitation:** Traditional Hadoop MapReduce writes intermediate processing results to disk between stages. This introduces additional disk I/O and can slow down workloads involving multiple processing stages.

### YARN (Yet Another Resource Negotiator)

YARN is Hadoop's resource management and job scheduling layer.
It manages cluster resources and allocates them to applications running on the cluster.

**Key responsibilities:**
- Resource allocation.
- Application scheduling.
- Container management.
- Monitoring application execution.

## 2. Introduction to Apache Spark

Apache Spark is an open-source, unified computing engine designed for large-scale distributed data processing.
It allows developers and data engineers to process massive datasets across multiple machines using parallel execution.
Spark provides a unified platform for different types of data processing workloads.

For example:
- Data engineers can use Spark for ETL pipelines.
- Data analysts can use Spark SQL for analytical queries.
- Data scientists can use Spark for data preparation and machine learning.

### What Does Unified Computing Engine Mean?

Unified means that Spark provides a common execution engine for multiple data processing workloads.
Instead of using completely different processing frameworks for every type of workload, Spark provides a common platform.
Its major components include:

**Spark SQL**

Used for processing structured and semi-structured data using SQL queries and DataFrame APIs.

**Structured Streaming**

Used for processing continuously arriving data streams using the Spark SQL engine.

**MLlib**

Spark's machine learning library provides scalable machine learning algorithms and utilities.

**GraphX**

Provides graph processing capabilities for graph-parallel computation.

### Is Apache Spark a Storage System?

No. Apache Spark is primarily a computing engine, not a storage system.
It reads data from external storage systems, processes it, and writes the results back to the required destination.

For example:

- HDFS
- Amazon S3
- Google Cloud Storage
- Azure Data Lake Storage
- Apache Hive tables
- Relational databases

Spark can also cache intermediate datasets in memory to improve performance.

## 3. Why Was Apache Spark Needed?

Traditional Hadoop MapReduce introduced distributed data processing, but it had certain performance limitations.
One of its major limitations was the frequent use of disk for intermediate processing results.

Consider a processing pipeline with multiple stages:

```text
Read Data
    |
    v
Map Operation
    |
    v
Write Intermediate Results to Disk
    |
    v
Read Intermediate Results
    |
    v
Reduce Operation
    |
    v
Write Final Results
```

Repeated disk reads and writes introduce additional I/O overhead.
This becomes particularly expensive for workloads where the same data needs to be processed repeatedly.
Apache Spark addresses this limitation through its optimized execution engine and ability to cache intermediate datasets in memory.

### How Does Spark Improve Performance?

Spark provides several performance optimizations:

**1. In-Memory Computing**

Spark can cache intermediate datasets in memory, reducing repeated reads from external storage.

**2. DAG-Based Execution**

Spark builds a Directed Acyclic Graph (DAG) representing the operations required to process data. Its scheduler can optimize the execution of these operations.

**3. Lazy Evaluation**

Spark does not immediately execute transformations. Instead, it builds a logical execution plan and executes it when an action is triggered.

**4. Parallel Processing**

Spark distributes data across multiple machines and executes tasks concurrently.

**Important:** Spark does not process everything exclusively in RAM. It can use disk when memory is insufficient, and its performance depends on workload characteristics and configuration.

## 4. Core Characteristics of Apache Spark

### Distributed Processing

Spark distributes large datasets across multiple machines in a cluster and processes them concurrently.
This parallel execution enables Spark to handle massive volumes of data efficiently while reducing overall processing time.

### In-Memory Computing

Spark can store intermediate datasets in memory (RAM) instead of repeatedly reading them from disk.
This significantly improves performance, particularly for iterative algorithms, repeated queries, and machine learning workloads.

### Fault Tolerance

Spark provides fault tolerance through RDD lineage information.
If a partition of data is lost due to a node failure, Spark can reconstruct it by replaying the transformations that originally created it.
Spark also supports checkpointing to save data to reliable storage and truncate long lineage chains.


## 5. Summary

Apache Hadoop introduced distributed storage and processing, allowing organizations to work with datasets much larger than what a single machine could efficiently handle.
However, traditional MapReduce introduced significant disk I/O overhead, particularly for workloads involving repeated computations.

Apache Spark addresses many of these limitations through:
- In-memory caching.
- DAG-based execution.
- Lazy evaluation.
- Parallel processing.
- Support for multiple data processing workloads.

This makes Spark a powerful distributed computing engine for modern Big Data engineering.

**Next: Apache Spark Architecture**