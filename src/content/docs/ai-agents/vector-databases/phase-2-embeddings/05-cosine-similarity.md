---
title: Cosine Similarity
description: What "similar" means for vectors, the cosine similarity formula worked by hand, cosine vs dot product vs Euclidean distance, similarity matrices with real OpenAI embeddings, and how to interpret scores and set thresholds.
---

You can now turn text into vectors. This lesson covers how to measure whether two vectors are "close". Every vector database runs this math on every query.

## What "similar" means for vectors

Think of each vector as an **arrow** that starts at the origin.

- Two arrows pointing the **same way** are similar.
- Arrows at **90°** are unrelated.
- Arrows pointing in **opposite** directions are opposites.

**Direction carries the meaning.** Length carries much less: mostly the intensity or the amount of text. A long review and a short review about the same topic point the same way.

![Cosine similarity: arrows with a small angle score near 1, perpendicular arrows score 0, opposite arrows score -1; a long and a short arrow in the same direction still score 1](../images/vdb-cosine-angle.svg)

**Cosine similarity** turns the angle into a number between **-1** and **1**.

## The formula

```text
                    A · B
cos(A, B) = ─────────────────
             ‖A‖  ×  ‖B‖
```

- **A · B** (dot product): multiply matching numbers and add them up.
- **‖A‖** (length or norm): the square root of the sum of squares.
- Dividing by the lengths **removes the effect of size**, so only the direction is left.

| Result | Meaning |
| --- | --- |
| `1` | Same direction: same meaning |
| `0` | Perpendicular: unrelated |
| `-1` | Opposite direction |

For text embeddings, scores are almost always between about 0 and 1. Negative values are rare.

### Worked example by hand

`A = [3, 4]`, `B = [4, 3]`

```text
A · B  = 3×4 + 4×3       = 24
‖A‖    = √(3² + 4²)      = √25 = 5
‖B‖    = √(4² + 3²)      = √25 = 5
cos    = 24 / (5 × 5)    = 0.96   → very similar
```

A vector database does exactly this, with 1536 numbers instead of 2.

### Ranking four documents

Query `q = [3, 4]`:

| Doc | Vector | Dot with q | Length | Cosine | Rank |
| --- | --- | --- | --- | --- | --- |
| d1 | `[6, 8]` | 50 | 10 | 50 / 50 = **1.00** | 1 |
| d2 | `[4, 3]` | 24 | 5 | 24 / 25 = **0.96** | 2 |
| d3 | `[-4, 3]` | 0 | 5 | **0.00** (perpendicular) | 3 |
| d4 | `[3, -4]` | -7 | 5 | **-0.28** | 4 |

`d1` is twice as long as `q` but points in exactly the same direction, so cosine calls it a perfect match. This is why cosine is the default for text: it compares the **direction of meaning**, not the length of the text.

## Code: cosine similarity from scratch

Save as `cosine_basics.py`:

```python
import numpy as np


def cosine(a, b):
    a, b = np.array(a, dtype=float), np.array(b, dtype=float)
    return float(np.dot(a, b) / (np.linalg.norm(a) * np.linalg.norm(b)))


q = [3, 4]
docs = {"d1": [6, 8], "d2": [4, 3], "d3": [-4, 3], "d4": [3, -4]}

for name, d in sorted(docs.items(), key=lambda kv: -cosine(q, kv[1])):
    print(name, round(cosine(q, d), 2))
```

Output (matches the hand calculation):

```text
d1 1.0
d2 0.96
d3 0.0
d4 -0.28
```

## Cosine vs dot product vs Euclidean distance

Pinecone supports three metrics: `cosine`, `dotproduct` and `euclidean`.

| Metric | Measures | Higher or lower is better? | Notes |
| --- | --- | --- | --- |
| **Cosine** | Angle only | Higher | Ignores length. Best default for text |
| **Dot product** | Angle **and** length | Higher | Equals cosine when vectors have length 1 |
| **Euclidean** | Straight-line distance | **Lower** | Sensitive to length |

Using the same query `q = [3, 4]`:

| Doc | Cosine | Dot product | Euclidean distance |
| --- | --- | --- | --- |
| d1 `[6, 8]` | **1.00** (1st) | **50** (1st) | 5.00 (2nd) |
| d2 `[4, 3]` | 0.96 (2nd) | 24 (2nd) | **1.41** (1st) |

**The metric can change the winner.** Euclidean ranks `d2` first because it is physically closer, even though `d1` points in exactly the same direction.

:::tip[Which metric with OpenAI?]
OpenAI embeddings are **normalised to length 1**. For unit vectors, cosine, dot product and Euclidean distance all give **the same ranking**. Use `cosine`: it is the standard choice and the easiest to interpret. In general, use the metric that the embedding model's documentation recommends.
:::

## Real embeddings: a similarity matrix

Now use real OpenAI vectors. Save as `similarity_matrix.py`:

```python
import numpy as np
from dotenv import load_dotenv
from openai import OpenAI
from sklearn.metrics.pairwise import cosine_similarity

load_dotenv()
client = OpenAI()

sentences = [
    "The delivery was fast",
    "Shipping arrived quickly",
    "The soup was cold",
]

response = client.embeddings.create(model="text-embedding-3-small", input=sentences)
vectors = np.array([item.embedding for item in response.data])

matrix = cosine_similarity(vectors)   # every sentence against every sentence

print(" " * 28 + "  ".join(f"S{i+1:<4}" for i in range(len(sentences))))
for i, row in enumerate(matrix):
    print(f"S{i+1} {sentences[i]:24}", "  ".join(f"{v:.3f}" for v in row))
```

The output looks like this. The numbers are illustrative, and yours will differ a little, but the pattern is always the same:

```text
                            S1    S2    S3
S1 The delivery was fast    1.000  0.6xx  0.1xx
S2 Shipping arrived quickly 0.6xx  1.000  0.1xx
S3 The soup was cold        0.1xx  0.1xx  1.000
```

- The diagonal is always `1.0`: every sentence is identical to itself.
- **S1 and S2 score high** although they share **no words**. Keyword matching would give them zero overlap.
- S3 is about food, so it scores low against both.

## Brute-force semantic search with NumPy

Since OpenAI vectors have length 1, cosine similarity is just a **matrix multiplication**. This is the simplest possible semantic search, and it is exactly what a vector database speeds up:

```python
import numpy as np
from dotenv import load_dotenv
from openai import OpenAI

load_dotenv()
client = OpenAI()


def embed(texts):
    response = client.embeddings.create(model="text-embedding-3-small", input=texts)
    return np.array([item.embedding for item in response.data])


faq = [
    "Staff are entitled to 18 days of annual vacation.",
    "Employees may take up to 8 days of paid sick leave per year.",
    "The company holiday calendar lists 12 public holidays.",
    "The canteen serves lunch from 12:30 to 14:00.",
    "Laptops are replaced every three years.",
]

M = embed(faq)                                     # shape (5, 1536)
q = embed(["How many days of leave do I get?"])[0]  # shape (1536,)

scores = M @ q                                     # cosine, because vectors are unit length
for i in np.argsort(-scores)[:3]:
    print(f"{scores[i]:.3f}  {faq[i]}")
```

Typical output (illustrative scores):

```text
0.6xx  Staff are entitled to 18 days of annual vacation.
0.5xx  Employees may take up to 8 days of paid sick leave per year.
0.4xx  The company holiday calendar lists 12 public holidays.
```

The vacation policy wins, even though the question never says "vacation".

## Interpreting similarity scores

Scores are **relative**. Use them to **rank** results for one query, not as a universal measure of truth.

- With `text-embedding-3-small`, scores are often lower than with older models. A good match can be around 0.5–0.7, while unrelated text is often around 0.1–0.3. Other models have different ranges.
- **Always look at scores on your own data** before you choose a threshold.
- Use **top-K** to limit how many results you return (often 3–5 for RAG).
- Use a **minimum score threshold** to drop weak matches. If even the best match is weak, the honest answer is *"I could not find this"*. Do not guess.

```python
THRESHOLD = 0.40   # tune this on your own data

top = [(faq[i], float(scores[i])) for i in np.argsort(-scores)[:5] if scores[i] >= THRESHOLD]
if not top:
    print("Sorry, I could not find anything relevant.")
```

## Exercises

**Exercise 1.** Without running code, compute the cosine similarity of `A = [1, 0]` and `B = [1, 1]`. Then check your answer in Python.

<details>
<summary>Show solution</summary>

`A · B = 1×1 + 0×1 = 1`, `‖A‖ = 1`, `‖B‖ = √2 ≈ 1.414`, so `cos = 1 / 1.414 ≈ 0.707`. That is cos 45°.

```python
import numpy as np
a, b = np.array([1, 0]), np.array([1, 1])
print(a @ b / (np.linalg.norm(a) * np.linalg.norm(b)))   # 0.7071...
```

</details>

**Exercise 2.** Write a function `euclidean(a, b)` and a function `dot(a, b)`. Rank `d1`–`d4` against `q = [3, 4]` with each metric. Which ranking differs from cosine, and why?

<details>
<summary>Show solution</summary>

```python
import numpy as np

q = np.array([3, 4])
docs = {"d1": [6, 8], "d2": [4, 3], "d3": [-4, 3], "d4": [3, -4]}

dot = lambda a, b: float(np.dot(a, b))
euclidean = lambda a, b: float(np.linalg.norm(np.array(a) - np.array(b)))

print("dot      :", sorted(docs, key=lambda k: -dot(q, docs[k])))        # higher is better
print("euclidean:", sorted(docs, key=lambda k: euclidean(q, docs[k])))   # lower is better
# dot      : ['d1', 'd2', 'd3', 'd4']
# euclidean: ['d2', 'd1', 'd3', 'd4']
```

Euclidean puts `d2` first because it is physically closer to `q`. Cosine and dot product put `d1` first because it points in exactly the same direction. Dot product also rewards `d1` for being longer.

</details>

**Exercise 3.** Prove that for normalised vectors, cosine similarity equals the dot product. Normalise `[3, 4]` and `[4, 3]`, then compare.

<details>
<summary>Show solution</summary>

```python
import numpy as np

a, b = np.array([3, 4], float), np.array([4, 3], float)
a_unit, b_unit = a / np.linalg.norm(a), b / np.linalg.norm(b)

cosine = a @ b / (np.linalg.norm(a) * np.linalg.norm(b))
print(round(cosine, 4), round(float(a_unit @ b_unit), 4))   # 0.96 0.96
```

Once both lengths are 1, the denominator of the cosine formula is `1 × 1`, so only the dot product is left.

</details>

**Exercise 4.** Extend the NumPy FAQ search. Ask *"What time is lunch?"*, *"When do I get a new computer?"* and *"What is the capital of France?"*. Print the best score for each. Which one should return "not found", and what threshold would you choose?

<details>
<summary>Show solution</summary>

```python
questions = [
    "What time is lunch?",
    "When do I get a new computer?",
    "What is the capital of France?",
]
Q = embed(questions)
scores = Q @ M.T          # shape (3 questions, 5 FAQ lines)

for question, row in zip(questions, scores):
    best = int(np.argmax(row))
    print(f"{row[best]:.3f}  {question:32} -> {faq[best]}")
```

The first two questions match the canteen and laptop lines with clearly higher scores. The France question has a noticeably lower best score, because nothing in the FAQ is related. Pick a threshold between the lowest **correct** match and the highest **wrong** match, for example around 0.35–0.40 for this data. The exact value depends on your model and data, which is why you always measure it.

</details>

## Key takeaways

- Cosine similarity measures the **angle** between vectors: 1 is the same direction, 0 is unrelated.
- For OpenAI's normalised vectors, cosine equals the dot product, and all three metrics rank results the same way.
- Brute-force search is `scores = M @ q`. Vector databases make this fast at millions of vectors.
- Scores are relative. Measure them on your data, use top-K plus a threshold, and say "not found" when the best score is weak.

**Next:** [Embeddings in Practice](../06-embeddings-in-practice/).

## Official documentation

- [OpenAI embeddings FAQ: which distance function should I use?](https://platform.openai.com/docs/guides/embeddings#faq)
- [Pinecone: vector similarity explained](https://www.pinecone.io/learn/vector-similarity/)
- [scikit-learn cosine_similarity](https://scikit-learn.org/stable/modules/generated/sklearn.metrics.pairwise.cosine_similarity.html)
