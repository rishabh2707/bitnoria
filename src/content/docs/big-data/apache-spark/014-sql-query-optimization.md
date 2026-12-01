---
title: "Apache Spark Query Optimization"
---
## What is Query Optimization in Spark?

Query Optimization is the process of improving a query execution plan so that Spark can process data more efficiently. Spark SQL uses the **Catalyst Optimizer** to analyze and optimize DataFrame and SQL queries. The optimizer applies different optimization rules to reduce unnecessary processing.

### Spark SQL query execution pipeline

![SQL Query Execution](./images/sql-query-excution.svg)

### Important components

**1. Parser**

Converts SQL statements or DataFrame operations into an initial logical representation.

**2. Analyzer**

Resolves tables, columns, functions and data types using available metadata.

**3. Catalyst Optimizer**

Applies optimization rules to produce a more efficient logical plan.

**4. Physical Planner**

Creates candidate physical execution strategies and selects an appropriate plan.

**5. Execution Engine**

Executes the selected physical plan using distributed tasks.

### Common Spark SQL optimization techniques

| Optimization | Purpose |
|---|---|
| Predicate Pushdown | Apply filters as close to the data source as possible |
| Column Pruning | Read only the required columns |
| Constant Folding | Evaluate constant expressions during optimization |
| Filter Combination | Combine compatible filter conditions |
| Projection Pruning | Eliminate unnecessary columns |
| Join Optimization | Select efficient join strategies |
| Partition Pruning | Skip irrelevant partitions |

## What is Predicate Pushdown?

**Predicate Pushdown** is a query optimization technique in which filter conditions are pushed closer to the data source. Instead of reading all records and filtering them later, Spark attempts to apply supported filters as early as possible. This reduces the amount of data that needs to be read and processed.

### Example without Predicate Pushdown

Suppose we have an employee Parquet dataset containing 10 million records. We want to retrieve employees whose salary is greater than 100000.

```java
Dataset<Row> employees =
    spark.read().parquet("/data/employees");

Dataset<Row> result =
    employees.filter(col("salary").gt(100000));

result.show();
```
Without filter pushdown, a simplified execution would look like:

![Without Predicate Pushdown](./images/without-predicate-pushdown.svg)

In this simplified example, all records are read before filtering.

### Example with Predicate Pushdown

With predicate pushdown, Spark attempts to send the filter condition to the data source.

![With Predicate Pushdown](./images/with-predicate-pushdown.svg)

Instead of reading all records, the data source can skip data that cannot satisfy the filter, when the file format and available metadata support it.

### Benefits of Predicate Pushdown

1. Reduces unnecessary data scanning.
2. Reduces disk I/O.
3. Reduces data processing overhead.
4. Improves query execution performance.
5. Can reduce the amount of data transferred through the execution pipeline.

**Important:** Predicate pushdown is not guaranteed for every filter. It depends on the data source, filter expression, data types, file format and available metadata.

## Predicate Pushdown with Apache Spark Java

Let's understand this with a practical example.

Suppose we have the following employee data:

| employee_id | name | department | salary |
|---|---|---|---|
| 1 | John | Engineering | 120000 |
| 2 | David | HR | 60000 |
| 3 | Smith | Engineering | 150000 |
| 4 | Robert | Finance | 90000 |
| 5 | Peter | HR | 110000 |

We want to retrieve employees whose salary is greater than 100000.

### Step 1: Read the Parquet dataset

```java
Dataset<Row> employees =
    spark.read()
         .parquet("/data/employees");
```

### Step 2: Apply the filter

```java
Dataset<Row> filteredEmployees =
    employees.filter(col("salary").gt(100000));
```

### Step 3: Display the result

```java
filteredEmployees.show();
```

Expected output:

```text
+-----------+-----+-----------+------+
|employee_id| name| department|salary|
+-----------+-----+-----------+------+
|          1| John|Engineering|120000|
|          3|Smith|Engineering|150000|
|          5|Peter|         HR|110000|
+-----------+-----+-----------+------+
```

### Step 4: Inspect the execution plan

Spark provides the `explain()` method to inspect query execution plans.

```java
filteredEmployees.explain(true);
```

The output includes different representations of the query plan, including:

- Parsed Logical Plan
- Analyzed Logical Plan
- Optimized Logical Plan
- Physical Plan

Look for output similar to:

```text
FileScan parquet
PushedFilters: [IsNotNull(salary), GreaterThan(salary,100000)]
```

This indicates that Spark has pushed the supported filter to the Parquet scan.

The exact output depends on the Spark version, data source and query.

## What is Column Pruning?

Column Pruning is another important query optimization technique. It means Spark reads only the columns required by the query instead of loading every column.

Consider:

```java
Dataset<Row> result =
    employees.select("name", "salary");
```

Suppose the employee dataset contains 20 columns. We only need two columns. With column pruning, Spark can avoid reading the other 18 columns when the underlying data source supports column-level reads. This reduces unnecessary I/O and improves processing efficiency.

## Predicate Pushdown vs Column Pruning

These two optimizations are often used together.

| Feature | Predicate Pushdown | Column Pruning |
|---|---|---|
| Purpose | Reduce the number of rows read | Reduce the number of columns read |
| Operation | Filter | Select |
| Example | salary > 100000 | name, salary |
| Benefit | Less unnecessary row scanning | Less unnecessary column reading |
| Optimization | Push filter towards source | Read only required columns |

### Using both optimizations

```java
Dataset<Row> result =
    spark.read()
         .parquet("/data/employees")
         .filter(col("salary").gt(100000))
         .select("name", "salary");

result.show();
```
Here:
- Predicate Pushdown attempts to apply the salary filter at the data source.
- Column Pruning attempts to read only the name and salary columns.

These optimizations together can significantly reduce unnecessary data processing.

## How to Inspect Query Optimization in Spark?

Spark provides the `explain()` method to inspect how queries are optimized and executed.

### Example

```java
Dataset<Row> result =
    employees
        .filter(col("salary").gt(100000))
        .select("name", "salary");

result.explain(true);
```

You can also use:

```java
result.explain("formatted");
```

The formatted execution plan makes it easier to inspect individual physical operators.

Important things to look for:

1. `PushedFilters` – Filters pushed to the data source.
2. `ReadSchema` – Columns selected for reading.
3. `PartitionFilters` – Conditions used for partition pruning.
4. `Exchange` – Indicates data redistribution or shuffle in the physical plan.
5. `Sort` – Sorting operation.
6. `BroadcastHashJoin` – Broadcast join strategy.
7. `SortMergeJoin` – Sort-merge join strategy.

**Note:** `explain()` displays the plan without requiring you to execute the complete query. The exact plan may change at runtime when Adaptive Query Execution (AQE) is enabled.

## Summary

Let's summarize the concepts covered in this tutorial.

| Concept | Description |
| Catalyst Optimizer | Optimizes Spark SQL logical plans |
| Predicate Pushdown | Pushes supported filters towards the data source |
| Column Pruning | Reads only required columns |
| `explain()` | Displays query execution plans |

## Final Takeaway
For DataFrame and SQL operations, the Catalyst Optimizer improves the logical query plan before physical execution.
Techniques such as Predicate Pushdown and Column Pruning help Spark minimize unnecessary data reads and improve query performance.
Understanding these concepts is essential for writing efficient Apache Spark applications and optimizing large-scale data processing workloads.