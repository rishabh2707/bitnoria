---
title: "Window Functions in Apache Spark"
---

A **Window Function** in Apache Spark performs calculations across a group of related rows without collapsing them into a single row. Unlike `GROUP BY`, which combines multiple rows into aggregated results, window functions retain every original row and add a calculated value to each row. Here are common usecase - 
- Ranking employees based on salary or performance.
- Finding the top N records within each group.
- Calculating running totals and cumulative sums.
- Calculating moving averages.
- Comparing current and previous rows.
- Finding the first or last value within a group.

## Window Function vs GROUP BY

| GROUP BY | Window Function |
|---|---|
| Groups rows into aggregated results. | Retains individual rows. |
| Reduces the number of output rows. | Preserves the original number of rows. |
| Commonly uses aggregate functions. | Supports ranking, aggregate, and analytical functions. |
| Example: Department-wise average salary. | Example: Employee salary ranking within each department. |

## Window Function Syntax

Spark SQL syntax:

```sql
function_name() OVER (
    PARTITION BY column_name
    ORDER BY column_name
)
```

### Components

| Component | Description |
|---|---|
| `function_name()` | Defines the calculation, such as `ROW_NUMBER()` or `RANK()`. |
| `PARTITION BY` | Divides rows into independent logical groups. |
| `ORDER BY` | Defines the ordering of rows within each group. |

**Important:** `PARTITION BY` in a window function is a logical grouping operation. It is different from physical partitioning of Spark data.

## Ranking Window Functions

Apache Spark provides three commonly used ranking functions:

1. `ROW_NUMBER()`
2. `RANK()`
3. `DENSE_RANK()`

Although all three assign rankings to rows, they handle duplicate ordering values differently.

### ROW_NUMBER()

Assigns a unique sequential number to every row within a window partition.

**Characteristics:**

- Starts with 1.
- Never assigns the same number to two rows.
- Does not consider ties.
- Useful when exactly N records are required from each group.

**SQL Example:**

```sql
SELECT
    department,
    employee,
    performance_score,
    ROW_NUMBER() OVER (
        PARTITION BY department
        ORDER BY performance_score DESC
    ) AS row_num
FROM employees;
```

### RANK()

Assigns the same rank to rows having equal ordering values.

**Characteristics:**

- Rows with equal values receive the same rank.
- Skips subsequent rank numbers after a tie.
- Useful when tied records should share the same position.

**SQL Example:**

```sql
SELECT
    department,
    employee,
    performance_score,
    RANK() OVER (
        PARTITION BY department
        ORDER BY performance_score DESC
    ) AS employee_rank
FROM employees;
```

### DENSE_RANK()

Assigns the same rank to rows having equal ordering values but does not skip subsequent rank numbers.

**Characteristics:**

- Rows with equal values receive the same rank.
- Does not skip rank numbers.
- Useful when consecutive rankings should be maintained while preserving ties.

**SQL Example:**

```sql
SELECT
    department,
    employee,
    performance_score,
    DENSE_RANK() OVER (
        PARTITION BY department
        ORDER BY performance_score DESC
    ) AS dense_rank
FROM employees;
```

## Difference Between ROW_NUMBER, RANK and DENSE_RANK

Consider the following employee performance scores:

| Employee | Score |
|---|---:|
| Alice | 100 |
| Bob | 90 |
| Charlie | 90 |
| David | 80 |
| Emma | 70 |

### Ranking Output

| Employee | Score | ROW_NUMBER | RANK | DENSE_RANK |
|---|---:|---:|---:|---:|
| Alice | 100 | 1 | 1 | 1 |
| Bob | 90 | 2 | 2 | 2 |
| Charlie | 90 | 3 | 2 | 2 |
| David | 80 | 4 | 4 | 3 |
| Emma | 70 | 5 | 5 | 4 |

### Why are the results different?

**ROW_NUMBER():**

Assigns a unique sequential number to every row, even when values are equal.

**RANK():**

Bob and Charlie share rank 2, so the next rank becomes 4.

**DENSE_RANK():**

Bob and Charlie share rank 2, but the next rank becomes 3.

**Note:** When ordering values are tied, `ROW_NUMBER()` can assign numbers nondeterministically unless additional tie-breaking columns are specified.

## Real-World Example: Find Top 2 Performers From Each Department

### Problem Statement

An organization wants to identify the top two performers from every department based on their performance scores. Instead of writing separate queries for each department, we can use window functions.

### Input Dataset

**employees**

| Employee ID | Employee | Department | Score |
|---:|---|---|---:|
| 101 | Alice | Engineering | 95 |
| 102 | Bob | Engineering | 90 |
| 103 | Charlie | Engineering | 85 |
| 104 | David | Engineering | 80 |
| 105 | Emma | HR | 98 |
| 106 | Frank | HR | 92 |
| 107 | Grace | HR | 92 |
| 108 | Henry | HR | 85 |
| 109 | Ivan | Sales | 96 |
| 110 | Jack | Sales | 88 |
| 111 | Kate | Sales | 82 |

### Step-by-Step Approach

**Step 1: Divide employees by department**

Use `PARTITION BY department`. This creates independent logical windows for Engineering, HR, and Sales.

**Step 2: Sort employees by performance score**

Use `ORDER BY performance_score DESC`. The highest-performing employee comes first within each department.

**Step 3: Assign row numbers**

Use `ROW_NUMBER()` to assign a unique sequential number to each employee within their department.

**Step 4: Filter the top two employees**

Filter the calculated row number using `WHERE row_num <= 2`.

### SQL Solution

```sql
WITH ranked_employees AS (
    SELECT
        employee_id,
        employee,
        department,
        performance_score,

        ROW_NUMBER() OVER (
            PARTITION BY department
            ORDER BY performance_score DESC, employee_id ASC
        ) AS row_num

    FROM employees
)

SELECT
    employee_id,
    employee,
    department,
    performance_score,
    row_num
FROM ranked_employees
WHERE row_num <= 2
ORDER BY department, row_num;
```

### Expected Output

| Employee | Department | Score | Row Number |
|---|---|---:|---:|
| Alice | Engineering | 95 | 1 |
| Bob | Engineering | 90 | 2 |
| Emma | HR | 98 | 1 |
| Frank | HR | 92 | 2 |
| Ivan | Sales | 96 | 1 |
| Jack | Sales | 88 | 2 |

**Result:** Exactly two employees are selected from each department, provided that the department has at least two employees.

## Java Example – Apache Spark DataFrame API

The same logic can be implemented using Spark's Java API.

```java
import static org.apache.spark.sql.functions.*;

import org.apache.spark.sql.Dataset;
import org.apache.spark.sql.Row;
import org.apache.spark.sql.expressions.Window;
import org.apache.spark.sql.expressions.WindowSpec;

WindowSpec windowSpec = Window
    .partitionBy("department")
    .orderBy(
        col("performance_score").desc(),
        col("employee_id").asc()
    );

Dataset<Row> rankedEmployees = employees
    .withColumn(
        "row_num",
        row_number().over(windowSpec)
    );

Dataset<Row> topPerformers = rankedEmployees
    .filter(col("row_num").leq(2))
    .orderBy("department", "row_num");

topPerformers.show();
```

### Code Explanation

| Code | Purpose |
|---|---|
| `Window.partitionBy()` | Creates independent logical windows for each department. |
| `Window.orderBy()` | Sorts employees by performance score. |
| `row_number()` | Assigns sequential numbers within each window. |
| `withColumn()` | Adds the ranking as a new column. |
| `filter()` | Selects employees with row numbers less than or equal to 2. |
| `orderBy()` | Sorts the final output. |

## What Happens If We Use RANK or DENSE_RANK Instead?

Consider the HR department:

| Employee | Score |
|---|---:|
| Emma | 98 |
| Frank | 92 |
| Grace | 92 |
| Henry | 85 |

If we want the top two performers:

### Using ROW_NUMBER()

```sql
WHERE row_num <= 2
```

**Output:** Emma and Frank.

Exactly two employees are returned.

### Using RANK()

```sql
WHERE employee_rank <= 2
```

**Output:** Emma, Frank, and Grace.

Three employees are returned because Frank and Grace share rank 2.

### Using DENSE_RANK()

```sql
WHERE dense_rank <= 2
```

**Output:** Emma, Frank, and Grace.

Three employees are returned because both Frank and Grace have dense rank 2.

### When Should You Use Which Function?

| Requirement | Function |
|---|---|
| Get exactly top 2 employees per department. | `ROW_NUMBER()` |
| Include everyone tied within the top 2 ranking positions. | `RANK()` |
| Get the top 2 distinct performance levels, including ties. | `DENSE_RANK()` |

## Important Spark Execution Considerations

Window functions can involve expensive operations depending on the data volume and window definition.

Important considerations:

1. **Shuffle:** Spark may shuffle data to bring rows with the same `PARTITION BY` key together.
2. **Sorting:** Spark sorts rows within each window partition according to the specified `ORDER BY`.
3. **Memory:** Large window partitions can increase memory pressure and spill data to disk.
4. **Data Skew:** If one department contains significantly more records than others, its window partition can become a processing bottleneck.
5. **Partitioning:** Physical repartitioning by the window key may sometimes help, but it does not eliminate the need for sorting.

## Quick Revision

| Question | Answer |
|---|---|
| Do window functions reduce the number of rows? | No. They preserve individual rows. |
| What does PARTITION BY do? | Divides rows into logical groups. |
| What does ORDER BY do? | Defines the ordering within each group. |
| Does ROW_NUMBER handle ties? | No. It assigns unique sequential numbers. |
| Does RANK skip numbers? | Yes, after ties. |
| Does DENSE_RANK skip numbers? | No. |
| How do you find top N records per group? | Use ROW_NUMBER with PARTITION BY and filter the result. |
| Are window functions expensive? | They can be, especially when shuffle and sorting are required. |

## Key Takeaways

- Window functions perform calculations across related rows without collapsing them.
- `PARTITION BY` defines logical groups.
- `ORDER BY` defines the order of calculations within each group.
- `ROW_NUMBER()` generates unique sequential numbers.
- `RANK()` assigns equal ranks to ties and skips subsequent ranks.
- `DENSE_RANK()` assigns equal ranks to ties without skipping ranks.
- Window functions are useful for top N records, ranking, running totals, and analytical calculations.
- In Spark, window operations may involve shuffling and sorting, so data distribution matters.