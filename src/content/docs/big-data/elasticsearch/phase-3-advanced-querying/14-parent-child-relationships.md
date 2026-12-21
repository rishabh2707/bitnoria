---
title: Parent-Child Relationships
description: Model one-to-many relationships with the join field, index parents and children on the same shard, and query them with has_child, has_parent and parent_id.
---

Nested documents keep children inside the parent, so changing one child rewrites the whole block. The **join** field instead stores parents and children as **separate top-level documents** in the same index. Children can be added, updated or deleted on their own. In return, queries cost more.

## The scenario: product questions and answers

A product page has customer questions, and each question has several answers. Answers arrive continuously and are edited often, while questions rarely change. Re-indexing a question every time someone answers it would be wasteful, which makes this a good case for a join field.

```mermaid
flowchart TB
  Q1["question: Does it support Bluetooth 5.3?"] --> A1["answer: Yes, 5.3 with multipoint"]
  Q1 --> A2["answer: Works with my laptop and phone"]
  Q2["question: Is the case included?"] --> A3["answer: Yes, a hard-shell case"]
```

## Mapping the join field

A join field declares relation names. Here `question` is the parent and `answer` is the child.

```http
PUT /product-qa
{
  "mappings": {
    "properties": {
      "sku": { "type": "keyword" },
      "text": { "type": "text" },
      "author": { "type": "keyword" },
      "votes": { "type": "integer" },
      "created_at": { "type": "date" },
      "qa_relation": {
        "type": "join",
        "relations": {
          "question": "answer"
        }
      }
    }
  }
}
```

Rules to know:

- An index can have **only one** join field.
- A parent can have several child types (`"question": ["answer", "comment"]`), and children can be parents themselves. Avoid more than one level, because each level adds query cost.
- Parents and children live in the **same index**.

## Indexing parents

A parent document names its relation:

```http
PUT /product-qa/_doc/q1?routing=HP-100
{
  "sku": "HP-100",
  "text": "Does it support Bluetooth 5.3?",
  "author": "carol",
  "created_at": "2026-11-01",
  "qa_relation": "question"
}
```

## Indexing children: routing is mandatory

A child names its relation **and** its parent's ID. Elasticsearch requires parent and child to be on the **same shard**, because joins are resolved locally on each shard. Since a document's shard is chosen by hashing its routing value, which defaults to `_id`, you must pass an explicit `routing` that lands the child next to its parent.

```http
PUT /product-qa/_doc/a1?routing=HP-100
{
  "sku": "HP-100",
  "text": "Yes, 5.3 with multipoint pairing.",
  "author": "dave",
  "votes": 12,
  "created_at": "2026-11-02",
  "qa_relation": { "name": "answer", "parent": "q1" }
}
```

```http
PUT /product-qa/_doc/a2?routing=HP-100
{
  "sku": "HP-100",
  "text": "Works with my laptop and phone at the same time.",
  "author": "erin",
  "votes": 4,
  "created_at": "2026-11-05",
  "qa_relation": { "name": "answer", "parent": "q1" }
}
```

In this example every document is routed by `sku`, so a whole product's Q&A thread sits on one shard. Routing by the parent ID works just as well. What matters is using the same routing value for a parent and its children, and passing it again on `GET`, update and delete calls for those documents.

```mermaid
flowchart LR
  R["routing = HP-100"] --> H["hash(routing) mod shards"] --> S["Shard 2"]
  S --> P["q1 question"]
  S --> C1["a1 answer"]
  S --> C2["a2 answer"]
```

## Query: parents that have matching children (`has_child`)

"Questions that have an answer with at least 10 votes":

```http
GET /product-qa/_search
{
  "query": {
    "has_child": {
      "type": "answer",
      "query": { "range": { "votes": { "gte": 10 } } },
      "score_mode": "max",
      "inner_hits": {}
    }
  }
}
```

- `type` is the child relation name.
- `score_mode` (`none`, `avg`, `max`, `min`, `sum`) controls how child scores become the parent's score. The default is `none`.
- `min_children` and `max_children` filter parents by the number of matching children.
- `inner_hits` returns the matching answers alongside each question.

## Query: children whose parent matches (`has_parent`)

"Answers to questions that mention Bluetooth":

```http
GET /product-qa/_search
{
  "query": {
    "has_parent": {
      "parent_type": "question",
      "query": { "match": { "text": "bluetooth" } }
    }
  }
}
```

Set `"score": true` to let the parent's relevance score flow down to the children. By default every child gets the same constant score.

## Query: children of one specific parent (`parent_id`)

```http
GET /product-qa/_search
{
  "query": {
    "parent_id": {
      "type": "answer",
      "id": "q1"
    }
  },
  "sort": [{ "votes": "desc" }]
}
```

This is the cheapest join query, because it only needs to look up the parent ID.

## Aggregating across the relationship

The `children` aggregation moves from parent buckets to their children. The `parent` aggregation goes the other way. This example counts answers per product's questions:

```http
GET /product-qa/_search
{
  "size": 0,
  "query": { "term": { "qa_relation": "question" } },
  "aggs": {
    "by_sku": {
      "terms": { "field": "sku" },
      "aggs": {
        "answers": {
          "children": { "type": "answer" },
          "aggs": {
            "avg_votes": { "avg": { "field": "votes" } }
          }
        }
      }
    }
  }
}
```

## Performance caveats

- **Join queries are slower** than `nested` queries and much slower than queries on denormalized documents. The more parent documents matched, the more expensive `has_child` and `has_parent` become.
- **Global ordinals.** A join field builds global ordinals for parent IDs, which use heap and are rebuilt after refreshes when the index changes. By default they are loaded eagerly at refresh time, which keeps searches fast but adds refresh cost on indices with heavy writes.
- **Shard locality.** All joins are per shard. A parent with a huge number of children creates a hot, oversized shard.
- **No cross-index joins.** Elasticsearch is not a relational database. If you need flexible joins between entities, denormalize at index time or resolve the join in your application.

## Choosing a model

| | Denormalized | `nested` | `join` (parent-child) |
| --- | --- | --- | --- |
| Storage | Data copied into each document | Children inside parent block | Separate documents, same shard |
| Query speed | Fastest | Fast | Slowest |
| Update a child | Re-index affected documents | Re-index parent and all children | Index only the child |
| Many children per parent | Fine | Poor (block grows) | Fine |
| Routing required | No | No | Yes |
| Typical use | Most search use cases | Small, stable lists (line items, attributes) | Large or fast-changing child sets (answers, comments) |

Start with denormalization, use `nested` when you need per-object matching on small lists, and reach for `join` only when children are numerous and updated independently of their parent.

## Key takeaways

- The join field stores parents and children as separate documents linked by a relation.
- Children must be indexed with routing that places them on their parent's shard, and the same routing must be used for later reads and writes.
- `has_child`, `has_parent` and `parent_id` query across the relationship, and `inner_hits` returns the related documents.
- `children` and `parent` aggregations move between levels.
- Join queries trade query speed and heap for cheap independent updates. Prefer denormalization or `nested` when you can.

**Next:** [Nested queries](../15-nested-queries/).

## Official documentation

- [Join field type](https://www.elastic.co/docs/reference/elasticsearch/mapping-reference/parent-join)
- [has_child query](https://www.elastic.co/docs/reference/query-languages/query-dsl/query-dsl-has-child-query)
- [has_parent query](https://www.elastic.co/docs/reference/query-languages/query-dsl/query-dsl-has-parent-query)
- [Retrieve inner hits](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/retrieve-inner-hits)
