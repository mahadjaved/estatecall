import {
  assertPublicHttpUrl,
  retainContentIdentityQuery,
  sameWebsiteDomain,
  WebsiteImportError,
} from './url'

export interface FetchTextOptions {
  rootUrl?: string
  timeoutMs?: number
  maxBytes?: number
  accept?: string
}

export interface FetchTextResult {
  url: string
  status: number
  ok: boolean
  contentType: string
  text: string
  redirected: boolean
}

const DEFAULT_TIMEOUT_MS = 15_000
const DEFAULT_MAX_BYTES = 2_500_000
const MAX_REDIRECTS = 5

const USER_AGENT = 'EstateCallBot/1.0 (+https://estatecall.ai)'

export class WebsiteImportFetcher {
  private cache = new Map<string, Promise<FetchTextResult>>()

  async fetchText(url: string, options: FetchTextOptions = {}): Promise<FetchTextResult> {
    const cacheKey = `${url}|${options.rootUrl || ''}|${options.accept || ''}`
    const cached = this.cache.get(cacheKey)
    if (cached) return cached

    const promise = fetchTextFollowingRedirects(url, options)
    this.cache.set(cacheKey, promise)
    return promise
  }
}

export async function fetchTextFollowingRedirects(inputUrl: string, options: FetchTextOptions = {}): Promise<FetchTextResult> {
  let currentUrl = normalizeFetchUrl(inputUrl)
  const visited = new Set<string>()
  let redirected = false

  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    if (visited.has(currentUrl)) throw new WebsiteImportError('The website redirects in a loop.')
    visited.add(currentUrl)

    await assertPublicHttpUrl(currentUrl)
    if (options.rootUrl && !sameWebsiteDomain(currentUrl, options.rootUrl)) {
      throw new WebsiteImportError('The website redirected to an external domain, so the import was stopped.')
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS)

    let response: Response
    try {
      response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: options.accept || 'text/html,application/xhtml+xml,application/xml,text/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5',
        },
      })
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new WebsiteImportError('The website took too long to respond.')
      }
      throw new WebsiteImportError('The website could not be reached.')
    } finally {
      clearTimeout(timer)
    }

    if (isRedirect(response.status)) {
      const location = response.headers.get('location')
      if (!location) throw new WebsiteImportError('The website returned a redirect without a destination.')
      const nextUrl = normalizeFetchUrl(location, currentUrl)
      if (options.rootUrl && !sameWebsiteDomain(nextUrl, options.rootUrl)) {
        throw new WebsiteImportError('The website redirected to an external domain, so the import was stopped.')
      }
      currentUrl = nextUrl
      redirected = true
      continue
    }

    const text = await readResponseText(response, options.maxBytes ?? DEFAULT_MAX_BYTES)
    return {
      url: currentUrl,
      status: response.status,
      ok: response.ok,
      contentType: response.headers.get('content-type') || '',
      text,
      redirected,
    }
  }

  throw new WebsiteImportError('The website has too many redirects.')
}

function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308
}

function normalizeFetchUrl(input: string, base?: string): string {
  const url = base ? new URL(input, base) : new URL(input)
  if (!['http:', 'https:'].includes(url.protocol)) throw new WebsiteImportError('Only public HTTP and HTTPS websites can be imported.')

  url.username = ''
  url.password = ''
  url.hash = ''
  retainContentIdentityQuery(url)
  url.hostname = url.hostname.toLowerCase()
  url.pathname = normalizeFetchPathname(url.pathname)
  return url.toString()
}

function normalizeFetchPathname(pathname: string): string {
  let path = pathname || '/'
  try {
    path = decodeURI(path)
  } catch {
    // Keep the browser-provided encoding if the path is malformed.
  }
  path = path.replace(/\/+/g, '/')
  if (!path.startsWith('/')) path = `/${path}`
  return encodeURI(path).replace(/[?#]/g, '')
}

async function readResponseText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return ''

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined)
      throw new WebsiteImportError('This page is too large to import safely.')
    }
    chunks.push(value)
  }

  const combined = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    combined.set(chunk, offset)
    offset += chunk.byteLength
  }

  return new TextDecoder('utf-8', { fatal: false }).decode(combined)
}

export function isHtmlContentType(contentType: string): boolean {
  const lower = contentType.toLowerCase()
  return !lower || lower.includes('text/html') || lower.includes('application/xhtml')
}

export function isXmlContentType(contentType: string): boolean {
  const lower = contentType.toLowerCase()
  return lower.includes('xml') || lower.includes('text/plain') || !lower
}
