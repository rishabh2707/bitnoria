---
title: Introduction to Apache Iceberg
description: Understand what Apache Iceberg is, why it exists, and the capabilities it adds to data lakes.
---

## What is Apache Iceberg?

Apache Iceberg is an open table format for large analytic datasets. It defines how a table's data files and metadata are organized so that query engines can treat files in object storage or distributed filesystems as a reliable table.

A table format is not a query engine, storage system, or file format. Iceberg sits between compute engines and the underlying files:

- **Storage:** S3, ADLS, GCS, HDFS, or another supported file system.
- **Data files:** commonly Parquet, ORC, or Avro.
- **Table format:** Iceberg metadata and table semantics.
- **Compute engines:** Spark, Flink, Trino, Hive, and others.

## Why does it matter?

A directory of Parquet files does not, by itself, provide a complete table contract. Applications need a reliable way to discover which files belong to a table, understand its schema, track changes, and coordinate updates.

Iceberg adds capabilities such as:

- Atomic table metadata commits.
- Schema evolution by field identity.
- Hidden partitioning and partition evolution.
- Snapshot-based time travel.
- Metadata-driven file pruning.
- Optimistic concurrency for multiple writers.
- An open specification and multi-engine interoperability.

## Iceberg is not a replacement for everything

Iceberg does not replace Spark or Flink, and it does not dictate a single storage vendor. It provides table metadata and semantics that compatible engines implement.

For example, Spark can execute a query, while Iceberg determines the table snapshot and files that query should read.

## A simple mental model

Apache Iceberg sits between compute engines and the underlying storage layer.

![Apache Iceberg Lakehouse Architecture](./images/iceberg-lakehouse-architecture.svg)

As shown above, compute engines interact with Iceberg through a catalog, which resolves table metadata and identifies the relevant data files. Think of an Iceberg table as two connected layers:

1. **Data layer:** immutable data and delete files containing records.
2. **Metadata layer:** metadata describing schemas, partition specs, snapshots, manifests, and the files visible in each snapshot.

A reader first resolves a table through a catalog, loads its metadata, plans the scan, and then reads the relevant data files.

## When should you consider Iceberg?

Iceberg is useful when you need large-scale analytics, multiple compute engines, reliable concurrent writes, schema or partition changes, reproducible historical reads, or better control over data-lake operations.

It may be unnecessary for a small collection of files with one writer and no table-level requirements.

## Key takeaways

- Iceberg is an open table format, not a compute engine.
- It separates logical table semantics from physical file layout.
- Metadata enables reliable table operations and efficient planning.
- Multiple engines can work against the same table when they support the relevant Iceberg features.

**Next:** [The problems with traditional data lakes](../02-data-lake-problems/).

## Official documentation

- [Introduction](https://iceberg.apache.org/docs/latest/)
- [Iceberg specification](https://iceberg.apache.org/spec/)
