---
title: "Handling Data in Apache Spark: Parsing Modes and Save Modes"
description: "Learn how Apache Spark handles malformed input records using parsing modes and controls existing output data using save modes."
---

Apache Spark provides different modes to control how data is processed when reading and writing datasets. These modes are broadly classified into two categories:

1. **Data Parsing Modes:** Define how Spark handles malformed records while reading structured data such as CSV and JSON.
2. **Save Modes:** Define how Spark behaves when writing data to an output location that may already contain data.

Understanding these modes is important when building reliable data processing pipelines, handling data quality issues, and managing output datasets.

## Data Parsing Modes

When reading structured data, Spark may encounter malformed records due to invalid values, incorrect formats, or inconsistencies between the input data and the defined schema. Spark provides three parsing modes to control how these records are handled:

| Parsing Mode | Description |
|---|---|
| `PERMISSIVE` | Processes records and handles malformed fields by assigning null values where possible. |
| `DROPMALFORMED` | Discards entire malformed records. |
| `FAILFAST` | Throws an exception when a malformed record is encountered. |

Let's understand each mode with an example.

### Sample Input Dataset

Consider an employee CSV file named `employees.csv`:

```csv
id,name,salary
1,John,75000
2,Alice,invalid
3,Bob,70000
```

Suppose the expected schema defines the `salary` column as `DoubleType`. The second record contains an invalid salary value (`invalid`), which cannot be converted into a numeric value. Depending on the parsing mode, Spark handles this record differently.

### PERMISSIVE Mode

`PERMISSIVE` is the default parsing mode in Spark.

When Spark encounters a malformed record:

- It attempts to process the record.
- Invalid fields are generally assigned `null`.
- The remaining valid records continue to be processed.
- The original malformed record can optionally be captured using a corrupt-record column.

**Java Example:**

```java
Dataset<Row> df = spark.read()
        .option("header", "true")
        .option("mode", "PERMISSIVE")
        .schema(employeeSchema)
        .csv("data/employees.csv");

df.show();
```

**Expected Output:**

```text
+---+-----+-------+
| id| name| salary|
+---+-----+-------+
|  1| John|75000.0|
|  2|Alice|   NULL|
|  3|  Bob|70000.0|
+---+-----+-------+
```

**When to use:**

- When processing should continue despite occasional data quality issues.
- When invalid values need to be identified and corrected later.
- When processing large datasets where rejecting the entire input is undesirable.

### DROPMALFORMED Mode

`DROPMALFORMED` instructs Spark to discard an entire record if it identifies that record as malformed. Unlike `PERMISSIVE`, Spark does not retain the malformed record in the resulting DataFrame.

**Java Example:**

```java
Dataset<Row> df = spark.read()
        .option("header", "true")
        .option("mode", "DROPMALFORMED")
        .schema(employeeSchema)
        .csv("data/employees.csv");

df.show();
```

**Expected Output:**

```text
+---+----+-------+
| id|name| salary|
+---+----+-------+
|  1|John|75000.0|
|  3| Bob|70000.0|
+---+----+-------+
```

The second record is excluded because its salary value cannot be parsed as a valid `DoubleType`.

**When to use:**

- When malformed records should not enter downstream processing.
- When invalid records can safely be discarded according to business requirements.
- When only valid records should be included in subsequent transformations.

**Important:** Spark does not automatically create an audit log or quarantine dataset for dropped records. If those records need to be investigated, implement a separate validation and error-handling process.

### FAILFAST Mode

`FAILFAST` instructs Spark to throw an exception when it encounters a malformed record during parsing. Instead of returning a successfully parsed DataFrame containing the malformed record, Spark fails the parsing operation.

**Java Example:**

```java
Dataset<Row> df = spark.read()
        .option("header", "true")
        .option("mode", "FAILFAST")
        .schema(employeeSchema)
        .csv("data/employees.csv");

df.show();
```

**Expected Behavior:**

```text
Exception:
Malformed records detected during parsing.
```

The exception is raised when Spark evaluates the input data. Since Spark uses lazy evaluation, the error may not occur immediately when the DataFrame is defined. It can occur when an action such as `show()`, `count()`, or `collect()` triggers execution.

**When to use:**

- When input data must strictly follow a predefined schema.
- When malformed records indicate a critical data quality issue.
- When processing should stop rather than continue with potentially unreliable data.

## apturing Malformed Records

In `PERMISSIVE` mode, Spark can retain the original malformed input record in a dedicated column instead of simply making the invalid field null. This is particularly useful when implementing data quality monitoring, debugging, and error-handling pipelines. Spark supports this through the `columnNameOfCorruptRecord` option.

### Define a Schema with a Corrupt Record Column

Add an additional string field to the employee schema:

```java
StructType employeeSchema = new StructType(new StructField[] {
    new StructField("id", DataTypes.IntegerType, true, Metadata.empty()),
    new StructField("name", DataTypes.StringType, true, Metadata.empty()),
    new StructField("salary", DataTypes.DoubleType, true, Metadata.empty()),
    new StructField("_corrupt_record", DataTypes.StringType, true, Metadata.empty())
});
```

### Read the CSV File

Configure Spark to use `_corrupt_record` to store malformed input records:

```java
Dataset<Row> df = spark.read()
        .option("header", "true")
        .option("mode", "PERMISSIVE")
        .option("columnNameOfCorruptRecord", "_corrupt_record")
        .schema(employeeSchema)
        .csv("data/employees.csv");
```

### Identify Malformed Records

Filter records where the corrupt-record column contains a value:

```java
df.filter(col("_corrupt_record").isNotNull())
        .show(false);
```

This allows you to separate valid records from records that require further investigation.

**Important:** The corrupt-record column captures records that Spark classifies as malformed. It is not a general-purpose validation mechanism for every business rule violation. For example, a negative salary may be syntactically valid but still violate a business requirement.

## Comparison of Data Parsing Modes

The following table summarizes the differences between the three parsing modes.

| Feature | PERMISSIVE | DROPMALFORMED | FAILFAST |
|---|---|---|---|
| Valid records | Processed | Processed | Processed until failure |
| Malformed records | Retained where possible | Entire record dropped | Causes exception |
| Invalid fields | Generally set to null | Entire record discarded | Parsing fails |
| Original malformed record | Can be captured | Not retained by this mode | Available in exception context |
| Pipeline behavior | Continues | Continues | Fails |
| Typical use case | Flexible processing | Discard invalid records | Strict validation |

**Note:** Malformed-record classification depends on the file format, schema, and parser options. For CSV, column pruning can also affect which records Spark identifies as malformed.

## Save Modes in Apache Spark

Parsing modes control how Spark reads input data. Save modes control how Spark writes output data when the destination already exists. For example, consider writing an employee DataFrame to:

```text
output/employees
```

If this location already contains data, Spark needs to determine whether the existing data should be preserved, replaced, or ignored.

Spark provides four save modes:

| Save Mode | Description |
|---|---|
| `Append` | Adds new records to the existing data. |
| `Overwrite` | Replaces existing data with the new output. |
| `Ignore` | Skips the write operation if the destination already exists. |
| `ErrorIfExists` | Throws an exception if the destination already exists. |

### Append

`Append` adds the new output data to the existing destination without intentionally replacing the existing data.

**Java Example:**

```java
df.write()
        .mode(SaveMode.Append)
        .parquet("output/employees");
```

**Use cases:**

- Adding daily transaction records to an existing dataset.
- Processing incremental data.
- Maintaining historical records across multiple batch executions.

### Overwrite

`Overwrite` replaces the existing output at the destination with the newly written data.

**Java Example:**

```java
df.write()
        .mode(SaveMode.Overwrite)
        .parquet("output/employees");
```

**Use cases:**

- Rebuilding a complete dataset.
- Refreshing materialized output.
- Reprocessing historical data.

**Important:** Overwrite behavior can depend on the data source, partition configuration, and table implementation. Do not assume it always provides an atomic replacement.

### Ignore

`Ignore` skips the write operation if the destination already exists.

If the destination does not exist, Spark writes the data normally.

**Java Example:**

```java
df.write()
        .mode(SaveMode.Ignore)
        .parquet("output/employees");
```

**Use cases:**

- Creating an output dataset only if it does not already exist.
- Avoiding accidental replacement of existing output.
- Running initialization jobs that should not overwrite previously generated data.

### ErrorIfExists

`ErrorIfExists` instructs Spark to throw an exception if the destination already exists. If the destination does not exist, Spark writes the data normally.

**Java Example:**

```java
df.write()
        .mode(SaveMode.ErrorIfExists)
        .parquet("output/employees");
```

**Use cases:**

- Preventing accidental overwrites.
- Ensuring that output destinations are unique.
- Detecting unexpected existing data during pipeline execution.

`ErrorIfExists` is the default save mode when no explicit mode is specified.

## Comparison of Save Modes

| Feature | Append | Overwrite | Ignore | ErrorIfExists |
|---|---|---|---|---|
| Destination exists | Adds data | Replaces data | Skips write | Throws exception |
| Destination does not exist | Creates output | Creates output | Creates output | Creates output |
| Existing data preserved | Yes | No | Yes | Yes |
| Typical use case | Incremental ingestion | Full refresh | Conditional creation | Prevent accidental overwrite |

## Parsing Modes vs. Save Modes

Although both are called modes, they serve different purposes in a Spark application.

| Aspect | Parsing Modes | Save Modes |
|---|---|---|
| Purpose | Handle malformed input records | Control existing output data |
| Applied during | Reading data | Writing data |
| Supported modes | PERMISSIVE, DROPMALFORMED, FAILFAST | Append, Overwrite, Ignore, ErrorIfExists |
| Main concern | Data quality | Output management |
| Common operations | `spark.read()` | `df.write()` |

## Important Considerations

When implementing parsing and save modes in production Spark applications, keep the following considerations in mind:

1. **Lazy Evaluation:** Spark evaluates transformations lazily. Parsing errors may appear only when an action triggers execution.
2. **Data Quality:** Parsing modes handle structural and type-conversion issues, but they do not replace business-level data validation.
3. **Error Handling:** Use corrupt-record columns or dedicated quarantine pipelines when malformed records need to be investigated.
4. **Save Mode Semantics:** The exact behavior of save modes may vary depending on the underlying data source and table implementation.
5. **Transactional Guarantees:** Built-in save modes do not independently provide transactional guarantees, distributed locking, or concurrency control.

## Summary

Apache Spark provides parsing modes and save modes to give developers control over data ingestion and output management.

- **PERMISSIVE:** Continues processing while handling malformed fields.
- **DROPMALFORMED:** Discards entire malformed records.
- **FAILFAST:** Stops parsing by throwing an exception.
- **Append:** Adds data to existing output.
- **Overwrite:** Replaces existing output.
- **Ignore:** Skips writing when the destination exists.
- **ErrorIfExists:** Fails when the destination already exists.

Choosing the appropriate modes depends on your application's data quality requirements, error-handling strategy, and data storage design.