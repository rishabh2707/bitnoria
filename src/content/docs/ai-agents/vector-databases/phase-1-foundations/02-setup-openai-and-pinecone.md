---
title: "Setup: OpenAI API Key and Pinecone Index"
description: Step-by-step setup for the course - Python environment, OpenAI API key and billing, Pinecone account, API key, creating your first index from the console and from code, and a script that verifies everything works.
---

This lesson gets everything ready for the rest of the course. It takes about 20 minutes. At the end you will run a script that confirms OpenAI and Pinecone both work.

**What you need:**

- Python **3.10 or newer** (`python3 --version`)
- A code editor (VS Code, PyCharm or similar)
- A credit or debit card for OpenAI API credit. **$5 is more than enough for this whole course.** Pinecone's free Starter plan is enough too.

## Step 1: Create the project folder and virtual environment

Create one folder for all the course code:

```bash
mkdir vector-db-course
cd vector-db-course

python3 -m venv .venv

# macOS / Linux
source .venv/bin/activate

# Windows (PowerShell)
.venv\Scripts\Activate.ps1
```

Your prompt now starts with `(.venv)`. Activate it again in every new terminal.

Create `requirements.txt`:

```text
openai
langchain
langchain-openai
langchain-pinecone
langchain-classic
langchain-community
langchain-text-splitters
numpy
scikit-learn
faiss-cpu
pypdf
python-dotenv
flask
streamlit
```

Install everything:

```bash
pip install -r requirements.txt
```

The `pinecone` SDK is installed automatically as a dependency of `langchain-pinecone`.

:::note
`langchain-pinecone` currently requires a `pinecone` SDK version below 9. Everything in lessons 1–15 works with it. Lesson 16 uses Pinecone's newer full-text search API, which needs `pinecone>=11`. That lesson shows how to install it in a separate environment.
:::

## Step 2: Get an OpenAI API key

The OpenAI **API** platform is separate from ChatGPT. A ChatGPT Plus subscription does **not** include API credit.

1. Go to [platform.openai.com](https://platform.openai.com/) and sign up or log in.
2. **Add credit.** Open **Settings → Billing**, add a payment method and buy credit. The minimum ($5) is plenty for this course.
3. **Set a budget (recommended).** In **Settings → Limits**, set a monthly budget and an email alert, for example $10, so a bug in a loop cannot surprise you.
4. **Create the key.** Open **API keys** (in the dashboard or under **Settings → API keys**), click **Create new secret key**, give it a name such as `vector-db-course` and choose the default project.
5. **Copy the key now.** It starts with `sk-` and is shown **only once**. If you lose it, delete it and create a new one.

The OpenAI models used in this course:

| Model | Type | Output | Used for |
| --- | --- | --- | --- |
| `text-embedding-3-small` | Embedding | 1536 numbers | Default for every lesson |
| `text-embedding-3-large` | Embedding | 3072 numbers | Comparison in lesson 4 |
| `gpt-4o-mini` | Chat | Text | Writing answers in RAG, agents |

You can switch the chat model to a newer one (for example `gpt-5.1`) by changing `MODEL_NAME` in `.env`. The embedding model must stay the same once you have stored vectors (lesson 4 explains why).

:::tip[What does it cost?]
At the time of writing, `text-embedding-3-small` costs about **$0.02 per 1 million tokens**. One million tokens is roughly 750,000 words, or a few thousand pages. Embedding everything in this course costs a fraction of a cent. Chat models cost more, but small models such as `gpt-4o-mini` are still very cheap. Check the [OpenAI pricing page](https://openai.com/api/pricing/) for current prices.
:::

## Step 3: Create a Pinecone account and API key

1. Go to [app.pinecone.io](https://app.pinecone.io/) and sign up (Google, GitHub or email).
2. Choose the free **Starter** plan. Pinecone creates a default **organization** and **project** for you.
3. In the left menu, open **API Keys**.
4. Click **Create API key**, name it `vector-db-course` and keep the default permissions (**All**).
5. Copy the key and store it safely. Like OpenAI, it may be shown only once.

## Step 4: Create your first index in the Pinecone console

An **index** is where Pinecone stores your vectors. Two settings are fixed when you create it and can never be changed: the **dimension** and the **metric**.

1. In the left menu open **Database → Indexes** and click **Create index**.
2. **Name:** `rag-main-index`. Use lowercase letters, numbers and hyphens.
3. **Configuration / embedding model:** pick **`text-embedding-3-small`** from the list of OpenAI models if it is offered. That fills in the next two fields for you. Otherwise choose manual or custom settings:
   - **Vector type:** `Dense`
   - **Dimension:** `1536` (the output size of `text-embedding-3-small`)
   - **Metric:** `cosine`
4. **Capacity mode:** `Serverless`.
5. **Cloud and region:** `AWS` and `us-east-1`. The free plan supports this region.
6. Click **Create index**. After a few seconds the status turns **Ready**.

![Pinecone structure: a project holds indexes; an index has a fixed dimension and metric and is split into namespaces; each namespace holds records made of an ID, vector values and metadata](../images/vdb-pinecone-structure.svg)

:::caution
**The index dimension must equal the embedding model's output size.** A 1536-dimension index rejects 3072-dimension vectors with an error like `Vector dimension 3072 does not match the dimension of the index 1536`. If you change embedding models, create a new index.
:::

:::note[Pinecone-hosted embedding models]
The console also offers models that Pinecone hosts itself (for example `llama-text-embed-v2`). With those, Pinecone creates the vectors for you. This course uses **OpenAI** embeddings and sends ready-made vectors to Pinecone ("bring your own vectors"). That works with any embedding provider and shows you every step.
:::

## Step 5: Store your keys in a `.env` file

Never put API keys in your code. Create a file called `.env` in `vector-db-course/`:

```bash
# .env  (never commit this file)
OPENAI_API_KEY=sk-...your-openai-key...
PINECONE_API_KEY=pcsk_...your-pinecone-key...
PINECONE_INDEX_NAME=rag-main-index
EMBEDDING_MODEL_NAME=text-embedding-3-small
MODEL_NAME=gpt-4o-mini
```

Create `.gitignore` so the keys can never reach Git:

```text
.env
.venv/
__pycache__/
```

Every script in the course starts with `load_dotenv()`, which reads `.env` from the current folder and puts the values into environment variables. The OpenAI and LangChain clients pick up `OPENAI_API_KEY` from the environment automatically.

:::tip
If you keep one `.env` file for all your projects (for example `~/.env`), pass its path: `load_dotenv("/Users/you/.env")`. On Windows use a path such as `load_dotenv("C:/myenv/.env")`.
:::

## Step 6: Create the index from code (optional, but good to know)

The console is fine for one index. In real projects you create indexes from code, so that every environment (dev, test, prod) is set up the same way. Save as `create_index.py`:

```python
import os
import time
from dotenv import load_dotenv
from pinecone import Pinecone, ServerlessSpec

load_dotenv()

pc = Pinecone(api_key=os.getenv("PINECONE_API_KEY"))
index_name = os.getenv("PINECONE_INDEX_NAME", "rag-main-index")

if not pc.has_index(index_name):
    pc.create_index(
        name=index_name,
        dimension=1536,            # = text-embedding-3-small output size
        metric="cosine",           # how similarity is measured
        spec=ServerlessSpec(cloud="aws", region="us-east-1"),
    )
    # Wait until the index is ready to accept data
    while not pc.describe_index(index_name).status["ready"]:
        time.sleep(1)
    print(f"Created index '{index_name}'")
else:
    print(f"Index '{index_name}' already exists")

print(pc.describe_index(index_name))
```

Run it:

```bash
python create_index.py
```

The `has_index` check makes the script **idempotent**: you can run it again safely, and it will not try to create the index twice.

## Step 7: Verify the setup

Save as `check_setup.py`:

```python
import os
from dotenv import load_dotenv
from openai import OpenAI
from pinecone import Pinecone

load_dotenv()

# 1. Are the keys loaded?
for key in ["OPENAI_API_KEY", "PINECONE_API_KEY", "PINECONE_INDEX_NAME"]:
    print(f"{key:22} {'OK' if os.getenv(key) else 'MISSING'}")

# 2. Can we create an embedding?
client = OpenAI()  # reads OPENAI_API_KEY from the environment
vector = client.embeddings.create(
    model=os.getenv("EMBEDDING_MODEL_NAME", "text-embedding-3-small"),
    input="Hello, vector databases!",
).data[0].embedding
print("Embedding length:", len(vector))  # 1536

# 3. Can we talk to Pinecone?
pc = Pinecone(api_key=os.getenv("PINECONE_API_KEY"))
print("Indexes:", pc.list_indexes().names())

index = pc.Index(os.getenv("PINECONE_INDEX_NAME"))
stats = index.describe_index_stats()
print("Index dimension:", stats.dimension)
print("Total vectors:", stats.total_vector_count)

assert stats.dimension == len(vector), "Index dimension does not match the embedding model!"
print("\nSetup complete. You are ready for the course.")
```

Expected output:

```text
OPENAI_API_KEY         OK
PINECONE_API_KEY       OK
PINECONE_INDEX_NAME    OK
Embedding length: 1536
Indexes: ['rag-main-index']
Index dimension: 1536
Total vectors: 0

Setup complete. You are ready for the course.
```

## Troubleshooting

| Error | Cause | Fix |
| --- | --- | --- |
| `openai.AuthenticationError: 401 ... Incorrect API key` | Key missing, mistyped or deleted | Check `.env`, make sure there are no quotes or spaces, run from the folder that contains `.env` |
| `openai.RateLimitError: 429 ... insufficient_quota` | No credit on the API account | Add credit under **Settings → Billing**. ChatGPT Plus does not count |
| `PineconeApiException: 401 Unauthorized` | Wrong Pinecone key | Create a new key in the console |
| `NotFoundException: 404 ... index not found` | Name mismatch | `PINECONE_INDEX_NAME` must exactly match the console name |
| `Vector dimension X does not match the dimension of the index Y` | Model and index do not match | Use a 1536 index with `text-embedding-3-small`, or create a new index |
| `ModuleNotFoundError: No module named 'pinecone'` | Virtual environment not active | Run `source .venv/bin/activate`, then `pip install -r requirements.txt` |
| `ImportError` mentioning `pinecone-client` | The old, deprecated package is installed | `pip uninstall pinecone-client`, then `pip install pinecone` |

## Final project layout

```text
vector-db-course/
├── .env                # your keys (never commit)
├── .gitignore
├── requirements.txt
├── create_index.py
└── check_setup.py
```

## Exercises

**Exercise 1.** Change `check_setup.py` so it also lists every index with its dimension and metric.

<details>
<summary>Show solution</summary>

```python
for idx in pc.list_indexes():
    print(f"{idx.name:25} dim={idx.dimension:<5} metric={idx.metric}  host={idx.host}")
```

</details>

**Exercise 2.** Write `create_index_large.py` that creates a second index, `rag-large-index`, for `text-embedding-3-large`. What dimension do you need?

<details>
<summary>Show solution</summary>

`text-embedding-3-large` returns **3072** numbers, so the index dimension must be 3072.

```python
import os
from dotenv import load_dotenv
from pinecone import Pinecone, ServerlessSpec

load_dotenv()
pc = Pinecone(api_key=os.getenv("PINECONE_API_KEY"))

if not pc.has_index("rag-large-index"):
    pc.create_index(
        name="rag-large-index",
        dimension=3072,
        metric="cosine",
        spec=ServerlessSpec(cloud="aws", region="us-east-1"),
    )
print(pc.describe_index("rag-large-index").dimension)  # 3072
```

You will use this index in lesson 4. Delete it afterwards with `pc.delete_index("rag-large-index")` to stay within free-plan limits.

</details>

**Exercise 3.** What happens if you run `check_setup.py` from a different folder? Why? How can you make it work from anywhere?

<details>
<summary>Show solution</summary>

`load_dotenv()` looks for `.env` starting from the current working directory, so from another folder it finds no keys and prints `MISSING`. Load the file relative to the script instead:

```python
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path(__file__).parent / ".env")
```

</details>

## Key takeaways

- The OpenAI API needs its own credit. Set a budget limit.
- A Pinecone index has a fixed **dimension** (1536 for `text-embedding-3-small`) and **metric** (`cosine`).
- Keep keys in `.env`, add it to `.gitignore`, and load it with `python-dotenv`.
- Create indexes from code with an existence check, so scripts are safe to re-run.

**Next:** [What Are Embeddings?](../../phase-2-embeddings/03-what-are-embeddings/)

## Official documentation

- [OpenAI API quickstart](https://platform.openai.com/docs/quickstart)
- [OpenAI production best practices: API key safety](https://platform.openai.com/docs/guides/production-best-practices)
- [Pinecone quickstart](https://docs.pinecone.io/guides/get-started/quickstart)
- [Pinecone: create a serverless index](https://docs.pinecone.io/guides/index-data/create-an-index)
