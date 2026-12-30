---
title: Introduction to Embeddings and Vector Databases
description: What embeddings and vector databases are, the problem they solve, where they are used in real products, and what you will build in this hands-on course.
---

**Phase 1 – Foundations.** This phase explains what embeddings and vector databases are and where they are used, then gets your machine ready with an OpenAI API key and a Pinecone index. Every later lesson builds on this setup.

## The problem: search by meaning, not by spelling

An employee opens the company HR assistant and types:

> *How many days of leave do I get?*

The HR policy contains this sentence:

> *Staff are entitled to 18 days of annual vacation.*

The question and the answer share **no important words**. "Leave" is not "vacation", and "days I get" is not "entitled". A keyword search engine such as SQL `LIKE '%leave%'` or a basic full-text index will:

- **miss** the vacation policy, because it never contains the word *leave*, and
- **return** the wrong page, for example a fire-drill notice that says *"leave the building by the nearest exit"*.

Keyword search matches **letters**. People search for **ideas**. Embeddings and vector databases close that gap.

## The solution in three ideas

This course is built around three concepts that work together:

| Concept | One-line definition | Analogy |
| --- | --- | --- |
| **Embedding** | A list of numbers (a vector) that represents the *meaning* of a text, image or other content | GPS coordinates for meaning |
| **Vector database** | A database that stores millions of these vectors and finds the closest ones in milliseconds | A map that can instantly tell you "what is near here?" |
| **Similarity search** (usually cosine) | The math that measures how close two vectors are | Measuring the angle between two arrows |

The flow is always the same:

1. Turn your documents into vectors with an **embedding model** (for example OpenAI `text-embedding-3-small`).
2. Store the vectors in a **vector database** (for example **Pinecone**), next to the original text.
3. When a user asks a question, turn the question into a vector with **the same model**.
4. Ask the vector database for the stored vectors **closest** to the question vector.
5. Show those results, or hand them to a chat model (for example `gpt-4o-mini`) to write an answer. That last step is called **RAG** (Retrieval-Augmented Generation).

![Write path and read path: documents are chunked, embedded and upserted into the vector database once; each user question is embedded and used to query the index for the top-K closest chunks](../images/vdb-write-read-path.svg)

## Where vector databases are used

You use products built on embeddings every day. These are the most common patterns, and you will build most of them in this course:

| Use case | What gets embedded | What the user does | Built in lesson |
| --- | --- | --- | --- |
| **Semantic search** | Help articles, policies, product pages | Types a question in their own words | 9 |
| **RAG chatbots** | Company documents, manuals, wikis | Chats with "their" documents | 11, 12 |
| **Chat with PDFs** | Manuals, contracts, reports as PDF files | Uploads a PDF and asks questions, gets page citations | 15 |
| **AI agents with memory/knowledge** | Knowledge base, past conversations | Asks an agent that decides when to search | 13 |
| **Recommendations** | Product descriptions, articles, songs | Sees "items similar to this" | 14 |
| **Clustering and topic discovery** | Support tickets, reviews, feedback | Finds themes automatically | 6 |
| **Classification** | Labelled examples | Routes tickets to the right team | 6 |
| **Duplicate detection** | Questions, bug reports, listings | Gets warned "this was already asked" | 6 |
| **Hybrid search** | Text plus exact keywords and IDs | Searches for "error E-4021 on login" | 16 |

**When NOT to use a vector database:**

- Exact lookups such as *order #12345* or *email = a@b.com*. A normal SQL or key-value database is faster, cheaper and exact.
- Aggregations and reports such as *total sales by month*. That is SQL.
- Tiny datasets (a few hundred items). You can keep vectors in memory with NumPy (lesson 6) or FAISS (lesson 7).

:::tip
Most real systems use **both**: a SQL database is the source of truth for facts (prices, stock, users), and a vector database indexes the text for search by meaning.
:::

## Tools used in this course

| Tool | Role | Why this one |
| --- | --- | --- |
| **Python 3.10+** | Language for every example | The AI ecosystem is Python-first |
| **OpenAI `text-embedding-3-small`** | Embedding model, 1536 dimensions | Cheap, fast, strong default |
| **OpenAI `text-embedding-3-large`** | Embedding model, 3072 dimensions | Higher accuracy when you need it |
| **OpenAI `gpt-4o-mini`** (or a newer chat model such as `gpt-5.1`) | Chat model that writes answers in RAG | Low cost, good quality, easy to swap |
| **Pinecone** (serverless) | Managed vector database | Free tier, no servers to run, simple API |
| **FAISS** | In-memory vector index | Free, local, good for prototypes |
| **LangChain** | Framework for loaders, splitters, retrievers, chains and agents | Less boilerplate for RAG apps |
| **Flask / Streamlit** | API server / chat UI | Turn scripts into real apps |

The chat model name is read from an environment variable, so you can switch models without changing code.

## What you will build

By the end of the course you will have written and run:

1. Your first embedding, plus a similarity matrix that shows *"The delivery was fast"* and *"Shipping arrived quickly"* are close in meaning.
2. An in-memory semantic search, a ticket clusterer and a ticket classifier, using only embeddings and NumPy.
3. A Pinecone index with full **create, read, update and delete** operations, namespaces and metadata filters.
4. A **refund-policy semantic search** that answers *"Can I return a Samsung TV after 40 days?"*.
5. A **PDF and Markdown ingestion pipeline** with chunking.
6. A **RAG REST API** with Flask, which says *"I don't know"* instead of making answers up.
7. A **conversational RAG chatbot** in Streamlit that remembers follow-up questions.
8. A **LangChain agent** that decides when to search the knowledge base.
9. A **product recommendation engine** with category filters.
10. A **"chat with your PDFs"** app: a reusable PDF ingestion module plus question answering with page citations.
11. **Full-text (BM25), hybrid search and reranking**.
12. A **capstone project**: a complete, production-style knowledge assistant.

Every lesson ends with **exercises and their solution code**.

## Course roadmap

| Phase | Lessons | You will learn |
| --- | --- | --- |
| 1. Foundations | 1–2 | Concepts, use cases, OpenAI and Pinecone setup |
| 2. Embeddings | 3–6 | What embeddings are, how to create them, cosine similarity, practical uses |
| 3. Vector databases | 7–10 | ANN indexes, Pinecone CRUD, semantic search, filters, chunking, ingestion |
| 4. Building applications | 11–15 | RAG API, chatbot with memory, agents, recommendations, chat with PDFs |
| 5. Advanced and production | 16–18 | Hybrid search, reranking, cost, evaluation, capstone |

## Check your understanding

1. Why does a keyword search for "leave" fail to find "18 days of annual vacation"?
2. What are the three core concepts of this course, in one sentence each?
3. Why must the question and the documents be embedded with the same model?
4. Give two tasks where you should **not** use a vector database.

<details>
<summary>Show answers</summary>

1. Keyword search matches characters and tokens. The policy does not contain the token "leave", so it scores zero, even though the meaning matches.
2. An embedding is a vector of numbers that represents meaning. A vector database stores vectors and quickly finds the nearest ones. Cosine similarity measures how close two vectors are by the angle between them.
3. Each model has its own "map of meaning". Vectors from different models live in different spaces (often with different dimensions), so comparing them is meaningless.
4. Any two of: exact lookups by ID or email, aggregations and reports, transactional updates such as stock counts, very small datasets that fit in memory.

</details>

## Key takeaways

- Embeddings turn meaning into numbers, so a computer can compare ideas with math.
- A vector database stores those numbers and finds the closest ones fast, even across millions of items.
- The same pattern (embed, store, embed the query, find nearest) powers search, RAG chatbots, agents, recommendations and clustering.

**Next:** [Setup: OpenAI API Key and Pinecone Index](../02-setup-openai-and-pinecone/).

## Official documentation

- [OpenAI embeddings guide](https://platform.openai.com/docs/guides/embeddings)
- [Pinecone documentation](https://docs.pinecone.io/)
- [LangChain documentation](https://docs.langchain.com/)
