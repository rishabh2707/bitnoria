---
title: "Union vs Union All vs Union By Name in Apache Spark (Java)"
---

Apache Spark provides `union()` and `unionByName()` to combine two DataFrames. These operations combine rows from multiple DataFrames, but differ in how they match columns. The important concepts are:

- `union()` – Combines DataFrames by column position.
- SQL `UNION ALL` – Combines rows without removing duplicates.
- SQL `UNION` – Combines rows and removes duplicates.
- `unionByName()` – Combines DataFrames by matching column names.

## Union vs Union All

In Spark DataFrame API, `union()` behaves like SQL `UNION ALL`. It combines rows from both DataFrames without removing duplicates.

### Example

```java
Dataset<Row> df1 = spark.createDataFrame(
    Arrays.asList(
        RowFactory.create(1, "John"),
        RowFactory.create(2, "Alice")
    ),
    new StructType()
        .add("id", DataTypes.IntegerType)
        .add("name", DataTypes.StringType)
);

Dataset<Row> df2 = spark.createDataFrame(
    Arrays.asList(
        RowFactory.create(2, "Alice"),
        RowFactory.create(3, "Bob")
    ),
    df1.schema()
);
```

### A. Using union()

```java
Dataset<Row> result = df1.union(df2);

result.show();
```

**Output:**

```text
+---+-----+
| id| name|
+---+-----+
|  1| John|
|  2|Alice|
|  2|Alice|
|  3|  Bob|
+---+-----+
```

Duplicate rows are retained.

### B. Using distinct() to remove duplicates

```java
Dataset<Row> result = df1.union(df2).distinct();

result.show();
```

**Output:**

```text
+---+-----+
| id| name|
+---+-----+
|  1| John|
|  2|Alice|
|  3|  Bob|
+---+-----+
```

`distinct()` removes duplicate rows across all columns.

### Comparison

| Feature | union() | union().distinct() |
|---|---|---|
| Combines rows | Yes | Yes |
| Removes duplicates | No | Yes |
| SQL equivalent | UNION ALL | UNION |
| Performance | Generally cheaper | Additional deduplication work |

**Note:** Spark DataFrame API does not provide a separate `unionAll()` method in modern Spark versions. Use `union()` for UNION ALL behavior.

## What Happens When DataFrames Have Different Numbers of Columns?

By default, `union()` requires both DataFrames to have the same number of columns.

Consider:

**DataFrame 1**

| id | name |
|---|---|
| 1 | John |
| 2 | Alice |

**DataFrame 2**

| id | name | salary |
|---|---|---|
| 3 | Bob | 50000 |
| 4 | David | 60000 |

Trying to union these DataFrames directly results in an analysis error because their column counts differ.

### How to fix it?

Add the missing column using `lit(null)`.

```java
Dataset<Row> df2Fixed = df2.withColumn(
    "salary",
    lit(null).cast(DataTypes.DoubleType)
);
```

Alternatively, if `df1` does not have the salary column:

```java
Dataset<Row> df1Fixed = df1.withColumn(
    "salary",
    lit(null).cast(DataTypes.DoubleType)
);
```

Now both DataFrames have the same schema and can be combined.

```java
Dataset<Row> result = df1Fixed.union(df2);

result.show();
```

**Output:**

```text
+---+-----+------+
| id| name|salary|
+---+-----+------+
|  1| John|  null|
|  2|Alice|  null|
|  3|  Bob|50000.0|
|  4|David|60000.0|
+---+-----+------+
```

**Key point:** `union()` requires the same number of columns and compatible data types at corresponding positions.

## What Happens When Column Names Are Different?

`union()` matches columns by their positions, not by their names. Consider:

**DataFrame 1**

| id | name |
|---|---|
| 1 | John |
| 2 | Alice |

**DataFrame 2**

| employee_id | employee_name |
|---|---|
| 3 | Bob |
| 4 | David |

Both DataFrames have two columns with compatible data types.

```java
Dataset<Row> result = df1.union(df2);

result.show();
```

**Output:**

```text
+---+-----+
| id| name|
+---+-----+
|  1| John|
|  2|Alice|
|  3|  Bob|
|  4|David|
+---+-----+
```

Even though the column names differ, Spark combines the values based on their positions. The output schema uses the column names from the first DataFrame.

**Potential problem:** If the column order is different, values can be assigned to the wrong columns.

## What is unionByName()?

`unionByName()` combines DataFrames by matching column names instead of column positions. This is useful when DataFrames have the same logical columns but different column orders.

### Example

**DataFrame 1**

| id | name |
|---|---|
| 1 | John |
| 2 | Alice |

**DataFrame 2**

| name | id |
|---|---|
| Bob | 3 |
| David | 4 |

### Using union()

```java
Dataset<Row> result = df1.union(df2);
```

Spark matches columns by position, which produces incorrect associations:

```text
+---+-----+
| id| name|
+---+-----+
|  1| John|
|  2|Alice|
|Bob |  3  |
|David| 4  |
+---+-----+
```

Conceptually, Spark attempts to place the second DataFrame's first column under `id` and its second column under `name`. With incompatible data types, analysis may fail instead of producing this output.

### Using unionByName()

```java
Dataset<Row> result = df1.unionByName(df2);

result.show();
```

**Output:**

```text
+---+-----+
| id| name|
+---+-----+
|  1| John|
|  2|Alice|
|  3|  Bob|
|  4|David|
+---+-----+
```

Spark correctly matches `id` with `id` and `name` with `name`.

## unionByName() with Missing Columns

Spark also supports combining DataFrames when some columns are missing.

Use:

```java
unionByName(other, true)
```

The second argument enables `allowMissingColumns`.

### Example

**DataFrame 1**

| id | name |
|---|---|
| 1 | John |
| 2 | Alice |

**DataFrame 2**

| id | name | salary |
|---|---|---|
| 3 | Bob | 50000 |
| 4 | David | 60000 |

### Java example

```java
Dataset<Row> result = df1.unionByName(
    df2,
    true
);

result.show();
```

**Output:**

```text
+---+-----+------+
| id| name|salary|
+---+-----+------+
|  1| John|  null|
|  2|Alice|  null|
|  3|  Bob|50000 |
|  4|David|60000 |
+---+-----+------+
```

Spark automatically fills missing columns with `null`.

**Important:** `allowMissingColumns` is available in Spark 3.1 and later.

## Union vs unionByName

| Feature | union() | unionByName() |
|---|---|---|
| Column matching | Position | Column name |
| Different column order | Can produce incorrect mapping | Correctly maps columns |
| Different column names | Matches by position | Requires matching names |
| Different column count | Not supported directly | Supported with `allowMissingColumns=true` |
| Duplicate removal | No | No |
| Missing values | Must handle manually | Can fill with null |

## Complete Java Example

```java
Dataset<Row> df1 = spark.createDataFrame(
    Arrays.asList(
        RowFactory.create(1, "John"),
        RowFactory.create(2, "Alice")
    ),
    new StructType()
        .add("id", DataTypes.IntegerType)
        .add("name", DataTypes.StringType)
);

Dataset<Row> df2 = spark.createDataFrame(
    Arrays.asList(
        RowFactory.create("Bob", 3),
        RowFactory.create("David", 4)
    ),
    new StructType()
        .add("name", DataTypes.StringType)
        .add("id", DataTypes.IntegerType)
);

// Union by column name
Dataset<Row> result = df1.unionByName(df2);

result.show();
```

**Output:**

```text
+---+-----+
| id| name|
+---+-----+
|  1| John|
|  2|Alice|
|  3|  Bob|
|  4|David|
+---+-----+
```

## Key Takeaways

- `union()` combines DataFrames by column position.
- `union()` behaves like SQL `UNION ALL` and retains duplicates.
- Use `distinct()` after union to remove duplicate rows.
- Both DataFrames must have the same number of columns and compatible data types.
- `unionByName()` matches columns using their names.
- `unionByName(other, true)` supports missing columns by filling them with null.
- Use `unionByName()` when combining data from sources with different column orders or evolving schemas.