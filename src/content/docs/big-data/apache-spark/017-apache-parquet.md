---
title: "Apache Parquet: Columnar Storage, Encoding, Compression and Query Optimization"
---

## What is Apache Parquet?

**Apache Parquet** is an open-source, columnar storage file format designed for efficient storage and analytical processing of large datasets. Unlike row-based formats such as CSV and JSON, Parquet stores values column by column.

### Key characteristics

- **Columnar format:** Stores values belonging to the same column together.
- **Structured format:** Maintains schema information, including column names and data types.
- **Binary format:** Stores data in an efficient binary representation rather than plain text.
- **Compression:** Supports multiple compression codecs to reduce storage requirements.
- **Encoding:** Uses techniques such as Dictionary Encoding, Run-Length Encoding (RLE), and Bit Packing.
- **Optimized reads:** Supports projection pruning and predicate pushdown.
- **Schema evolution:** Supports controlled schema changes across files.

Parquet is widely used in data lakes, data warehouses, and analytical processing systems.

## Row-Based vs Columnar Storage

There are two common approaches to storing tabular data.

### A. Row-Based Storage

In row-based storage, all values belonging to a record are stored together. Consider an employee dataset:

| ID | Name | Department | Salary |
|---|---|---|---:|
| 101 | John | Engineering | 120000 |
| 102 | Alice | HR | 90000 |
| 103 | Bob | Engineering | 150000 |

A conceptual row-based representation:

```text
101, John, Engineering, 120000
102, Alice, HR, 90000
103, Bob, Engineering, 150000
```

**Characteristics:**
- Stores complete records together.
- Efficient for retrieving or updating individual records.
- Suitable for transactional workloads.
- Commonly used in OLTP databases.

### B. Columnar Storage

In columnar storage, values belonging to the same column are stored together. Conceptually:

```text
ID:
101, 102, 103

Name:
John, Alice, Bob

Department:
Engineering, HR, Engineering

Salary:
120000, 90000, 150000
```

**Characteristics:**
- Stores values column by column.
- Reads only the required columns.
- Provides better compression for similar values.
- Suitable for analytical workloads.
- Commonly used in OLAP systems.

### Comparison

| Feature | Row-Based | Columnar |
|---|---|---|
| Storage | Row by row | Column by column |
| Read complete records | Efficient | May require multiple columns |
| Read selected columns | Less efficient | Highly efficient |
| Compression | Generally lower for similar column values | Generally better |
| Updates | Suitable for frequent updates | Optimized primarily for analytical reads |
| Workload | OLTP | OLAP |
| Examples | CSV, traditional database row storage | Parquet, ORC |

## Why Do We Need Parquet?

Consider a dataset containing:

- 100 columns
- 100 million employee records
- Approximately 500 GB of data

Suppose we only want to calculate the average salary.

### With Row-Based Storage

The engine may need to read complete records containing all 100 columns, even though only one column is required.

### With Parquet

The engine can read only the `salary` column. This reduces unnecessary disk I/O and improves query performance.

### Main benefits

1. **Reduced I/O:** Reads only the required columns.
2. **Better compression:** Similar values within a column compress efficiently.
3. **Faster analytical queries:** Reduces the amount of data scanned.
4. **Storage efficiency:** Encoded and compressed data occupies less space.
5. **Query optimization:** Supports column pruning and predicate pushdown.

The objective is simple:

**Reduce storage cost + Reduce I/O + Improve query performance.**

## Why Is Parquet a Default Choice for Big Data?

Parquet is particularly suitable for big data workloads following the Write Once, Read Many (WORM) pattern. For example:

1. Data is ingested from multiple sources.
2. Data is transformed using Apache Spark.
3. The processed data is stored in Parquet.
4. Multiple analytical queries read the same dataset.

Instead of repeatedly processing raw JSON or CSV files, analytical engines can read optimized Parquet files.

### OLTP vs OLAP

| Feature | OLTP | OLAP |
|---|---|---|
| Primary purpose | Transactions | Analytics |
| Operations | Insert, update, delete | Scan, aggregate, analyze |
| Storage preference | Row-based | Columnar |
| Access pattern | Individual records | Large datasets |
| Example | Banking transactions | Monthly revenue analysis |

### Hybrid Strategy

A common architecture uses both storage approaches:

![Hybrid Strategy](./images/hybrid-architecture.svg)

The OLTP database handles transactional operations, while Parquet supports analytical workloads.

## Internal Architecture of a Parquet File

Parquet organizes data into three important storage levels:

1. Row Group
2. Column Chunk
3. Page

### A. Row Group

A row group is a logical horizontal partition of rows within a Parquet file. For example, consider a 500 MB dataset with a target row group size of approximately 128 MB.

Conceptually:

![Row Group](./images/row-group.svg)

**Important points:**
- A row group contains a collection of rows.
- Each row group contains one column chunk for every column in the schema.
- Row groups can be processed independently.
- Larger row groups can improve sequential I/O efficiency, but require more memory.

The example illustrates a target size, not a guaranteed distribution. Actual row group sizes depend on data and writer configuration.

### Column Chunk

A column chunk contains the values of a particular column within a row group. For example:

![Column Chunk](./images/column-chunk.svg)

Each column chunk is stored independently and can use its own encoding and compression.

### C. Page

A page is the smallest independently encoded and compressed unit within a column chunk.

A column chunk consists of multiple pages.

![Page](./images/page-in-column-chunk.svg)

Pages allow Parquet to organize, encode, and compress column values in manageable units.

### Parquet File Structure

A Parquet file has the following overall structure:

![Parquet file structure](./images/parquet-file-structure.svg)

The file begins and ends with the `PAR1` magic bytes. File metadata is written at the end, along with its length before the trailing magic bytes.

## What Does a Parquet Page Contain?

A data page contains encoded column values and, where applicable, additional information for nested data. Important components include:

### 1. Page Header

Contains information such as:
- Page type.
- Number of values.
- Encoding used.
- Compressed and uncompressed page sizes.

### 2. Repetition Levels

Used for nested and repeated fields. They indicate whether a value continues an existing repeated structure or starts another occurrence.

### 3. Definition Levels

Indicate whether an optional or nested field is present, null, or absent at a particular nesting level.

### 4. Encoded Values

The actual column values after applying an appropriate encoding.

### 5. Metadata and Statistics

Parquet stores metadata at different levels. Column chunk statistics can include:
- Minimum value.
- Maximum value.
- Null count.
- Distinct count, when available.

These statistics are stored in metadata structures, not necessarily inside every page header. They help query engines determine whether data needs to be read.

**Note:** Repetition and definition levels are particularly important for nested schemas. They are not required for every flat column.

## Encoding Techniques in Parquet

Encoding reduces the amount of data that needs to be stored before compression. Parquet supports several encoding techniques.

### A. Dictionary Encoding

Instead of repeatedly storing the same values, Parquet stores unique values in a dictionary and references them using indexes.

Example:

Original values:

```text
Engineering
HR
Engineering
Engineering
HR
```

Dictionary:

```text
0 = Engineering
1 = HR
```

Encoded values:

```text
0, 1, 0, 0, 1
```

**Benefit:** Avoids storing repeated strings multiple times. Works particularly well for low-cardinality columns.

### B. Run-Length Encoding (RLE)

RLE stores repeated consecutive values as a value and its repetition count.

Original:

```text
1, 1, 1, 1, 1, 2, 2, 2, 3, 3
```

Encoded conceptually:

```text
(1, 5), (2, 3), (3, 2)
```

**Benefit:** Reduces storage when consecutive values repeat.

### C. Bit Packing

Bit packing stores values using only the number of bits required to represent them. For example, numbers between 0 and 7 require only 3 bits each instead of 32 bits using a conventional 32-bit integer representation.

**Benefit:** Reduces storage for small integer values.

### D. RLE + Bit Packing

Parquet uses hybrid RLE/Bit-Packing encoding for certain data streams, including dictionary indexes and level information.

It combines:
- RLE for repeated values.
- Bit Packing for groups of values.

This is particularly useful when data contains both repeated and varying values.

### E. Other Encodings

Parquet also supports:
- Delta Binary Packed: Efficient for integer sequences with small differences.
- Delta Length Byte Array: Efficient for strings with similar lengths.
- Byte Stream Split: Useful for floating-point and fixed-width values.

The writer selects or is configured to use appropriate encodings depending on the data type and implementation.

## Compression in Parquet

Encoding and compression are different operations.

- **Encoding:** Changes how values are represented.
- **Compression:** Reduces the size of the encoded data using a compression algorithm.

Parquet supports several compression codecs.

| Codec | Characteristics |
|---|---|
| Snappy | Fast compression and decompression |
| GZIP | Higher compression in many workloads, but slower |
| ZSTD | Good compression ratio and performance balance |
| LZ4 | Very fast compression and decompression |
| Brotli | Often provides strong compression, with higher CPU cost |

### Example

Suppose the original dataset occupies 1 GB. After encoding and compression, the file might occupy 250 MB. These figures are illustrative; actual compression depends on data characteristics, encoding, and codec.

### Compression in Spark

```java
df.write()
    .option("compression", "snappy")
    .parquet("output/employees");
```

You can also use:

```java
df.write()
    .option("compression", "gzip")
    .parquet("output/employees");
```

For most Spark workloads, Snappy is a practical default. ZSTD is also worth evaluating when storage reduction is important.

## Projection Pruning

Projection pruning means reading only the columns required by a query. Consider a Parquet file with 100 columns. Suppose the query needs only:

```sql
SELECT name, salary
FROM employees;
```

Spark does not need to read all 100 columns. It can read only `name` and `salary`.
**Benefit:** Reduces disk I/O, memory usage, and unnecessary data processing.

## Predicate Pushdown

Predicate pushdown means pushing filter conditions closer to the data source so unnecessary data can be skipped as early as possible. Consider:

```sql
SELECT *
FROM employees
WHERE salary > 100000;
```

Without effective pushdown, the engine may read more data than necessary before filtering. With Parquet predicate pushdown, Spark can use available column statistics to skip row groups or pages that cannot contain matching values.

### Example

Suppose Parquet contains:

| Row Group | Minimum Salary | Maximum Salary |
|---|---:|---:|
| RG1 | 30000 | 80000 |
| RG2 | 90000 | 130000 |
| RG3 | 40000 | 70000 |
| RG4 | 120000 | 200000 |

Query:

```sql
SELECT *
FROM employees
WHERE salary > 100000;
```

Spark can determine:

- RG1: Skip (maximum is 80000).
- RG2: Read (maximum is 130000).
- RG3: Skip (maximum is 70000).
- RG4: Read (maximum is 200000).

**Important:** Predicate pushdown does not guarantee that every matching row group will contain only matching records. Spark still applies the actual filter to the data it reads.

### Projection Pruning vs Predicate Pushdown

| Feature | Projection Pruning | Predicate Pushdown |
|---|---|---|
| Purpose | Reduce columns read | Reduce rows or data blocks read |
| Based on | Selected columns | Filter conditions |
| Example | Read only `salary` | Read only groups that may satisfy `salary > 100000` |
| Benefit | Reduces column I/O | Reduces unnecessary data scanning |

Together, these techniques significantly improve analytical query performance.

## How to Read a Parquet File in Apache Spark (Java)

### Read Parquet

```java
SparkSession spark = SparkSession.builder()
        .appName("ParquetExample")
        .master("local[*]")
        .getOrCreate();

Dataset<Row> df = spark.read()
        .parquet("data/employees.parquet");

df.printSchema();
df.show();
```

### Output Schema

```text
root
 |-- id: long (nullable = true)
 |-- name: string (nullable = true)
 |-- department: string (nullable = true)
 |-- salary: long (nullable = true)
```

### Output

```text
+---+-----+-----------+------+
| id| name| department|salary|
+---+-----+-----------+------+
|101| John|Engineering|120000|
|102|Alice|         HR| 90000|
|103|  Bob|Engineering|150000|
+---+-----+-----------+------+
```

## Writing Data to Parquet

Spark can write DataFrames into Parquet format.

```java
df.write()
    .mode("overwrite")
    .parquet("output/employees");
```

Parquet is the default file format for Spark's `DataFrameWriter` when using `.save()` without specifying a format. You can also explicitly specify it:

```java
df.write()
    .format("parquet")
    .mode("overwrite")
    .save("output/employees");
```

## How to Optimize Parquet Files

Parquet performance depends on how data is organized and written.

### 1. Avoid Small Files

Writing thousands of tiny Parquet files creates overhead in:
- File listing.
- Metadata processing.
- Task scheduling.
- Query planning.

Use `coalesce()` or `repartition()` where appropriate to control output file counts.

```java
df.coalesce(4)
    .write()
    .mode("overwrite")
    .parquet("output/employees");
```

### 2. Choose Appropriate Row Group Sizes

Row groups determine how data is organized within a Parquet file. Larger row groups can improve sequential I/O, but may increase memory requirements.

Choose row group sizes based on:
- Query patterns.
- Available memory.
- File sizes.
- Writer and reader implementation.

### 3. Use Compression

Choose a codec based on the trade-off between CPU consumption, storage cost, and query latency. For general Spark workloads, start with Snappy and benchmark alternatives such as ZSTD.

### 4. Use Partitioning

Partition datasets using frequently filtered columns when appropriate.

Example:

```java
df.write()
    .partitionBy("department")
    .mode("overwrite")
    .parquet("output/employees");
```

This creates directory structures such as:

```text
output/employees/
    department=Engineering/
    department=HR/
```

Partition pruning allows Spark to skip directories that are not required. Avoid partitioning by high-cardinality columns such as employee ID.

### 5. Use Projection Pruning

Select only the columns needed by the query.

```java
df.select("name", "salary")
    .show();
```

### 6. Use Predicate Pushdown

Filter data as early as possible.

```java
df.filter(col("salary").gt(100000))
    .show();
```

### 7. Sort or Cluster Data When Useful

Organizing data by frequently filtered columns can improve the effectiveness of min/max statistics and data skipping. For example:

```java
df.sortWithinPartitions("salary")
    .write()
    .mode("overwrite")
    .parquet("output/employees");
```

This sorts data within each Spark partition. It does not guarantee globally sorted output or optimal row group organization, so validate the resulting layout.

## Important Spark Configurations

Some useful Spark settings for Parquet workloads:

| Configuration | Purpose |
|---|---|
| `spark.sql.parquet.compression.codec` | Controls Parquet compression codec |
| `spark.sql.parquet.filterPushdown` | Enables Parquet filter pushdown |
| `spark.sql.parquet.enableVectorizedReader` | Enables vectorized Parquet reading |
| `spark.sql.files.maxPartitionBytes` | Controls maximum input partition size for file-based scans |
| `spark.sql.parquet.mergeSchema` | Controls schema merging across Parquet files |

Example:

```java
SparkSession spark = SparkSession.builder()
        .appName("ParquetOptimization")
        .master("local[*]")
        .config("spark.sql.parquet.compression.codec", "snappy")
        .config("spark.sql.parquet.filterPushdown", "true")
        .config("spark.sql.parquet.enableVectorizedReader", "true")
        .getOrCreate();
```

These settings should be benchmarked against the actual workload rather than changed blindly.

## Final Summary

| Concept | Purpose |
|---|---|
| Parquet | Columnar binary storage format |
| Row Group | Horizontal collection of rows |
| Column Chunk | Column data within a row group |
| Page | Smallest encoded and compressed data unit |
| Dictionary Encoding | Avoids repeated values |
| RLE | Compresses consecutive repeated values |
| Bit Packing | Stores small integers using fewer bits |
| Compression | Reduces physical storage size |
| Projection Pruning | Reads only required columns |
| Predicate Pushdown | Skips unnecessary data based on filters |
| Partition Pruning | Skips unnecessary directory partitions |

### Key Takeaways

1. Parquet is designed primarily for analytical workloads.
2. Columnar storage reduces unnecessary column reads.
3. Encoding and compression reduce storage requirements.
4. Row groups, column chunks, and pages form the internal storage hierarchy.
5. Projection pruning and predicate pushdown reduce unnecessary data scanning.
6. Proper partitioning, file sizing, and compression improve Spark performance.

**Remember:** Parquet improves analytical performance by reducing how much data needs to be read, transferred, decompressed, and processed.