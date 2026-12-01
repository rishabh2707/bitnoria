---
title: "Spark Memory Management"
---

Spark Memory Management is the process of allocating and managing memory resources required to execute Spark applications efficiently. Spark primarily uses memory for two purposes:
- **Execution:** Performing joins, sorting, aggregations, shuffling, and other computations.
- **Storage:** Storing cached and persisted RDDs and DataFrames.

### Why do we need Memory Management?

- Efficient utilization of available memory.
- Reduce unnecessary disk I/O.
- Avoid repeated computation.
- Balance execution and storage requirements.
- Minimize out-of-memory errors.

## Spark Memory Architecture

![Spark Memory Architecture](./images/spark-memory-architecture.svg)

## Spark Application Architecture

A Spark application primarily consists of a Driver and one or more Executors.

### Driver

The Driver is responsible for coordinating the Spark application.

Responsibilities:
- Creates execution plans.
- Schedules tasks.
- Coordinates executors.
- Maintains SparkContext and application-level coordination.

### Executor

Executors are responsible for executing tasks assigned by the Driver.

Responsibilities:
- Execute tasks.
- Process data partitions.
- Perform transformations and actions.
- Store cached and persisted data.

### Container

A container is an isolated resource allocation provided by a cluster manager such as YARN or Kubernetes. It provides resources such as:
- CPU
- Memory
- Runtime environment

### Driver vs Executor

| Driver | Executor |
|---|---|
| Coordinates application execution | Executes assigned tasks |
| Creates execution plans | Processes partitions |
| Schedules tasks | Performs computations |
| Maintains application coordination | Stores cached data |
| Uses driver memory | Uses executor memory |

**Important:** Cached DataFrame and RDD partitions are primarily stored in executor storage memory, not driver memory.

## Understanding Executor Memory

Executor memory is the memory allocated to an executor for running tasks and storing data. It consists of:

1. JVM Heap Memory
2. Memory Overhead
3. Optional Off-Heap Memory

### Example

```text
Executor JVM Heap = 8 GB
Memory Overhead   = 2 GB

Total Container Memory = 10 GB
```

The container memory must account for JVM heap, memory overhead, and applicable off-heap allocations.

## Spark Memory Components

Spark divides executor JVM heap memory into three conceptual areas:

1. Reserved Memory
2. User Memory
3. Spark Memory

### Reserved Memory

- Memory reserved internally for Spark.
- Not available for normal user execution or storage.
- Traditionally fixed at 300 MB in the standard memory calculation.

### User Memory

Used for:
- User-defined data structures.
- Application-level objects.
- Metadata.
- Objects created by UDFs.

### Spark Memory

Spark-managed memory is primarily divided into two pools:

**Storage Memory Pool**

Used for:
- Cached RDDs.
- Cached DataFrames.
- Persisted data.
- Broadcast blocks.

**Execution Memory Pool**

Used for:
- Sorting.
- Joins.
- Aggregations.
- Shuffle-related execution structures.

## Storage Memory vs Execution Memory

| Storage Memory | Execution Memory |
|---|---|
| Stores cached data | Supports computations |
| Used by cache and persist | Used by joins, sorts and aggregations |
| Helps avoid recomputation | Helps execute tasks |
| Can be evicted by execution | Can borrow unused storage space |

### How do Storage and Execution Memory Share Memory?

In Unified Memory Manager:

- Storage and execution share a unified memory region.
- Storage can use unused execution memory.
- Execution can borrow unused storage memory.
- Execution can evict storage blocks when required.
- Storage cannot evict execution memory.

**Example:**

```text
Total Unified Memory = 6 GB

Initial allocation:

Storage Memory   = 3 GB
Execution Memory = 3 GB
```

If execution requires additional memory and storage has unused or evictable cached blocks, execution can use that space. This improves memory utilization compared with fixed allocation.

## Types of Memory Managers in Spark

Spark has two important memory management models.

### Static Memory Manager

**Legacy memory management model**

Static Memory Manager allocates separate fixed portions of memory to storage and execution.

Characteristics:
- Fixed memory allocation.
- No dynamic sharing between storage and execution.
- Storage cannot borrow execution memory.
- Execution cannot borrow storage memory.
- Less flexible memory utilization.

### Unified Memory Manager

**Default memory management model**

Introduced in Spark 1.6.

Characteristics:
- Storage and execution share a unified memory region.
- Dynamic memory allocation.
- Execution can evict storage memory.
- Better memory utilization.
- More flexible than Static Memory Manager.

### Static vs Unified Memory Manager

| Feature | Static | Unified |
|---|---|---|
| Allocation | Fixed | Dynamic |
| Memory sharing | No | Yes |
| Storage eviction by execution | No | Yes |
| Flexibility | Low | High |
| Status | Legacy | Default |

**Remember:** Modern Spark uses Unified Memory Manager by default.

## 7. Important Spark Memory Configurations

| Configuration | Purpose |
|---|---|
| `spark.executor.memory` | Executor JVM heap size |
| `spark.driver.memory` | Driver JVM heap size |
| `spark.executor.memoryOverhead` | Additional executor container memory |
| `spark.driver.memoryOverhead` | Additional driver container memory |
| `spark.memory.fraction` | Fraction of eligible heap allocated to Spark memory |
| `spark.memory.storageFraction` | Protected storage region within unified memory |
| `spark.memory.offHeap.enabled` | Enables off-heap memory |
| `spark.memory.offHeap.size` | Configures off-heap memory size |

### Understanding spark.memory.fraction

Default value:

```text
spark.memory.fraction = 0.6
```

Approximately 60% of heap memory after reserved memory is available for the unified execution and storage memory region.

### Understanding spark.memory.storageFraction

Default value:

```text
spark.memory.storageFraction = 0.5
```
Determines the protected storage region within unified memory. It is not a hard limit on all storage memory usage.

### Memory Calculation Example

Assume:

```text
Executor Heap Memory = 10 GB
Reserved Memory      = 300 MB
Memory Fraction      = 0.6
Storage Fraction     = 0.5
```

Approximate calculation:

| Memory Component | Size |
|---|---:|
| Reserved Memory | 0.30 GB |
| User Memory | 3.88 GB |
| Unified Memory | 5.82 GB |
| Initial Storage Region | 2.91 GB |
| Initial Execution Region | 2.91 GB |

These are conceptual initial allocations, not fixed runtime limits.

## Memory Overhead and Off-Heap Memory

### What is Memory Overhead?

Memory overhead is additional memory allocated beyond the executor JVM heap.

It is used for:
- JVM native memory.
- Python processes in PySpark.
- Native libraries.
- Off-heap allocations.
- Other non-heap memory requirements.

**Example:**

```text
Executor JVM Heap = 8 GB
Memory Overhead   = 2 GB

Container Memory  = 10 GB
```

### What is Off-Heap Memory?

Off-heap memory is memory allocated outside the JVM heap.

Spark can use off-heap memory for certain memory-intensive operations.

Advantages:
- Reduces pressure on JVM heap.
- Can reduce garbage collection overhead.
- Useful for specific memory-intensive workloads.

Configuration:

```
--conf spark.memory.offHeap.enabled=true
--conf spark.memory.offHeap.size=2g
```

**Important:** Off-heap memory and memory overhead are different concepts. Off-heap allocation must also be accounted for in the container's total memory requirement.

## Spark Submit Memory Configuration Example

```
spark-submit \
  --master yarn \
  --deploy-mode cluster \
  --executor-memory 8G \
  --executor-cores 4 \
  --num-executors 3 \
  --driver-memory 4G \
  --conf spark.executor.memoryOverhead=2G \
  --conf spark.driver.memoryOverhead=1G \
  --conf spark.memory.fraction=0.6 \
  --conf spark.memory.storageFraction=0.5 \
  application.jar
```

### Understanding the Configuration

| Resource | Value |
|---|---:|
| Number of Executors | 3 |
| Executor Heap | 8 GB each |
| Executor Cores | 4 each |
| Executor Overhead | 2 GB each |
| Driver Heap | 4 GB |
| Driver Overhead | 1 GB |

Each executor requests approximately 10 GB of container memory, excluding any separately configured off-heap allocation.


## Key Takeaways

| Concept | Remember |
|---|---|
| Driver | Coordinates Spark application |
| Executor | Executes tasks and stores cached data |
| Container | Provides isolated compute resources |
| Reserved Memory | Internal Spark reservation |
| User Memory | Application objects and metadata |
| Spark Memory | Storage + Execution |
| Storage Memory | Stores cached and persisted data |
| Execution Memory | Supports joins, sorts and aggregations |
| Memory Overhead | Additional non-heap/container memory |
| Static Memory Manager | Fixed memory allocation |
| Unified Memory Manager | Dynamic memory sharing |
| Off-Heap Memory | Memory outside JVM heap |