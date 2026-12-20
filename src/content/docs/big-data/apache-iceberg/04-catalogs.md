---
title: Iceberg Catalogs
description: Understand the role of catalogs, namespaces, identifiers, and metadata pointers.
---

A catalog is the entry point used by a compute engine to find and manage tables. It maps a logical table identifier to the table's current metadata location and coordinates updates to that reference.

## Why does Iceberg need a catalog?

A table's files may live in object storage, but an engine still needs to answer:

- Where is the table metadata?
- What is the current committed table state?
- How do I create or drop a table identifier?
- How are concurrent metadata updates coordinated?

The catalog provides the namespace and table-identifier layer. Iceberg's table metadata provides the table state.

## Common catalog options

Iceberg supports multiple catalog implementations. Examples include:

- **HadoopCatalog:** filesystem-based catalog suitable for certain filesystem-backed use cases.
- **HiveCatalog:** uses a Hive Metastore for table registration.
- **REST catalog:** communicates through the Iceberg REST Catalog protocol.
- **AWS Glue catalog:** integrates with the AWS Glue Data Catalog.
- **JDBC catalog:** stores catalog information in a relational database.
- **Nessie:** supports versioned catalog capabilities through the Nessie project.

Each catalog has different deployment, security, availability, and operational characteristics. Select one based on your platform and engine support.

## Catalog, namespace, and table

A common identifier shape is:

```text
catalog_name.namespace_name.table_name
```

For example:

```sql
SELECT * FROM lakehouse.sales.orders;
```

Here, `lakehouse` is the catalog, `sales` is the namespace, and `orders` is the table.

The exact identifier syntax depends on the engine and catalog configuration.

## Catalog responsibilities versus storage responsibilities

| Catalog | Object storage |
| --- | --- |
| Resolves table identifiers | Stores data and metadata files |
| Publishes current metadata pointer | Persists file contents |
| Coordinates catalog-level updates | Enforces storage access controls |
| Provides namespace operations | Provides durability and storage lifecycle |

A catalog is not a replacement for storage permissions. A user may be able to resolve a table but still lack permission to read its files.

## Design considerations

When selecting a catalog, evaluate:

1. Which engines must access the same tables?
2. What authentication and authorization model is required?
3. How is catalog availability monitored and recovered?
4. How are metadata pointers backed up?
5. Does the catalog support the required Iceberg features?
6. How will table ownership and namespace governance work?

**Next:** [Getting started with Spark](../05-spark-setup/).

## Official documentation

- [Catalogs](https://iceberg.apache.org/docs/latest/)
- [Catalog properties](https://iceberg.apache.org/docs/latest/configuration/)
- [REST Catalog protocol](https://iceberg.apache.org/docs/latest/)
