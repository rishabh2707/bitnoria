---
title: Analyzers and Token Filters
description: Understand the analysis pipeline, build custom analyzers with stemming, synonyms and autocomplete, and test them with the _analyze API.
---

Every full-text query you have written so far depends on **analysis**: the process that turns text into the tokens stored in the inverted index. When a search does not match what you expect, the answer is almost always in the analyzer. This lesson shows how analyzers work and how to build your own.

## Anatomy of an analyzer

An analyzer is a pipeline of three stages:

```mermaid
flowchart LR
  T["Raw text"] --> C["Character filters<br/>(0 or more)"]
  C --> K["Tokenizer<br/>(exactly 1)"]
  K --> F["Token filters<br/>(0 or more)"]
  F --> O["Tokens → inverted index"]
```

| Stage | Count | What it does | Examples |
| --- | --- | --- | --- |
| Character filters | 0+ | Transform the raw character stream | `html_strip`, `mapping`, `pattern_replace` |
| Tokenizer | exactly 1 | Split the stream into tokens, recording positions and offsets | `standard`, `whitespace`, `keyword`, `edge_ngram` |
| Token filters | 0+ | Add, remove, or change tokens, in order | `lowercase`, `asciifolding`, `stop`, `stemmer`, `synonym_graph` |

Token filters run in the order you list them, and that order matters. For example, `lowercase` should come before `stop` so that "The" is removed as well as "the".

## Built-in analyzers

| Analyzer | Behavior | "The Café's Wi-Fi Headphones!" becomes |
| --- | --- | --- |
| `standard` (default) | Unicode text segmentation, then lowercase | `the`, `café's`, `wi`, `fi`, `headphones` |
| `simple` | Splits on any non-letter, lowercases | `the`, `café`, `s`, `wi`, `fi`, `headphones` |
| `whitespace` | Splits on whitespace only, no lowercasing | `The`, `Café's`, `Wi-Fi`, `Headphones!` |
| `keyword` | No-op: the whole input is one token | `The Café's Wi-Fi Headphones!` |
| `english` | Standard tokenizer, English stop words and stemming | `café`, `wi`, `fi`, `headphon` |

The outputs above are illustrative. Use the `_analyze` API, shown next, to confirm the exact tokens on your version.

## Testing with the _analyze API

The `_analyze` API is your main debugging tool. Test a built-in analyzer:

```http
POST /_analyze
{
  "analyzer": "english",
  "text": "Running shoes for runners"
}
```

```json
{
  "tokens": [
    { "token": "run",    "start_offset": 0,  "end_offset": 7,  "type": "<ALPHANUM>", "position": 0 },
    { "token": "shoe",   "start_offset": 8,  "end_offset": 13, "type": "<ALPHANUM>", "position": 1 },
    { "token": "runner", "start_offset": 18, "end_offset": 25, "type": "<ALPHANUM>", "position": 3 }
  ]
}
```

Note that "for" was removed as a stop word, and its position (2) was skipped, so phrase queries still respect the gap.

You can also try an ad hoc pipeline without creating an index:

```http
POST /_analyze
{
  "char_filter": ["html_strip"],
  "tokenizer": "standard",
  "filter": ["lowercase", "asciifolding"],
  "text": "<p>Crème Brûlée Maker</p>"
}
```

This returns `creme`, `brulee`, `maker`. You can also test the analyzer configured on a specific field:

```http
GET /products/_analyze
{
  "field": "description",
  "text": "Noise-cancelling wireless headphones"
}
```

## Building a custom analyzer

Custom analyzers are defined in the index `settings` under `analysis`, then referenced in the mapping. The example below creates a new index, `products_v2`, with three analyzers:

- `product_text`: used at index time. It strips HTML, folds accents, lowercases, removes English stop words, and stems.
- `product_search`: used at search time. It is the same chain, with synonyms added at the end.
- `autocomplete`: builds edge n-grams for search-as-you-type.

```http
PUT /products_v2
{
  "settings": {
    "analysis": {
      "filter": {
        "english_stop": {
          "type": "stop",
          "stopwords": "_english_"
        },
        "english_stemmer": {
          "type": "stemmer",
          "language": "english"
        },
        "product_synonyms": {
          "type": "synonym_graph",
          "synonyms": [
            "laptop, notebook",
            "headphones, headset, earphones",
            "tv, television"
          ]
        },
        "autocomplete_filter": {
          "type": "edge_ngram",
          "min_gram": 2,
          "max_gram": 15
        }
      },
      "analyzer": {
        "product_text": {
          "type": "custom",
          "char_filter": ["html_strip"],
          "tokenizer": "standard",
          "filter": ["lowercase", "asciifolding", "english_stop", "english_stemmer"]
        },
        "product_search": {
          "type": "custom",
          "char_filter": ["html_strip"],
          "tokenizer": "standard",
          "filter": ["lowercase", "asciifolding", "english_stop", "english_stemmer", "product_synonyms"]
        },
        "autocomplete": {
          "type": "custom",
          "tokenizer": "standard",
          "filter": ["lowercase", "asciifolding", "autocomplete_filter"]
        }
      }
    }
  },
  "mappings": {
    "properties": {
      "name": {
        "type": "text",
        "analyzer": "product_text",
        "search_analyzer": "product_search",
        "fields": {
          "raw": { "type": "keyword" },
          "autocomplete": {
            "type": "text",
            "analyzer": "autocomplete",
            "search_analyzer": "standard"
          }
        }
      },
      "description": {
        "type": "text",
        "analyzer": "product_text",
        "search_analyzer": "product_search"
      },
      "brand":      { "type": "keyword" },
      "category":   { "type": "keyword" },
      "tags":       { "type": "keyword" },
      "price":      { "type": "float" },
      "rating":     { "type": "float" },
      "in_stock":   { "type": "boolean" },
      "created_at": { "type": "date" },
      "sku":        { "type": "keyword" }
    }
  }
}
```

Test the custom analyzers on the new index:

```http
GET /products_v2/_analyze
{
  "analyzer": "product_search",
  "text": "notebook"
}
```

The output includes both `notebook` and `laptop`, so a search for "notebook" also finds laptops. Try `"text": "notebooks"`: the stemmer reduces it to `notebook` before the synonym rule is applied, so the plural is expanded too.

## Common token filters

| Filter | Purpose |
| --- | --- |
| `lowercase` | Case-insensitive matching |
| `asciifolding` | Maps "café" to "cafe" so accents do not matter |
| `stop` | Removes very common words such as "the" and "and" |
| `stemmer` | Reduces words to a root: "running" becomes "run" |
| `synonym` / `synonym_graph` | Expands or replaces terms with equivalents |
| `edge_ngram` | Emits prefixes, for autocomplete: "head" becomes "he", "hea", "head" |
| `shingle` | Emits word n-grams such as "wireless headphones" |
| `word_delimiter_graph` | Splits "Wi-Fi" or "PowerShot" into parts |

## Synonyms: index time vs search time

You can apply synonyms at index time or at search time. Search time is usually the better choice:

- **Synonyms change.** Search-time synonyms can be updated without reindexing. Index-time synonyms are baked into the inverted index.
- **Multi-word synonyms.** `synonym_graph` correctly handles multi-word synonyms such as "tv, television set", but it is designed for search-time analysis only.
- **Index size.** Index-time expansion stores extra tokens for every document.

There are two ways to update synonyms without reindexing:

- **Synonyms API (recommended).** Store rules in the cluster with `PUT /_synonyms/<set_id>` and reference the set from the filter with `"synonyms_set": "<set_id>"`. Updating the set through the API reloads the search analyzers that use it.
- **Inline or file-based rules.** Mark the filter `"updateable": true`, which restricts it to search analyzers, then call `POST /products_v2/_reload_search_analyzers` after changing a synonyms file.

### Filter order and synonym rules

Elasticsearch parses synonym rules with the tokenizer and the token filters that come **before** the synonym filter. In `product_search` the stemmer runs first, so the rule `laptop, notebook` is stemmed too. A query for "laptops" is stemmed to `laptop`, matches the rule, and expands to `laptop` and `notebook`, which match the stemmed tokens in the index.

Two side effects to be aware of:

- A `stop` filter before the synonym filter removes stop words from the rules themselves, which can make some rules invalid.
- Filters that emit several tokens at the same position, such as `word_delimiter_graph` or `ngram`, cannot come before a synonym filter and cause an error.

## Autocomplete with edge n-grams

The `autocomplete` analyzer turns "Headphones" into `he`, `hea`, `head`, … `headphones` at index time. At search time, the user's partial input must **not** be n-grammed again; otherwise "hea" would also become `he` and match too broadly. That is why `name.autocomplete` sets `"search_analyzer": "standard"`.

```http
GET /products_v2/_search
{
  "query": {
    "match": {
      "name.autocomplete": {
        "query": "wirel head",
        "operator": "and"
      }
    }
  }
}
```

Edge n-grams increase index size. Keep `max_gram` reasonable. The `search_as_you_type` field type, from the previous lesson, is a built-in alternative.

## Index analyzer vs search analyzer

By default a `text` field uses the same analyzer for indexing and searching, and that is usually correct: the query tokens must look like the indexed tokens. Use a different `search_analyzer` only for a deliberate reason, such as:

- Adding synonyms at search time.
- Avoiding n-gram expansion of the query, as in autocomplete.

```mermaid
flowchart TB
  D["Document: 'Notebooks'"] -->|"analyzer: product_text"| I[("Index: notebook")]
  Q["Query: 'laptops'"] -->|"search_analyzer: product_search"| S["laptop, notebook"]
  S --> I
```

## Changing analyzers requires a reindex

Analysis happens at **index time**. Tokens already in the inverted index reflect the analyzer that was active when each document was indexed, so:

- You cannot change the `analyzer` of an existing field in place.
- You can add **new** fields or multi-fields with a different analyzer, but existing documents only get the new field populated after they are reindexed (or updated, for example with `_update_by_query`).
- Defining a new analyzer in an existing index's settings requires closing the index first.

The usual workflow is to create a new index with the new analysis settings (like `products_v2`), reindex into it, and switch an alias. You will learn this in [Reindexing and aliases](../../phase-5-production-engineering/25-reindexing-and-aliases/).

## Key takeaways

- An analyzer is: character filters, then one tokenizer, then token filters (in order).
- Use `_analyze` to see exactly which tokens are produced.
- Custom analyzers live in index settings and are referenced from the mapping.
- Prefer search-time `synonym_graph` synonyms; they can be updated without reindexing.
- For edge n-gram autocomplete, n-gram at index time but not at search time.
- Changing how existing text is analyzed means reindexing.

**Next:** [Sorting, pagination and relevance scoring](../11-sorting-pagination-and-relevance-scoring/).

## Official documentation

- [Text analysis](https://www.elastic.co/docs/manage-data/data-store/text-analysis)
- [Anatomy of an analyzer](https://www.elastic.co/docs/manage-data/data-store/text-analysis/anatomy-of-an-analyzer)
- [Create a custom analyzer](https://www.elastic.co/docs/manage-data/data-store/text-analysis/create-custom-analyzer)
- [Synonym graph token filter](https://www.elastic.co/docs/reference/text-analysis/analysis-synonym-graph-tokenfilter)
