import { WebsiteImportFetcher } from './fetch'
import { canonicalizeCrawlUrl, rootFromUrl, sameWebsiteDomain } from './url'

interface RobotsRule {
  type: 'allow' | 'disallow'
  pattern: string
}

interface RobotsGroup {
  agents: string[]
  rules: RobotsRule[]
}

export interface RobotsPolicy {
  sitemaps: string[]
  isAllowed(url: string): boolean
}

export async function loadRobotsPolicy(rootUrl: string, fetcher: WebsiteImportFetcher): Promise<RobotsPolicy> {
  const respect = process.env.WEBSITE_IMPORT_RESPECT_ROBOTS?.toLowerCase() !== 'false'
  const robotsUrl = new URL('/robots.txt', rootFromUrl(rootUrl)).toString()

  try {
    const response = await fetcher.fetchText(robotsUrl, {
      rootUrl,
      accept: 'text/plain,*/*;q=0.5',
      maxBytes: 250_000,
      timeoutMs: 10_000,
    })
    if (!response.ok) return allowAll([])

    const parsed = parseRobots(response.text, rootUrl)
    if (!respect) return allowAll(parsed.sitemaps)

    return {
      sitemaps: parsed.sitemaps,
      isAllowed(url: string) {
        if (!sameWebsiteDomain(url, rootUrl)) return false
        return isAllowedByGroups(url, parsed.groups)
      },
    }
  } catch {
    return allowAll([])
  }
}

function allowAll(sitemaps: string[]): RobotsPolicy {
  return {
    sitemaps,
    isAllowed() {
      return true
    },
  }
}

function parseRobots(content: string, rootUrl: string): { groups: RobotsGroup[]; sitemaps: string[] } {
  const groups: RobotsGroup[] = []
  const sitemaps: string[] = []
  let current: RobotsGroup | null = null
  let seenRuleInCurrent = false

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, '').trim()
    if (!line) continue
    const separator = line.indexOf(':')
    if (separator <= 0) continue

    const key = line.slice(0, separator).trim().toLowerCase()
    const value = line.slice(separator + 1).trim()

    if (key === 'sitemap') {
      try {
        const sitemapUrl = canonicalizeCrawlUrl(value, rootUrl)
        if (sameWebsiteDomain(sitemapUrl, rootUrl)) sitemaps.push(sitemapUrl)
      } catch {
        // Ignore malformed sitemap declarations.
      }
      continue
    }

    if (key === 'user-agent') {
      if (!current || seenRuleInCurrent) {
        current = { agents: [], rules: [] }
        groups.push(current)
        seenRuleInCurrent = false
      }
      current.agents.push(value.toLowerCase())
      continue
    }

    if ((key === 'allow' || key === 'disallow') && current) {
      current.rules.push({ type: key, pattern: value })
      seenRuleInCurrent = true
    }
  }

  return { groups, sitemaps: Array.from(new Set(sitemaps)) }
}

function isAllowedByGroups(url: string, groups: RobotsGroup[]): boolean {
  const matchingGroups = groups.filter((group) =>
    group.agents.some((agent) => agent === '*' || agent.includes('estatecallbot') || agent.includes('estatecall'))
  )
  if (matchingGroups.length === 0) return true

  const path = new URL(url).pathname || '/'
  let winningRule: RobotsRule | null = null
  let winningLength = -1

  for (const group of matchingGroups) {
    for (const rule of group.rules) {
      if (!rule.pattern) continue
      if (!robotsPatternMatches(rule.pattern, path)) continue
      const length = rule.pattern.replace(/[*$]/g, '').length
      if (length > winningLength || (length === winningLength && rule.type === 'allow')) {
        winningRule = rule
        winningLength = length
      }
    }
  }

  return winningRule?.type !== 'disallow'
}

function robotsPatternMatches(pattern: string, path: string): boolean {
  if (pattern === '/') return path.startsWith('/')
  const anchoredEnd = pattern.endsWith('$')
  const raw = anchoredEnd ? pattern.slice(0, -1) : pattern
  const escaped = raw
    .split('*')
    .map((part) => part.replace(/[|\\{}()[\]^$+?.]/g, '\\$&'))
    .join('.*')
  const regex = new RegExp(`^${escaped}${anchoredEnd ? '$' : ''}`)
  return regex.test(path)
}
