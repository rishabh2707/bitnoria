---
title: Embeddings in Practice
description: Use one set of embeddings for many tasks - an in-memory semantic search engine, clustering support tickets, zero-training classification, duplicate detection and outlier detection, plus a hands-on look at the limits of embeddings.
---

Embed once, reuse everywhere. This lesson takes **one** set of embeddings and uses it for five real tasks, with nothing more than OpenAI and NumPy/scikit-learn. These patterns appear in support tools, e-commerce, analytics and moderation systems.

All examples share one helper. Save it as `embed_utils.py`:

```python
import numpy as np
from dotenv import load_dotenv
from openai import OpenAI

load_dotenv()
_client = OpenAI()
MODEL = "text-embedding-3-small"


def embed(texts: list[str]) -> np.ndarray:
    """Return an (n, 1536) array of unit-length embeddings."""
    response = _client.embeddings.create(model=MODEL, input=texts)
    return np.array([item.embedding for item in response.data])
```

## Use case 1: an in-memory semantic search engine

For a few thousand items, you do not need a database at all. Save as `mini_search.py`:

```python
import numpy as np
from embed_utils import embed


class MiniSearch:
    def __init__(self, documents: list[str]):
        self.documents = documents
        self.matrix = embed(documents)          # embed once, at start-up

    def search(self, query: str, top_k: int = 3, min_score: float = 0.3):
        q = embed([query])[0]
        scores = self.matrix @ q                # cosine (unit vectors)
        best = np.argsort(-scores)[:top_k]
        return [(self.documents[i], round(float(scores[i]), 3))
                for i in best if scores[i] >= min_score]


catalogue = [
    "Noise-cancelling over-ear headphones",
    "Wireless earbuds with microphone",
    "Stainless steel water bottle, 1 litre",
    "Ergonomic office chair with lumbar support",
    "Yoga mat, non-slip, 6 mm",
    "Mechanical keyboard with quiet switches",
]

engine = MiniSearch(catalogue)

for query in ["something to block office noise", "my back hurts when I work", "gym gear"]:
    print(f"\n> {query}")
    for doc, score in engine.search(query):
        print(f"  {score}  {doc}")
```

*"Something to block office noise"* finds the headphones first. *"My back hurts when I work"* finds the office chair, although they share no words.

:::tip[When is in-memory enough?]
A NumPy matrix of 10,000 × 1536 floats is about 60 MB and is searched in a few milliseconds. Move to a vector database when you have millions of vectors, need to keep data in sync as it changes, need metadata filters, or several app servers must share the same data.
:::

## Use case 2: clustering support tickets by meaning

You have thousands of tickets and want to know **what people complain about**, without writing rules. Save as `cluster_tickets.py`:

```python
from sklearn.cluster import KMeans
from embed_utils import embed

tickets = [
    "App crashes on login",
    "Cannot sign in to my account",
    "Login page freezes after entering password",
    "Charged twice this month",
    "Refund not received yet",
    "Wrong amount on my invoice",
    "Parcel has not arrived after 10 days",
    "Tracking number shows no updates",
    "Delivery went to the wrong address",
]

X = embed(tickets)
labels = KMeans(n_clusters=3, random_state=0, n_init=10).fit_predict(X)

for cluster in sorted(set(labels)):
    print(f"\nCluster {cluster}")
    for ticket, label in zip(tickets, labels):
        if label == cluster:
            print("  -", ticket)
```

Output (the cluster numbers may be in a different order):

```text
Cluster 0
  - App crashes on login
  - Cannot sign in to my account
  - Login page freezes after entering password

Cluster 1
  - Charged twice this month
  - Refund not received yet
  - Wrong amount on my invoice

Cluster 2
  - Parcel has not arrived after 10 days
  - Tracking number shows no updates
  - Delivery went to the wrong address
```

The model never saw the labels "login", "billing" or "delivery". Meaning alone grouped the tickets. In a real project you would then ask a chat model to name each cluster from a few samples.

## Use case 3: classification without training

Route a new ticket to the right team by comparing it with a few **labelled examples**. This needs no model training, and you can add a new category by adding a few example sentences.

```python
import numpy as np
from embed_utils import embed

examples = {
    "account": ["I can't log in", "Reset my password", "My account is locked"],
    "billing": ["I was charged twice", "Where is my refund?", "Invoice amount is wrong"],
    "shipping": ["My parcel is late", "Tracking not updating", "Change delivery address"],
}

# One "centroid" vector per label: the average of its examples
centroids = {}
for label, texts in examples.items():
    mean = embed(texts).mean(axis=0)
    centroids[label] = mean / np.linalg.norm(mean)   # re-normalise to length 1


def classify(text: str) -> tuple[str, float]:
    v = embed([text])[0]
    scores = {label: float(c @ v) for label, c in centroids.items()}
    best = max(scores, key=scores.get)
    return best, round(scores[best], 3)


for ticket in ["The app says my password is invalid",
               "I paid but got billed again",
               "Courier left my box at the neighbour's"]:
    print(classify(ticket), "<-", ticket)
```

```text
('account', 0.5xx) <- The app says my password is invalid
('billing', 0.5xx) <- I paid but got billed again
('shipping', 0.4xx) <- Courier left my box at the neighbour's
```

## Use case 4: duplicate detection

Forums, help desks and bug trackers all suffer from the same question being asked many times. Near-duplicate texts have **very high** cosine similarity:

```python
import numpy as np
from embed_utils import embed

questions = [
    "How do I reset my password?",
    "I forgot my password, how can I change it?",
    "What are your opening hours?",
    "When is the store open?",
    "Do you ship to Canada?",
]

V = embed(questions)
S = V @ V.T                      # all pairwise cosine similarities
THRESHOLD = 0.70                 # tune on your data

for i in range(len(questions)):
    for j in range(i + 1, len(questions)):
        if S[i, j] >= THRESHOLD:
            print(f"{S[i, j]:.2f}  '{questions[i]}'  ~  '{questions[j]}'")
```

The two password questions and the two opening-hours questions are flagged. The shipping question has no duplicate.

## Use case 5: finding outliers

An item that is far from **everything** else is unusual: an off-topic review, a spam message, a new kind of complaint. Compare each item with the average (centroid) of the whole set:

```python
import numpy as np
from embed_utils import embed

reviews = [
    "Great sound quality and comfortable to wear",
    "Battery lasts all day, very happy",
    "Bass is strong, highs are clear",
    "Comfortable fit, good noise cancelling",
    "CLICK HERE to win a free cruise!!!",
]

V = embed(reviews)
centroid = V.mean(axis=0)
centroid /= np.linalg.norm(centroid)

for review, score in sorted(zip(reviews, V @ centroid), key=lambda x: x[1]):
    print(f"{score:.3f}  {review}")
# The spam line has the lowest similarity to the centroid
```

## Seeing the limits for yourself

Lesson 3 listed what embeddings do badly. Run this to see it:

```python
from embed_utils import embed

pairs = [
    ("Refunds are allowed within 30 days", "Refunds are not allowed"),
    ("Error code E-4021 on login", "Error code E-4012 on login"),
    ("The bank of the river was muddy", "I opened an account at the bank"),
]

for a, b in pairs:
    va, vb = embed([a, b])
    print(f"{float(va @ vb):.3f}  '{a}'  vs  '{b}'")
```

- The **negation** pair scores high, although the meanings are opposite.
- The two **error codes** score very high, although they are different errors.
- The two kinds of **bank** score lower, because the model uses context.

This is why production systems add **metadata filters** (lesson 9), **keyword or hybrid search** and **reranking** (lesson 16), and an **LLM that reads the text** (lesson 11).

## Exercises

**Exercise 1.** Add a `add_documents(new_docs)` method to `MiniSearch` that embeds **only** the new documents and appends them to the matrix.

<details>
<summary>Show solution</summary>

```python
def add_documents(self, new_docs: list[str]):
    new_matrix = embed(new_docs)
    self.documents.extend(new_docs)
    self.matrix = np.vstack([self.matrix, new_matrix])

MiniSearch.add_documents = add_documents   # or paste it inside the class

engine.add_documents(["Standing desk with electric height adjustment"])
print(engine.search("I want to work standing up"))
```

</details>

**Exercise 2.** Save the embeddings of `MiniSearch` to disk with `np.save` and load them on the next start, so the documents are not embedded again on every run.

<details>
<summary>Show solution</summary>

```python
import json
from pathlib import Path
import numpy as np
from embed_utils import embed


class PersistentSearch:
    def __init__(self, documents, path="catalogue"):
        vec_file, doc_file = Path(f"{path}.npy"), Path(f"{path}.json")
        if vec_file.exists() and doc_file.exists() and json.loads(doc_file.read_text()) == documents:
            self.matrix = np.load(vec_file)
            print("Loaded embeddings from disk")
        else:
            self.matrix = embed(documents)
            np.save(vec_file, self.matrix)
            doc_file.write_text(json.dumps(documents))
            print("Embedded and saved")
        self.documents = documents

    def search(self, query, top_k=3):
        scores = self.matrix @ embed([query])[0]
        return [(self.documents[i], float(scores[i])) for i in np.argsort(-scores)[:top_k]]
```

The document list is saved next to the vectors, so a changed list triggers a fresh embedding.

</details>

**Exercise 3.** Find the right number of clusters automatically. Run KMeans for `k = 2..6` on the tickets and choose the `k` with the best **silhouette score** (`sklearn.metrics.silhouette_score`).

<details>
<summary>Show solution</summary>

```python
from sklearn.cluster import KMeans
from sklearn.metrics import silhouette_score

X = embed(tickets)
for k in range(2, 7):
    labels = KMeans(n_clusters=k, random_state=0, n_init=10).fit_predict(X)
    print(k, round(silhouette_score(X, labels, metric="cosine"), 3))
# The highest score should be at k = 3 (login, billing, delivery)
```

</details>

**Exercise 4.** Improve `classify()` so it returns `"unknown"` when the best score is below a threshold, and test it with *"What is the weather today?"*.

<details>
<summary>Show solution</summary>

```python
def classify(text: str, min_score: float = 0.35):
    v = embed([text])[0]
    scores = {label: float(c @ v) for label, c in centroids.items()}
    best = max(scores, key=scores.get)
    if scores[best] < min_score:
        return "unknown", round(scores[best], 3)
    return best, round(scores[best], 3)

print(classify("What is the weather today?"))   # ('unknown', 0.1xx)
```

Print scores for a few in-scope and out-of-scope questions first, then set `min_score` between the two groups.

</details>

## Key takeaways

- One set of embeddings powers search, clustering, classification, duplicate detection and outlier detection.
- For small datasets, a NumPy matrix and `M @ q` is a complete semantic search engine.
- Classification by nearest labelled examples needs no training: add a category by adding examples.
- Embeddings struggle with negation and exact codes. Later lessons add filters, hybrid search, rerankers and LLMs.

**Next:** [Why Vector Databases?](../../phase-3-vector-databases/07-why-vector-databases/)

## Official documentation

- [OpenAI embeddings use cases](https://platform.openai.com/docs/guides/embeddings#use-cases)
- [scikit-learn KMeans](https://scikit-learn.org/stable/modules/generated/sklearn.cluster.KMeans.html)
- [scikit-learn silhouette score](https://scikit-learn.org/stable/modules/generated/sklearn.metrics.silhouette_score.html)
