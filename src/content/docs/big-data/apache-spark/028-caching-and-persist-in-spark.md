---
title: "Caching, Persist and Storage Levels in Spark"
---

Caching stores intermediate computation results so Spark can reuse them instead of recomputing transformations. Spark transformations are lazy. Calling `cache()` or `persist()` marks data for storage. An action triggers computation and caching.

**Why caching?**
- Avoid repeated computations.
- Reduce repeated reads from source systems.
- Improve performance when datasets are reused.

## Example: Without Caching vs With Caching

**Without caching**

```java
Dataset<Row> employees = spark.read()
    .parquet("employees.parquet");

Dataset<Row> filtered = employees
    .filter(col("salary").gt(50000));

filtered.show();
filtered.count();
```

Spark may recompute the transformation pipeline for each action.

**With caching**

```java
Dataset<Row> filtered = employees
    .filter(col("salary").gt(50000))
    .cache();

filtered.count(); // Computes and caches data
filtered.show();  // Reuses cached data
filtered.count(); // Reuses cached data
```

## cache() vs persist()

Both mark a dataset for reuse. The main difference is storage-level control.

```java
// Uses the API's default storage level
employees.cache();

// Allows an explicit storage level
employees.persist(
    StorageLevel.MEMORY_AND_DISK()
);
```

| Feature | cache() | persist() |
|---|---|---|
| Purpose | Store computed data | Store computed data |
| Storage level | Default | Customizable |
| Lazy evaluation | Yes | Yes |
| Reuse | Yes | Yes |

**Remember:** `cache()` is a convenient form of `persist()` using the API's default storage level.

## Spark Storage Levels

A storage level determines where and how Spark stores cached partitions.

| Storage Level | Description |
|---|---|
| `MEMORY_ONLY` | Stores deserialized data in memory |
| `MEMORY_ONLY_SER` | Stores serialized data in memory |
| `MEMORY_AND_DISK` | Uses memory first; remaining partitions go to disk |
| `MEMORY_AND_DISK_SER` | Serialized storage in memory and disk |
| `DISK_ONLY` | Stores data only on disk |

**Additional options:**
- `_SER`: Serialized storage; saves memory but adds CPU overhead. Primarily relevant to RDD persistence.
- `_2`: Keeps two copies of each partition for better fault tolerance, where supported.

**Default storage levels:**

| API | Default |
|---|---|
| RDD `cache()` | `MEMORY_ONLY` |
| DataFrame / Dataset `cache()` | `MEMORY_AND_DISK` |

## How Does MEMORY_AND_DISK Work?

Suppose a dataset has 10 partitions, but only 7 fit in available storage memory.

With `MEMORY_AND_DISK`:
- 7 partitions are stored in memory.
- 3 partitions are stored on disk.
- Spark can reuse disk-stored partitions without recomputing them.

## Where Is Cached Data Stored?

Cached data is distributed across executor storage memory.

![Cache Architecture](./images/caching-arch.svg)

- Each executor stores and manages its own partitions.
- Cached data is not centrally stored on the driver.
- Lost or evicted partitions may need to be recomputed.

## Caching and Spark Memory Architecture

Cached RDD and DataFrame partitions use **Storage Memory**, which is part of Spark Memory inside each executor's JVM heap for on-heap caching.

![Spark Executer Architecure](./images/executer-jvm-heap.svg)

### Storage Memory vs Execution Memory

Both share Spark's unified memory region.

| Storage Memory | Execution Memory |
|---|---|
| Stores cached data | Supports joins, sorts, aggregations and shuffles |
| Holds persisted partitions | Holds temporary execution data |
| Can use unused execution memory | Can borrow unused storage memory and evict cached blocks |

**Example:** If a large join needs more execution memory, Spark can evict cached blocks to make room. Evicted data may be recomputed when needed.

### Where can cached data reside?

| Location | Purpose |
|---|---|
| On-heap | Cached data in executor JVM Storage Memory |
| Off-heap | Supported when off-heap memory is configured |
| Disk | Used by storage levels that support disk persistence |

## How to Remove Cached Data?

Use `unpersist()` when the dataset is no longer required.

```java
employees.unpersist();
```

Wait for removal to complete:

```java
employees.unpersist(true);
```

For Spark SQL:

```sql
UNCACHE TABLE employees;
CLEAR CACHE;
```

## When Should You Cache or Persist?

| Scenario | Recommendation |
|---|---|
| Dataset reused multiple times | Cache or persist |
| Iterative algorithms | Cache or persist |
| Interactive analytics | Cache or persist |
| Dataset used only once | Avoid caching |
| Dataset does not fit in memory | Consider `MEMORY_AND_DISK` |

**Key takeaway:** Caching avoids recomputation by storing reusable partitions in executor Storage Memory. Choose the storage level based on dataset size, available memory, and performance requirements.