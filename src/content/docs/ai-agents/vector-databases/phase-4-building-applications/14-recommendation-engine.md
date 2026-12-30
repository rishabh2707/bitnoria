---
title: Building a Recommendation Engine
description: Build a content-based product recommender on Pinecone - embed a product catalogue, recommend from a free-text description, find similar items by ID, build user-taste profiles from liked items, filter by category and price, and ship it as a Streamlit app.
---

Recommendations are one of the most valuable uses of vector databases: *"customers who liked this also like..."*, *"more like this"*, *"recommended for you"*. In this lesson you will build a **content-based** recommender. Products are embedded from their descriptions and tags, and "similar" means "close in embedding space".

Three kinds of recommendation, all from the same vectors:

| Kind | Input | Pinecone call |
| --- | --- | --- |
| **Describe what you want** | Free text: *"gear for running in the rain"* | `query(vector=embed(text))` |
| **More like this** | One product ID | `query(id=product_id)` |
| **For you** | Several liked products | `query(vector=average of liked vectors)` |

## Step 1: The catalogue

Save as `products_data.py`:

```python
PRODUCTS = [
    {"sku": "P001", "name": "Trail Running Shoes", "category": "Sports", "price": 89,
     "description": "Lightweight shoes with aggressive grip for muddy trails and long runs.",
     "tags": "running, trail, outdoor, fitness"},
    {"sku": "P002", "name": "Waterproof Running Jacket", "category": "Sports", "price": 120,
     "description": "Breathable rain jacket with reflective strips for running in bad weather.",
     "tags": "running, rain, reflective, fitness"},
    {"sku": "P003", "name": "Fitness Tracker Watch", "category": "Electronics", "price": 149,
     "description": "Tracks heart rate, steps, sleep and GPS routes. 7-day battery.",
     "tags": "fitness, running, health, gps"},
    {"sku": "P004", "name": "Noise-Cancelling Headphones", "category": "Electronics", "price": 299,
     "description": "Over-ear wireless headphones that block office and aeroplane noise.",
     "tags": "audio, travel, office, wireless"},
    {"sku": "P005", "name": "Wireless Sport Earbuds", "category": "Electronics", "price": 79,
     "description": "Sweat-proof earbuds with ear hooks that stay in place during workouts.",
     "tags": "audio, fitness, running, wireless"},
    {"sku": "P006", "name": "Insulated Water Bottle", "category": "Outdoor", "price": 25,
     "description": "Keeps drinks cold for 24 hours. Leak-proof lid for hiking and the gym.",
     "tags": "hydration, hiking, gym, outdoor"},
    {"sku": "P007", "name": "Ultralight Hiking Backpack", "category": "Outdoor", "price": 140,
     "description": "30-litre backpack with rain cover and hydration sleeve for day hikes.",
     "tags": "hiking, outdoor, travel, rain"},
    {"sku": "P008", "name": "Two-Person Camping Tent", "category": "Outdoor", "price": 210,
     "description": "Freestanding tent that sets up in five minutes. Waterproof floor.",
     "tags": "camping, outdoor, hiking, waterproof"},
    {"sku": "P009", "name": "Carry-On Travel Suitcase", "category": "Travel", "price": 180,
     "description": "Hard-shell cabin suitcase with spinner wheels and a USB charging port.",
     "tags": "travel, luggage, airport"},
    {"sku": "P010", "name": "Memory Foam Travel Pillow", "category": "Travel", "price": 30,
     "description": "Neck pillow for sleeping comfortably on long flights and train rides.",
     "tags": "travel, sleep, comfort, flight"},
    {"sku": "P011", "name": "Universal Travel Adapter", "category": "Travel", "price": 35,
     "description": "One plug for 150 countries with 4 USB ports for phones and laptops.",
     "tags": "travel, charging, electronics"},
    {"sku": "P012", "name": "Yoga Mat", "category": "Sports", "price": 45,
     "description": "Non-slip 6 mm mat for yoga, pilates and stretching at home.",
     "tags": "yoga, fitness, home, wellness"},
    {"sku": "P013", "name": "Adjustable Dumbbells", "category": "Sports", "price": 260,
     "description": "Replace 15 sets of weights. Adjust from 2 to 24 kg in seconds.",
     "tags": "strength, fitness, home, gym"},
    {"sku": "P014", "name": "Ergonomic Office Chair", "category": "Home", "price": 340,
     "description": "Lumbar support and adjustable armrests for long working days at a desk.",
     "tags": "office, comfort, back, work-from-home"},
    {"sku": "P015", "name": "Standing Desk", "category": "Home", "price": 420,
     "description": "Electric height-adjustable desk to switch between sitting and standing.",
     "tags": "office, work-from-home, health"},
    {"sku": "P016", "name": "Aromatherapy Diffuser", "category": "Home", "price": 40,
     "description": "Quiet essential-oil diffuser with soft light for relaxing evenings.",
     "tags": "relax, sleep, home, wellness"},
    {"sku": "P017", "name": "Leather Laptop Sleeve", "category": "Accessories", "price": 55,
     "description": "Slim padded sleeve that protects a 14-inch laptop in your bag.",
     "tags": "laptop, office, travel, protection"},
    {"sku": "P018", "name": "Polarised Sunglasses", "category": "Accessories", "price": 95,
     "description": "UV400 polarised lenses for driving, beaches and mountain trips.",
     "tags": "sun, outdoor, travel, driving"},
]
```

## Step 2: Ingest the products

Store them in their own **namespace**, `products`, in the same index. Save as `ingest_products.py`:

```python
import os
from dotenv import load_dotenv
from openai import OpenAI
from pinecone import Pinecone
from products_data import PRODUCTS

load_dotenv()
client = OpenAI()
index = Pinecone(api_key=os.getenv("PINECONE_API_KEY")).Index(os.getenv("PINECONE_INDEX_NAME", "rag-main-index"))
NAMESPACE = "products"


def product_text(p: dict) -> str:
    # What we embed: everything that describes what the product is FOR
    return f"{p['name']}. {p['description']} Category: {p['category']}. Tags: {p['tags']}."


response = client.embeddings.create(model="text-embedding-3-small", input=[product_text(p) for p in PRODUCTS])

index.upsert(
    vectors=[
        {
            "id": p["sku"],
            "values": item.embedding,
            "metadata": {**p, "text": product_text(p)},   # sku, name, category, price, tags, text
        }
        for p, item in zip(PRODUCTS, response.data)
    ],
    namespace=NAMESPACE,
)
print(f"Upserted {len(PRODUCTS)} products into namespace '{NAMESPACE}'")
```

:::tip[What to embed]
Embed what describes the **purpose and character** of an item: name, description, category, tags. Do **not** embed prices, stock levels or SKUs. Those go into metadata, where you can **filter** on them exactly.
:::

## Step 3: The recommender functions

Save as `recommender.py`:

```python
import os
import numpy as np
from dotenv import load_dotenv
from openai import OpenAI
from pinecone import Pinecone

load_dotenv()
client = OpenAI()
index = Pinecone(api_key=os.getenv("PINECONE_API_KEY")).Index(os.getenv("PINECONE_INDEX_NAME", "rag-main-index"))
NAMESPACE = "products"


def _embed(text: str) -> list[float]:
    return client.embeddings.create(model="text-embedding-3-small", input=text).data[0].embedding


def _filters(category=None, max_price=None, exclude_skus=None):
    conditions = []
    if category and category != "All":
        conditions.append({"category": {"$eq": category}})
    if max_price is not None:
        conditions.append({"price": {"$lte": max_price}})
    if exclude_skus:
        conditions.append({"sku": {"$nin": list(exclude_skus)}})
    return {"$and": conditions} if conditions else None


def recommend_from_text(text, top_k=5, category=None, max_price=None):
    """'Describe what you want' recommendations."""
    res = index.query(vector=_embed(text), top_k=top_k, namespace=NAMESPACE,
                      include_metadata=True, filter=_filters(category, max_price))
    return res.matches


def similar_products(sku, top_k=4, category=None, max_price=None):
    """'More like this': query with a stored product's vector, excluding the product itself."""
    res = index.query(id=sku, top_k=top_k, namespace=NAMESPACE, include_metadata=True,
                      filter=_filters(category, max_price, exclude_skus=[sku]))
    return res.matches


def recommend_for_user(liked_skus, top_k=5, max_price=None):
    """'For you': average the vectors of liked items into a taste profile."""
    fetched = index.fetch(ids=list(liked_skus), namespace=NAMESPACE).vectors
    profile = np.mean([fetched[s].values for s in liked_skus if s in fetched], axis=0)
    profile = (profile / np.linalg.norm(profile)).tolist()
    res = index.query(vector=profile, top_k=top_k, namespace=NAMESPACE, include_metadata=True,
                      filter=_filters(max_price=max_price, exclude_skus=liked_skus))
    return res.matches


def show(title, matches):
    print(f"\n{title}")
    for m in matches:
        md = m.metadata
        print(f"  {m.score:.3f}  {md['name']:30} {md['category']:12} ${md['price']:.0f}")


if __name__ == "__main__":
    show("Text: 'gear for running in the rain'", recommend_from_text("gear for running in the rain"))
    show("Text: 'help me sleep on a long flight' under $50",
         recommend_from_text("help me sleep on a long flight", max_price=50))
    show("Similar to P004 Noise-Cancelling Headphones", similar_products("P004"))
    show("For a user who liked P001 + P003 (runner)", recommend_for_user(["P001", "P003"]))
    show("For a user who liked P014 + P015 (home office)", recommend_for_user(["P014", "P015"]))
```

```bash
python recommender.py
```

What you should see (scores are illustrative):

```text
Text: 'gear for running in the rain'
  0.6xx  Waterproof Running Jacket      Sports       $120
  0.5xx  Trail Running Shoes            Sports       $89
  0.4xx  Ultralight Hiking Backpack     Outdoor      $140
  ...

Similar to P004 Noise-Cancelling Headphones
  0.6xx  Wireless Sport Earbuds         Electronics  $79
  ...

For a user who liked P014 + P015 (home office)
  0.5xx  Leather Laptop Sleeve          Accessories  $55
  ...
```

Notes on the techniques:

- `query(id=sku)` reuses the stored vector, so there is **no embedding call** and no cost for "more like this".
- `$nin` on `sku` removes the item itself and things the user already liked. Record IDs cannot be filtered on, which is why `sku` is **also** stored in metadata.
- The **taste profile** is the normalised average of the liked vectors: a point "between" the user's interests.

## Step 4: A Streamlit app

Save as `recommend_app.py`:

```python
import streamlit as st
from products_data import PRODUCTS
from recommender import recommend_from_text, similar_products

st.set_page_config(page_title="Product Recommender", page_icon="🛍️")
st.title("🛍️ Simple Product Recommendation Engine")
st.write("Describe what you want, or pick a product to find similar ones.")

with st.sidebar:
    category = st.selectbox("Category", ["All", "Electronics", "Sports", "Accessories", "Travel", "Home", "Outdoor"])
    max_price = st.slider("Max price ($)", 10, 500, 500, step=10)
    top_k = st.slider("Number of recommendations", 1, 10, 5)


def render(matches):
    if not matches:
        st.info("No matching products found. Try a wider price range or another category.")
    for i, m in enumerate(matches, 1):
        md = m.metadata
        with st.container(border=True):
            st.markdown(f"### {i}. {md['name']}")
            st.write(md["description"])
            st.caption(f"{md['category']} · ${md['price']:.0f} · similarity {m.score:.3f} · tags: {md['tags']}")


tab_text, tab_similar = st.tabs(["Describe what you want", "More like this"])

with tab_text:
    query = st.text_input("What are you looking for?", placeholder="e.g. products for running and fitness")
    if st.button("Get recommendations", type="primary"):
        if query.strip():
            render(recommend_from_text(query, top_k, category, max_price))
        else:
            st.warning("Enter a description of your interests.")

with tab_similar:
    names = {p["name"]: p["sku"] for p in PRODUCTS}
    chosen = st.selectbox("Pick a product", list(names))
    if st.button("Find similar"):
        render(similar_products(names[chosen], top_k, category, max_price))

st.caption("Content-based recommendations: product descriptions and tags are embedded, "
           "then similarity is measured in Pinecone.")
```

```bash
streamlit run recommend_app.py
```

## Content-based vs collaborative filtering

| | Content-based (this lesson) | Collaborative filtering |
| --- | --- | --- |
| Based on | What the items **are** (text, images) | What **users did** (clicks, purchases) |
| New items | Recommended immediately (no cold start) | Need interaction data first |
| Surprise | Lower: recommends similar things | Higher: *"people like you also bought..."* |
| Needs | Good descriptions | Lots of user behaviour |

Large platforms combine both. They often embed users and items from behaviour too, and store those vectors in a vector database exactly like this.

## Exercises

**Exercise 1.** Add a **"Because you liked..."** section to the Streamlit app. Let the user multi-select liked products with `st.multiselect` and show `recommend_for_user(...)`.

<details>
<summary>Show solution</summary>

```python
from recommender import recommend_for_user

st.divider()
st.subheader("Because you liked...")
liked_names = st.multiselect("Products you liked", list(names))
if liked_names:
    render(recommend_for_user([names[n] for n in liked_names], top_k=top_k, max_price=max_price))
```

</details>

**Exercise 2.** Pure similarity often returns near-identical items. **Re-rank for diversity**: fetch `top_k * 3` candidates, then pick results greedily so that no more than 2 results share a category.

<details>
<summary>Show solution</summary>

```python
from collections import Counter
from recommender import recommend_from_text, show


def diverse(matches, top_k=5, max_per_category=2):
    picked, per_cat = [], Counter()
    for m in matches:                                   # already sorted by score
        cat = m.metadata["category"]
        if per_cat[cat] < max_per_category:
            picked.append(m)
            per_cat[cat] += 1
        if len(picked) == top_k:
            break
    return picked


candidates = recommend_from_text("fitness and outdoor activities", top_k=15)
show("Diverse", diverse(candidates, top_k=5))
```

LangChain's `max_marginal_relevance_search` is a more principled version of the same idea (MMR).

</details>

**Exercise 3.** Business rules: add a `rating` (1–5) to each product's metadata with `index.update(..., set_metadata=...)`. Then re-rank with `final = 0.8 * similarity + 0.2 * (rating / 5)`.

<details>
<summary>Show solution</summary>

```python
import random
from recommender import index, NAMESPACE, recommend_from_text, show
from products_data import PRODUCTS

random.seed(1)
for p in PRODUCTS:
    index.update(id=p["sku"], set_metadata={"rating": round(random.uniform(3.0, 5.0), 1)}, namespace=NAMESPACE)

matches = recommend_from_text("gear for running", top_k=10)
reranked = sorted(matches, key=lambda m: 0.8 * m.score + 0.2 * m.metadata.get("rating", 3) / 5, reverse=True)

for m in reranked[:5]:
    print(f"{m.score:.3f}  rating={m.metadata.get('rating')}  {m.metadata['name']}")
```

Vector similarity finds **relevant** candidates. Business signals (rating, margin, stock, freshness) decide the **final order**. This "retrieve, then re-rank" pattern appears again in the next lesson.

</details>

## Key takeaways

- Content-based recommendations = embed what items **are**, and recommend the nearest neighbours.
- Use `query(vector=...)` for text, `query(id=...)` for "more like this" (no embedding cost), and an averaged vector for user profiles.
- Keep exact attributes (price, category, SKU) in metadata and filter on them. `$nin` removes items already seen.
- Retrieve candidates by similarity, then re-rank for diversity and business rules.

**Next:** [Project: Chat with Your PDFs](../15-chat-with-your-pdfs/)

## Official documentation

- [Pinecone: semantic search and query by ID](https://docs.pinecone.io/guides/search/semantic-search)
- [Pinecone: filter by metadata](https://docs.pinecone.io/guides/search/filter-by-metadata)
- [Streamlit API reference](https://docs.streamlit.io/develop/api-reference)
