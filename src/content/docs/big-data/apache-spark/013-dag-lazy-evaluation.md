---
title: Spark DAG Creation, Lazy Evaluation and Predicate Pushdown
description: Learn how Apache Spark creates DAGs, performs lazy evaluation, executes jobs and optimizes queries using predicate pushdown.
---

Apache Spark is designed to process large datasets efficiently using distributed computing. One of its most important features is **Lazy Evaluation**, which allows Spark to optimize data processing operations before executing them. Spark uses a Directed Acyclic Graph (DAG) to represent dependencies between operations and determine their execution order. Additionally, Spark SQL uses the Catalyst Optimizer to optimize queries and reduce unnecessary data processing. One important optimization technique is **Predicate Pushdown**.

## DAG in Apache Spark?

DAG stands for **Directed Acyclic Graph**. It is a representation of computational operations and their dependencies.
Let's understand each term:

- **Directed:** Operations have a specific direction and execution dependency.
- **Acyclic:** The graph does not contain circular dependencies.
- **Graph:** Operations are represented as nodes connected by edges.

In Apache Spark, a DAG represents the sequence of transformations required to produce the final result. Spark uses DAGs for several reasons:

1. To understand dependencies between transformations.
2. To determine the execution order.
3. To identify shuffle boundaries.
4. To divide jobs into stages.
5. To execute independent tasks in parallel.
6. To recover lost intermediate data using lineage information.

For example:

```java
Dataset<Row> result = employees
    .filter(col("salary").gt(70000))
    .select("name", "department", "salary")
    .groupBy("department")
    .count();

result.show();
```

The operations form a dependency graph:

![Directed Acyclic Graph](./images/dag.svg)

Spark uses these dependencies to determine the execution order and optimize computation.

## Lazy Evaluation?

**Lazy Evaluation** means Spark does not immediately execute transformations when they are called .Instead, Spark records the operations and waits until an action is invoked. This allows Spark to analyze and optimize the computation before execution. Instead of executing every operation immediately, Spark can analyze the complete query plan and apply optimizations.
For example:
- It can combine compatible filters.
- It can eliminate unnecessary column reads.
- It can push supported filters closer to the data source.
- It can choose an efficient physical execution strategy.

**Key takeaway:** Lazy Evaluation gives Spark an opportunity to optimize the execution plan before performing the actual computation.

### Example of Lazy Evaluation

Consider the following Java Spark application:

```java
Dataset<Row> employees =
    spark.read().parquet("/data/employees");

// Transformation 1
Dataset<Row> filteredEmployees =
    employees.filter(col("salary").gt(70000));

// Transformation 2
Dataset<Row> selectedEmployees =
    filteredEmployees.select("name", "salary");

// Transformation 3
Dataset<Row> sortedEmployees =
    selectedEmployees.orderBy(col("salary").desc());
```

At this point, Spark has not necessarily executed the complete data-processing pipeline. It has constructed the DataFrame query plan. Now consider invoking an action:

```java
sortedEmployees.show();
```
This action triggers execution of the required computation.

### Execution flow
![Lazy Evaluation](./images/lazy-evaluation.svg)


## Relationship Between Action, Job, DAG, Stage and Task

This is one of the most important concepts in Apache Spark. When an action is invoked, Spark generally creates a job to execute the required computation. The DAG Scheduler constructs an execution DAG for that job and divides it into stages. Each stage consists of tasks that process individual partitions.

### Execution hierarchy

![Execution Hierarchy](./images/job-stage-task.svg)

### Important relationships

| Component | Meaning |
|---|---|
| Application | Running Spark application |
| Job | Work triggered by an action |
| DAG | Dependency graph for the job's execution |
| Stage | Group of tasks separated by shuffle boundaries |
| Task | Computation performed on a partition |

### Example: Multiple actions

```java
Dataset<Row> filteredEmployees =
    employees.filter(col("salary").gt(70000));

// Action 1
filteredEmployees.show();

// Action 2
long count = filteredEmployees.count();

// Action 3
filteredEmployees.write()
    .mode("overwrite")
    .parquet("/output/employees");
```

In this example, three actions are invoked.

Typically:

- `show()` triggers Job 1.
- `count()` triggers Job 2.
- `write()` triggers Job 3.

Each job has its own execution DAG.

Spark may reuse cached data or previously materialized shuffle outputs, so a subsequent job does not necessarily recompute everything. Also, some complex SQL operations can involve additional internal jobs, such as broadcast exchanges.
**Remember:** One Spark application can contain multiple jobs, and each job has its own execution DAG.

## How Does Spark Create a DAG?

Spark uses different internal components to construct and execute its computation. For RDD-based processing, the DAG Scheduler uses RDD dependencies to create stages. For DataFrame and SQL processing, Spark first creates and optimizes query plans before executing the resulting physical plan.

Let's understand the execution process.

### Step 1: Define transformations

Consider:

```java
Dataset<Row> result = employees
    .filter(col("salary").gt(70000))
    .groupBy("department")
    .count();
```

Spark records the required operations.

### Step 2: Invoke an action

```java
result.show();
```

The action triggers the execution process.

### Step 3: Build the execution plan

Spark determines the dependencies between operations and prepares the execution plan. For Spark SQL, this involves logical planning, analysis, optimization and physical planning.

### Step 4: Create stages

The DAG Scheduler identifies shuffle dependencies and divides the computation into stages.

For example:

- Narrow transformations can be pipelined together.
- Shuffle operations generally introduce stage boundaries.

### Step 5: Create tasks

Spark creates tasks for the partitions that need to be processed in each stage. These tasks are scheduled on executors.

### Step 6: Execute the computation

Executors process the assigned partitions and return results or write output to storage.

### Overall execution architecture

![Overall Execution Architecture](./images/complete-execution.svg)


## Summary

Let's summarize the concepts covered in this tutorial.

| Concept | Description |
|---|---|
| DAG | Represents dependencies between operations |
| Lazy Evaluation | Delays execution until an action is invoked |
| Job | Unit of work triggered by an action |
| Stage | Group of tasks separated by shuffle dependencies |
| Task | Processes an individual partition |

### Final takeaway

Apache Spark uses Lazy Evaluation to delay computation until an action is invoked.
When an action triggers execution, Spark creates a job and constructs the required execution DAG. The DAG Scheduler divides the work into stages and tasks.