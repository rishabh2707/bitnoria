---
title: "SparkSession and SparkContext in Apache Spark"
---

Apache Spark provides two important entry points for interacting with its execution engine:

- **SparkSession:** High-level entry point for DataFrames, Datasets, and Spark SQL.
- **SparkContext:** Core-level entry point for RDDs and distributed execution.

SparkSession was introduced in Spark 2.0 to provide a unified interface for working with Spark.

## SparkContext

### What is SparkContext?

`SparkContext` connects a Spark application to the execution environment and provides access to Spark Core functionality.

**Key responsibilities:**
- Creating and managing RDDs.
- Coordinating distributed execution.
- Managing broadcast variables and accumulators.
- Accessing application and cluster configuration.

### Java example

```java
SparkConf conf = new SparkConf()
        .setAppName("BitnoriaSparkApp")
        .setMaster("local[*]");

JavaSparkContext sc = new JavaSparkContext(conf);

JavaRDD<String> data = sc.parallelize(
        Arrays.asList("Spark", "Java", "Hadoop")
);

data.collect().forEach(System.out::println);

sc.close();
```

## SparkSession

### What is SparkSession?

`SparkSession` is the unified entry point for working with structured data in Apache Spark.

**Key responsibilities:**
- Creating DataFrames and Datasets.
- Executing Spark SQL queries.
- Reading and writing CSV, JSON, and Parquet files.
- Managing SQL configurations and catalog operations.
- Supporting Structured Streaming.

### Java example

```java
SparkSession spark = SparkSession.builder()
        .appName("BitnoriaSparkApp")
        .master("local[*]")
        .getOrCreate();

Dataset<Row> employees = spark.read()
        .option("header", "true")
        .option("inferSchema", "true")
        .csv("employees.csv");

employees.show();

spark.stop();
```

## Relationship Between SparkSession and SparkContext

SparkSession internally uses SparkContext to communicate with the Spark execution environment.

![Spark Session and Spark Context](./images/relationship-btw-context-and-session.svg)

You can access SparkContext directly through SparkSession:

```java
SparkContext sc = spark.sparkContext();
```

For Java RDD operations:

```java
JavaSparkContext jsc =
    JavaSparkContext.fromSparkContext(
        spark.sparkContext()
    );
```

## SparkSession vs SparkContext

| Feature | SparkSession | SparkContext |
|---|---|---|
| Introduced | Spark 2.0 | Spark 1.0 |
| Abstraction | High-level | Core-level |
| DataFrames / Datasets | Yes | No direct API |
| Spark SQL | Yes | No direct API |
| RDDs | Through SparkContext | Directly |
| Broadcast Variables | Through SparkContext | Yes |
| Accumulators | Through SparkContext | Yes |
| Cluster Connectivity | Through SparkContext | Yes |

## When to Use Which?

| Use Case | Recommended API |
|---|---|
| Reading CSV, JSON, Parquet | SparkSession |
| Creating DataFrames and Datasets | SparkSession |
| Executing SQL queries | SparkSession |
| Creating RDDs | SparkContext |
| Broadcast variables and accumulators | SparkContext |
| Accessing application details | SparkContext |

**Best Practice:** Use SparkSession as the primary entry point for modern Spark applications. Access SparkContext through it whenever lower-level Spark functionality is required.

## Key Takeaways

- SparkSession provides a unified interface for structured data processing.
- SparkContext provides access to Spark Core functionality.
- SparkSession internally uses SparkContext.
- Use `spark.sparkContext()` to access the underlying SparkContext.
- A Spark application typically uses one active SparkContext per JVM.