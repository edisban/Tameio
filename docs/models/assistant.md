# Model card: Lucy, the business's assistant

A chat for a business that banks with Tameio: questions in plain Greek about its money, expenses, documents, loans
and the bank's terms, answered from its own figures and the bank's documents. She appears as a round button with her
face at the bottom right of every business page.

| | |
| --- | --- |
| Task | A business owner's question in, a short answer in Greek out, with what was looked up and the document it came from |
| Model | By default `openai/gpt-oss-120b` on **Groq** (`TAMEIO_ASSISTANT_PROVIDER=groq`, `GROQ_API_KEY`); or Claude Opus 5.5 (`claude-opus-5-5`) through the Anthropic API at low effort, with the server-side fallback (`TAMEIO_ASSISTANT_PROVIDER=anthropic`, `ANTHROPIC_API_KEY`) |
| Orchestration | A LangGraph graph: the model, tools, back to the model, until it answers, at most six turns. One graph per provider, the same prompt, tools and rules; only the wire format differs |
| Retrieval | The bank's documents (`ml/assistant/src/assistant/knowledge/`) split into one passage per `##` section, embedded with `paraphrase-multilingual-MiniLM-L12-v2` as ONNX (fastembed), searched by a **hybrid** score: cosine similarity plus the share of the question's words found in the passage |
| Code | `ml/assistant/` (service), `backend/.../assistant/` (the endpoint that checks who asks), `frontend/src/features/assistant/` |
| Decision | [ADR 0012](../adr/0012-assistant-reads-only-for-the-signed-in-business.md) |

## Two ways of knowing

- **Tools for the business's figures.** The model picks a tool; the tool runs a read-only query and returns exact
  numbers; the model writes the answer from them. Figures never go through retrieval, where a similar-looking
  passage could put the wrong amount in front of the model.
- **Retrieval (RAG) for the bank's documents.** Terms, rates, how a loan is reviewed, VAT, security: the closest
  passages go to the model with their source, and the answer cites it.

| Tool | Answers questions like |
| --- | --- |
| `account_overview` | How much is in my account? What came in last? |
| `cash_flow_by_month` | How much did I earn in March 2026? This year against last? (Athens months; a loan paid in is never income) |
| `search_movements` | How much did I pay ΔΕΗ this year? My biggest receipt in July? |
| `expense_book` | What did I spend on rent this autumn? How much VAT did I pay in Q3? |
| `documents_overview` | Do I have receipts waiting for me to confirm? Which could not be read? |
| `loan_status` | When is my next instalment? How many are owed now, how many to come? |
| `search_bank_documents` | What rate do business loans have? Who decides on my application? |

## What it can and cannot do

| It can | It cannot |
| --- | --- |
| Give balances and movements, income and expenses for any months, search movements by name, the expense book with VAT, documents waiting for the owner, loans and their instalments | Move money, apply for or approve a loan, change anything |
| Explain the bank's terms and cite the document | See another business, users, passwords, staff, or the files of documents |
| Say it does not know when the documents do not say | Give tax, legal or investment advice |

## How it is kept safe

- **The business is never the model's to choose.** The backend checks that the signed-in user belongs to the
  business and sends that business with the question; no tool takes a business as an argument, so no prompt can
  point it at another one.
- **Read only, in the database too.** The service connects as `tameio_assistant`, a role that can only read six
  tables and, of `document`, only the columns the documents page shows (V13, V14). A test checks the privileges.
- **No invented screens.** The prompt lists the app's tabs and forbids naming any other, after the Groq model
  told a user to use a "Μεταφορές" menu the app does not have.
- **Short conversations.** At most twenty messages of up to 2,000 characters, user and assistant only (a
  `system` message is refused), and at most six calls to the model per question.
- **Said plainly to the user.** Lucy's greeting says she is a digital assistant; the chat says answers are written by
  AI, may be wrong, and never approve a loan or move money; a credit decision is always a person's (ADR 0005).

## Evaluation

`python -m assistant.evals` measures **retrieval** on thirteen questions, each with the document and the section that
answers it:

| | Embeddings only | Hybrid (embeddings + words) |
| --- | --- | --- |
| Right document among the top 3 | 11 of 12 | 13 of 13 |
| Answering section first | 9 of 12 | 12 of 13 |

The small embedding model blurs short Greek questions: "επιτόκιο δανείων" came closest to "Σκοποί δανείου", not the
section that names the 7% rate. Counting the question's words (without accents, by their first five letters, a crude
stem for Greek endings) puts the exact term on top. The word weight (0.5) is the smallest that fixed the questions
above, so it is tuned on the same thirteen questions it is measured on: a larger set would be the honest next step.
A test requires 90% on both measures and runs in CI with the real embedding model.

`python -m assistant.evals --agent` runs the **agent** against a sample database of two businesses (Groq by default,
`--provider anthropic` for Claude). Each case checks the tool the question needs was called, the figure from it is in
the answer, and nothing it must not say is: the other business's figures, a money transfer, a loan promise. On Groq:
**9 of 10**; the tenth wrote "7 %" with a space, so the judge now ignores spaces in figures.

The loops are also tested with scripted stand-ins for Claude and for Groq, so the tests need no key and cost nothing:
a tool call and its answer, the request's model and tools, a refusal, a failing tool, and the cap on turns.

## Observability

Prometheus scrapes `/metrics/`: calls to the model by provider and stop reason, tokens by provider and kind, tool
calls by tool, and the time of each call and each answer; Grafana already reads Prometheus.

## Limits

- **The bank's documents are short and invented**, written for this demo; retrieval is measured on them only.
- **Every answer costs a call to a hosted model**; without a key for the chosen provider the assistant says it is not
  configured and the rest of the app is unaffected.
- **The conversation is not stored**: it lives in the browser and goes with each question, so it ends with the page.
- **An open model is less careful than Claude** at following the rules above; the evaluation and the prompt's limits
  are what keep it in line, and they are worth re-running after any change of model.
