---
title: Iceberg Architecture and Metadata
description: Learn how metadata files, manifests, snapshots, and data files form an Iceberg table.
---

Iceberg's design separates a table's logical state from the physical files that store its rows. Understanding this metadata hierarchy is essential for debugging, performance tuning, and safe maintenance.

## High-level components

![Apache Iceberg metadata hierarchy](./images/iceberg-metadata-hierarchy.svg)

An Iceberg table typically contains:

- **Data files:** files containing table rows, often Parquet, ORC, or Avro.
- **Delete files:** files representing deleted rows, depending on the delete mode and table format version.
- **Manifest files:** lists of data or delete files and associated metadata.
- **Manifest list / snapshot root:** identifies the manifests that make up a snapshot. The exact structure differs by table format version.
- **Metadata JSON:** describes the table schema, partition specs, properties, snapshots, and current metadata state.
- **Catalog entry:** maps a table identifier to the current table metadata location.

## Conceptual metadata flow

```text
Catalog
  |
  v
Current table metadata
  |
  +--> schemas and partition specs
  |
  +--> snapshots
         |
         v
     Snapshot root
         |
         v
      Manifests
         |
         v
   Data files / delete files
```

This is a conceptual diagram. The exact metadata file structure depends on the Iceberg table format version.

## What is a snapshot?

A snapshot represents a table state at a particular point in time. It identifies the set of data and delete files that make up that state.

A write generally creates new files and commits new metadata that points to a new snapshot. Existing readers can continue using the snapshot they planned against, while new readers resolve the newer committed state.

## What is a manifest?

A manifest records information about data or delete files, including partition information and file-level statistics. Engines can use these details to avoid opening files that cannot satisfy a query.

Manifests are metadata; they do not contain the table's actual row payload.

## Why not list every object-store file?

Listing a large directory tree for every query is expensive and can be unreliable as a table-discovery mechanism. Iceberg's metadata provides a committed inventory of table files and statistics that can be used during planning.

## Metadata tables

Spark integration exposes metadata tables that can be queried for inspection. Common examples include:

```sql
-- Inspect snapshots
SELECT * FROM prod.analytics.events.snapshots;

-- Inspect manifest metadata
SELECT * FROM prod.analytics.events.manifests;

-- Inspect files in the current table state
SELECT * FROM prod.analytics.events.files;
```

Metadata table names and available columns can vary with the engine and Iceberg version. Consult the relevant engine documentation before building automation around them.

## Table format versions

Iceberg's specification evolves over time. Features and metadata structures may differ by format version. Do not assume that every engine or connector supports every feature just because the table can be opened.

## Key takeaways

- The catalog resolves the table; metadata describes its current state.
- Snapshots provide versioned table states.
- Manifests describe files and help with planning.
- Data files contain records; metadata files describe how those records form a table.

**Next:** [Catalogs and table identification](../04-catalogs/).

## Official documentation

- [Iceberg specification](https://iceberg.apache.org/spec/)
- [Table reliability](https://iceberg.apache.org/docs/latest/reliability/)
- [Spark queries and metadata tables](https://iceberg.apache.org/docs/latest/spark-queries/)
