---
title: Inverted Index and Tokenization
description: Understand how Elasticsearch turns text into terms, builds an inverted index, and uses doc values for sorting and aggregations.
---

Elasticsearch can find matching documents among millions in milliseconds because it does not scan documents at query time. Instead, it builds an **inverted index** when documents are written.

## The problem with scanning

Imagine searching for `headphones` in a table of product descriptions with SQL:

```sql
SELECT * FROM products WHERE description LIKE '%headphones%';
```

The database must read every row and check every string. The cost grows linearly with data size, and it cannot rank results by relevance.

## What is an inverted index?

An inverted index maps each **term** to the list of documents that contain it, like the index at the back of a book.

Take three documents:

| `_id` | `name` |
| --- | --- |
| 1 | Wireless Noise Cancelling Headphones |
| 2 | Wired Studio Headphones |
| 3 | Wireless Gaming Mouse |

After analysis, the inverted index for `name` looks like this:

| Term | Postings (doc IDs) |
| --- | --- |
| cancelling | 1 |
| gaming | 3 |
| headphones | 1, 2 |
| mouse | 3 |
| noise | 1 |
| studio | 2 |
| wired | 2 |
| wireless | 1, 3 |

A search for `wireless headphones` looks up two terms, retrieves two short postings lists, and combines them. Document 1 matches both terms, so it scores highest.

```mermaid
flowchart LR
    Q["Query: 'wireless headphones'"] --> A["Analyze query"]
    A --> T1["term: wireless"]
    A --> T2["term: headphones"]
    T1 --> P1["docs 1, 3"]
    T2 --> P2["docs 1, 2"]
    P1 --> M["Combine and score"]
    P2 --> M
    M --> R["1 (both terms), 2, 3"]
```

## What a Lucene inverted index contains

- **Term dictionary:** the sorted list of all unique terms in a field, with a compact in-memory prefix index for fast lookup.
- **Postings lists:** for each term, the IDs of the documents containing it.
- **Frequencies:** how many times the term occurs in each document, used for scoring.
- **Positions and offsets:** where in the text each term occurs, used by phrase queries and highlighting.

Lucene writes these structures into immutable files called **segments**. Immutability makes them cache-friendly and safe to read concurrently. You will look at segments again in Phase 4.

## Tokenization and analysis

Before a `text` field is added to the inverted index, it goes through an **analyzer**. An analyzer has three stages:

```mermaid
flowchart LR
    In["Raw text"] --> CF["Character filters"]
    CF --> TK["Tokenizer"]
    TK --> TF["Token filters"]
    TF --> Out["Terms in the inverted index"]
```

1. **Character filters** transform the raw string, for example stripping HTML.
2. A **tokenizer** splits the string into tokens, for example on word boundaries.
3. **Token filters** modify tokens, for example lowercasing, removing stop words, or stemming.

The default analyzer for `text` fields is the **standard analyzer**: the Unicode-aware `standard` tokenizer followed by the `lowercase` filter.

## The _analyze API

You can see exactly what an analyzer produces:

```http
POST /_analyze
{
  "analyzer": "standard",
  "text": "Wireless Noise-Cancelling Headphones, 30h battery!"
}
```

```json
{
  "tokens": [
    { "token": "wireless",   "start_offset": 0,  "end_offset": 8,  "type": "<ALPHANUM>", "position": 0 },
    { "token": "noise",      "start_offset": 9,  "end_offset": 14, "type": "<ALPHANUM>", "position": 1 },
    { "token": "cancelling", "start_offset": 15, "end_offset": 25, "type": "<ALPHANUM>", "position": 2 },
    { "token": "headphones", "start_offset": 26, "end_offset": 36, "type": "<ALPHANUM>", "position": 3 },
    { "token": "30h",        "start_offset": 38, "end_offset": 41, "type": "<ALPHANUM>", "position": 4 },
    { "token": "battery",    "start_offset": 42, "end_offset": 49, "type": "<ALPHANUM>", "position": 5 }
  ]
}
```

The hyphen and punctuation are removed and everything is lowercased. Compare with the `english` analyzer, which also removes stop words and stems:

```http
POST /_analyze
{
  "analyzer": "english",
  "text": "The headphones are cancelling noise"
}
```

This removes `the` and `are`, and stems the remaining words to terms such as `headphon` and `cancel`. Stemming lets a search for `cancel` match `cancelling`.

You can also test an analyzer against a field in an index, which uses whatever analyzer that field is mapped with:

```http
GET /products/_analyze
{
  "field": "name",
  "text": "Wireless Noise-Cancelling Headphones"
}
```

## Index time and search time analysis

Analysis happens twice:

- **At index time**, the document's text is analyzed and the resulting terms are stored.
- **At search time**, full-text queries such as `match` analyze the query string with the same analyzer, so `"HEADPHONES"` becomes `headphones` and finds the stored term.

If the two sides are analyzed differently, searches silently miss. This is the most common cause of "why doesn't my query match?" questions, and the next lesson shows how it applies to `keyword` fields. Phase 2 covers analyzers in depth.

## Doc values: the other data structure

The inverted index answers "which documents contain this term?". Sorting and aggregations need the opposite: "what is the value of this field for this document?".

For that, Elasticsearch stores **doc values**: a column-oriented, on-disk structure written at index time. Doc values are enabled by default for most field types except analyzed `text`.

| Structure | Answers | Used by |
| --- | --- | --- |
| Inverted index | term → documents | Queries and filtering |
| Doc values | document → value | Sorting, aggregations, scripts |
| BKD tree | value ranges → documents | Numeric, date and geo range queries |
| `_source` | document → original JSON | Returning results |

This is why you sort and aggregate on `keyword`, numeric and date fields, and why aggregating on a plain `text` field fails by default.

## Key takeaways

- An inverted index maps terms to the documents that contain them, so search does not scan data.
- Analyzers turn text into terms through character filters, a tokenizer and token filters.
- The same analyzer is normally applied at index and search time; mismatches cause missed results.
- Use the `_analyze` API to see exactly which terms are produced.
- Doc values, a columnar structure, power sorting and aggregations.

**Next:** [Text vs keyword fields](../05-text-vs-keyword-fields/).

## Official documentation

- [Text analysis](https://www.elastic.co/docs/manage-data/data-store/text-analysis)
- [Anatomy of an analyzer](https://www.elastic.co/docs/manage-data/data-store/text-analysis/anatomy-of-an-analyzer)
- [Analyze API](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-indices-analyze)
- [doc_values](https://www.elastic.co/docs/reference/elasticsearch/mapping-reference/doc-values)
