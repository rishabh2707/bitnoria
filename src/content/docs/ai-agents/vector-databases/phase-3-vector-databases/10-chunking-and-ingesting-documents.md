---
title: Chunking and Ingesting Documents
description: Why long documents must be chunked, how chunk size and overlap affect retrieval, RecursiveCharacterTextSplitter and Markdown-aware splitting, and a re-runnable ingestion pipeline that loads PDFs and Markdown into Pinecone with stable IDs and metadata.
---

Real knowledge bases are not neat one-line policies. They are PDFs, manuals, wikis and handbooks that run to dozens of pages. This lesson turns them into searchable chunks in Pinecone, with a pipeline you can re-run safely whenever the documents change.

## Why chunk at all?

Embedding a 40-page leave policy as **one** vector squeezes 40 topics into one average. A question about *maternity leave* then matches the whole document weakly, instead of matching the maternity section strongly. Very long inputs also exceed the embedding model's 8,192-token limit.

**Chunking** splits each document into small, focused pieces. Each chunk is embedded and stored as its own record.

![Chunking: a long document is split into overlapping chunks of about 500 characters; each chunk becomes one record with an ID such as handbook.md#3, its vector and metadata including source, page and text](../images/vdb-chunking.svg)

## Choosing chunk size and overlap

| Chunk size | Effect |
| --- | --- |
| **Too small** (under about 100 characters) | Precise, but loses context. *"It is 26 weeks."* What is? |
| **About 300–1,000 characters** | **The sweet spot for most text.** Roughly one paragraph or one topic |
| **Too large** (several thousand characters) | Vague vectors, and more irrelevant text sent to the LLM |

**Overlap** (usually 10–20% of the chunk size) repeats the end of one chunk at the start of the next, so a sentence that falls on a boundary is not lost.

Good starting points:

- FAQs and policies: `chunk_size=500, chunk_overlap=60`
- Manuals and long-form docs: `chunk_size=1000, chunk_overlap=200`
- Then **measure** with a test set (lesson 9, exercise 3) and adjust.

## Step 1: Create sample documents

Create a `data/` folder and save this as `data/employee_handbook.md`:

```markdown
# NovaTech Employee Handbook

## 1. Annual Leave
Full-time staff are entitled to 18 days of paid annual vacation per calendar year. Leave accrues monthly at 1.5 days per month. Up to 5 unused days can be carried over to the next year; any further unused days expire on 31 March. Leave requests must be submitted in the HR portal at least two weeks in advance for absences longer than three days.

## 2. Sick Leave
Employees may take up to 8 days of paid sick leave per year. For absences longer than two consecutive days, a medical certificate is required. Sick leave does not carry over to the next year.

## 3. Parental Leave
Birth mothers receive 26 weeks of fully paid maternity leave. Partners receive 4 weeks of fully paid paternity leave, which can be taken within six months of the birth. Adoptive parents receive the same benefits.

## 4. Remote Work
Employees can work from home up to 2 days per week after completing their probation period. Core collaboration hours are 11:00 to 16:00 local time, when everyone should be reachable. Working from another country requires written approval from HR because of tax and legal rules.

## 5. Expenses and Travel
Business travel must be booked through the company travel portal. Economy class is standard for flights under 6 hours; premium economy is allowed for longer flights. The daily meal allowance is 50 USD. Expense claims must be submitted with receipts within 30 days of the expense, and are reimbursed with the next monthly salary.

## 6. IT Equipment
Every employee receives a laptop on their first day. Laptops are replaced every three years, or earlier if they fail. Lost or stolen devices must be reported to the IT helpdesk within 24 hours so they can be remotely locked. Personal software may not be installed without IT approval.

## 7. Information Security
Passwords must be at least 14 characters long and changed only if a compromise is suspected. Multi-factor authentication is mandatory for email, the VPN and all internal tools. Never share customer data through personal email or messaging apps. Report phishing emails using the "Report phishing" button in your mail client.

## 8. Onboarding
New joiners complete a two-week onboarding programme. In the first week they set up their accounts, meet their buddy, and finish the mandatory security and compliance training. In the second week they shadow their team and agree on 30-60-90 day goals with their manager.
```

Also copy **any PDF** into `data/`: a product manual, a policy document or a report. The pipeline handles both formats.

:::tip[Working mainly with PDFs?]
Lesson 15, [Project: Chat with Your PDFs](../../phase-4-building-applications/15-chat-with-your-pdfs/), is a complete PDF-only walkthrough. It covers text extraction and cleanup, a reusable ingestion module, page-level citations, an upload-and-chat app, and OCR for scanned PDFs.
:::

## Step 2: Load documents

LangChain represents content as `Document` objects: `page_content` (the text) plus a `metadata` dict. This loader uses `pypdf` for PDFs, with one `Document` per page so the page number is kept. Save it as `loaders.py`:

```python
from pathlib import Path
from langchain_core.documents import Document
from pypdf import PdfReader


def load_documents(folder: str = "data") -> list[Document]:
    docs = []
    for path in sorted(Path(folder).rglob("*")):
        if path.suffix.lower() == ".pdf":
            for page_number, page in enumerate(PdfReader(path).pages, start=1):
                text = (page.extract_text() or "").strip()
                if text:
                    docs.append(Document(page_content=text,
                                         metadata={"source": path.name, "page": page_number}))
        elif path.suffix.lower() in {".md", ".txt"}:
            docs.append(Document(page_content=path.read_text(encoding="utf-8"),
                                 metadata={"source": path.name}))
    return docs
```

:::note[Using LangChain's loaders instead]
You can also use the community loaders:

```python
from langchain_community.document_loaders import DirectoryLoader, PyPDFLoader

loader = DirectoryLoader("data", glob="**/*.pdf", loader_cls=PyPDFLoader)
documents = loader.load()
```

They work, but `langchain-community` now prints a deprecation warning, because LangChain is moving integrations into separate packages. The small `pypdf` loader above avoids that dependency. Scanned PDFs (images of text) have no extractable text and need OCR first.
:::

## Step 3: Split into chunks

`RecursiveCharacterTextSplitter` tries to split on paragraph breaks first, then on lines, then on spaces, so chunks end at natural boundaries:

```python
from langchain_text_splitters import RecursiveCharacterTextSplitter

splitter = RecursiveCharacterTextSplitter(chunk_size=500, chunk_overlap=60)
chunks = splitter.split_documents(load_documents("data"))

print(len(chunks), "chunks")
print(chunks[1].page_content[:120])
print(chunks[1].metadata)
```

For the handbook alone:

```text
7 chunks
## 2. Sick Leave
Employees may take up to 8 days of paid sick leave per year. For absences longer than two conse
{'source': 'employee_handbook.md'}
```

Metadata from the original document (`source`, `page`) is **copied into every chunk** automatically.

How the settings change the result for the same handbook (about 2,400 characters):

| `chunk_size` / `chunk_overlap` | Chunks |
| --- | --- |
| 1000 / 200 | 3 |
| 500 / 60 | 7 |
| 200 / 20 | 24 (many are just headings, which is too small) |

### Markdown-aware splitting

For Markdown, split on **headings** to get one chunk per section, and keep the heading as metadata:

```python
from langchain_text_splitters import MarkdownHeaderTextSplitter

md_splitter = MarkdownHeaderTextSplitter(
    headers_to_split_on=[("#", "title"), ("##", "section")]
)
sections = md_splitter.split_text(open("data/employee_handbook.md", encoding="utf-8").read())

print(len(sections))            # 8
print(sections[1].metadata)     # {'title': 'NovaTech Employee Handbook', 'section': '2. Sick Leave'}
```

A `section` field is useful both for filtering and for showing citations such as *"Source: Employee Handbook, 2. Sick Leave"*.

## Step 4: The full ingestion pipeline

Save as `ingest_documents.py`. It loads, splits, adds metadata, creates **stable IDs** (`source#chunk`) and upserts in batches through LangChain:

```python
import os
from dotenv import load_dotenv
from langchain_openai import OpenAIEmbeddings
from langchain_pinecone import PineconeVectorStore
from langchain_text_splitters import RecursiveCharacterTextSplitter
from pinecone import Pinecone

from loaders import load_documents   # the load_documents() function from step 2, saved as loaders.py

load_dotenv()

DATA_DIR = os.getenv("DATA_STORE", "data")
INDEX_NAME = os.getenv("PINECONE_INDEX_NAME", "rag-main-index")

pc = Pinecone(api_key=os.getenv("PINECONE_API_KEY"))
index = pc.Index(INDEX_NAME)
vector_store = PineconeVectorStore(
    index=index,
    embedding=OpenAIEmbeddings(model=os.getenv("EMBEDDING_MODEL_NAME", "text-embedding-3-small")),
)

# 1. Load
documents = load_documents(DATA_DIR)
print(f"Loaded {len(documents)} documents/pages")

# 2. Split
splitter = RecursiveCharacterTextSplitter(chunk_size=1000, chunk_overlap=200)
chunks = splitter.split_documents(documents)
print(f"Created {len(chunks)} chunks")

# 3. Enrich metadata and build stable IDs
ids, counters = [], {}
for chunk in chunks:
    source = chunk.metadata["source"]
    n = counters.get(source, 0)
    counters[source] = n + 1
    chunk.metadata["chunk"] = n
    chunk.metadata["doc_type"] = "pdf" if source.lower().endswith(".pdf") else "text"
    ids.append(f"{source}#{n}")

# 4. Remove old chunks of these sources (handles documents that got shorter)
for source in counters:
    for id_batch in index.list(prefix=f"{source}#"):
        index.delete(ids=id_batch)

# 5. Embed + upsert (LangChain batches the calls)
vector_store.add_documents(chunks, ids=ids, batch_size=100)
print(f"Upserted {len(chunks)} chunks into '{INDEX_NAME}'")
```

```bash
python ingest_documents.py
```

```text
Loaded 1 documents/pages
Created 3 chunks
Upserted 3 chunks into 'rag-main-index'
```

(Your numbers are higher if you added a PDF.)

`add_documents` embeds `page_content` and stores it in metadata under `text`, together with the chunk metadata. The records look exactly like the ones you wrote by hand in lesson 8.

## Step 5: Test retrieval

```python
results = vector_store.similarity_search_with_score("How long is paternity leave?", k=3)
for doc, score in results:
    print(f"{score:.3f}  {doc.metadata['source']}#{doc.metadata['chunk']}  {doc.page_content[:80]!r}")

# Only search the handbook
vector_store.similarity_search("laptop replacement", k=2,
                               filter={"source": "employee_handbook.md"})
```

## Ingestion checklist for real projects

| Step | Why |
| --- | --- |
| **Clean the text**: remove repeated headers, footers, page numbers, cookie banners | Noise in chunks becomes noise in the vectors |
| **Keep useful metadata**: source, page, section, URL, date, department, language, access groups | Filtering, citations, access control |
| **Stable IDs** (`source#chunk`) | Safe re-runs with no duplicates |
| **Delete before re-insert** per document | No orphaned chunks when a document shrinks |
| **Track content hashes** | Skip documents that have not changed (saves money) |
| **Batch** embeddings and upserts | Fewer API calls, fewer rate-limit errors |
| **Log counts** (documents, chunks, upserts) | Silent failures become visible |

## Exercises

**Exercise 1.** Split the handbook with `chunk_size` values of 200, 500 and 1000 (overlap about 12%). For each, print the number of chunks and the **average** chunk length.

<details>
<summary>Show solution</summary>

```python
from langchain_text_splitters import RecursiveCharacterTextSplitter
from loaders import load_documents

docs = load_documents("data")
for size in (200, 500, 1000):
    chunks = RecursiveCharacterTextSplitter(chunk_size=size, chunk_overlap=int(size * 0.12)).split_documents(docs)
    avg = sum(len(c.page_content) for c in chunks) / len(chunks)
    print(f"size={size:5}  chunks={len(chunks):3}  avg_len={avg:.0f}")
```

</details>

**Exercise 2.** Change the pipeline to use `MarkdownHeaderTextSplitter` for `.md` files (one chunk per section, with `section` metadata) and `RecursiveCharacterTextSplitter` for PDFs.

<details>
<summary>Show solution</summary>

```python
from langchain_core.documents import Document
from langchain_text_splitters import MarkdownHeaderTextSplitter, RecursiveCharacterTextSplitter

md_splitter = MarkdownHeaderTextSplitter(headers_to_split_on=[("#", "title"), ("##", "section")])
text_splitter = RecursiveCharacterTextSplitter(chunk_size=1000, chunk_overlap=200)

chunks = []
for doc in load_documents("data"):
    if doc.metadata["source"].endswith(".md"):
        for section in md_splitter.split_text(doc.page_content):
            section.metadata = {**doc.metadata, **section.metadata}
            # Very long sections can still be split further
            chunks.extend(text_splitter.split_documents([section]))
    else:
        chunks.extend(text_splitter.split_documents([doc]))

print(len(chunks), chunks[0].metadata)
```

</details>

**Exercise 3.** Make the pipeline **skip unchanged files**. Store a SHA-256 hash of each file's content in a local `ingest_state.json`, and only re-ingest files whose hash has changed.

<details>
<summary>Show solution</summary>

```python
import hashlib
import json
from pathlib import Path

STATE_FILE = Path("ingest_state.json")
state = json.loads(STATE_FILE.read_text()) if STATE_FILE.exists() else {}

changed = []
for path in Path("data").rglob("*"):
    if path.suffix.lower() in {".pdf", ".md", ".txt"}:
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        if state.get(path.name) != digest:
            changed.append(path.name)
            state[path.name] = digest

print("Changed files:", changed or "none")

# Only keep documents from changed files, then run steps 2-5 as before
documents = [d for d in load_documents("data") if d.metadata["source"] in changed]
# ... split, build IDs, delete old chunks, add_documents ...

STATE_FILE.write_text(json.dumps(state, indent=2))
```

In production this state usually lives in a database table instead of a JSON file.

</details>

**Exercise 4.** Ask *"How many days can I carry over?"* with chunk sizes of 200 and 1000 (ingest each into a separate namespace with `PineconeVectorStore(..., namespace="size-200")`). Compare the top result. Which one gives the LLM enough context to answer?

<details>
<summary>Show solution</summary>

```python
for size in (200, 1000):
    ns = f"size-{size}"
    store = PineconeVectorStore(index=index, embedding=OpenAIEmbeddings(model="text-embedding-3-small"), namespace=ns)
    chunks = RecursiveCharacterTextSplitter(chunk_size=size, chunk_overlap=size // 8).split_documents(load_documents("data"))
    store.add_documents(chunks, ids=[f"handbook#{i}" for i in range(len(chunks))])

import time; time.sleep(5)

for size in (200, 1000):
    store = PineconeVectorStore(index=index, embedding=OpenAIEmbeddings(model="text-embedding-3-small"), namespace=f"size-{size}")
    doc, score = store.similarity_search_with_score("How many days can I carry over?", k=1)[0]
    print(f"\nsize={size} score={score:.3f}\n{doc.page_content}")

# Clean up the experiment
for size in (200, 1000):
    index.delete(delete_all=True, namespace=f"size-{size}")
```

The 200-character chunk usually scores **higher** (it is very focused) but may lack the surrounding rule ("further unused days expire on 31 March"). The 1000-character chunk scores a bit lower but contains the whole leave section. Higher similarity does not always mean a better answer, which is why you evaluate end-to-end.

</details>

## Key takeaways

- Chunk long documents so each vector represents one focused topic. 300–1,000 characters with 10–20% overlap is a good start.
- `RecursiveCharacterTextSplitter` splits at natural boundaries. `MarkdownHeaderTextSplitter` splits on headings and keeps them as metadata.
- Every chunk carries metadata (source, page, section) for filtering and citations.
- A production pipeline is **re-runnable**: stable IDs, delete-before-insert per document, change detection and batching.

**Next:** [RAG with OpenAI and Pinecone](../../phase-4-building-applications/11-rag-with-openai-and-pinecone/)

## Official documentation

- [LangChain text splitters](https://docs.langchain.com/oss/python/integrations/splitters)
- [LangChain document loaders](https://docs.langchain.com/oss/python/integrations/document_loaders)
- [Pinecone: chunking strategies](https://www.pinecone.io/learn/chunking-strategies/)
- [pypdf documentation](https://pypdf.readthedocs.io/)
