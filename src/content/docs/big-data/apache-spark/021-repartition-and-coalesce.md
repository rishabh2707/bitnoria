---
title: "Repartition vs Coalesce in Apache Spark (Java)"
---

## Introduction

Apache Spark divides data into smaller logical units called **partitions**. Each partition can be processed independently by a task, allowing Spark to execute operations in parallel. The number of partitions directly influences:
- Parallelism during data processing.
- Number of tasks created for a stage.
- Distribution of data across executors.
- Performance of transformations and actions.

Spark provides two important methods to control the number of partitions:

1. `repartition()`
2. `coalesce()`

Although both methods can change the number of partitions, they work differently and have different performance characteristics.

## Understanding repartition()

The `repartition()` method redistributes data across partitions using a shuffle operation. It can be used to **increase or decrease** the number of partitions.

### Syntax

```java
Dataset<Row> repartitioned = df.repartition(8);
```

You can also repartition based on one or more columns:

```java
Dataset<Row> repartitioned =
    df.repartition(8, col("department"));
```

### How does repartition() work?

When `repartition()` is called, Spark redistributes records across the requested number of partitions. This involves a shuffle:
- Data is redistributed across partitions.
- Records may move between executors.
- Network and disk I/O may be involved.
- The resulting partitions are generally more evenly populated, but exact equality is not guaranteed.

For column-based repartitioning, Spark uses hash-based partitioning by default.

### Example

Assume the input DataFrame contains 4 partitions:

```text
Input DataFrame
+----------------------+
| Partition 1          |
| Partition 2          |
| Partition 3          |
| Partition 4          |
+----------------------+
```

Repartition into 8 partitions:

```java
Dataset<Row> result = df.repartition(8);
```
Conceptually:
![Repartition](./images/repartition.svg)


Spark redistributes the data to produce 8 output partitions.

### When should you use repartition()?

Use `repartition()` when:
- You need to increase the number of partitions.
- Existing partitions are unevenly distributed.
- You want to redistribute data before an expensive downstream operation.
- You need hash partitioning based on specific columns.
- You want to increase parallelism for subsequent processing.

**Important:** Repartitioning involves a shuffle, so it can be expensive for large datasets.

## Understanding coalesce()

The `coalesce()` method reduces the number of partitions without performing a full shuffle by default. It is primarily used to **decrease** the number of partitions.

### Syntax

```java
Dataset<Row> result = df.coalesce(2);
```

### How does coalesce() work?

By default, Spark combines existing partitions to produce fewer output partitions. Unlike `repartition()`, it generally avoids redistributing all records across the cluster. For example, assume the input DataFrame has 8 partitions:

```text
Input DataFrame

Partition 1     Partition 2
Partition 3     Partition 4
Partition 5     Partition 6
Partition 7     Partition 8
```

Coalesce into 2 partitions:

```java
Dataset<Row> result = df.coalesce(2);
```

Conceptually:

![Coalesce](./images/coalesce.svg)


Spark combines existing partitions rather than performing a full redistribution.

### When should you use coalesce()?

Use `coalesce()` when:
- You want to reduce the number of partitions.
- The existing data distribution is reasonably balanced.
- You want to reduce the number of output files.
- You want to avoid the cost of a full shuffle.
- You do not need to increase parallelism.

**Important:** Because coalesce avoids a full shuffle by default, the resulting partitions may be unevenly sized. Also, `coalesce()` cannot increase the number of partitions. If you request more partitions than the current count, it does not increase the count.

## Java Example: repartition() vs coalesce()

Let's create a DataFrame containing employee records and compare both operations.

### Create a Spark DataFrame

```java
import org.apache.spark.sql.Dataset;
import org.apache.spark.sql.Row;
import org.apache.spark.sql.SparkSession;

import static org.apache.spark.sql.functions.col;

public class PartitionExample {

    public static void main(String[] args) {

        SparkSession spark = SparkSession.builder()
                .appName("PartitionExample")
                .master("local[*]")
                .getOrCreate();

        Dataset<Row> employees = spark.read()
                .option("header", "true")
                .option("inferSchema", "true")
                .csv("employees.csv");

        System.out.println(
                "Original partitions: " +
                employees.rdd().getNumPartitions()
        );

        // Repartition: Increase the number of partitions
        Dataset<Row> repartitioned =
                employees.repartition(8);

        System.out.println(
                "After repartition: " +
                repartitioned.rdd().getNumPartitions()
        );

        // Repartition based on a column
        Dataset<Row> departmentPartitioned =
                employees.repartition(8, col("department"));

        System.out.println(
                "After column repartition: " +
                departmentPartitioned.rdd().getNumPartitions()
        );

        // Coalesce: Reduce the number of partitions
        Dataset<Row> coalesced =
                employees.coalesce(2);

        System.out.println(
                "After coalesce: " +
                coalesced.rdd().getNumPartitions()
        );

        spark.stop();
    }
}
```

### Example output

Assume the input DataFrame initially has 4 partitions:

```text
Original partitions: 4

After repartition: 8

After column repartition: 8

After coalesce: 2
```

The exact original partition count depends on the input source and Spark configuration.

## Repartition vs Coalesce: Key Differences

| Feature | repartition() | coalesce() |
|---|---|---|
| Purpose | Redistribute data | Combine partitions |
| Shuffle | Yes | No full shuffle by default |
| Increase partitions | Yes | No |
| Decrease partitions | Yes | Yes |
| Data distribution | Generally more balanced | May be uneven |
| Network I/O | Can be significant | Usually lower |
| Performance cost | Relatively expensive | Usually cheaper |
| Common use case | Increase parallelism or redistribute data | Reduce partitions and output files |

### Which one should you choose?

**Choose `repartition()` when:**
- You need more partitions.
- You need to redistribute data across the cluster.
- Existing partition sizes are significantly uneven.
- You need hash partitioning based on a column.

**Choose `coalesce()` when:**
- You only need fewer partitions.
- You want to reduce output file count.
- Avoiding a full shuffle is more important than achieving perfectly balanced partitions.
- Existing partition distribution is acceptable.

### Practical example

Suppose you have a DataFrame with 100 partitions and want to write the result to fewer output files.

Option 1: Use `coalesce()`:

```java
employees.coalesce(10)
        .write()
        .mode("overwrite")
        .parquet("output/coalesced");
```

Option 2: Use `repartition()`:

```java
employees.repartition(10)
        .write()
        .mode("overwrite")
        .parquet("output/repartitioned");
```

The first option avoids a full shuffle by default and is usually cheaper. The second redistributes records across 10 partitions, which can produce a more balanced workload but incurs shuffle overhead. Note that the number of output files is generally related to the number of non-empty write partitions, but should not be treated as an unconditional one-to-one guarantee.

## Understanding Data Skew in Apache Spark

Data skew occurs when data is distributed unevenly across partitions. For example, imagine a dataset containing 1 million records distributed across 4 partitions:

```text
Partition 1: 250,000 records
Partition 2: 240,000 records
Partition 3: 260,000 records
Partition 4: 250,000 records
```

This is a reasonably balanced distribution. Now consider a skewed distribution:

```text
Partition 1: 900,000 records
Partition 2:  50,000 records
Partition 3:  30,000 records
Partition 4:  20,000 records
```

Here, Partition 1 contains most of the records.

### Why is data skew a problem?

Spark processes partitions using parallel tasks. A task processing a very large partition can take significantly longer than tasks processing smaller partitions.

For example:

![Data Skew Problem](./images/skew-problem.svg)

Even after most tasks finish, the stage must wait for the slowest task. This is commonly called the **straggler problem**.

Data skew can cause:
- Uneven task execution times.
- Executor memory pressure.
- Excessive garbage collection.
- Disk spilling.
- Out-of-memory errors.
- Longer job execution times.

## Does repartition() solve data skew?

`repartition()` can help when the skew comes from unevenly sized existing partitions and the records can be distributed across new partitions.

For example:

```java
Dataset<Row> balanced = employees.repartition(8);
```

This redistributes records across 8 partitions. However, repartitioning does not automatically solve every kind of data skew.

### Important: Key-based data skew

Consider a dataset with the following department distribution:

```text
Engineering: 800,000 records
Sales:       100,000 records
Marketing:    70,000 records
HR:           30,000 records
```

Now repartition by department:

```java
Dataset<Row> result =
        employees.repartition(8, col("department"));
```

Spark uses hash-based partitioning on the department column. All records with the same department value are assigned to the same shuffle partition. Consequently, a highly frequent key can create a heavily loaded partition. So, even though `repartition()` performs a shuffle, it does not guarantee balanced partitions when the partitioning key itself is skewed.

### How can you handle key-based data skew?

Some common techniques include:

1. **Choose a better partitioning key:** Use a column with higher cardinality and a more uniform distribution, if it suits the downstream operation.
2. **Salting:** Add a random or deterministic salt to high-frequency keys to spread their records across multiple partitions. Remove the salt appropriately when combining results.
3. **Broadcast joins:** Broadcast a sufficiently small table to avoid shuffling the large table for a join.
4. **Adaptive Query Execution (AQE):** Spark SQL can detect and mitigate certain skewed shuffle partitions, particularly for joins, when AQE and the relevant skew-join optimization are enabled.

## Important Interview Points

- `repartition()` always introduces a shuffle to redistribute data.
- `coalesce()` avoids a full shuffle by default and is generally cheaper when reducing partitions.
- `repartition()` can increase or decrease the number of partitions.
- `coalesce()` is primarily used to decrease the number of partitions.
- `repartition()` generally improves distribution across partitions, but does not guarantee equal partition sizes.
- `coalesce()` may create uneven partitions because it does not fully redistribute records.
- Data skew occurs when some partitions contain significantly more data than others.
- Repartitioning by a skewed key does not necessarily eliminate data skew.
- AQE can help mitigate certain types of skew in Spark SQL workloads.

## Final Takeaway

Think of the two operations this way:

- **`repartition()`**: Redistribute data across partitions. More flexible, but involves a shuffle and additional I/O.
- **`coalesce()`**: Combine existing partitions. Usually cheaper, but may result in uneven partition sizes.

A useful rule of thumb:

> Use `repartition()` when you need redistribution or increased parallelism. Use `coalesce()` when you simply need fewer partitions and want to avoid the cost of a full shuffle.