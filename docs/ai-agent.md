# AI Agent suite

Ported from [wacrm](https://github.com/ArnasDon/wacrm) (MIT) and adapted to this
project's `business_id` tenancy, with **Google Gemini added as a first-class
provider** alongside OpenAI and Anthropic.

Everything lives under **Dashboard → AI Agent** (`/admin/agents`).

---

## Tabs

| Tab | What it does |
| --- | --- |
| **Setup** | Provider + model, bring-your-own API key, temperature, system prompt, reply cap, master switch, WhatsApp auto-reply toggle, knowledge toggle, and a live "Test connection" |
| **Playground** | Chat with the assistant exactly as a customer would, without sending a real WhatsApp message. Per-session overrides for model, temperature, auto-reply mode and knowledge |
| **Knowledge** | Add FAQ / policy / guide documents. Automatically chunked and indexed. Includes a retrieval preview so you can see what the AI would actually find |
| **Usage** | Token spend and call volume: totals, a daily chart, breakdowns by surface and model, and the most recent calls with errors |
| **Saved prompts** | The original per-agent prompt records, preserved |

---

## Providers

| Provider | Default model | Key from |
| --- | --- | --- |
| **Google Gemini** (default) | `gemini-2.0-flash` | [Google AI Studio](https://aistudio.google.com/app/apikey) |
| OpenAI | `gpt-4o-mini` | [OpenAI dashboard](https://platform.openai.com/api-keys) |
| Anthropic | `claude-3-5-haiku-latest` | [Anthropic console](https://console.anthropic.com/settings/keys) |

The model field is free text — model IDs churn, so the dropdown is only a
starting point.

Keys are **write-only from the browser**: stored server-side, returned only as a
masked preview. If no key is saved, Google falls back to the existing
`GOOGLE_AI_API_KEY` environment variable, so current deployments keep working.

---

## How the WhatsApp bot uses it

1. Inbound message arrives at `/api/whatsapp/webhook`.
2. The suite's **master switch** and **auto-reply toggle** are checked; either
   off means no reply.
3. The **per-conversation reply cap** is checked. Once reached, the thread is
   moved to *pending* and auto-reply is disabled so a human takes over.
4. Relevant **knowledge chunks** are retrieved for the customer's question.
5. Generation runs against the configured provider.
   - **Google** uses the Gemini tool-calling path, so it can still search
     listings, capture leads and book appointments via function calls.
   - **OpenAI / Anthropic** use the plain chat path with listings and knowledge
     injected into the system prompt.
   - If a non-Google provider fails, it falls back to the Gemini path rather
     than leaving the customer unanswered.
6. Every call is written to `ai_usage_log` — success or failure — for the Usage tab.

WhatsApp history is loaded by Meta message id, excluding the current persisted
inbound exactly rather than dropping whichever row sorts last. Human-agent
messages are not presented as model-authored output. In external-inventory
mode, old bot/flow listing claims are redacted from generation history (while
remaining available only as retrieval terms for follow-ups), and reopening a
closed thread starts with a clean history boundary. This prevents stale
WhatsApp-only transcript content from overriding the current Knowledge Base.

Appointment confirmation is a deterministic, one-shot state transition. The
draft must be persisted before YES/NO buttons are sent; a confirmation atomically
consumes that exact draft before creating an appointment. Repeated or stale
button taps are acknowledged without reaching the AI or creating another draft.
The booked response displays appointment details without reusing the
“Appointment Drafted / Please confirm” wrapper. Existing deployments should
apply `supabase/migrations/fix_whatsapp_appointment_confirmation.sql` once; it
removes duplicate pending rows and enforces one draft per contact.

### Handoff

The model is taught to emit `[[HANDOFF]]` when it cannot help confidently, when
the customer asks for a person, or on a complaint / payment / legal issue. On
handoff the conversation is set to **pending**, the bot is paused for that
thread, and it appears in the inbox's Pending filter.

---

## Knowledge retrieval

Documents are chunked (~900 chars, 120 overlap) on paragraph then sentence
boundaries and indexed with a generated `tsvector` + GIN index.

Retrieval deliberately uses **OR semantics** rather than
`websearch_to_tsquery`/`plainto_tsquery`, which AND every term — a real question
like *"what is your refund policy?"* would otherwise match nothing unless a
chunk contained all of those words. Terms are stripped of punctuation, short
tokens dropped, and the rest joined with `|`, letting `ts_rank` order by
relevance.

This is lexical-only on purpose: it works on any Supabase project with no
pgvector extension and no embeddings key. Short follow-up questions reuse a
small recent-conversation tail for retrieval (so “what is its price?” retains
the selected property name). Results are balanced across documents, and
external-inventory questions are source-filtered to website imports before they
enter the prompt. A final response guard blocks any generated price that is not
present in the retrieved source.

---

## Website Knowledge Import

**AI Agent → Website Import** is for realtors who already run their own
website. Paste the public URL once; EstateCall crawls the site (sitemap first,
link-crawl fallback), extracts clean page content, and imports every page as a
Knowledge Base document (`source_type = 'website_import'`). Re-importing
re-crawls and updates changed pages, skips unchanged ones, and removes pages
that disappeared from the site.

Each imported page may pass through an **invisible AI tidy pass**: the
business's configured provider/model (Setup tab, BYO key with the usual env
fallbacks) reorganizes noisy copy into a clean knowledge brief. When it
succeeds, that readable brief remains the primary indexed body; the full messy
scrape is not appended. A compact deterministic ledger of structured listing
facts (prices, addresses, bed/bath counts, sizes and contact details) is kept
beside the brief so exact facts omitted by summarization remain retrievable. A
tidy result that introduces a price absent from the source is rejected. Calls
are logged to the Usage tab under *Website import*. Set
`WEBSITE_IMPORT_AI_TIDY=off` to disable the optional summaries.

The importer reads visible HTML plus JSON-LD/Next.js hydration data, preserves
listing-identity query parameters (for example `?property_id=123`), accepts
listing subdomains, and prioritizes property URLs when a large sitemap exceeds
the crawl budget. HTML entities left over from the source site (including
double-encoded ones like `&amp;amp;`) are decoded during extraction.

### Interaction with the website builder toggle

Disabling the built-in website builder (**Website → Custom Website** off) is a
coherent mode switch for realtors with their own site:

- the homepage redirects to the dashboard, and the public `/listings` pages go
  offline;
- the dashboard **Listings** module hides (sidebar, page and global search);
- the AI stops using the built-in listing database and answers property
  questions **only from the Knowledge Base** (i.e. the imported website) —
  on **every channel**: the website widget, the embedded `/chat` concierge —
  and the **WhatsApp bot**, which drops its `get_property_info` tool and takes
  the same knowledge-authoritative rules in this mode (`resolveAgentForTurn`
  makes the inventory-source decision once for all channels);
- the **embeddable chat widget keeps working** — it is independent of the
  builder by design (the public `/chat` page and widget bootstrap resolve via
  the service role, because unpublished site rows are RLS-invisible to
  anonymous visitors).

---

## Migration

Run once:

```
supabase/migrations/add_ai_suite.sql
```

Creates `ai_configs`, `ai_knowledge_documents`, `ai_knowledge_chunks`,
`ai_usage_log`, the `search_ai_knowledge` function, and adds `ai_reply_count` /
`ai_autoreply_disabled` to `contacts`. Idempotent; seeds a config row per
business.

---

## Environment variables

| Variable | Purpose |
| --- | --- |
| `GOOGLE_AI_API_KEY` | Fallback Gemini key when none is saved in the UI |
| `OPENAI_API_KEY` | Optional fallback |
| `ANTHROPIC_API_KEY` | Optional fallback |
| `AI_REQUEST_TIMEOUT_MS` | Per-call provider timeout (default 30000) |
| `WEBSITE_IMPORT_CONCURRENCY` | Crawl parallelism for Website Import (default 4, max 8) |
| `WEBSITE_IMPORT_AI_TIDY` | Set to `off` to disable the invisible AI cleanup of imported pages |

---

## API

| Route | Purpose |
| --- | --- |
| `GET/PATCH /api/ai/config` | Read / update the setup (key never returned) |
| `POST /api/ai/test` | Validate credentials with a real provider call |
| `POST /api/ai/playground` | Run a prompt with optional overrides |
| `GET/POST /api/ai/knowledge` | List / create documents; `?probe=1` previews retrieval |
| `PATCH/DELETE /api/ai/knowledge/:id` | Edit (re-indexes) or delete a document |
| `GET /api/ai/usage?days=30` | Aggregated usage for the Usage tab |
