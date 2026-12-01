---
title: "Finding Unique Rows, Removing Duplicates and Sorting in Apache Spark (Java)"
---

Apache Spark provides DataFrame operations to identify unique records, remove duplicates, and sort data. The three commonly used operations are:

1. `distinct()` – Find unique rows.
2. `dropDuplicates()` – Remove duplicate rows based on selected columns.
3. `orderBy()` / `sort()` – Sort data in ascending or descending order.

## Finding Unique Rows – distinct()

The `distinct()` method returns only unique rows from a DataFrame.

### Example

Consider an employee DataFrame:

| ID | Name | Department |
|---|---|---|
| 1 | John | IT |
| 2 | Alice | HR |
| 1 | John | IT |
| 3 | Bob | Finance |
| 2 | Alice | HR |

**Java Example**

```java
Dataset<Row> uniqueEmployees = employees.distinct();

uniqueEmployees.show();
```

**Output**

| ID | Name | Department |
|---|---|---|
| 1 | John | IT |
| 2 | Alice | HR |
| 3 | Bob | Finance |

**Key Point:** `distinct()` considers all columns when identifying duplicate rows.

## Removing Duplicates – dropDuplicates()

The `dropDuplicates()` method removes duplicate records based on all columns or selected columns.

### Example 1: Remove duplicates across all columns

```java
Dataset<Row> result = employees.dropDuplicates();
```

This behaves like `distinct()`.

### Example 2: Remove duplicates based on a specific column

```java
Dataset<Row> result =
        employees.dropDuplicates("id");
```

Spark considers only the `id` column when identifying duplicates.

**Example Input**

| ID | Name | Department |
|---|---|---|
| 1 | John | IT |
| 1 | John Smith | IT |
| 2 | Alice | HR |
| 3 | Bob | Finance |

**Possible Output**

| ID | Name | Department |
|---|---|---|
| 1 | John | IT |
| 2 | Alice | HR |
| 3 | Bob | Finance |

**Important:** When multiple rows have the same selected key, Spark does not guarantee which non-key row values will be retained. If you need a specific record, use a window function with an ordering condition.

## Sorting Data – orderBy() and sort()

Spark provides `orderBy()` and `sort()` to arrange DataFrame records. Both support ascending and descending sorting.

### Ascending Order

Use `asc()` to sort records from lowest to highest.

```java
Dataset<Row> result = employees
        .orderBy(col("salary").asc());

result.show();
```

**Example Output**

| ID | Name | Salary |
|---|---|---:|
| 3 | Bob | 30000 |
| 2 | Alice | 50000 |
| 1 | John | 80000 |

### Descending Order

Use `desc()` to sort records from highest to lowest.

```java
Dataset<Row> result = employees
        .orderBy(col("salary").desc());

result.show();
```

**Example Output**

| ID | Name | Salary |
|---|---|---:|
| 1 | John | 80000 |
| 2 | Alice | 50000 |
| 3 | Bob | 30000 |

### Sorting by Multiple Columns

You can sort using multiple columns.

```java
Dataset<Row> result = employees.orderBy(
        col("department").asc(),
        col("salary").desc()
);
```

**Sorting logic:**
1. Sort by department in ascending order.
2. Within each department, sort by salary in descending order.

### Using sort()

`sort()` provides the same DataFrame sorting functionality.

```java
// Ascending
employees.sort(col("salary").asc());

// Descending
employees.sort(col("salary").desc());
```

## Quick Comparison

| Operation | Purpose |
|---|---|
| `distinct()` | Returns unique rows based on all columns |
| `dropDuplicates()` | Removes duplicates based on all columns |
| `dropDuplicates("id")` | Removes duplicates based on selected columns |
| `orderBy()` | Sorts records |
| `sort()` | Sorts records |
