---
title: Install and Configure Apache Spark on macOS
description: Step-by-step guide to installing Apache Spark locally on macOS, configuring Java, setting up a standalone cluster and running Spark applications.
---

# Install and Configure Apache Spark on macOS

This tutorial explains how to install Apache Spark on macOS and configure a local standalone cluster for development and learning.
We will configure a single-machine Spark cluster consisting of:

- **Spark Master:** Coordinates the cluster and manages available resources.
- **Spark Worker:** Provides CPU and memory resources to the cluster.
- **Spark Driver:** Coordinates Spark application execution.
- **Spark Executors:** Execute distributed tasks.

By the end of this tutorial, you will have a working Spark standalone cluster running on your Mac.

## 1. Prerequisites

Before installing Spark, make sure the following tools are available.

| Software | Requirement | Purpose |
|---|---|---|
| macOS | macOS environment | Operating system |
| Java | Java 17 or later | Runs Spark |
| Apache Spark | Spark 4.x | Distributed computing engine |
| Terminal | Zsh / Bash | Execute commands |

### Verify Java installation

Check the installed Java version:

```
java -version
```

For this tutorial, we will use Java 17.
If Java 17 is not installed, you can install it using Homebrew:

```
brew install openjdk@17
```

Configure Java 17:

```
export JAVA_HOME=$(/usr/libexec/java_home -v 17)
```

Verify:

```
echo $JAVA_HOME
java -version
```

**Note:** Spark 4.x requires Java 17 or later. We will use Java 17 throughout this tutorial.

## 2. Install Apache Spark

Apache Spark provides pre-built binary distributions that can be downloaded and installed locally.

### Download Spark

Visit the official download page:

[Apache Spark Downloads](https://spark.apache.org/downloads.html)

Choose:

- Spark Release: Spark 4.x
- Package Type: Pre-built for Apache Hadoop 3.4 and later, or another compatible pre-built distribution offered for your chosen release.
Download and extract the archive.

### Extract Spark

Create a directory to maintain your development tools:

```
mkdir -p ~/tools
```

Move the downloaded archive into the tools directory and extract it:

```
tar -xzf spark-4.x.x-bin-hadoop3.tgz -C ~/tools
```

Rename the extracted directory for convenience:

```
mv ~/tools/spark-4.x.x-bin-hadoop3 ~/tools/spark
```

Your Spark installation will be available at:

```text
~/tools/spark
```

*Replace the archive filename with the actual version you downloaded.*

## 3. Configure Environment Variables

macOS uses Zsh as its default shell.
We will configure the following environment variables:

| Variable | Description |
|---|---|
| JAVA_HOME | Location of Java installation |
| SPARK_HOME | Location of Spark installation |
| PATH | Makes Spark commands accessible globally |

Open your shell configuration file:

```
nano ~/.zshrc
```

Add the following configuration:

```
# Java Configuration
export JAVA_HOME=$(/usr/libexec/java_home -v 17)

# Apache Spark Configuration
export SPARK_HOME="$HOME/tools/spark"

# Spark Binaries
export PATH="$SPARK_HOME/bin:$SPARK_HOME/sbin:$PATH"
```

Save the file and reload the configuration:

```
source ~/.zshrc
```

### Verify Spark installation

Check the Spark version:

```
spark-submit --version
```

You should see the installed Spark version and its associated runtime information.
Verify the installation directory:

```
echo $SPARK_HOME
```

## 4. Start the Spark Master

Spark standalone mode uses a Master process to coordinate the cluster.
The Master manages worker registration and allocates available cluster resources to applications.

Open **Terminal 1** and execute:

```
start-master.sh 

or

$SPARK_HOME/sbin/start-master.sh \
  --host 127.0.0.1 \
  --port 7077 \
  --webui-port 8080

```

The command starts the Spark Master process.

The output will contain information similar to:

```text
starting org.apache.spark.deploy.master.Master
```

Look for the Master URL:

```text
spark://your-mac-hostname:7077
```

For a single-machine setup, you can use:

```text
spark://localhost:7077
```

### Access Spark Master UI

Open the following URL in your browser:

http://localhost:8080

The Spark Master UI provides information about:

- Master status
- Registered workers
- Available CPU cores
- Available memory
- Running applications
- Completed applications

At this point, the Master should be running, but no workers may be registered yet.

## 5. Start the Spark Worker

A Worker provides computing resources to the Spark cluster.

It registers itself with the Master and makes its available CPU cores and memory available for Spark applications.

Open **Terminal 2** and execute:

```
start-worker.sh spark://localhost:7077
```

This starts a Worker process and registers it with the Spark Master.

### Configure Worker Resources

You can explicitly configure the resources allocated to the worker.

```
start-worker.sh \
  --cores 4 \
  --memory 4G \
  spark://localhost:7077
```

Here:

- `--cores 4`: Allocates four CPU cores to the worker.
- `--memory 4G`: Allocates 4 GB of memory to the worker.

Choose resource limits appropriate for your Mac.

### Verify Worker Registration

Open the Spark Master UI again:

http://localhost:8080

You should now see:

- One registered worker
- Available CPU cores
- Available memory
- Worker status

Your local Spark standalone cluster is now ready.

## 6. Verify the Spark Cluster

Now that the Master and Worker are running, let's execute a Spark application.

Spark provides a built-in example application called `SparkPi`.

Execute the following command:

```
spark-submit \
  --class org.apache.spark.examples.SparkPi \
  --master spark://localhost:7077 \
  "$SPARK_HOME/examples/jars/spark-examples_2.13-4.x.x.jar" \
  10
```

Replace the JAR filename with the actual Spark examples JAR available in your installation.

### Understanding the command

| Parameter | Description |
|---|---|
| `spark-submit` | Submits a Spark application |
| `--class` | Specifies the application entry point |
| `--master` | Specifies the Spark Master URL |
| `--class ...SparkPi` | Runs the built-in SparkPi example |
| `10` | Number of iterations used by the example |

During execution:

1. Spark submits the application to the Master.
2. The Master allocates available resources.
3. Executors are launched on the Worker.
4. The application executes tasks.
5. The Driver collects the results.

You should see the calculated value of Pi in the terminal output.

You can also monitor the running application through the Spark Master UI.

## 7. Understanding the Local Cluster Setup

Your Mac is now running multiple Spark processes.

The architecture looks like this:

```text
                  Your Mac
                     |
          +----------+----------+
          |                     |
     Spark Master          Spark Worker
     Port: 7077            Node Resources
     UI: 8080              CPU / Memory
          |                     |
          +----------+----------+
                     |
              Spark Application
                     |
                  Driver
                     |
                 Executors
                     |
                   Tasks
```

**Important:** Although the Master and Worker are running on the same Mac, they are separate processes. This setup simulates a distributed Spark cluster on a single machine.

## 8. Stop the Spark Cluster

After completing your experiments, stop the Spark processes.

In Terminal 2, stop the Worker:

```
stop-worker.sh
```

In Terminal 1, stop the Master:

```
stop-master.sh
```

You can verify that the processes have stopped by checking the Spark Master UI:

http://localhost:8080

## 9. Summary

You have successfully installed and configured Apache Spark on macOS.

The following components are now available:

| Component | Status | Purpose |
|---|---|---|
| Java 17 | Installed | Runtime environment |
| Apache Spark | Installed | Distributed computing engine |
| Spark Master | Running | Cluster coordination |
| Spark Worker | Running | Provides cluster resources |
| Spark Master UI | Accessible | Cluster monitoring |

**What we accomplished:**

- Installed Java 17 and Apache Spark.
- Configured JAVA_HOME and SPARK_HOME.
- Started a Spark standalone Master.
- Registered a Worker with the Master.
- Configured CPU and memory resources.
- Submitted and executed a SparkPi application.

**Next:** Configure a Java project with Maven and run your first Spark application using the local standalone cluster.
