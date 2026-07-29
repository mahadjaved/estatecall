import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { authCallbackUrl, buildAuthCallbackUrl } from '../src/lib/auth-redirect'
import {
  configuredPublicOrigin,
  normalizePublicOrigin,
  resolveRequestOrigin,
} from '../src/lib/public-url'

const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL
const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL
const originalVercelUrl = process.env.VERCEL_URL
const originalVercelProductionUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL

afterEach(() => {
  restoreEnv('NEXT_PUBLIC_APP_URL', originalAppUrl)
  restoreEnv('NEXT_PUBLIC_SITE_URL', originalSiteUrl)
  restoreEnv('VERCEL_URL', originalVercelUrl)
  restoreEnv('VERCEL_PROJECT_PRODUCTION_URL', originalVercelProductionUrl)
})

describe('normalizePublicOrigin', () => {
  it('normalizes production domains and removes non-origin URL parts', () => {
    assert.equal(normalizePublicOrigin(' dashboard.example.com/path/?a=1#hash '), 'https://dashboard.example.com')
    assert.equal(normalizePublicOrigin('https://dashboard.example.com/'), 'https://dashboard.example.com')
  })

  it('keeps local development on HTTP when the scheme is omitted', () => {
    assert.equal(normalizePublicOrigin('localhost:3000'), 'http://localhost:3000')
    assert.equal(normalizePublicOrigin('127.0.0.1:3100'), 'http://127.0.0.1:3100')
  })

  it('rejects non-HTTP URLs, credentials, and malformed values', () => {
    assert.equal(normalizePublicOrigin('javascript://alert(1)'), null)
    assert.equal(normalizePublicOrigin('https://user:password@example.com'), null)
    assert.equal(normalizePublicOrigin('not a host'), null)
  })
})

describe('auth callback URLs', () => {
  it('targets the custom domain and safely carries the invitation path', () => {
    assert.equal(
      buildAuthCallbackUrl('https://team.example.com', '/join/invite-token'),
      'https://team.example.com/auth/callback?next=%2Fjoin%2Finvite-token'
    )
  })

  it('uses the live browser domain even when the public URL variable is localhost', () => {
    process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000'
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { location: { origin: 'https://sales.example.com' } },
    })

    try {
      assert.equal(
        authCallbackUrl('/join/invite-token'),
        'https://sales.example.com/auth/callback?next=%2Fjoin%2Finvite-token'
      )
    } finally {
      if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
      else delete (globalThis as { window?: unknown }).window
    }
  })
})

describe('resolveRequestOrigin', () => {
  it('uses the proxy-facing custom domain instead of a stale localhost variable', () => {
    process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000'
    const request = new Request('http://internal:3000/api/account/invitations', {
      headers: {
        host: 'internal:3000',
        'x-forwarded-host': 'crm.example.com',
        'x-forwarded-proto': 'https',
      },
    })

    assert.equal(resolveRequestOrigin(request), 'https://crm.example.com')
  })

  it('uses the request host when no forwarding headers are present', () => {
    process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000'
    const request = new Request('https://agents.example.com/auth/callback?code=abc', {
      headers: { host: 'agents.example.com' },
    })

    assert.equal(resolveRequestOrigin(request), 'https://agents.example.com')
  })

  it('ignores malformed forwarded hosts instead of creating an unsafe redirect', () => {
    const request = new Request('https://agents.example.com/auth/callback', {
      headers: {
        host: 'agents.example.com',
        'x-forwarded-host': 'attacker.example/path',
        'x-forwarded-proto': 'https',
      },
    })

    assert.equal(resolveRequestOrigin(request), 'https://agents.example.com')
  })
})

describe('configuredPublicOrigin', () => {
  it('uses NEXT_PUBLIC_APP_URL before the legacy site URL fallback', () => {
    process.env.NEXT_PUBLIC_APP_URL = 'app.example.com'
    process.env.NEXT_PUBLIC_SITE_URL = 'legacy.example.com'
    assert.equal(configuredPublicOrigin(), 'https://app.example.com')
  })
})

function restoreEnv(key: string, value: string | undefined) {
  if (value === undefined) delete process.env[key]
  else process.env[key] = value
}
