---
title: "Reading JSON Files in Apache Spark (Java)"
---

## Introduction

Apache Spark provides built-in support for reading JSON files and converting them into DataFrames.

JSON data can be:
- Line-delimited JSON (JSONL).
- Multiline JSON (pretty-printed JSON).
- Nested JSON containing objects and arrays.

Spark can automatically infer the schema or use an explicitly defined schema.

## Reading a JSON File

Use `spark.read().json()` to read a JSON file into a DataFrame.

### Example: employees.json

```json
{"id": 101, "name": "John", "salary": 120000}
{"id": 102, "name": "Alice", "salary": 90000}
{"id": 103, "name": "Bob", "salary": 150000}
```

### Java Code

```java
SparkSession spark = SparkSession.builder()
        .appName("ReadJsonExample")
        .master("local[*]")
        .getOrCreate();

Dataset<Row> df = spark.read()
        .json("data/employees.json");

df.printSchema();
df.show();
```

### Output

**Schema:**

```text
root
 |-- id: long (nullable = true)
 |-- name: string (nullable = true)
 |-- salary: long (nullable = true)
```

**DataFrame:**

```text
+---+-----+------+
| id| name|salary|
+---+-----+------+
|101| John|120000|
|102|Alice| 90000|
|103|  Bob|150000|
+---+-----+------+
```

By default, Spark infers the schema from JSON data.

## Handling Different Keys in JSON Records

What happens when different JSON records contain different numbers of keys? Consider this JSON file:

```json
{"id": 101, "name": "John", "salary": 120000}
{"id": 102, "name": "Alice", "salary": 90000, "department": "HR"}
{"id": 103, "name": "Bob", "salary": 150000}
```

The first record contains three keys, while the second contains four.

### How does Spark handle this?

Spark can infer a unified schema containing all available fields. If a field is missing in a record, Spark represents its value as `null`.

**Output:**

```text
+---+-----+------+----------+
| id| name|salary|department|
+---+-----+------+----------+
|101| John|120000|      NULL|
|102|Alice| 90000|        HR|
|103|  Bob|150000|      NULL|
+---+-----+------+----------+
```

**Key takeaway:**
- Different records can have different keys.
- Spark creates a unified schema.
- Missing fields are represented as `null`.

For production workloads, prefer an explicit schema when the expected structure is known. This avoids schema inference overhead and provides predictable data types.

## Line-Delimited JSON vs Multiline JSON

Spark supports two common JSON formats.

### A. Line-Delimited JSON (Default)

Each line represents an independent JSON object.

**employees.json**

```json
{"id": 101, "name": "John", "salary": 120000}
{"id": 102, "name": "Alice", "salary": 90000}
{"id": 103, "name": "Bob", "salary": 150000}
```

Read using:

```java
Dataset<Row> df = spark.read()
        .option("multiLine", "false")
        .json("data/employees.json");
```

**Characteristics:**
- One JSON record per line.
- Default Spark JSON reading behavior.
- Supports parallel processing across input partitions.
- Well suited for streaming ingestion and large JSON datasets.

### B. Multiline JSON

A JSON object can span multiple lines, making the file easier to read.

**employees.json**

```json
[
  {
    "id": 101,
    "name": "John",
    "salary": 120000
  },
  {
    "id": 102,
    "name": "Alice",
    "salary": 90000
  }
]
```

Read using:

```java
Dataset<Row> df = spark.read()
        .option("multiLine", "true")
        .json("data/employees.json");
```

**Characteristics:**
- JSON records can span multiple lines.
- Useful for pretty-printed JSON documents.
- Spark treats each file as a JSON document.
- Less suitable for parallel processing within a single large file.

### Comparison

| Feature | Line-Delimited | Multiline |
|---|---|---|
| JSON structure | One record per line | Records can span lines |
| Default mode | Yes | No |
| Parallelism | Better within large files | Primarily file-level |
| Read performance | Generally faster for large datasets | Can be slower for large files |
| Best suited for | Large-scale ingestion | Structured JSON documents |

### Which one is faster?

**Generally, line-delimited JSON is faster for large datasets.**

Reasons:
1. Spark can split compatible input files into multiple partitions.
2. Multiple partitions can be processed in parallel.
3. Each line can be parsed as an independent JSON record.

Multiline JSON generally requires reading and parsing each file as a whole document, limiting parallelism within a single large file.

Actual performance also depends on file sizes, compression, number of files, and cluster resources.

## Reading Nested JSON

JSON frequently contains nested objects and arrays.

Consider the following JSON:

```json
{
  "id": 101,
  "name": "John",
  "salary": 120000,
  "address": {
    "city": "Bangalore",
    "state": "Karnataka"
  },
  "skills": ["Java", "Spark", "Kafka"]
}
```

### Reading Nested JSON

```java
Dataset<Row> df = spark.read()
        .option("multiLine", "true")
        .json("data/nested-employees.json");

df.printSchema();
df.show(false);
```

### Output Schema

```text
root
 |-- address: struct
 |    |-- city: string
 |    |-- state: string
 |-- id: long
 |-- name: string
 |-- salary: long
 |-- skills: array
 |    |-- element: string
```

Spark automatically identifies nested objects as `struct` and arrays as `array`.

### Accessing Nested Fields

Use dot notation to access nested fields.

```java
Dataset<Row> result = df.select(
        col("id"),
        col("name"),
        col("address.city").alias("city"),
        col("address.state").alias("state")
);

result.show(false);
```

**Output:**

```text
+---+----+---------+----------+
| id|name|city     |state     |
+---+----+---------+----------+
|101|John|Bangalore|Karnataka |
+---+----+---------+----------+
```

### Exploding Arrays

Use `explode()` to convert array elements into individual rows.

```java
Dataset<Row> skillsDf = df.select(
        col("id"),
        col("name"),
        explode(col("skills")).alias("skill")
);

skillsDf.show();
```

**Output:**

```text
+---+----+------+
| id|name| skill|
+---+----+------+
|101|John|  Java|
|101|John| Spark|
|101|John| Kafka|
+---+----+------+
```

## Handling Corrupted JSON Records

JSON files may contain malformed or invalid records.

Consider this file:

```json
{"id": 101, "name": "John", "salary": 120000}
{"id": 102, "name": "Alice", "salary": }
{"id": 103, "name": "Bob", "salary": 150000}
```

The second record is invalid because the salary value is missing.

Spark provides three parsing modes:

| Mode | Behavior |
|---|---|
| PERMISSIVE | Keeps valid records and captures malformed records when configured. |
| DROPMALFORMED | Drops malformed records. |
| FAILFAST | Fails immediately when malformed data is encountered. |

### Using PERMISSIVE Mode

We can capture corrupted records instead of losing them.

First, define a schema containing the special corrupt-record column.

```java
StructType schema = new StructType()
        .add("id", DataTypes.LongType)
        .add("name", DataTypes.StringType)
        .add("salary", DataTypes.LongType)
        .add("_corrupt_record", DataTypes.StringType);

Dataset<Row> df = spark.read()
        .schema(schema)
        .option("mode", "PERMISSIVE")
        .option("columnNameOfCorruptRecord", "_corrupt_record")
        .json("data/employees.json");

df.show(false);
```

**Output (illustrative):**

```text
+---+-----+------+------------------------------------------+
| id| name|salary|_corrupt_record                           |
+---+-----+------+------------------------------------------+
|101| John|120000|NULL                                      |
|NULL|NULL|  NULL|{"id": 102, "name": "Alice", "salary": }  |
|103|  Bob|150000|NULL                                      |
+---+-----+------+------------------------------------------+
```

The malformed record is preserved in `_corrupt_record`, while valid records are processed normally.

**Important:** The corrupt-record column must be included in the supplied schema when explicitly capturing malformed records. Corrupt-record behavior also depends on the JSON parser and the type of malformed input.

### Using FAILFAST

```java
Dataset<Row> df = spark.read()
        .option("mode", "FAILFAST")
        .json("data/employees.json");
```

Spark throws an exception when it encounters malformed JSON.

### Using DROPMALFORMED

```java
Dataset<Row> df = spark.read()
        .option("mode", "DROPMALFORMED")
        .json("data/employees.json");
```

Spark skips malformed records and processes valid records.

## Best Practices

1. Prefer line-delimited JSON for large-scale data ingestion.
2. Use explicit schemas for production workloads.
3. Use `multiLine=true` only when the JSON file contains multiline documents.
4. Use `printSchema()` to inspect nested structures.
5. Use `explode()` to flatten arrays when required.
6. Prefer `PERMISSIVE` when malformed records need to be investigated.
7. Avoid unnecessary schema inference for frequently processed files.

**Key takeaway:** Spark makes JSON processing straightforward by supporting schema inference, nested structures, parallel processing, and configurable error handling.