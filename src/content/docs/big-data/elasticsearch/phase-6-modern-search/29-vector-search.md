---
title: Vector Search
description: Understand embeddings, similarity metrics, the dense_vector field, approximate kNN with HNSW, exact kNN, quantization, and filtered vector search.
---

**Phase 6 goal:** build modern AI-powered search with Elasticsearch. You have learned how lexical search works: terms, an inverted index, and BM25. This phase adds search by *meaning*. It covers vector search, semantic search, hybrid search, retrieval-augmented generation (RAG), and Elasticsearch as a vector database.

## From keywords to vectors

Lexical search matches tokens. A query for `running shoes` finds documents that contain `running` or `shoes`. Without synonyms it will not find "trail sneakers for jogging", even though that is exactly what the user wants.

Vector search takes a different approach:

1. An **embedding model** turns a piece of content (text, an image, audio) into a fixed-length array of numbers, called a **vector** or **embedding**.
2. The model is trained so that content with similar meaning produces vectors that are close together in vector space.
3. At query time, the query is embedded with **the same model**. Elasticsearch then finds the stored vectors nearest to it. This is **k-nearest neighbour (kNN)** search.

```mermaid
flowchart LR
  D["Product text"] --> M1["Embedding model"]
  M1 --> V1["[0.12, -0.40, 0.88, ...]"]
  V1 --> ES[("dense_vector field")]
  Q["User query"] --> M2["Same embedding model"]
  M2 --> V2["Query vector"]
  V2 --> KNN{"kNN search"}
  ES --> KNN
  KNN --> R["Top-k nearest documents"]
```

Typical text embedding models produce 384, 768, 1024, or more dimensions. The examples below use 3 dimensions so they stay readable.

## Similarity metrics

The `similarity` setting defines how "close" two vectors are.

| Similarity | Measures | Notes |
| --- | --- | --- |
| `cosine` | Angle between vectors | Default for float vectors. Ignores vector length. |
| `dot_product` | Dot product | Faster than cosine, but vectors **must be normalized to unit length**. |
| `l2_norm` | Euclidean distance | Default for `bit` vectors, where it is computed as Hamming distance. |
| `max_inner_product` | Dot product without the unit-length requirement | Useful for models trained for maximum inner product search. |

Use the metric that your embedding model was trained for. The model card usually tells you.

## Mapping a `dense_vector` field

```http
PUT /products-vectors
{
  "mappings": {
    "properties": {
      "name":     { "type": "text" },
      "brand":    { "type": "keyword" },
      "category": { "type": "keyword" },
      "price":    { "type": "float" },
      "in_stock": { "type": "boolean" },
      "name_embedding": {
        "type": "dense_vector",
        "dims": 3,
        "similarity": "cosine",
        "index_options": { "type": "hnsw", "m": 16, "ef_construction": 100 }
      }
    }
  }
}
```

Key parameters:

- `dims`: number of dimensions. The maximum is 4096. If you omit it, Elasticsearch infers it from the first vector indexed.
- `element_type`: `float` (default, 4 bytes per dimension), `bfloat16` (2 bytes), `byte` (1 byte), or `bit`.
- `index`: defaults to `true`, which builds a structure for approximate kNN.
- `index_options`: the indexing algorithm and its quantization (see below).

Index a few products with their (toy) embeddings:

```http
POST /products-vectors/_bulk
{ "index": { "_id": "1" } }
{ "name": "Trail running shoes", "brand": "Stride", "category": "footwear", "price": 89.0, "in_stock": true, "name_embedding": [0.91, 0.10, 0.05] }
{ "index": { "_id": "2" } }
{ "name": "Lightweight jogging sneakers", "brand": "Pace", "category": "footwear", "price": 74.5, "in_stock": true, "name_embedding": [0.88, 0.15, 0.09] }
{ "index": { "_id": "3" } }
{ "name": "Stainless steel water bottle", "brand": "Hydra", "category": "outdoor", "price": 25.0, "in_stock": false, "name_embedding": [0.05, 0.92, 0.30] }
```

In a real system, an embedding model produces these vectors. You can generate them in your application ("bring your own vectors") or let Elasticsearch generate them through the inference API, which is covered in the next lesson.

## Approximate kNN with HNSW

Comparing the query with every stored vector is exact, but it costs `O(n)` per query. Elasticsearch instead builds an **HNSW** (Hierarchical Navigable Small World) graph for each Lucene segment:

- Each vector is a node, linked to some of its near neighbours (up to `m` links, default 16).
- Upper layers are sparse "express lanes". Lower layers are dense.
- A search enters at the top and greedily moves toward the query vector. It then descends layer by layer and explores a candidate list in the bottom layer.

```mermaid
flowchart TB
  subgraph L2["Layer 2 (sparse)"]
    A2((A)) --- E2((E))
  end
  subgraph L1["Layer 1"]
    A1((A)) --- C1((C)) --- E1((E))
  end
  subgraph L0["Layer 0 (all vectors)"]
    A0((A)) --- B0((B)) --- C0((C)) --- D0((D)) --- E0((E)) --- F0((F))
  end
  E2 -.descend.-> E1
  C1 -.descend.-> C0
```

The result is *approximate*: it is very fast, but it can occasionally miss a true nearest neighbour. `ef_construction` (default 100) controls how thoroughly the graph is built. Higher values give better graphs and slower indexing.

### The `knn` search option

```http
POST /products-vectors/_search
{
  "knn": {
    "field": "name_embedding",
    "query_vector": [0.90, 0.12, 0.07],
    "k": 2,
    "num_candidates": 50
  },
  "_source": ["name", "price"]
}
```

- `k`: how many nearest neighbours to return.
- `num_candidates`: how many candidates to consider **per shard**. It must be `>= k` and at most 10,000. The default is `1.5 × k`, or `1.5 × size` if `k` is omitted.

Raising `num_candidates` improves recall but adds latency. This is the main recall-versus-speed setting for HNSW.

### The `knn` query

kNN is also available as a Query DSL query. Use the query form when you need to nest kNN inside `bool` or other compound queries. It is also required for `semantic_text` fields.

```http
POST /products-vectors/_search
{
  "query": {
    "knn": {
      "field": "name_embedding",
      "query_vector": [0.90, 0.12, 0.07],
      "k": 10
    }
  }
}
```

There is also a `knn` **retriever**, used inside retriever pipelines. You will meet it in the hybrid search lesson.

## Filtered kNN

Real queries rarely want "nearest anything". They want "nearest **in-stock footwear under $100**". Pass a `filter`:

```http
POST /products-vectors/_search
{
  "knn": {
    "field": "name_embedding",
    "query_vector": [0.90, 0.12, 0.07],
    "k": 5,
    "num_candidates": 100,
    "filter": {
      "bool": {
        "filter": [
          { "term":  { "category": "footwear" } },
          { "term":  { "in_stock": true } },
          { "range": { "price": { "lte": 100 } } }
        ]
      }
    }
  }
}
```

The `filter` on a kNN search is applied **during** the graph search (pre-filtering). Elasticsearch therefore returns up to `k` matching documents, rather than finding `k` neighbours and then discarding the ones that fail the filter.

A `post_filter` behaves differently. It runs *after* the kNN results are collected and can return fewer than `k` hits. A top-level `query` sent alongside `knn` is not a filter at all: its matches are combined with the kNN hits, as the hybrid search lesson shows. Very restrictive filters can make the graph search slower. For tiny filtered subsets, exact search may be cheaper.

You can also set `similarity` in the kNN request as a minimum similarity threshold, which drops weak matches.

## Exact (brute-force) kNN

For small indices, heavily filtered subsets, or when you need exact scores, use `script_score`:

```http
POST /products-vectors/_search
{
  "query": {
    "script_score": {
      "query": { "bool": { "filter": { "term": { "category": "footwear" } } } },
      "script": {
        "source": "cosineSimilarity(params.queryVector, 'name_embedding') + 1.0",
        "params": { "queryVector": [0.90, 0.12, 0.07] }
      }
    }
  }
}
```

Cosine similarity ranges from -1 to 1, and Elasticsearch scores cannot be negative. That is why `+ 1.0` is added. Other script functions include `dotProduct`, `l1norm`, and `l2norm`. Recent versions (9.6) also offer an exact `dense_vector` query, which applies the built-in score transformation, so check what your version provides.

## Quantization

Float vectors are large. 1M vectors of 1024 dimensions use about 4 GB, and HNSW wants them in memory. **Quantization** stores a compressed copy for searching:

| `index_options.type` | Compression vs float | Notes |
| --- | --- | --- |
| `hnsw` | none | Full-precision HNSW. Default for `byte` and `bit`. |
| `int8_hnsw` | ~4x | 1 byte per dimension. |
| `int4_hnsw` | ~8x | Requires an even number of dimensions. |
| `bbq_hnsw` | ~32x | Better Binary Quantization. Requires more than 64 dimensions. |
| `flat`, `int8_flat`, `int4_flat`, `bbq_flat` | varies | No graph; brute force over the (quantized) vectors. Good for small or heavily filtered data. |
| `bbq_disk` | ~32x | Disk-oriented, cluster-based index (9.2+). Requires an Enterprise subscription. |

The defaults for float vectors depend on the version. In 9.0 the default is `int8_hnsw`. From 9.1 it is `bbq_hnsw` for ≥ 384 dimensions and `int8_hnsw` below that. Newer releases may default to `bbq_disk` where the license allows it. Check the mapping reference for your version.

Quantization loses some precision. To recover recall, Elasticsearch can **oversample and rescore**: it retrieves `k × oversample` candidates using the quantized vectors, then re-ranks them with the full-precision vectors.

```http
POST /products-vectors/_search
{
  "knn": {
    "field": "name_embedding",
    "query_vector": [0.90, 0.12, 0.07],
    "k": 10,
    "num_candidates": 100,
    "rescore_vector": { "oversample": 3.0 }
  }
}
```

## Key takeaways

- Embeddings map content to vectors so that similar meaning means nearby vectors. Query and documents must use the same model.
- `dense_vector` stores vectors. Choose `similarity` to match the model.
- Approximate kNN uses per-segment HNSW graphs. `num_candidates` trades latency for recall.
- kNN `filter` is a pre-filter, so you still get up to `k` matching results.
- Exact kNN (`script_score`) suits small or pre-filtered sets.
- Quantization (`int8`, `int4`, `bbq`) cuts memory dramatically. Oversampling and rescoring win back accuracy.

**Next:** [Semantic search](../30-semantic-search/).

## Official documentation

- [kNN search](https://www.elastic.co/docs/solutions/search/vector/knn)
- [Dense vector field type](https://www.elastic.co/docs/reference/elasticsearch/mapping-reference/dense-vector)
- [Exact kNN search](https://www.elastic.co/docs/solutions/search/vector/knn/exact-knn)
- [Tune approximate kNN search](https://www.elastic.co/docs/deploy-manage/production-guidance/optimize-performance/approximate-knn-search)
