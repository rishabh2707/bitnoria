---
title: Conversational RAG Chatbot
description: Build a chat UI over your documents with Streamlit - why follow-up questions break naive RAG, history-aware retrievers that rewrite questions, chat memory in session state, showing sources, and limiting history.
---

The RAG API from lesson 11 answers **one** question at a time. Real users have **conversations**:

> **User:** What is the return window for electronics?
> **Bot:** 14 days from delivery, if damaged or defective.
> **User:** And for clothes?

If you embed *"And for clothes?"* on its own, the vector has almost no meaning. Retrieval returns random chunks and the answer falls apart. In this lesson you will build a chatbot that understands follow-up questions.

## The fix: rewrite the question using the history

A **history-aware retriever** asks the LLM to rewrite the latest message into a **standalone question** before searching:

```text
History:  "What is the return window for electronics?" / "14 days ..."
Latest:   "And for clothes?"
Rewritten → "What is the return window for clothing?"   ← this is what gets embedded
```

Then the normal RAG flow continues: embed the rewritten question, retrieve, answer. The chat history is also passed to the answering prompt, so the model can reply naturally.

```text
history + latest ──► LLM rewrites ──► standalone question ──► retriever ──► docs
                                                                         │
history + latest + docs ──────────────────────────► LLM answers ◄──────┘
```

## Build the chatbot

Save as `chatbot.py`:

```python
import os
from dotenv import load_dotenv
import streamlit as st
from langchain_classic.chains import create_history_aware_retriever, create_retrieval_chain
from langchain_classic.chains.combine_documents import create_stuff_documents_chain
from langchain_core.messages import AIMessage, HumanMessage
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
from langchain_openai import ChatOpenAI, OpenAIEmbeddings
from langchain_pinecone import PineconeVectorStore
from pinecone import Pinecone

load_dotenv()


@st.cache_resource            # build the chain once, not on every Streamlit rerun
def build_chain():
    pc = Pinecone(api_key=os.getenv("PINECONE_API_KEY"))
    index = pc.Index(os.getenv("PINECONE_INDEX_NAME", "rag-main-index"))
    vector_store = PineconeVectorStore(
        index=index,
        embedding=OpenAIEmbeddings(model=os.getenv("EMBEDDING_MODEL_NAME", "text-embedding-3-small")),
    )
    retriever = vector_store.as_retriever(search_kwargs={"k": 4})
    llm = ChatOpenAI(model=os.getenv("MODEL_NAME", "gpt-4o-mini"), temperature=0)

    # 1. Rewrite follow-up questions into standalone questions
    contextualize_prompt = ChatPromptTemplate.from_messages([
        ("system",
         "Given the chat history and the latest user question, rewrite the question so it can be "
         "understood without the history. Do NOT answer it. Return it unchanged if it is already standalone."),
        MessagesPlaceholder("chat_history"),
        ("human", "{input}"),
    ])
    history_retriever = create_history_aware_retriever(llm, retriever, contextualize_prompt)

    # 2. Answer from the retrieved context
    qa_prompt = ChatPromptTemplate.from_messages([
        ("system",
         "You are a helpful assistant. Answer the question only from the retrieved context. "
         "If the answer isn't in the context, say: 'I don't know based on the provided documents.'\n\n"
         "Context:\n{context}"),
        MessagesPlaceholder("chat_history"),
        ("human", "{input}"),
    ])
    qa_chain = create_stuff_documents_chain(llm, qa_prompt)

    return create_retrieval_chain(history_retriever, qa_chain)


rag_chain = build_chain()

# ---------------- UI ----------------
st.set_page_config(page_title="RAG Chatbot", page_icon="💬")
st.title("💬 Company Knowledge Chatbot")

if "history" not in st.session_state:
    st.session_state.history = []      # list of HumanMessage / AIMessage

# Streamlit re-runs the whole script on every interaction, so redraw past messages
for msg in st.session_state.history:
    st.chat_message("user" if isinstance(msg, HumanMessage) else "assistant").write(msg.content)

question = st.chat_input("Ask about policies, leave, refunds...")

if question:
    st.chat_message("user").write(question)

    with st.spinner("Searching documents..."):
        response = rag_chain.invoke({"input": question, "chat_history": st.session_state.history})

    with st.chat_message("assistant"):
        st.write(response["answer"])
        with st.expander("Sources"):
            for doc in response["context"]:
                label = doc.metadata.get("title") or doc.metadata.get("source", "document")
                st.markdown(f"**{label}**: {doc.page_content[:200]}...")

    st.session_state.history.extend([
        HumanMessage(content=question),
        AIMessage(content=response["answer"]),
    ])
```

Run it:

```bash
streamlit run chatbot.py
```

Your browser opens at `http://localhost:8501`. Try this conversation:

1. *What is the return window for electronics?*
2. *And for clothes?*
3. *Can I exchange them for a bigger size?*
4. *How many sick days do I have?*
5. *Do I need a doctor's note?*

Questions 2, 3 and 5 only work because of the history-aware retriever.

### Key Streamlit concepts

| Concept | Why it matters here |
| --- | --- |
| The **script re-runs top to bottom** on every interaction | Past messages must be redrawn from `st.session_state` |
| `st.session_state` | Keeps the chat history between reruns, separately for each browser session |
| `@st.cache_resource` | Creates the Pinecone client and the chain once, instead of on every message |
| `st.chat_input` / `st.chat_message` | Ready-made chat UI components |

## See the rewritten question

To check what the retriever actually searched for, call the rewrite step on its own:

```python
from langchain_core.messages import AIMessage, HumanMessage

history = [
    HumanMessage(content="What is the return window for electronics?"),
    AIMessage(content="Electronics can be returned within 14 days if damaged or defective."),
]

llm = ChatOpenAI(model="gpt-4o-mini", temperature=0)
rewritten = (contextualize_prompt | llm).invoke({"input": "And for clothes?", "chat_history": history})
print(rewritten.content)   # "What is the return window for clothing?"
```

(Define `contextualize_prompt` as in `build_chain()`.) Printing the rewritten question is the fastest way to debug a chatbot that "forgets" the context.

## Production notes

- **Limit the history.** Each turn adds tokens and cost. Keep the last 6–10 messages, or summarise older ones.
- **Memory is per browser session.** Refreshing the page clears it. To remember users across sessions, store the history in a database keyed by user ID.
- **The rewrite costs one extra LLM call per message.** That is usually worth it. For single-question apps, skip it.
- **Never put secrets in the UI.** Keys stay in `.env` on the server.

## Exercises

**Exercise 1.** Keep only the **last 6 messages** (3 turns) when calling the chain.

<details>
<summary>Show solution</summary>

```python
MAX_HISTORY = 6

response = rag_chain.invoke({
    "input": question,
    "chat_history": st.session_state.history[-MAX_HISTORY:],
})
```

The full history is still displayed. Only the last 6 messages are sent to the model.

</details>

**Exercise 2.** Add a sidebar with a **"Clear chat"** button and a **category** select box (`All`, `electronics`, `clothing`, `furniture`, `general`) that filters retrieval.

<details>
<summary>Show solution</summary>

Make `build_chain` take the category, so each category gets its own cached chain:

```python
@st.cache_resource
def build_chain(category: str = "All"):
    ...
    search_kwargs = {"k": 4}
    if category != "All":
        search_kwargs["filter"] = {"category": {"$eq": category}}
    retriever = vector_store.as_retriever(search_kwargs=search_kwargs)
    ...


with st.sidebar:
    category = st.selectbox("Category", ["All", "electronics", "clothing", "furniture", "general"])
    if st.button("Clear chat"):
        st.session_state.history = []
        st.rerun()

rag_chain = build_chain(category)
```

Handbook chunks have no `category` field, so choose `All` for HR questions.

</details>

**Exercise 3.** Show the **similarity score** next to each source. A retriever does not return scores, so call `vector_store.similarity_search_with_score` with the same question.

<details>
<summary>Show solution</summary>

`build_chain` creates `vector_store` internally, so return it as well:

```python
@st.cache_resource
def build_chain():
    ...
    return create_retrieval_chain(history_retriever, qa_chain), vector_store


rag_chain, vector_store = build_chain()

# inside the assistant message, after writing the answer:
with st.expander("Sources with scores"):
    for doc, score in vector_store.similarity_search_with_score(question, k=4):
        st.markdown(f"`{score:.3f}` **{doc.metadata.get('title') or doc.metadata.get('source')}**")
```

For a follow-up question, this search uses the **raw** question, not the rewritten one, so the scores can differ from what the chain used. It is fine for a debugging view.

</details>

**Exercise 4.** Without LangChain: write `rewrite_question(history, question)` with the OpenAI SDK, and use it in front of `answer()` from lesson 11.

<details>
<summary>Show solution</summary>

```python
from rag_basic import client, CHAT_MODEL, answer


def rewrite_question(history: list[dict], question: str) -> str:
    if not history:
        return question
    transcript = "\n".join(f"{m['role']}: {m['content']}" for m in history[-6:])
    response = client.chat.completions.create(
        model=CHAT_MODEL,
        temperature=0,
        messages=[
            {"role": "system", "content": "Rewrite the user's latest question as a standalone question "
                                          "using the conversation. Return only the question."},
            {"role": "user", "content": f"Conversation:\n{transcript}\n\nLatest question: {question}"},
        ],
    )
    return response.choices[0].message.content.strip()


history = []
for q in ["What is the return window for electronics?", "And for clothes?"]:
    standalone = rewrite_question(history, q)
    result = answer(standalone)
    print(f"{q}  ->  {standalone}\n{result['answer']}\n")
    history += [{"role": "user", "content": q}, {"role": "assistant", "content": result["answer"]}]
```

</details>

## Key takeaways

- Follow-up questions like *"And for clothes?"* break naive RAG, because the embedded text has no context.
- A **history-aware retriever** rewrites the question into a standalone one before retrieval.
- In Streamlit, store the history in `st.session_state`, redraw it on every rerun, and cache clients with `@st.cache_resource`.
- Limit the history you send, show sources, and debug by printing the rewritten question.

**Next:** [AI Agent with Vector Search](../13-ai-agent-with-vector-search/).

## Official documentation

- [LangChain: create_history_aware_retriever (classic chains)](https://python.langchain.com/api_reference/langchain/chains/langchain.chains.history_aware_retriever.create_history_aware_retriever.html)
- [Streamlit: build a basic LLM chat app](https://docs.streamlit.io/develop/tutorials/chat-and-llm-apps/build-conversational-apps)
- [Streamlit: session state](https://docs.streamlit.io/develop/api-reference/caching-and-state/st.session_state)
