---
title: Elasticsearch as a Vector Database
description: Evaluate Elasticsearch as a vector store, from its strengths and trade-offs versus dedicated vector databases to memory sizing, quantization, and shard design for vectors.
---

A **vector database** stores embeddings and answers nearest-neighbour queries quickly, usually alongside metadata filtering. Elasticsearch does this with `dense_vector`, HNSW, and quantization, and it combines vectors with everything else it already does well. This lesson covers when that is the right choice and how to size it.

## Elasticsearch vs dedicated vector databases

| Capability | Elasticsearch | Typical dedicated vector DB |
| --- | --- | --- |
| Approximate kNN (HNSW, quantization) | Yes | Yes (core focus) |
| Metadata filtering during kNN | Yes, pre-filtering with full Query DSL | Usually, with a more limited filter language |
| Full-text BM25, analyzers, highlighting | First-class | Limited or absent |
| Hybrid fusion (RRF, linear, reranking) | Built-in retrievers | Varies |
| Aggregations and analytics on results | Yes | Rarely |
| Built-in inference and chunking (`semantic_text`) | Yes | Varies |
| Security: RBAC, DLS, FLS, audit | Mature | Varies |
| Operations: snapshots, ILM, cross-cluster replication, monitoring | Mature | Varies |
| Raw vector-only throughput per dollar | Good | Often the selling point |

The real strength of Elasticsearch is that it is a **single engine for lexical, vector, filtering, analytics, and security**. You avoid synchronizing two stores and gluing together their results.

## Where vectors live in memory

Vector search performance depends on the **OS page cache**, not the JVM heap. Lucene memory-maps vector files, and HNSW traversal performs random reads. If those files are not cached in RAM, every hop becomes a disk read and latency spikes.

```mermaid
flowchart TB
  subgraph Node["Data node RAM"]
    H["JVM heap (≤ ~50% of RAM, capped near 31 GB)"]
    PC["OS page cache: quantized vectors + HNSW graph + other index files"]
  end
  D[("Disk: raw float vectors + quantized copies + other segments")]
  PC <-->|"memory-mapped reads"| D
```

This is one more reason to keep heap well below total RAM. The rest is needed for the page cache.

## Estimating memory

Use the official sizing formulas for **off-heap RAM per vector copy**:

| Representation | Bytes per vector |
| --- | --- |
| `float` (raw) | `dims × 4` |
| `bfloat16` (raw) | `dims × 2` |
| `int8` quantized | `dims + 16` |
| `int4` quantized | `ceil(dims / 2) + 16` |
| `bbq` quantized | `ceil(dims / 64) × 8 + 14` |
| HNSW graph | `4 × m` (m defaults to 16) |

Worked example for **10 million** vectors of **1024** dimensions, with `m = 16`:

| Option | Vector RAM | Graph RAM | Total off-heap (approx.) |
| --- | --- | --- | --- |
| `hnsw` (float, no quantization) | 10M × 4096 B ≈ 38.1 GB | 10M × 64 B ≈ 0.6 GB | **≈ 38.7 GB** |
| `int8_hnsw` | 10M × 1040 B ≈ 9.7 GB | ≈ 0.6 GB | **≈ 10.3 GB** |
| `bbq_hnsw` | 10M × 142 B ≈ 1.3 GB | ≈ 0.6 GB | **≈ 1.9 GB** |

Multiply by the number of copies (primary plus replicas) that serve searches, then add headroom for text fields and other index files.

With quantization, the **raw float vectors still sit on disk** for rescoring. Disk usage therefore grows while RAM requirements fall.

## Scaling practices

- **Quantize.** For float vectors with ≥ 384 dimensions, quantization is strongly recommended. BBQ with oversampling and rescoring often keeps recall close to float accuracy at a fraction of the memory.
- **Keep vectors out of `_source`.** Indices created on 9.2+ exclude vectors from `_source` by default (`index.mapping.exclude_source_vectors`). They are rehydrated automatically for reindex, update, and recovery. Avoid the generic `excludes` mapping, because reindexing it would silently drop vectors.
- **Fewer, larger segments.** Each segment has its own HNSW graph that must be searched. After bulk loads, consider a force merge on indices that are no longer written to. Alternatively, raise `index.merge.policy.max_merged_segment`.
- **Separate heavy indexing from search.** HNSW graph building is CPU-intensive, and frequent refreshes create many small segments. To re-embed everything, reindex into a new index and switch an alias.
- **Shard sizing.** More shards add parallelism but split the data into more, smaller graphs and more per-shard work. Start from general shard-size guidance (tens of GB per shard). Then benchmark query latency against shard count and replicas for *your* vectors.
- **Replicas for throughput.** Add replicas to raise query throughput, but remember that each replica needs its own page-cache memory.
- **Preload carefully.** `index.store.preload` can warm the quantized vector files. Preloading more than fits in RAM makes things *slower*.
- **Consider `vectordb_document` mode** (9.5+). This index mode applies vector-friendly defaults: `bfloat16` storage, vectors excluded from `_source`, file preloading, and tuned merging.
- **Disk-based vectors.** `bbq_disk` (Enterprise subscription) is designed for datasets far larger than RAM, at some cost in latency.

```http
PUT /products-vectors-v2
{
  "settings": {
    "number_of_shards": 2,
    "number_of_replicas": 1
  },
  "mappings": {
    "properties": {
      "name": { "type": "text" },
      "category": { "type": "keyword" },
      "name_embedding": {
        "type": "dense_vector",
        "dims": 1024,
        "similarity": "cosine",
        "index_options": {
          "type": "bbq_hnsw",
          "rescore_vector": { "oversample": 3.0 }
        }
      }
    }
  }
}
```

## When to choose Elasticsearch

Elasticsearch is a strong fit when:

- You need **hybrid** relevance, not vectors alone.
- Queries combine vectors with rich **filters, facets, or aggregations**.
- You already run Elasticsearch for search, logs, or observability, and want one platform.
- Enterprise requirements such as RBAC, document-level security, auditing, snapshots, and multi-cluster setups matter.
- You want built-in inference, chunking, and reranking (`semantic_text`, retrievers) instead of building those pipelines yourself.

A lighter or dedicated store may be better when:

- The workload is pure vector similarity at very high queries per second, with minimal filtering or text search.
- You need an embedded, in-process library (for example, a local prototype or an edge device).
- Your team doesn't want to operate a distributed cluster, and a managed specialized service fits the budget. Elastic Cloud Serverless, including its Vector Database project type, also addresses this point.

Benchmark with your own vectors, filters, recall target, and latency budget before deciding.

## Key takeaways

- Elasticsearch is a capable vector database. Its advantage is combining vectors with full-text search, filters, analytics, and security in one engine.
- Vector performance depends on the OS page cache. Size RAM using the per-vector formulas, multiplied by the number of copies.
- Quantization (`int8`, `bbq`) reduces RAM by 4–32x. Raw vectors remain on disk for rescoring.
- Keep segments few, separate heavy indexing from search, and benchmark shard and replica layouts.

## Where to go next

You have completed the course. You now know:

- **Fundamentals:** how documents, mappings, and the inverted index work.
- **Search fundamentals:** how to write and tune queries with BM25.
- **Advanced querying:** how to model and query complex data.
- **Distributed architecture:** how shards, segments, and the translog behave under load.
- **Production engineering:** how to operate clusters in production.
- **Modern search:** how to build vector, semantic, hybrid, and RAG search.

Suggested next steps:

- Build a small end-to-end project. Index the `products` dataset with both a `text` and a `semantic_text` field, expose hybrid search through an API, and evaluate it with `_rank_eval`.
- Add a RAG endpoint on top of a `docs-kb` index, with document-level security enabled.
- Learn **ES|QL** for analytics-style querying, and explore Elastic's Agent Builder for agentic retrieval.
- Read the release notes for each new version. Vector and semantic features evolve quickly.

## Official documentation

- [Vector database](https://www.elastic.co/docs/solutions/vector-database)
- [Tune approximate kNN search](https://www.elastic.co/docs/deploy-manage/production-guidance/optimize-performance/approximate-knn-search)
- [Vector search](https://www.elastic.co/docs/solutions/search/vector)
- [Dense vector field type](https://www.elastic.co/docs/reference/elasticsearch/mapping-reference/dense-vector)
