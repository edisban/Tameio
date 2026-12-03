# Tameio

**A small, fictional bank for Greek small businesses, with their books built in.** A business keeps its money
here, its receipts are read by AI into an expense book, and it applies for loans with figures the bank already
has. The bank's staff review each loan: an analyst recommends, a manager decides.

All people, businesses, movements and documents are invented by the demo data loader; there is no real money.

| The business: its overview, and Lucy answering | The bank: a loan case waiting for the manager |
| --- | --- |
| ![Jack's Café, the overview with Lucy answering about March's income and the next instalment](docs/screenshots/business-lucy.png) | ![Lola's Bakery, the risk score and the decision form](docs/screenshots/back-office-case.png) |

## What it does

**For the business**
- **Overview**: the balance, this month's money in and out against last month, twelve months of income and
  expenses, the balance at each month's end, the biggest expense categories, the next loan instalment and
  the latest movements, in charts that draw themselves once (and stay still for anyone who asks for less motion).
- **Current account** with a Greek IBAN, every movement and the balance after it.
- **Receipts and invoices** (PDF, JPEG, PNG) are uploaded and read by document AI: OCR, ΑΦΜ, date, amounts,
  VAT and a suggested expense category. The owner checks what was read, corrects it and confirms.
- **Expense book and VAT**: every confirmed document becomes an entry. Spending by month and category, VAT by
  quarter, and a CSV export for the accountant.
- **Loan application**, filled in from the account history and the expense book. After the loan is paid out,
  the business sees its monthly instalments.
- **Assistant**: questions in plain Greek ("how much did I spend on rent?", "what is the loan rate?"), answered by
  an AI agent from the business's own figures and the bank's documents, with the source. It only reads.

**For the bank**
- **Loan review with four eyes**: an analyst takes the case, sees a risk score of four factors and
  recommends; a manager decides within their approval limit, and can never be the person who recommended.
  An approved loan is paid into the business's account.
- **Back office**: search customer accounts, freeze them, see the general ledger and its trial balance.
- **Staff management**: an administrator creates staff accounts with a role and an approval limit.

## Architecture

```mermaid
flowchart LR
    browser[React app]
    nginx[nginx]
    subgraph api[Spring Boot · modular monolith]
        identity[identity]
        documents[documents]
        accounting[accounting]
        banking[banking]
        lending[lending]
        assistant[assistant]
        platform[platform]
    end
    db[(PostgreSQL)]
    s3[(SeaweedFS<br/>file storage)]
    mq{RabbitMQ}
    ai[Document AI<br/>Python]
    agent[Assistant<br/>Python · LangGraph · Groq or Claude]
    prom[Prometheus → Grafana]

    browser --> nginx --> api
    api --> db
    api --> s3
    documents -- reading job --> mq --> documents
    documents -- read this receipt --> ai
    documents -. confirmed document .-> accounting
    lending -- figures, disbursement --> banking
    lending -- expenses --> accounting
    assistant -- question, business --> agent
    agent -. reads only .-> db
    prom -. metrics .-> api
```

**How a request travels.** The browser loads the React app from nginx. Every call to `/api` goes through nginx
to the Spring Boot backend, which checks the session cookie, runs the business rules and reads or writes
PostgreSQL.

**The backend is a modular monolith**: one application, split into modules by business area. Each module
owns its tables and exposes a small public API; a test (Spring Modulith) fails the build if one module
reaches into another's internals.

| Module | What it owns |
| --- | --- |
| `identity` | Users, sign-in, businesses, bank staff and roles |
| `documents` | Uploaded receipts, their reading and the owner's review |
| `accounting` | The expense book and VAT |
| `banking` | Accounts and the double-entry ledger: the only place money moves |
| `lending` | Loan applications, risk score, review, disbursement and instalments |
| `assistant` | Checks who asks the assistant, and passes the question on with their business |
| `platform` | What all modules share: security, errors, file storage, database locks |

**Modules talk through events.** When a document is uploaded, `documents` publishes an event in the same
database transaction. Spring Modulith stores it (the outbox) and sends it to RabbitMQ only after the commit,
so no job is lost. A worker takes the job from the queue, sends the file to document AI and saves what it
read; if document AI does not answer, the job is retried and finally moved to a dead-letter queue. When the
owner confirms a document, `accounting` hears about it and adds the entry to the expense book.

**Money moves only through the ledger.** Every movement is a journal entry whose legs add up to zero; the
database refuses unbalanced or altered entries, and accounts are locked in a fixed order so two movements at
once never overdraw or deadlock.

**Several instances.** The backend keeps no session in memory (the session is a signed token in a cookie), so
any number of instances can run behind nginx. Work that must happen once, such as the nightly job that marks
instalments as due, takes a PostgreSQL advisory lock first.

## Stack

| Part | Technology | Used for |
| --- | --- | --- |
| Backend | Java 21, Spring Boot 4, Spring Modulith, Spring Data JPA (Hibernate), Flyway, Lombok | The API and all business rules, split into modules a test keeps apart |
| Security | Spring Security, JWT in an HttpOnly cookie, CSRF tokens, Argon2id (Bouncy Castle) | Sign-in, roles, sessions that can be ended at once |
| API docs | springdoc-openapi (Swagger UI) | The API, described and callable from the browser |
| Database | PostgreSQL 17 | All data; triggers keep the ledger balanced and append-only; advisory locks |
| Messaging | RabbitMQ 4 (quorum queue), Spring Modulith outbox | The queue of documents waiting to be read, with retries and a dead-letter queue |
| File storage | SeaweedFS through the AWS S3 SDK | The uploaded files |
| Frontend | React 19, TypeScript, Vite, MUI, React Router | The screens for businesses and bank staff |
| Frontend state | TanStack Query (server data), Zustand (notices, light or dark theme), React Hook Form + Zod (forms) | Caching and refreshing API data, sign-in and sign-out notices, the theme each browser keeps, form validation |
| Web server | nginx | Serves the React app and forwards `/api` to the backend instances |
| Document AI | Python, FastAPI, Pydantic, Tesseract OCR, Pillow, pypdfium2, scikit-learn (TF-IDF + logistic regression), pandas | Reads receipts, suggests an expense category, and analyses its own mistakes |
| LLM experiment | Qwen2.5-0.5B, PyTorch, Hugging Face Transformers, PEFT (LoRA), TRL, Datasets, Google Colab | The rules-versus-LLM comparison and the fine-tuning; not part of the running app |
| Credit risk model | pandas, numpy, scikit-learn, scipy, matplotlib, seaborn, MLflow | Trains, measures and exports the probability-of-default model that the Java core runs |
| Assistant (Lucy) | Python, FastAPI, Pydantic, LangGraph, Groq SDK, Anthropic SDK, SQLAlchemy, fastembed (ONNX), numpy | A tool-using agent over the business's figures, with retrieval over the bank's documents |
| Monitoring | Micrometer, Spring Boot Actuator, Prometheus, Grafana, prometheus-client (Python) | Requests, latency, memory, the reading queue, the bank's figures and the assistant's calls |
| Tests | JUnit 5, Testcontainers, JaCoCo, Vitest, Testing Library, MSW, Playwright, pytest, k6 | Unit, API, component, end-to-end and load tests; coverage of at least 80% in the backend |
| Code quality | Spotless, ESLint, TypeScript strict, ruff | Formatting and lint, checked in CI |
| Delivery | Docker, Docker Compose, GitHub Actions, Dependabot | One command to run everything; every test on every push; minor and patch updates once a month |

## Run it

With Docker:

```bash
docker compose --profile app up -d --build
```

Open http://localhost:5180. The first start loads the demo data (about 20 seconds): four businesses with a
year of history, and the bank's staff.

The assistant, Lucy, needs a key for a language model in a `.env` file next to `compose.yaml` (it is git-ignored):
`GROQ_API_KEY=...` for Groq (the default, free tier at console.groq.com), or `TAMEIO_ASSISTANT_PROVIDER=anthropic`
with `ANTHROPIC_API_KEY=...` for Claude. Without one, everything else works and Lucy says she is not configured.

| Sign in as | Password | Who |
| --- | --- | --- |
| jack@tameio.local | jack123 | Jack's Café |
| lola@tameio.local | lola123 | Lola's Bakery |
| max@tameio.local | max123 | Pixel Studio |
| jim@tameio.local | jim123 | The Grinning Fox Pub |
| analyst@tameio.local | analyst123 | Credit analyst: recommends |
| manager@tameio.local | manager123 | Credit manager: decides, up to 100.000 € |
| admin@tameio.local | admin123 | Administrator: staff and the general ledger |

| Also running | Address |
| --- | --- |
| Grafana dashboard | http://localhost:3000 |
| Prometheus | http://localhost:9090 |
| RabbitMQ management | http://localhost:15672 (tameio / tameio) |
| API docs (Swagger) | http://localhost:8080/swagger-ui.html when the backend runs outside Docker |

`docker compose --profile app down -v` stops everything and deletes the data. A ten-minute tour of what to
click: [docs/demo.md](docs/demo.md).

## Document AI: rules or an LLM?

The service reads receipts with rules (regular expressions) and a small classifier. To see whether a
language model would do better, the same 247 receipts, from shops none of the models saw, were read three
ways: the rules, `Qwen2.5-0.5B-Instruct` with a prompt, and the same model fine-tuned with LoRA.

| Variant | ΑΦΜ | Date | Net | VAT | Total | Category | All 6 | Invalid JSON | Latency p50 |
|---|---|---|---|---|---|---|---|---|---|
| rules (baseline) | 95.1% | 92.7% | 96.8% | 97.6% | 97.2% | 85.4% | 69.2% | 0.0% | 2 ms |
| prompted LLM | 66.8% | 43.3% | 0.0% | 46.6% | 24.3% | 7.7% | 0.0% | 33.2% | 1,930 ms (GPU) |
| fine-tuned LLM | 98.8% | 97.2% | 90.7% | 98.0% | 98.0% | 44.5% | 37.2% | 1.2% | 1,952 ms (GPU) |

Fine-tuning taught the model the format, and it reads the ΑΦΜ, date, VAT and total better than the rules.
It gets the category of shops it has not seen and the net amount (a subtraction) wrong too often, so all six
fields are right less often than with the rules, which also run a thousand times faster on a CPU. The app
uses the rules. The method, the data and an analysis of the mistakes are in the
[model card](docs/models/field-extraction.md); the fine-tuning ran on a free Colab GPU
([notebook](ml/document-ai/notebooks/field_extraction_lora.ipynb)).

## Credit risk: a scorecard and a model beside it

Each loan application gets a points scorecard (0 to 100, four measures, redoable on paper). Beside it the analyst
now sees a **probability of default** from a logistic regression on six measures of the account's last twelve
months, two of which the scorecard does not use: how much the money coming in swings, and how many months ended
in the red. The bank has no real loans that went bad, so the model is trained on a simulated loan book
(pandas, numpy), whose rule is written in the code.

| On 1,800 held-out applications | Model | Scorecard |
| --- | --- | --- |
| AUC | 0.814 | 0.735 |
| KS | 0.492 | 0.379 |

The model is trained and checked in Python (scikit-learn, scipy, figures with matplotlib and seaborn, runs logged
to a local MLflow) and is exported only if it beats the scorecard. The core computes the same probability in Java
from the exported coefficients, and a test holds the two equal to six decimals. The case page shows how much each
measure moved the estimate; a person decides. Details in the [model card](docs/models/credit-risk.md).

## The assistant: an agent with tools and retrieval

**Lucy**, a round button with her face at the bottom right of every business page, answers in Greek: "how much did I
earn in March 2026?", "how much did I pay ΔΕΗ this year?", "which receipts wait for me?", "what rate do loans have?".
The question goes through the backend, which checks that the user belongs to the business, to a Python service where
a **LangGraph** agent asks a language model what to look up: **Groq** (`openai/gpt-oss-120b`) by default, or
**Claude** through the Anthropic SDK.

- **Tools** for the business's figures: accounts, income and expenses by month, a search of movements, the expense
  book with VAT, documents waiting for the owner, loans and their instalments. They read with **SQLAlchemy**, as a
  role that can only read, always for the business the backend sent; no tool takes a business.
- **Retrieval (RAG)** for the bank's documents: split into sections, embedded by a multilingual model run as
  **ONNX** on the CPU, and searched by a hybrid of cosine similarity and the question's words; answers cite the
  document.
- **Evaluation**: the answering section comes first for 12 of 13 questions (9 of 12 with embeddings alone); on Groq
  the agent passes 9 of 10 cases against a sample database.
- **Observability**: calls, tokens, tool calls and latency per provider in Prometheus.

Details in the [model card](docs/models/assistant.md) and [ADR 0012](docs/adr/0012-assistant-reads-only-for-the-signed-in-business.md).

## Tests

```bash
cd backend && ./mvnw verify          # unit and API tests against real Postgres, RabbitMQ and S3 in containers
cd frontend && npm test              # components, with the API faked
cd frontend && npm run e2e           # the real app in Chromium (stack running)
cd ml/document-ai && pytest          # extraction rules, OCR and the classifier's quality gate
cd ml/credit-risk && pytest          # the credit model's measures and its quality gate against the scorecard
cd ml/assistant && pytest            # the assistant's tools, its loop with a stand-in for Claude, the retrieval gate
```

## Project layout

```
backend/    Spring Boot app, one package per module
frontend/   React app, one folder per feature, and nginx.conf
ml/         Document AI service, the rules-vs-LLM comparison, the credit risk model and the assistant
infra/      Prometheus and Grafana configuration
load/       k6 load test
docs/       Design document, architecture decisions (adr/), model cards, demo script
```

## How I built this

I designed Tameio and reviewed every change; the code was written with
[Claude Code](https://claude.com/claude-code), Anthropic's coding agent, one phase at a time. The
[design document](docs/design.md) and the [decisions](docs/adr/) record the reasons behind it.
