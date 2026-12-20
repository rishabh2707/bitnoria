---
title: Concurrency and Reliability
description: Understand Iceberg commits, optimistic concurrency, conflict validation, and operational reliability.
---

Production data platforms often have multiple jobs reading and writing the same table. Iceberg is designed to provide atomic table changes and support concurrent writers through optimistic concurrency.

## Optimistic concurrency in simple terms

![Apache Iceberg write commit flow](./images/iceberg-write-commit-flow.svg)

A writer generally:
1. Reads the current table metadata and snapshot.
2. Plans a change and writes new data or metadata files.
3. Attempts to commit the new metadata state.
4. Validates that concurrent changes have not invalidated its assumptions.
5. Commits or reports a conflict that may require retry or application-level handling.

The exact validation behavior depends on the operation and engine implementation.

## Why conflicts happen

Consider two jobs that start from the same snapshot:

- Job A appends a new batch.
- Job B performs an overwrite against a range that overlaps Job A's changes.

Depending on the operation and validation rules, one commit may need to retry or fail rather than silently publish an incompatible state.

## Retry is not always enough

A retry can be safe when an operation is repeatable and its input is stable. It is not automatically safe for non-idempotent business logic.

For example, retrying an append after an uncertain client timeout can duplicate records if the first commit actually succeeded but the client did not receive the response. Pipelines should use idempotency, deterministic batch identity, or reconciliation.

## Readers and writers

A reader plans against a committed snapshot. A later commit creates a new snapshot; the reader's planned view remains tied to the snapshot it selected, subject to engine behavior and file retention.

This is one reason retention and maintenance policies must account for long-running queries.

## Reliability checklist

- Use a supported catalog with a clear availability and recovery plan.
- Ensure all writers use compatible Iceberg and engine versions.
- Define retry behavior for commit conflicts.
- Make ingestion idempotent where possible.
- Monitor commit failures and validation conflicts.
- Avoid external deletion or mutation of files managed by Iceberg.
- Coordinate snapshot expiration with long-running jobs.
- Test concurrent append, overwrite, update, and maintenance workloads.

## Key takeaway

Iceberg provides transactional table semantics, but end-to-end correctness still depends on the catalog, storage configuration, engine implementation, retry strategy, and application-level idempotency.

**Next:** [Migration to Iceberg](../14-migration/).

## Official documentation

- [Reliability](https://iceberg.apache.org/docs/latest/reliability/)
- [Iceberg specification](https://iceberg.apache.org/spec/)
