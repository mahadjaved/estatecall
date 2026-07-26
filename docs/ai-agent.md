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
pgvector extension and no embeddings key.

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
