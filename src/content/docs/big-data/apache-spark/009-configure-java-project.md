---
title: Java Spark Application with Maven
description: Create a Java-based Spark application using Maven, configure dependencies, and execute it using IntelliJ IDEA, Maven, or spark-submit.
---

Maven simplifies Java Spark application development by managing dependencies, compiling source code, and packaging applications. It automatically downloads the required Spark libraries.

## 1. Install Maven

On macOS, install Maven using Homebrew:

```
brew install maven
```

Verify the installation:

```
mvn -version
```

## 2. Create a Java Spark Project

Create a Maven project in IntelliJ IDEA with the following structure:

```text
spark-local-demo/
├── pom.xml
└── src/
    └── main/
        └── java/
            └── org/
                └── example/
                    └── SparkLocalApp.java
```

## 3. Configure Spark Dependencies

Update `pom.xml` with the required Spark SQL dependency.

```xml
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0
         https://maven.apache.org/xsd/maven-4.0.0.xsd">

    <modelVersion>4.0.0</modelVersion>

    <groupId>org.example</groupId>
    <artifactId>spark-local-demo</artifactId>
    <version>1.0-SNAPSHOT</version>

    <properties>
        <maven.compiler.release>17</maven.compiler.release>
        <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
        <spark.version>4.3.0</spark.version>
    </properties>

    <dependencies>
        <dependency>
            <groupId>org.apache.spark</groupId>
            <artifactId>spark-sql_2.13</artifactId>
            <version>${spark.version}</version>
        </dependency>
    </dependencies>

    <build>
        <plugins>
            <plugin>
                <groupId>org.apache.maven.plugins</groupId>
                <artifactId>maven-compiler-plugin</artifactId>
                <version>3.13.0</version>
                <configuration>
                    <release>17</release>
                </configuration>
            </plugin>
        </plugins>
    </build>
</project>
```

**Key configurations:**

- `spark-sql_2.13`: Provides Spark SQL, DataFrame and Dataset APIs.
- `spark.version`: Specifies the Spark version.
- `maven.compiler.release`: Configures Java 17 compilation.

## 4. Develop the Spark Application

Create `SparkLocalApp.java` under `src/main/java/org/example/`.

The application creates employee data, converts it into a DataFrame, and calculates average salaries by department.

```java
package org.example;

import org.apache.spark.sql.SparkSession;
import org.apache.spark.sql.Dataset;
import org.apache.spark.sql.Row;

import java.util.Arrays;
import java.util.List;

public class SparkLocalApp {

    public static void main(String[] args) {

        SparkSession spark = SparkSession.builder()
                .appName("Local Spark Java Application")
                .master("local[*]")
                .config("spark.driver.host", "127.0.0.1")
                .config("spark.sql.shuffle.partitions", "4")
                .getOrCreate();

        spark.sparkContext().setLogLevel("WARN");

        try {
            List<String> employees = Arrays.asList(
                    "Rishabh,Engineering,150000",
                    "Amit,Engineering,120000",
                    "Priya,HR,90000",
                    "Rahul,Engineering,130000",
                    "Neha,HR,95000"
            );

            Dataset<String> employeeData =
                    spark.createDataset(
                            employees,
                            org.apache.spark.sql.Encoders.STRING()
                    );

            Dataset<Row> employeeDF = employeeData.map(
                    line -> {
                        String[] parts = line.split(",");
                        return org.apache.spark.sql.RowFactory.create(
                                parts[0],
                                parts[1],
                                Integer.parseInt(parts[2])
                        );
                    },
                    org.apache.spark.sql.Encoders.row(
                            new org.apache.spark.sql.types.StructType()
                                    .add("name", "string")
                                    .add("department", "string")
                                    .add("salary", "integer")
                    )
            );

            employeeDF.createOrReplaceTempView("employees");

            spark.sql(
                    "SELECT department, AVG(salary) AS avg_salary " +
                    "FROM employees GROUP BY department"
            ).show();

        } finally {
            spark.stop();
        }
    }
}
```

**Expected output:**

```text
+-----------+----------+
| department|avg_salary|
+-----------+----------+
|Engineering|  133333.3|
|         HR|   92500.0|
+-----------+----------+
```

## 5. Build and Execute the Application

There are three ways to execute the application.

### Option A: IntelliJ IDEA

1. Open the Maven project in IntelliJ IDEA.
2. Set the Project SDK to Java 17.
3. Allow Maven to download dependencies.
4. Open `SparkLocalApp.java`.
5. Right-click `main()` and select **Run**.

### Option B: Maven Command Line

Compile the application:

```
mvn clean compile
```

Execute using Maven Exec:

```
mvn exec:java -Dexec.mainClass="org.example.SparkLocalApp"
```

To use this command, add the `exec-maven-plugin` to `pom.xml`:

```xml
<plugin>
    <groupId>org.codehaus.mojo</groupId>
    <artifactId>exec-maven-plugin</artifactId>
    <version>3.5.0</version>
</plugin>
```

### Option C: Submit Using spark-submit

`spark-submit` is the standard utility for submitting Spark applications to a Spark cluster.

**Step 1: Package the application**

```
mvn clean package
```

This generates:

```text
target/spark-local-demo-1.0-SNAPSHOT.jar
```

**Step 2: Submit the application**

Make sure your Spark Standalone master and worker processes are running.

Execute:

```
spark-submit \
  --class org.example.SparkLocalApp \
  --master spark://127.0.0.1:7077 \
  --deploy-mode client \
  --executor-cores 2 \
  --total-executor-cores 4 \
  --executor-memory 2g \
  target/spark-local-demo-1.0-SNAPSHOT.jar
```

**Understanding spark-submit parameters:**

| Parameter | Description |
|---|---|
| `--class` | Main class of the Spark application |
| `--master` | Spark cluster master URL |
| `--deploy-mode client` | Runs the driver in the submitting client process |
| `--executor-cores 2` | Allocates 2 CPU cores per executor |
| `--total-executor-cores 4` | Requests 4 executor cores in total |
| `--executor-memory 2g` | Allocates 2 GB memory per executor |
| JAR path | Packaged application JAR |

> **Important:** For cluster execution, remove `.master("local[*]")` from the application's `SparkSession` configuration. Otherwise, the application can override the cluster master specified through `spark-submit`. The `spark-submit` command should control the execution master.

Also ensure the Spark version, Scala binary version, Java runtime, and application dependencies are compatible with the cluster.

## 6. Execution Workflow

```text
Install Maven
     |
     v
Create Java Maven Project
     |
     v
Configure Spark Dependencies
     |
     v
Develop Spark Application
     |
     v
Build using Maven
     |
     v
Execute Application
     |
     +--------------------+--------------------+
     |                    |                    |
     v                    v                    v
 IntelliJ IDEA        Maven Exec          spark-submit
     |                    |                    |
     v                    v                    v
 Local Execution     Local Execution     Spark Cluster
```

## Summary

- **Maven:** Manages dependencies and builds the application.
- **IntelliJ IDEA:** Supports development and debugging.
- **Maven Exec:** Runs the application using Maven dependencies.
- **spark-submit:** Submits the packaged application to a Spark runtime or cluster.