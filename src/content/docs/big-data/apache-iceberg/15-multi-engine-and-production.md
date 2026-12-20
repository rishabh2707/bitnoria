---
title: Multi-Engine Iceberg and Production Design
description: Design interoperable Iceberg platforms and prepare a production-readiness checklist.
---

One of Iceberg's core benefits is that multiple compute engines can work with the same table format. This reduces dependence on a single query engine, provided the catalog, storage, and required features are supported consistently.

## A multi-engine architecture

![Apache Iceberg Multi Engine Architecture](./images/iceberg-architecture.svg)

This is a logical architecture. Each engine must be configured with compatible catalog access, credentials, and Iceberg support.

## Engine responsibilities

- **Spark:** batch analytics, ETL, and a broad set of table operations.
- **Flink:** streaming and continuous data processing with its Iceberg connector.
- **Trino:** interactive SQL and federated analytics, subject to connector capabilities.
- **Other engines:** support varies by release and feature.

Do not assume feature parity across engines. A table may be readable by several engines while only some can perform a particular write, delete mode, branch operation, or maintenance procedure.

## Interoperability checklist

For every engine, validate:
- Iceberg version and supported table format versions.
- Catalog implementation and configuration.
- Authentication and authorization.
- Supported file formats and compression codecs.
- Schema and partition evolution behavior.
- Row-level delete support.
- Timestamp and type semantics.
- Commit and concurrency behavior.
- Metadata table and procedure support.

## Production-readiness checklist

### Platform
- Catalog is highly available and backed up.
- Storage permissions follow least privilege.
- Encryption and network policies are defined.
- Supported engine/runtime versions are documented.

### Data correctness
- Schema ownership and change process are defined.
- Ingestion jobs are idempotent or have deduplication.
- Concurrent write behavior is tested.
- Data quality checks run after critical loads.

### Performance
- Partition strategy matches workload filters.
- File sizes and small-file growth are monitored.
- Query scan metrics are tracked.
- Compaction is scheduled based on evidence.

### Operations
- Snapshot retention matches recovery requirements.
- Orphan cleanup is conservative and tested.
- Commit conflicts and failures are monitored.
- Migration and rollback procedures are documented.
- Ownership and incident response are clear.

## Final perspective

Iceberg gives a lakehouse platform an open, metadata-driven table layer. The strongest designs combine that table layer with sound catalog operations, well-understood engine compatibility, disciplined ingestion, and ongoing maintenance.

**Next:** [Complete the hands-on project](../16-hands-on-project/).

## Official documentation

- [Multi-engine support](https://iceberg.apache.org/docs/latest/)
- [Spark integration](https://iceberg.apache.org/docs/latest/spark-getting-started/)
- [Flink integration](https://iceberg.apache.org/docs/latest/flink-getting-started/)
