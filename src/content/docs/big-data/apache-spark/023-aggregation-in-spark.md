---
title: "Aggregations in Apache Spark"
---

Aggregation in Apache Spark is used to perform calculations on a dataset and summarize data into meaningful results. Common aggregation functions include:

- `count()` – Counts records.
- `min()` – Returns the minimum value.
- `max()` – Returns the maximum value.
- `avg()` – Calculates the average value.
- `sum()` – Calculates the total value.

## Sample Dataset

We will use the following employee DataFrame for examples.

| id | name | department | salary |
|---|---|---|---:|
| 1 | John | Engineering | 80000 |
| 2 | Alice | HR | 60000 |
| 3 | Bob | Engineering | 90000 |
| 4 | David | Finance | 70000 |
| 5 | Emma | HR | 50000 |

## Count

`count()` returns the total number of rows in a DataFrame.

### Java Example

```java
long totalEmployees = df.count();

System.out.println(totalEmployees);
```

**Output:**
```text
5
```

**Important:** `df.count()` is an action because it triggers Spark execution and returns the result to the driver.

## Count a Single Column and All Columns

Spark provides different ways to count rows and non-null column values.

### Count all rows

```java
df.select(count("*")).show();
```

### Count a single column

```java
df.select(count("salary")).show();
```

Counts only non-null values in the `salary` column.

### Count multiple columns

```java
df.select(
    count("id").alias("id_count"),
    count("name").alias("name_count"),
    count("department").alias("department_count"),
    count("salary").alias("salary_count")
).show();
```

**Output (assuming no null values):**
```text
+--------+----------+----------------+------------+
|id_count|name_count|department_count|salary_count|
+--------+----------+----------------+------------+
|5       |5         |5               |5           |
+--------+----------+----------------+------------+
```

**Remember:**
- `count("*")` counts all rows, including rows containing null values.
- `count("column")` counts only non-null values in that column.

## Min – Minimum Value

`min()` returns the smallest value in a column.

```java
df.select(min("salary").alias("min_salary")).show();
```

**Output:**
```text
+----------+
|min_salary|
+----------+
|50000     |
+----------+
```

## Max – Maximum Value

`max()` returns the largest value in a column.

```java
df.select(max("salary").alias("max_salary")).show();
```

**Output:**
```text
+----------+
|max_salary|
+----------+
|90000     |
+----------+
```

## Avg – Average Value

`avg()` calculates the average of non-null values in a column.

**Formula:**

Average = Sum of values / Count of non-null values

```java
df.select(avg("salary").alias("avg_salary")).show();
```

**Output:**
```text
+----------+
|avg_salary|
+----------+
|70000.0   |
+----------+
```

## Multiple Aggregations

Multiple aggregation functions can be executed together using `agg()`.

```java
df.agg(
    count("*").alias("total_employees"),
    min("salary").alias("min_salary"),
    max("salary").alias("max_salary"),
    avg("salary").alias("avg_salary")
).show();
```

**Output:**
```text
+---------------+----------+----------+----------+
|total_employees|min_salary|max_salary|avg_salary|
+---------------+----------+----------+----------+
|5              |50000     |90000     |70000.0   |
+---------------+----------+----------+----------+
```

## Aggregation with GroupBy

`groupBy()` allows aggregations to be performed separately for each group.

### Java Example

```java
df.groupBy("department")
    .agg(
        count("*").alias("employee_count"),
        min("salary").alias("min_salary"),
        max("salary").alias("max_salary"),
        avg("salary").alias("avg_salary")
    )
    .show();
```

**Output:**
```text
+-----------+--------------+----------+----------+----------+
|department |employee_count|min_salary|max_salary|avg_salary|
+-----------+--------------+----------+----------+----------+
|Engineering|2             |80000     |90000     |85000.0   |
|HR         |2             |50000     |60000     |55000.0   |
|Finance    |1             |70000     |70000     |70000.0   |
+-----------+--------------+----------+----------+----------+
```

## Count: Action vs Aggregate Expression

The same `count()` function has different roles depending on how it is used.

| Expression | Type | Description |
|---|---|---|
| `df.count()` | Action | Returns total row count as `long` |
| `count("*")` | Aggregate expression | Counts all rows |
| `count("salary")` | Aggregate expression | Counts non-null salary values |

**Example:**

```java
// Action
long total = df.count();

// Aggregate expression
df.select(count("*")).show();
```

In the second example, `count("*")` defines an aggregation expression. The `show()` action triggers its execution.