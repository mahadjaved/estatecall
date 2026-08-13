/**
 * Invisible AI tidy pass for website knowledge imports.
 *
 * Raw extracted page text is inevitably messy — leftover menu labels, repeated
 * slogans, card micro-copy. Before a page lands in the Knowledge Base, this
 * pass asks the business's own configured AI model (the BYO key from AI Agent
 * → Setup, with the usual env fallbacks) to reorganize it into a clean,
 * factual brief.
 *
 * Design rules:
 * - INVISIBLE: no UI, no toggle. Set WEBSITE_IMPORT_AI_TIDY=off to disable.
 * - BEST-EFFORT: any failure (no key, provider error, timeout, suspiciously
 *   small output) silently falls back to the deterministic raw-text document,
 *   so an import can never be broken by the tidy pass.
 * - FAITHFUL: the prompt forbids inventing or altering facts; prices,
 *   addresses, bed/bath counts and contact details must survive verbatim.
 */

import { loadAiConfig } from '@/lib/ai/config'
import { aiRequestTimeoutMs, logAiUsage } from '@/lib/ai/generate'
import { hasUngroundedMoneyClaim } from '@/lib/ai/knowledge'
import { generateAnthropic, generateGoogle, generateOpenAi } from '@/lib/ai/providers'
import type { AiConfig, ProviderResult } from '@/lib/ai/types'

/** Cap the raw text sent to the model — home pages with listings rarely exceed this. */
const MAX_SOURCE_CHARS = 12_000
/** Below this there is nothing meaningful to reorganize. */
const MIN_SOURCE_CHARS = 200
/** A response shorter than this is treated as a failure and discarded. */
const MIN_OUTPUT_CHARS = 60

const TIDY_SYSTEM_PROMPT = `You organize raw text scraped from a real-estate business's website into a clean knowledge brief for the company's AI support assistant.

Rules:
- Preserve facts EXACTLY as written: names, prices, dollar amounts, bedroom/bathroom counts, sizes, addresses, phone numbers, emails, dates, opening hours, and URLs. Never invent, round, reinterpret, or add a fact.
- The scrape may glue fields together (for example "Bedrooms: 4Bathrooms: 3Area: 2,350 sq ft"); separate each glued fragment into its proper attribute.
- Decode any HTML entities into plain characters (for example &amp; -> &, &nbsp; -> space, &#39; -> '). Never keep entity codes in the output.
- Remove navigation leftovers, cookie notices, buttons (for example "Read more" or "Contact us"), duplicated slogans, social links, and marketing filler that carries no fact.
- Organize the content with these plain-text section labels whenever relevant information exists, omitting sections that have no data:
  SUMMARY
  PROPERTIES AND LISTINGS — one line per property: "Name — price — beds/baths — area — location — status"
  SERVICES
  SERVICE AREAS
  AGENTS AND TEAM
  CONTACT DETAILS
  OFFICE HOURS
  FAQ
  OTHER IMPORTANT FACTS
- If the page describes a single property, present every attribute of that property (title, price, location, size, bedrooms, bathrooms, features, status, description).
- Plain text only. No markdown headings, no bold, no asterisks. "- " bullets are allowed.
- Keep the brief under 600 words.
- Never mention that you rewrote or summarized anything.`

export function websiteImportTidyEnabled(): boolean {
  return process.env.WEBSITE_IMPORT_AI_TIDY !== 'off'
}

export interface TidyPageArgs {
  /** The business config resolved once per import job. */
  config: AiConfig | null
  pageUrl: string
  pageTitle: string
  /** The raw extracted page text to reorganize. */
  rawText: string
}

/**
 * Returns the AI-organized page content, or null when the tidy pass is
 * unavailable/failed (caller then keeps the deterministic raw content).
 * Never throws.
 */
export async function tidyWebsitePageContent(args: TidyPageArgs): Promise<string | null> {
  if (!websiteImportTidyEnabled()) return null
  const { config } = args
  if (!config?.apiKey) return null

  const source = (args.rawText || '').trim()
  if (source.length < MIN_SOURCE_CHARS) return null

  const clipped =
    source.length > MAX_SOURCE_CHARS
      ? `${source.slice(0, MAX_SOURCE_CHARS)}\n[remaining page text truncated]`
      : source

  const startedAt = Date.now()
  const callArgs = {
    apiKey: config.apiKey,
    model: config.model,
    systemPrompt: TIDY_SYSTEM_PROMPT,
    messages: [
      {
        role: 'user' as const,
        content: `Source page: ${args.pageTitle} (${args.pageUrl})\n\nRaw scraped text:\n${clipped}`,
      },
    ],
    // Faithful cleanup wants determinism, not the chat temperature.
    temperature: 0.2,
    timeoutMs: Math.max(aiRequestTimeoutMs(), 45_000),
  }

  let result: ProviderResult
  try {
    switch (config.provider) {
      case 'openai':
        result = await generateOpenAi(callArgs)
        break
      case 'anthropic':
        result = await generateAnthropic(callArgs)
        break
      default:
        result = await generateGoogle(callArgs)
        break
    }
  } catch (error) {
    await logAiUsage({
      businessId: config.businessId,
      mode: 'website_import',
      provider: config.provider,
      model: config.model,
      usage: null,
      latencyMs: Date.now() - startedAt,
      success: false,
      errorMessage: error instanceof Error ? error.message : String(error),
    }).catch(() => {})
    return null
  }

  await logAiUsage({
    businessId: config.businessId,
    mode: 'website_import',
    provider: config.provider,
    model: config.model,
    usage: result.usage,
    latencyMs: Date.now() - startedAt,
    success: true,
  }).catch(() => {})

  const text = (result.text || '').trim()
  if (text.length < MIN_OUTPUT_CHARS) return null
  // The clean summary remains useful, but never index a price introduced by
  // the cleanup model that did not exist in the scraped source.
  if (hasUngroundedMoneyClaim(text, source)) return null
  return text
}

/** Resolve the AI config for a tidy pass once per import job. Never throws. */
export async function loadTidyConfig(businessId: string): Promise<AiConfig | null> {
  if (!websiteImportTidyEnabled()) return null
  try {
    return await loadAiConfig(businessId)
  } catch {
    return null
  }
}
