---
title: RAG Architecture
description: Design retrieval-augmented generation with Elasticsearch as the retrieval layer, from ingestion and chunking to prompting, citations, security, and evaluation.
---

Large language models (LLMs) write fluent answers, but they do not know your private, recent, or domain-specific data, and they can confidently make things up. **Retrieval-augmented generation (RAG)** addresses both problems. You retrieve relevant passages from your own data and put them in the prompt. The LLM then answers *grounded* in those passages.

In a RAG system, Elasticsearch is the **retrieval layer**. The quality of that retrieval largely determines the quality of the answer.

## The two pipelines

A RAG system has an offline **ingestion** pipeline and an online **query** pipeline.

```mermaid
flowchart LR
  subgraph Ingestion
    S["Sources: docs, wikis, tickets, PDFs"] --> X["Extract and clean text"]
    X --> C["Chunk"]
    C --> E["Embed (inference endpoint)"]
    E --> I[("docs-kb index")]
  end
  subgraph Query
    U["User question"] --> R["Hybrid retrieval"]
    I --> R
    R --> RR["Rerank top N"]
    RR --> P["Build prompt with context"]
    P --> L["LLM"]
    L --> A["Answer with citations"]
  end
```

1. **Ingest:** extract text, split it into chunks, embed each chunk, and store it with metadata (title, URL, timestamp, access groups).
2. **Retrieve:** run hybrid search (BM25 plus semantic) over the chunks, optionally reranked.
3. **Augment:** place the top passages in a prompt with instructions such as "answer only from the context and cite sources".
4. **Generate:** the LLM writes the answer, and the application returns it along with the source links.

## The knowledge-base index

`semantic_text` handles chunking and embedding, so the mapping stays small:

```http
PUT /docs-kb
{
  "mappings": {
    "properties": {
      "title":        { "type": "text" },
      "url":          { "type": "keyword" },
      "product_area": { "type": "keyword" },
      "allowed_groups": { "type": "keyword" },
      "updated_at":   { "type": "date" },
      "body":         { "type": "text", "copy_to": "body_semantic" },
      "body_semantic": {
        "type": "semantic_text",
        "inference_id": ".elser-2-elasticsearch"
      }
    }
  }
}
```

```http
POST /docs-kb/_doc/returns-policy
{
  "title": "Returns and refunds policy",
  "url": "https://example.com/help/returns",
  "product_area": "orders",
  "allowed_groups": ["public"],
  "updated_at": "2026-11-02",
  "body": "Unworn items can be returned within 30 days of delivery for a full refund. Outerwear with removed tags is eligible for store credit only..."
}
```

If you chunk the text yourself, for example by document section, set `chunking_settings` to `{"strategy": "none"}` and index one document per chunk or an array of passages. Store a `parent_id` or `url` so you can cite the source and de-duplicate.

## Retrieval in Python

The flow below uses the official `elasticsearch` Python client. The LLM call is a placeholder, so plug in whichever provider you use. You can also call an LLM through an Elasticsearch `completion` or `chat_completion` inference endpoint.

```python
import os
from elasticsearch import Elasticsearch

es = Elasticsearch(
    os.environ["ES_URL"],
    api_key=os.environ["ES_API_KEY"],  # never hardcode credentials
)

def retrieve(question: str, k: int = 5) -> list[dict]:
    resp = es.search(
        index="docs-kb",
        retriever={
            "rrf": {
                "retrievers": [
                    {"standard": {"query": {"match": {"body": question}}}},
                    {"standard": {"query": {"match": {"body_semantic": question}}}},
                ],
                "rank_window_size": 50,
            }
        },
        highlight={
            "fields": {
                "body_semantic": {"type": "semantic", "number_of_fragments": 2, "order": "score"}
            }
        },
        source=["title", "url", "updated_at"],
        size=k,
    )
    passages = []
    for hit in resp["hits"]["hits"]:
        fragments = hit.get("highlight", {}).get("body_semantic", [])
        passages.append({
            "title": hit["_source"]["title"],
            "url": hit["_source"]["url"],
            "text": "\n".join(fragments),
        })
    return passages


def build_prompt(question: str, passages: list[dict]) -> str:
    context = "\n\n".join(
        f"[{i + 1}] {p['title']} ({p['url']})\n{p['text']}" for i, p in enumerate(passages)
    )
    return (
        "Answer the question using ONLY the context below. "
        "Cite sources as [n]. If the answer is not in the context, say you don't know.\n\n"
        f"Context:\n{context}\n\nQuestion: {question}\nAnswer:"
    )


def call_llm(prompt: str) -> str:
    raise NotImplementedError("Call your LLM provider here")


question = "Can I return a jacket after removing the tags?"
passages = retrieve(question)
answer = call_llm(build_prompt(question, passages))
```

The semantic highlighter returns the best-matching **chunks** rather than the full document. This keeps prompts small and focused.

## Request flow

```mermaid
sequenceDiagram
  participant U as User
  participant App as RAG service
  participant ES as Elasticsearch
  participant LLM as LLM
  U->>App: Question
  App->>ES: Hybrid search with user's API key
  ES-->>App: Top chunks plus metadata
  App->>App: Build prompt with numbered sources
  App->>LLM: Prompt
  LLM-->>App: Grounded answer with [n] citations
  App-->>U: Answer plus source links
```

## Design concerns

### Chunking

- Chunks that are too large dilute relevance and waste context window. Chunks that are too small lose surrounding meaning.
- Prefer structure-aware boundaries (headings, paragraphs), with some overlap.
- Keep titles and section headings with each chunk. Adding them to the text often helps retrieval.

### Citations

Number the passages in the prompt and ask the model to cite `[n]`. Map those numbers back to `url` so users can verify the answer. Citations are your main defence against invisible hallucinations.

### Access control

Never let RAG leak documents that a user cannot open. Elasticsearch **document-level security (DLS)** and **field-level security** enforce this at query time:

```http
POST /_security/role/kb_reader_support
{
  "indices": [
    {
      "names": ["docs-kb"],
      "privileges": ["read"],
      "query": { "terms": { "allowed_groups": ["public", "support"] } }
    }
  ]
}
```

Run searches with the *end user's* credentials, or with a scoped API key. If you use a shared service account, you have to filter by `allowed_groups` yourself, and a bug can then leak data. DLS and FLS require an appropriate subscription.

### Freshness

- Index updates as they happen: use connectors, change data capture, or scheduled sync jobs.
- Store `updated_at`, and consider a recency boost or filter.
- Delete or overwrite stale chunks when a source document changes. Deterministic chunk IDs make that easy.

### Evaluation

Evaluate the two stages separately:

| Stage | Questions | Metrics |
| --- | --- | --- |
| Retrieval | Did the right chunks come back? | Recall@k, MRR, NDCG on a labelled question set |
| Generation | Is the answer faithful and complete? | Groundedness or faithfulness, answer relevance, citation accuracy |

Most "the LLM got it wrong" bugs are actually retrieval failures. Inspect the retrieved context first.

### Common failure modes

- **Retrieval miss:** the answer exists but wasn't retrieved. Fix it with hybrid search, better chunking, reranking, or a larger window.
- **Lost in the middle:** too many passages, so the key fact gets buried. Retrieve fewer, better passages.
- **Stale or conflicting sources:** filter or boost by recency, and de-duplicate.
- **Prompt injection from documents:** retrieved text may contain instructions. Treat context as untrusted data, and keep system instructions separate.
- **Permission leaks:** enforce DLS, not just application-side filters.

## Beyond basic RAG

- **Query rewriting:** use an LLM to reformulate vague or conversational questions before retrieval.
- **Agentic RAG:** let an agent decide which index or tool to search and iterate. Elastic's Agent Builder supports this pattern. The older Playground UI is deprecated and was removed in 9.6.
- **ES|QL `COMPLETION`:** call an LLM directly from an ES|QL query for lightweight generation.

## Key takeaways

- RAG means retrieve, augment, generate. Elasticsearch supplies the grounding passages.
- `semantic_text`, hybrid retrievers, and semantic highlighting give you chunk-level retrieval with little code.
- Cite sources, enforce document-level security, and keep the index fresh.
- Evaluate retrieval and generation separately. Most failures start at retrieval.

**Next:** [Elasticsearch as a vector database](../33-elasticsearch-as-a-vector-database/).

## Official documentation

- [Retrieval augmented generation](https://www.elastic.co/docs/solutions/search/rag)
- [Semantic text search and retrieval](https://www.elastic.co/docs/reference/elasticsearch/mapping-reference/semantic-text-search-retrieval)
- [Controlling access at the document and field level](https://www.elastic.co/docs/deploy-manage/users-roles/cluster-or-deployment-auth/controlling-access-at-document-field-level)
- [Elastic Agent Builder](https://www.elastic.co/docs/explore-analyze/ai-features/elastic-agent-builder)
