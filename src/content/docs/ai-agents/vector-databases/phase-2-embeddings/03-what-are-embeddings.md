---
title: What Are Embeddings?
description: Understand embeddings intuitively - vectors, dimensions, meaning as geometry, how embedding models learn, the types of embeddings, and what embeddings cannot do.
---

**Phase 2 – Embeddings.** In this phase you will learn what embeddings are, create them with OpenAI, compare them with cosine similarity, and use them for search, clustering, classification and duplicate detection. Everything runs in memory, before any database is involved.

## Computers do not understand words

A computer stores the word `leave` as the characters `l-e-a-v-e`. It has no idea that *leave*, *vacation*, *time off* and *holiday* are related. String matching can only find identical or similar spellings.

People search by **meaning**. Computers are good at **math on numbers**. The fix is to turn meaning into numbers, then use math to compare them. That conversion is called an **embedding**.

## An embedding is a list of numbers

An **embedding** is a fixed-length list of numbers (a **vector**) that represents the meaning of a piece of content. An **embedding model** creates it: text goes in, a vector comes out.

```text
"I love pizza"                 → [ 0.021, -0.043,  0.007, ...  1536 numbers ]
"Pizza is my favourite food"   → [ 0.019, -0.040,  0.009, ...  1536 numbers ]
"The stock market fell"        → [-0.051,  0.012, -0.033, ...  1536 numbers ]
```

Four properties matter in practice:

1. **Fixed length.** Every input gives the same number of values, whether it is one word or one page. `text-embedding-3-small` always returns 1536 numbers.
2. **Similar meaning gives similar numbers.** The two pizza sentences produce nearly the same vector. The stock market sentence produces a very different one.
3. **Individual numbers are not readable.** There is no "pizza dimension". Meaning is spread across all the values. Only the **comparison** between vectors is meaningful.
4. **Deterministic.** The same model and the same text give the same vector (apart from tiny floating-point noise), so you can store vectors and reuse them.

## Vectors and dimensions, made simple

A vector is a **point in space** described by coordinates:

- 2 numbers is a point on a map: `(x, y)`
- 3 numbers is a point in a room: `(x, y, z)`
- 1536 numbers is a point in a 1536-dimensional space

Nobody can picture 1536 dimensions, but **distance and direction work exactly the same way** as in 2-D. That is all you need.

**GPS analogy:** Mumbai is at `(19.07, 72.87)` and Pune is at `(18.52, 73.85)`. Two numbers place each city, and nearby coordinates mean nearby cities. Embeddings do the same thing for meaning: nearby points mean related ideas.

## Meaning as geometry: a 2-D picture

Imagine a toy model with only two dimensions, `animal-ness` and `size`:

| Word | animal-ness | size |
| --- | --- | --- |
| dog | 0.9 | 0.5 |
| puppy | 0.9 | 0.2 |
| cat | 0.9 | 0.4 |
| car | 0.0 | 0.8 |
| truck | 0.0 | 0.95 |

![2-D map of meaning: dog, puppy, cat and kitten form an animal cluster; car, truck and bus form a vehicle cluster far away; a query for "kitten" lands next to cat](../images/vdb-embedding-space.svg)

Plot them and two **clusters** appear: animals in one place, vehicles in another. A new word such as *kitten* lands next to *cat*, even though nobody told the system they are related. This "map of meaning" is exactly what a vector database searches.

Real models learn hundreds or thousands of dimensions automatically, and the dimensions do not have human names.

## How an embedding model learns

You do not train the embedding model yourself. You call it through an API. Still, it helps to know roughly how it works:

1. The model is trained on billions of sentences from books, websites and code.
2. The core idea is **"words used in similar contexts get similar vectors"**. In *"I booked a ___ to Goa"*, the blank is often *flight*, *ticket* or *train*, so those words end up close together.
3. Modern models also learn from pairs such as (question, answer) and (title, article). This is why a **question** lands close to its **answer**, not only to similar questions.
4. After training, the model is **frozen**. The same text always gives the same vector.

## Types of embeddings

| Type | What one vector represents | Examples | Typical use |
| --- | --- | --- | --- |
| Word | A single word | Word2Vec, GloVe (older) | Mostly historical |
| Sentence / chunk | A sentence or a paragraph | OpenAI `text-embedding-3-*`, `all-MiniLM-L6-v2` | **Search, RAG** (this course) |
| Document | A whole page or document | Same models, longer input | Coarse search, dedup |
| Image | A picture | CLIP | Image search |
| Multimodal | Text and images in one shared space | CLIP, multimodal models | "red running shoes" finds photos |
| Code | Source code | Code embedding models | Code search |

For search and RAG you almost always embed **chunks**: pieces of a document roughly one paragraph long. Lesson 10 explains why.

## The power of embeddings

**1. Beyond keywords.** Embeddings handle synonyms (*car* ≈ *automobile*), paraphrases (*cancel subscription* ≈ *stop my plan*), minor typos (*refnd* ≈ *refund*) and context (*river bank* ≠ *bank account*). You no longer need to maintain synonym lists.

**2. Many languages.** Multilingual models put equal meanings close together across languages, so a question in Hindi can find an English document. OpenAI's `text-embedding-3` models handle many languages well.

**3. One representation, many tasks.** Embed your data **once** and reuse the same vectors for:

- **search** (nearest vectors to a query),
- **recommendations** (items near what a user liked),
- **clustering** (groups of similar items),
- **classification** (label of the nearest labelled examples),
- **duplicate detection** (nearly identical vectors), and
- **anomaly detection** (vectors far from everything else).

Lesson 6 shows each of these in code.

## What embeddings cannot do

Knowing the limits stops you from building something that fails in production:

| Weakness | Example | Fix |
| --- | --- | --- |
| **Negation is weak** | "refund **not** allowed" lands near "refund allowed within 30 days" | Let an LLM read the retrieved text, or add a reranker (lesson 16) |
| **Exact IDs, codes and numbers** | "error E-4021" or "order 99812" match poorly | Hybrid search with keywords (lesson 16) or metadata filters (lesson 9) |
| **Long text gets diluted** | A 40-page PDF as one vector is an average of 40 topics | Chunk documents (lesson 10) |
| **Domain jargon** | Rare medical or legal terms | A domain-specific model, or hybrid search |
| **Vectors from different models cannot be compared** | A vector from model A next to a vector from model B | Use one model for all documents **and** queries |

:::tip
Embeddings find **candidates**. They are not the final judge. Good systems combine vector search with filters, keyword search, rerankers and an LLM that reads the actual text.
:::

## Check your understanding

1. What is an embedding, in one sentence?
2. `text-embedding-3-small` turns a 3-word sentence into a vector. How many numbers does it contain? What about a 300-word paragraph?
3. Why can you not say what dimension 42 of an embedding "means"?
4. Why does a **question** often land close to its **answer** in embedding space?
5. A user searches for "error code E-4021". Why might pure embedding search fail, and what would you add?

<details>
<summary>Show answers</summary>

1. A fixed-length list of numbers, produced by a model, that represents the meaning of a piece of content so that similar meanings get similar vectors.
2. 1536 in both cases. The length is fixed by the model, not by the input.
3. The model learns the dimensions itself. Meaning is spread across all of them, and no single dimension has a human-defined label.
4. Modern embedding models are trained on (question, answer) and similar pairs, and learn to place them near each other.
5. Codes such as `E-4021` carry little "meaning" for the model, so similar-looking codes or generic error text may rank higher. Add keyword (BM25) or hybrid search, or store the code as metadata and filter on it.

</details>

## Key takeaways

- An embedding is a fixed-length vector that encodes meaning. Similar meaning gives nearby vectors.
- You never read individual numbers. You compare vectors.
- Embed once and reuse the vectors for search, recommendations, clustering, classification and deduplication.
- Embeddings struggle with negation, exact codes and very long text. Chunking, filters, hybrid search and rerankers fix that.

**Next:** [Creating Embeddings with OpenAI](../04-creating-embeddings-with-openai/).

## Official documentation

- [OpenAI: Vector embeddings guide](https://platform.openai.com/docs/guides/embeddings)
- [Pinecone Learn: What are vector embeddings?](https://www.pinecone.io/learn/vector-embeddings/)
