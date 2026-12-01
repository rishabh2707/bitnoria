---
title: "Apache Spark Transformations and Actions"
description: "Understand Apache Spark transformations, narrow and wide dependencies, lazy evaluation, jobs, stages, shuffles and actions with Java examples."
---

Apache Spark processes large datasets using distributed computing. To process data efficiently, Spark divides operations into two major categories:

1. **Transformations** – Operations that create a new DataFrame or RDD from an existing one.
2. **Actions** – Operations that trigger the actual execution of transformations and return results or write data to an external storage system.

Understanding transformations and actions is essential to understanding how Spark executes distributed workloads.

## What is a Transformation in Apache Spark?

A **transformation** is an operation that takes an existing RDD or DataFrame and produces a new RDD or DataFrame.

Transformations do not execute immediately. Instead, Spark records the operations in its execution plan and waits until an action is invoked.

This behavior is known as **Lazy Evaluation**.

### Examples of transformations

Consider an employee DataFrame:

| employee_id | name | department | salary |
|---|---|---|---|
| 1 | John | Engineering | 80000 |
| 2 | David | HR | 60000 |
| 3 | Smith | Engineering | 90000 |
| 4 | Robert | Finance | 70000 |

We can perform several transformations:

**Filter:** Select employees whose salary is greater than 70000.

```java
Dataset<Row> filteredEmployees =
    employees.filter(col("salary").gt(70000));
```

**Select:** Retrieve only employee names and salaries.

```java
Dataset<Row> selectedEmployees =
    employees.select("name", "salary");
```

**Group By:** Group employees by department.

```java
Dataset<Row> departmentGroups =
    employees.groupBy("department")
             .count();
```

**Join:** Combine employee data with another DataFrame.

```java
Dataset<Row> result =
    employees.join(departments, "department_id");
```

All these operations are transformations. They define what Spark needs to do, but do not necessarily execute the computation immediately.

## Types of Transformations

Spark transformations can be categorized based on how data dependencies are handled between partitions.

There are two major types:

1. Narrow Dependency Transformations
2. Wide Dependency Transformations

## Narrow Dependency Transformations

A **Narrow Dependency** occurs when each child partition depends on a limited number of parent partitions, typically one.

In other words, Spark can process the data without redistributing it across partitions.

These transformations generally do not require a shuffle operation.

### Examples of narrow transformations

**1. Filter**

Filters records based on a condition.

```java
Dataset<Row> result =
    employees.filter(col("salary").gt(70000));
```

Each partition independently filters its own records.

**2. Select**

Selects specific columns from a DataFrame.

```java
Dataset<Row> result =
    employees.select("name", "salary");
```

Spark reads the required columns without requiring data redistribution.

**3. Map**

Applies a function to each element of an RDD.

```java
JavaRDD<Integer> result =
    numbers.map(number -> number * 2);
```

Each partition processes its own elements independently.

**4. Union**

Combines two compatible DataFrames or RDDs.

```java
Dataset<Row> result =
    employees2025.union(employees2026);
```

Spark combines the partition streams without requiring a shuffle solely because of the union operation.

### How narrow dependencies work

Suppose we have three input partitions:

```text
Input Dataset

Partition 1: [10, 20, 30]
Partition 2: [40, 50, 60]
Partition 3: [70, 80, 90]

          |
          | Filter (value > 40)
          |
          v

Output Dataset

Partition 1: []
Partition 2: [50, 60]
Partition 3: [70, 80, 90]
```

Each partition processes its own data independently.

There is no need to transfer records between partitions.

**Key characteristics:**

- No shuffle is generally required.
- Data remains within its existing partition lineage.
- Operations can execute in parallel.
- Usually more efficient than wide transformations.
- Multiple narrow transformations can be pipelined into the same stage.

## Wide Dependency Transformations

A **Wide Dependency** occurs when a child partition depends on multiple parent partitions.

Spark often needs to redistribute data across partitions to complete these operations.

This redistribution is called a **Shuffle**.

Shuffling involves transferring data between executors, potentially across different machines in a Spark cluster.

### Examples of wide transformations

**1. Group By**

Groups records based on a specified column.

```java
Dataset<Row> result =
    employees.groupBy("department")
             .count();
```

Suppose employee records are distributed across three partitions:

```text
Partition 1:
Engineering, Engineering

Partition 2:
HR, Engineering

Partition 3:
HR, Finance
```

When we execute `groupBy("department")`, Spark needs to bring records belonging to the same department together.

Conceptually, the shuffle looks like this:

```text
          Input Partitions
                 |
        +--------+--------+
        |        |        |
        v        v        v
       P1       P2       P3
        |        |        |
        +--------+--------+
                 |
                 v
             SHUFFLE
                 |
        +--------+--------+
        |        |        |
        v        v        v
       P1       P2       P3
        |        |        |
        v        v        v
   Engineering   HR     Finance
      Group     Group    Group
```

After shuffling, records with the same grouping key are brought together so Spark can calculate the aggregate.

**2. Join**

A join combines records from two datasets using a common key.

```java
Dataset<Row> result =
    employees.join(departments, "department_id");
```

Suppose employee and department records are distributed across different partitions.

Spark may need to redistribute both datasets so that records with matching `department_id` values are available in the same partition.

```text
Employee Dataset             Department Dataset

      P1                           P1
      P2                           P2
      P3                           P3
       |                            |
       +------------+---------------+
                    |
                    v
                 SHUFFLE
                    |
                    v
             Matching Records
                    |
                    v
                   JOIN
                    |
                    v
              Final Dataset
```

**Important:** Not every join requires a shuffle. For example, Spark can use a Broadcast Hash Join when one side is sufficiently small and can be broadcast to other executors.

**3. Distinct**

Removes duplicate records.

```java
Dataset<Row> result =
    employees.select("department")
             .distinct();
```

Spark needs to identify duplicate values across partitions. It typically redistributes records based on their values before eliminating duplicates.

### How wide dependencies work

**Key characteristics:**

- Usually involve shuffle operations.
- Data may move between executors.
- Can involve disk and network I/O.
- Often introduce stage boundaries.
- Generally more expensive than narrow transformations.

## Narrow vs Wide Dependencies

| Feature | Narrow Dependency | Wide Dependency |
|---|---|---|
| Data movement | No cross-partition redistribution required | Often requires redistribution |
| Shuffle | Generally no | Generally yes |
| Performance | Usually faster | Usually more expensive |
| Execution | Can be pipelined | Often introduces a stage boundary |
| Partition dependency | Limited parent partitions | Multiple parent partitions |
| Examples | Filter, Map, Select, Union | Group By, Distinct, Shuffle Join |

**Remember:** A wide transformation does not always mean every execution will perform a shuffle. Spark optimizations, existing partitioning and join strategies can change the physical execution plan.

## What Happens When We Use Group By and Join?

This is one of the most important concepts in Spark.

### Group By execution

When we execute:

```java
Dataset<Row> result =
    employees.groupBy("department")
             .count();
```

Spark performs the following high-level operations:

1. Reads records from input partitions.
2. Performs partial aggregation where possible.
3. Redistributes intermediate aggregation data based on the grouping key.
4. Performs final aggregation.
5. Produces the resulting DataFrame.

Spark commonly uses partial aggregation to reduce the amount of data transferred during the shuffle.

### Join execution

When we execute:

```java
Dataset<Row> result =
    employees.join(departments, "department_id");
```

Spark performs the following high-level operations:

1. Reads both input datasets.
2. Determines a suitable physical join strategy.
3. Redistributes data if the selected strategy requires it.
4. Matches records using the join condition.
5. Produces the resulting DataFrame.

Possible join strategies include:

- Broadcast Hash Join
- Sort Merge Join
- Shuffled Hash Join
- Broadcast Nested Loop Join

The actual strategy depends on the join type, data size, statistics, partitioning and Spark configuration.

## What is an Action in Apache Spark?

An **Action** is an operation that triggers Spark execution.

Until an action is invoked, Spark generally records transformations without executing the complete computation.

When an action is called, Spark executes the required transformations and produces a result or writes data.

### Examples of actions

**1. Show**

Displays records from a DataFrame.

```java
employees.show();
```

**2. Count**

Returns the total number of records.

```java
long totalEmployees = employees.count();

System.out.println(totalEmployees);
```

**3. Collect**

Retrieves all records to the driver.

```java
List<Row> employeeList =
    employees.collectAsList();
```

Be careful when using `collectAsList()` on large datasets because all returned records are brought into driver memory.

**4. First**

Returns the first record.

```java
Row firstEmployee = employees.first();
```

**5. Write**

Writes the DataFrame to external storage.

```java
employees.write()
         .mode("overwrite")
         .parquet("/data/employees");
```

Other commonly used actions include:

- `take(n)`
- `head()`
- `foreach()`
- `foreachPartition()`
- `save()`

## What is a Spark Job?

A **Spark Job** is a unit of execution triggered when an action is invoked.

For example:

```java
Dataset<Row> result =
    employees.filter(col("salary").gt(70000))
             .groupBy("department")
             .count();

// Spark job is triggered here
result.show();
```

Before calling `show()`, Spark has recorded the transformations.

When `show()` is invoked, Spark submits the required computation for execution.

This execution is represented as a Spark Job.

### How is a Job created?

Consider the following example:

```java
Dataset<Row> employees =
    spark.read().parquet("/data/employees");

// Transformation 1
Dataset<Row> filtered =
    employees.filter(col("salary").gt(70000));

// Transformation 2
Dataset<Row> grouped =
    filtered.groupBy("department").count();

// Action
grouped.show();
```

Execution flow:

```text
       Read Employee Data
                |
                v
          Filter (>70000)
                |
                v
          Group By Department
                |
                v
              Show()
                |
                v
          Spark Job Created
                |
                v
         DAG Execution Plan
                |
                v
         Stage Generation
                |
                v
          Task Execution
                |
                v
           Final Output
```

## What is a Stage in Spark?

A **Stage** is a smaller unit of execution within a Spark Job.

Spark divides a job into stages based on dependencies between transformations.

Shuffle operations commonly create stage boundaries.

Consider:

```java
Dataset<Row> result =
    employees.filter(col("salary").gt(70000))
             .groupBy("department")
             .count();

result.show();
```

Conceptually, the execution may look like:

```text
                 Spark Job
                     |
             +-------+-------+
             |               |
             v               v
          Stage 1         Stage 2
             |               |
          Filter         Final Aggregate
             |               |
          Partial       Group By Result
         Aggregate           |
             |               |
             +--- Shuffle ---+
                     |
                     v
                  Output
```

The exact physical plan and stage count depend on Spark's execution optimizations.

### Relationship between Job, Stage and Task

- **Job:** Created when an action triggers execution.
- **Stage:** A group of tasks that can execute without crossing a shuffle dependency.
- **Task:** The smallest execution unit that processes a partition of data.

For example, if a stage has 4 partitions, Spark will generally create 4 tasks for that stage.

## 10. What Happens When Multiple Actions Are Called?

Consider this example:

```java
Dataset<Row> employees =
    spark.read().parquet("/data/employees");

Dataset<Row> filtered =
    employees.filter(col("salary").gt(70000));

filtered.show();

long count = filtered.count();

filtered.collectAsList();
```

Here, three actions are invoked:

1. `show()`
2. `count()`
3. `collectAsList()`

Each action generally triggers a separate Spark Job.

Spark may execute the transformations again for each job.

If you want to reuse an expensive intermediate DataFrame, you can use caching.

```java
Dataset<Row> filtered =
    employees.filter(col("salary").gt(70000))
             .cache();

filtered.show();

long count = filtered.count();
```

The first action materializes the cached data. Subsequent actions can reuse the cached partitions when available.

Caching is useful when the same intermediate result is reused multiple times.

## Transformation vs Action

| Feature | Transformation | Action |
|---|---|---|
| Purpose | Creates a new dataset | Triggers computation |
| Execution | Lazy | Initiates execution |
| Output | New RDD or DataFrame | Result or external output |
| Job creation | Does not independently trigger a job | Generally triggers a job |
| Examples | Filter, Map, Select, Group By, Join | Show, Count, Collect, Write |

## Important Concepts to Remember

1. Transformations define the computation that Spark needs to perform.
2. Transformations are generally lazily evaluated.
3. Narrow dependencies do not require cross-partition data redistribution.
4. Wide dependencies often require shuffle operations.
5. Group By generally involves shuffle and aggregation.
6. Joins may involve shuffle, but broadcast joins can avoid shuffling both sides.
7. Actions trigger execution.
8. A Spark Job is generally created for each action that requires computation.
9. A Job can contain multiple Stages.
10. A Stage contains multiple Tasks.
11. Shuffle operations commonly introduce stage boundaries.
12. Caching can help avoid recomputing reused intermediate results.

## 13. Summary: How Spark Executes a Program

```text
          Spark Application
                  |
                  v
           Read Input Data
                  |
                  v
            Transformations
                  |
          +-------+-------+
          |               |
          v               v
        Narrow           Wide
      Dependency       Dependency
          |               |
          |             Shuffle
          |               |
          +-------+-------+
                  |
                  v
              Action
                  |
                  v
             Spark Job
                  |
                  v
             DAG Scheduler
                  |
                  v
             Stage Creation
                  |
                  v
             Task Scheduling
                  |
                  v
           Executor Execution
                  |
                  v
             Final Result
```

**Final takeaway:** Transformations define *what needs to be computed*, while actions tell Spark *when to execute it*. Understanding narrow and wide dependencies helps us understand data movement, shuffle operations, stage boundaries and Spark performance optimization.