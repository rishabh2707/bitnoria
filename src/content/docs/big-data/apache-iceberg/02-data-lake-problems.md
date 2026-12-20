---
title: The Problems with Traditional Data Lakes
description: Explore the correctness, evolution, and performance challenges that table formats address.
---

A data lake often starts as files in object storage. Teams write Parquet files, organize them into directories, and query them with engines such as Spark or Trino. This is flexible, but a directory layout alone is a weak table abstraction.

## 1. Listing files is not a transaction

Imagine a writer replacing a partition by deleting old files and then writing new ones. A reader running during that operation may observe an incomplete state. Object stores also do not behave like traditional filesystems with atomic directory renames.

A table needs a commit protocol that publishes a complete, consistent view of its files.

## 2. Schema changes can become ambiguous

Suppose a table has columns `customer_id` and `email`. Later, a column is renamed or dropped and another field is added. If systems infer meaning from physical column positions or names alone, historical files can be interpreted incorrectly.

Iceberg tracks field IDs in its schema metadata. This allows supported schema changes without relying only on a column's current name or position.

## 3. Partition layouts become coupled to queries

With directory-based partitioning, consumers often need to know the physical layout and include partition predicates manually. A query that filters on a timestamp may also need a separate partition-column filter.

This creates brittle queries and makes it difficult to change partition layouts later.

## 4. Historical states are difficult to reproduce

If files are overwritten or deleted without versioned table metadata, reproducing the exact state used by a previous report can be difficult.

Snapshot-based table formats provide a stable view of table state at a point in time.

## 5. Concurrent writers can conflict

Two writers may read the same starting state and attempt incompatible updates. Without a commit protocol, one update can overwrite another or leave metadata inconsistent.

Iceberg uses optimistic concurrency: writers prepare changes and validate/commit them against the latest table state. Conflicting operations may need to be retried or reconciled.

## How Iceberg addresses these challenges

| Data-lake challenge | Iceberg capability |
| --- | --- |
| Partial visibility during updates | Atomic metadata commits |
| Fragile schema changes | Field IDs and schema evolution |
| Query dependence on directory layout | Hidden partitioning |
| Reproducibility | Snapshots and time travel |
| Conflicting writers | Optimistic concurrency and validation |
| Expensive file discovery | Manifests and metadata statistics |

## Important distinction

Iceberg improves table-level correctness, but it does not remove the need for operational discipline. You still need suitable catalog and storage permissions, sensible retention policies, monitoring, and engine compatibility.

**Next:** [Iceberg architecture and metadata](../03-architecture-and-metadata/).

## Official documentation

- [Introduction](https://iceberg.apache.org/docs/latest/)
- [Reliability](https://iceberg.apache.org/docs/latest/reliability/)
