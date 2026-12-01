---
title: "GROUP BY and JOIN in Apache Spark"
---

Apache Spark provides `groupBy()` and `join()` operations to process distributed datasets.

- **GROUP BY:** Groups records based on one or more columns and performs aggregations.
- **JOIN:** Combines records from two DataFrames based on a common column or condition.

Both operations can involve **Shuffle**, which transfers data across partitions.

## GROUP BY in Apache Spark

`groupBy()` groups records based on specified columns and allows aggregate operations such as `count()`, `sum()`, `min()`, `max()`, and `avg()`.

### Sample Dataset

| id | name | department_id | salary |
|---:|---|---:|---:|
| 1 | John | 101 | 80000 |
| 2 | Alice | 102 | 60000 |
| 3 | Bob | 101 | 90000 |
| 4 | David | 103 | 70000 |
| 5 | Emma | 102 | 50000 |

### Java Example

Calculate employee count and total salary for each department.

```java
employees.groupBy("department_id")
    .agg(
        count("*").alias("employee_count"),
        sum("salary").alias("total_salary"),
        avg("salary").alias("average_salary")
    )
    .show();
```

**Output:**

| department_id | employee_count | total_salary | average_salary |
|---:|---:|---:|---:|
| 101 | 2 | 170000 | 85000 |
| 102 | 2 | 110000 | 55000 |
| 103 | 1 | 70000 | 70000 |

### How GROUP BY Works Internally

Spark generally performs aggregation in three stages:

1. **Partial Aggregation:** Each partition calculates intermediate aggregation results locally.
2. **Shuffle:** Intermediate results are redistributed based on the grouping key.
3. **Final Aggregation:** Spark combines intermediate results to produce final values.

![GroupBy in Spark](./images/groupby-in-spark.svg)

**Important:** Partial aggregation reduces the amount of data transferred during shuffle. However, GROUP BY can still be expensive when data is heavily skewed.

---

## JOIN in Apache Spark

`join()` combines two DataFrames based on a common column or join condition.

## Sample Datasets

**Employees**

| id | name | department_id |
|---:|---|---:|
| 1 | John | 101 |
| 2 | Alice | 102 |
| 3 | Bob | 101 |
| 4 | David | 103 |
| 5 | Emma | 104 |

**Departments**

| department_id | department_name |
|---:|---|
| 101 | Engineering |
| 102 | HR |
| 103 | Finance |
| 105 | Marketing |

### Java Example

```java
employees.join(
    departments,
    "department_id",
    "inner"
).show();
```

**Output:**

| id | name | department_id | department_name |
|---:|---|---:|---|
| 1 | John | 101 | Engineering |
| 2 | Alice | 102 | HR |
| 3 | Bob | 101 | Engineering |
| 4 | David | 103 | Finance |

Emma is excluded because department 104 does not exist in the Departments DataFrame.

### Types of JOIN

| Join Type | Description |
|---|---|
| Inner | Returns matching records from both DataFrames |
| Left | Returns all left records and matching right records |
| Right | Returns all right records and matching left records |
| Full Outer | Returns all records from both DataFrames |
| Left Semi | Returns left records that have a match on the right |
| Left Anti | Returns left records that have no match on the right |
| Cross | Returns the Cartesian product |

### Java Examples

```java
// Inner Join
employees.join(departments, "department_id", "inner");

// Left Join
employees.join(departments, "department_id", "left");

// Right Join
employees.join(departments, "department_id", "right");

// Full Outer Join
employees.join(departments, "department_id", "full");

// Left Semi Join
employees.join(departments, "department_id", "left_semi");

// Left Anti Join
employees.join(departments, "department_id", "left_anti");
```

### How JOIN Works Internally

Spark selects a physical join strategy based on factors such as dataset size, statistics, join condition, and configuration.

Two commonly used strategies are:

#### A. Sort Merge Join (SMJ)

Typically used for large datasets with equi-join conditions.

**Execution Steps:**

1. Shuffle both datasets based on the join key.
2. Sort records within each partition.
3. Merge sorted records and match corresponding keys.

![Sort Merge Join](./images/sort-merge-join.svg)

**Key Point:** Sort Merge Join generally involves shuffle and sorting, which can be expensive for large datasets.

#### B. Broadcast Hash Join (BHJ)

Used when one DataFrame is sufficiently small to be broadcast to all executors.

**Execution Steps:**

1. Broadcast the smaller DataFrame to executors.
2. Build a hash table from the broadcast data.
3. Scan the larger DataFrame locally.
4. Match records using the hash table.

![Broadcast Hash Join](./images/broadcast-hash-join.svg)

**Java Example:**

```java
employees.join(
    broadcast(departments),
    "department_id",
    "inner"
);
```

**Key Point:** Broadcast Hash Join avoids shuffling the larger DataFrame for the join. Broadcasting a large dataset can cause memory pressure or out-of-memory errors.

## GROUP BY vs JOIN

| Aspect | GROUP BY | JOIN |
|---|---|---|
| Purpose | Groups records | Combines datasets |
| Input | One DataFrame | Two DataFrames |
| Operation | Aggregation | Matching records |
| Output | Aggregated records | Combined records |
| Shuffle | Usually required | Depends on join strategy |
| Example | Department-wise salary | Employee with department name |

## Performance Considerations

| Consideration | GROUP BY | JOIN |
|---|---|---|
| Shuffle | Usually required | Strategy dependent |
| Data Skew | Uneven grouping keys | Uneven join keys |
| Optimization | Partial aggregation | Broadcast Hash Join |
| Large datasets | Distributed aggregation | Sort Merge Join is common |

**Important:** Both operations can suffer from data skew. A heavily populated key can cause one partition to process significantly more data than others.

## Inspect the Execution Plan

Use `explain(true)` to understand how Spark plans and executes GROUP BY and JOIN operations.

```java
// GROUP BY
employees.groupBy("department_id")
    .count()
    .explain(true);

// JOIN
employees.join(
    departments,
    "department_id"
).explain(true);
```

Look for these operators:

| Operator | Purpose |
|---|---|
| Exchange | Redistributes data across partitions |
| HashAggregate | Performs hash-based aggregation |
| Sort | Sorts records within partitions |
| SortMergeJoin | Executes Sort Merge Join |
| BroadcastExchange | Distributes broadcast data |
| BroadcastHashJoin | Executes Broadcast Hash Join |

## Key Takeaways

- `groupBy()` groups records and performs aggregations.
- `join()` combines records from multiple DataFrames.
- GROUP BY typically uses partial and final aggregation.
- Sort Merge Join uses shuffle, sorting, and merging.
- Broadcast Hash Join is useful when one side is sufficiently small.
- Data skew can affect the performance of both operations.
- Use `explain(true)` to inspect the physical execution plan.