---
title: Multi-Match Queries
description: Search one query string across several fields, choose the right multi_match type, and tune field weights with boosts and tie_breaker.
---

Users don't know which field holds the words they type. "Wireless noise cancelling headphones" may match words in the product `name`, the `description`, or both. The `multi_match` query runs a `match`-style query across several fields at once.

## Basic usage

```http
GET /products/_search
{
  "query": {
    "multi_match": {
      "query": "wireless headphones",
      "fields": ["name", "description"]
    }
  }
}
```

Field names can use wildcards, such as `"*_name"`. If you omit `fields`, Elasticsearch uses the `index.query.default_field` setting, which defaults to all eligible fields (`*`).

## Field boosting

Some fields matter more. A match in the product name usually means more than a match buried in the description. Use the caret syntax to boost a field:

```http
GET /products/_search
{
  "query": {
    "multi_match": {
      "query": "wireless headphones",
      "fields": ["name^3", "description"]
    }
  }
}
```

`name^3` multiplies the score from `name` by 3. Boosts are relative weights, not exact percentages, so tune them against real queries rather than by intuition.

## The multi_match types

The `type` parameter controls how the per-field matches are combined. It is the most important choice you make with `multi_match`.

| Type | How it combines fields | Use when |
| --- | --- | --- |
| `best_fields` (default) | Score of the best-matching field, plus `tie_breaker` × the others | Words should appear together in one field |
| `most_fields` | Sum of scores from all matching fields | The same text is indexed several ways |
| `cross_fields` | Treats fields as one big field, term by term | Terms are spread across fields (e.g. first/last name) |
| `phrase` | `match_phrase` on each field, best field wins | Exact phrase in any field |
| `phrase_prefix` | `match_phrase_prefix` on each field | Simple phrase search-as-you-type |
| `bool_prefix` | `match_bool_prefix` on each field, scores summed | Search-as-you-type where word order does not matter |

### best_fields

`best_fields` runs a `match` query on each field and takes the highest score. It works like a `dis_max` query: the strongest single-field match wins.

This suits queries where all the words should appear together. A document with "wireless headphones" in `name` should beat one with "wireless" in `name` and "headphones" in `description`.

### tie_breaker

With pure `best_fields`, matches in other fields are ignored. `tie_breaker` (between `0.0` and `1.0`) adds back a fraction of those scores:

```
score = best_field_score + tie_breaker × (sum of other matching field scores)
```

```http
GET /products/_search
{
  "query": {
    "multi_match": {
      "query": "wireless noise cancelling headphones",
      "type": "best_fields",
      "fields": ["name^3", "description"],
      "tie_breaker": 0.3
    }
  }
}
```

A `tie_breaker` around `0.1`–`0.3` is a common starting point. `0.0` means only the best field counts; `1.0` makes it behave much like `most_fields`.

### most_fields

`most_fields` sums the scores from every matching field. It shines when you index the **same content** in several ways, for example a stemmed field for recall and an unstemmed field for precision:

```http
GET /products/_search
{
  "query": {
    "multi_match": {
      "query": "running shoes",
      "type": "most_fields",
      "fields": ["description", "description.exact"]
    }
  }
}
```

Documents that match both the broad and the precise version rank highest. (`description.exact` here is a hypothetical multi-field using a non-stemming analyzer.)

### cross_fields

`best_fields` and `most_fields` are **field-centric**: they run the whole query against each field separately. That breaks down when the terms are split across fields.

Suppose a user searches for "backlit mechanical keyboard" with `operator: and`. The product name is "Mechanical Keyboard", and "backlit" only appears in the description. A field-centric query requires *one field* to contain all three words, and neither does.

`cross_fields` is **term-centric**. It treats the listed fields as one combined field and checks each term against all of them:

```http
GET /products/_search
{
  "query": {
    "multi_match": {
      "query": "backlit mechanical keyboard",
      "type": "cross_fields",
      "fields": ["name", "description"],
      "operator": "and"
    }
  }
}
```

```mermaid
flowchart LR
  subgraph FC["best_fields: field-centric"]
    A1["name: all 3 terms?"] --> X1["no"]
    A2["description: all 3 terms?"] --> X2["no"]
  end
  subgraph TC["cross_fields: term-centric"]
    B1["'backlit' in name or description?"] --> Y1["yes"]
    B2["'mechanical' in name or description?"] --> Y2["yes"]
    B3["'keyboard' in name or description?"] --> Y3["yes"]
  end
```

`cross_fields` also blends term statistics across the fields so that a term common in one field but rare in another does not get an inflated score.

There is an important limit: term-centric mode only works across fields that share the **same analyzer**. Elasticsearch groups the fields by analyzer, and if there are several groups, it uses the best score from any one group. Mixing a `keyword` field such as `brand` with `text` fields therefore creates separate groups, and `operator: and` is applied within each group, so the query may not behave as you expect. Either keep `cross_fields` to fields with the same analyzer, or set the `analyzer` parameter to force all fields into one group.

### phrase and phrase_prefix

`phrase` runs `match_phrase` on each field, and `phrase_prefix` runs `match_phrase_prefix`. The best field wins, as with `best_fields`.

```http
GET /products/_search
{
  "query": {
    "multi_match": {
      "query": "noise canc",
      "type": "phrase_prefix",
      "fields": ["name", "description"]
    }
  }
}
```

`phrase_prefix` treats the last term as a prefix, so "noise canc" matches "noise cancelling". It is a quick way to build search-as-you-type, but on large indices it only expands to a limited number of prefix terms (`max_expansions`, default 50), so results can be incomplete. For production autocomplete, prefer `bool_prefix` over a `search_as_you_type` field, or an edge n-gram analyzer (next lesson).

### bool_prefix

`bool_prefix` builds a `match_bool_prefix` query on each field. Every term except the last is a normal term; the last is a prefix. Word order does not matter, and scores are summed like `most_fields`.

It is the recommended query for the `search_as_you_type` field type, which creates n-gram subfields automatically:

```http
GET /products/_search
{
  "query": {
    "multi_match": {
      "query": "wireless head",
      "type": "bool_prefix",
      "fields": [
        "name_suggest",
        "name_suggest._2gram",
        "name_suggest._3gram"
      ]
    }
  }
}
```

This assumes a `name_suggest` field mapped as `search_as_you_type`.

## A note on keyword fields

`multi_match` analyzes the query string per field. A `keyword` field such as `brand` stores the whole value as one term, so it only matches when the *entire* query string equals the stored value. Adding `brand` to a `multi_match` for "sonora wireless headphones" will not match the brand "Sonora". Handle brand, category, and tags with `term`/`terms` filters (or `should` boosts), or add a `text` subfield for searching them.

## Other useful parameters

| Parameter | Effect |
| --- | --- |
| `operator` | `or` (default) or `and` between query terms |
| `minimum_should_match` | How many terms must match |
| `fuzziness` | Typo tolerance (not allowed with `cross_fields`, `phrase`, or `phrase_prefix`) |
| `analyzer` | Override the search analyzer for the query string |

## Combining multi_match with filters

In practice, `multi_match` usually sits in the `must` clause of a `bool` query:

```http
GET /products/_search
{
  "query": {
    "bool": {
      "must": {
        "multi_match": {
          "query": "wireless headphones",
          "fields": ["name^3", "description"],
          "type": "best_fields",
          "tie_breaker": 0.2
        }
      },
      "filter": [
        { "term": { "in_stock": true } }
      ]
    }
  }
}
```

## Choosing a type

- Words should appear together in one field: **`best_fields`**, with a small `tie_breaker`.
- The same text is indexed with several analyzers: **`most_fields`**.
- Terms are naturally split across fields with the same analyzer (name + description, first + last name): **`cross_fields`**.
- Exact phrases: **`phrase`**.
- Autocomplete: **`bool_prefix`** over `search_as_you_type`.

## Key takeaways

- `multi_match` runs one query string across several fields.
- Boost important fields with `field^N`.
- `best_fields` takes the top field; `tie_breaker` gives credit for the others.
- `most_fields` sums scores and suits multi-analyzed copies of the same text.
- `cross_fields` is term-centric and handles terms that are spread across fields.
- `bool_prefix` with `search_as_you_type` is a solid autocomplete pattern.

**Next:** [Analyzers and token filters](../10-analyzers-and-token-filters/).

## Official documentation

- [Multi-match query](https://www.elastic.co/docs/reference/query-languages/query-dsl/query-dsl-multi-match-query)
- [Full-text queries](https://www.elastic.co/docs/reference/query-languages/query-dsl/full-text-queries)
