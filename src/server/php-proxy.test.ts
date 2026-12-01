// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import {
  handlePhpApiProxy,
  resolvePhpApiUrl,
  rewriteSetCookie,
  validateCsrfRequest,
} from './php-proxy'

describe('resolvePhpApiUrl', () => {
  it('defaults to local Laragon URL in development when PHP_API_URL is unset', () => {
    const url = resolvePhpApiUrl({ NODE_ENV: 'development' })
    expect(url?.toString()).toBe('http://localhost/sweetsync-api/api.php')
  })

  it('requires PHP_API_URL in production', () => {
    const url = resolvePhpApiUrl({ NODE_ENV: 'production' })
    expect(url).toBeNull()
  })

  it('accepts Railway private networking URLs and appends /api.php if root path', () => {
    const url = resolvePhpApiUrl({
      NODE_ENV: 'production',
      PHP_API_URL: 'http://sweetsync.railway.internal:8080',
    })
    expect(url?.toString()).toBe('http://sweetsync.railway.internal:8080/api.php')
  })

  it('preserves explicit /api.php path and strips stray query strings', () => {
    const url = resolvePhpApiUrl({
      NODE_ENV: 'production',
      PHP_API_URL: 'https://sweetsync-production.up.railway.app/api.php?foo=bar',
    })
    expect(url?.toString()).toBe(
      'https://sweetsync-production.up.railway.app/api.php',
    )
  })

  it('rejects non-http protocols', () => {
    expect(
      resolvePhpApiUrl({ NODE_ENV: 'production', PHP_API_URL: 'file:///etc/passwd' }),
    ).toBeNull()
  })
})

describe('rewriteSetCookie', () => {
  it('rewrites PHPSESSID for HTTPS frontend origin with HttpOnly, Secure, SameSite=Lax', () => {
    const result = rewriteSetCookie(
      'PHPSESSID=abc123; path=/sweetsync-api; Domain=sweetsync-production.up.railway.app; SameSite=None; HttpOnly',
      true,
    )
    expect(result).toBe('PHPSESSID=abc123; Path=/; HttpOnly; Secure; SameSite=Lax')
  })

  it('omits Secure on local HTTP development so localhost stores the session cookie', () => {
    const result = rewriteSetCookie(
      'PHPSESSID=local999; path=/; secure; HttpOnly; SameSite=None',
      false,
    )
    expect(result).toBe('PHPSESSID=local999; Path=/; HttpOnly; SameSite=Lax')
  })

  it('preserves Expires and Max-Age when PHP clears the cookie on logout', () => {
    const result = rewriteSetCookie(
      'PHPSESSID=deleted; expires=Thu, 01 Jan 1970 00:00:01 GMT; Max-Age=0; path=/; HttpOnly',
      true,
    )
    expect(result).toBe(
      'PHPSESSID=deleted; expires=Thu, 01 Jan 1970 00:00:01 GMT; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax',
    )
  })
})

describe('validateCsrfRequest', () => {
  it('allows same-origin POST requests behind Railway TLS proxy', () => {
    const req = new Request('http://0.0.0.0:3000/api/proxy?action=product_save', {
      method: 'POST',
      headers: {
        host: 'sweetsync-frontend-production.up.railway.app',
        'x-forwarded-proto': 'https',
        'sec-fetch-site': 'same-origin',
        origin: 'https://sweetsync-frontend-production.up.railway.app',
        'x-requested-with': 'SweetSync',
      },
    })
    expect(validateCsrfRequest(req)).toEqual({ ok: true })
  })

  it('blocks cross-site POST requests', () => {
    const req = new Request('https://sweetsync-frontend-production.up.railway.app/api/proxy?action=product_save', {
      method: 'POST',
      headers: {
        'sec-fetch-site': 'cross-site',
        origin: 'https://evil.example',
        'x-requested-with': 'SweetSync',
      },
    })
    const res = validateCsrfRequest(req)
    expect(res.ok).toBe(false)
  })

  it('blocks POST requests missing anti-CSRF header', () => {
    const req = new Request('https://sweetsync-frontend-production.up.railway.app/api/proxy?action=login', {
      method: 'POST',
      headers: {
        'sec-fetch-site': 'same-origin',
        origin: 'https://sweetsync-frontend-production.up.railway.app',
      },
    })
    const res = validateCsrfRequest(req)
    expect(res.ok).toBe(false)
  })
})

describe('handlePhpApiProxy', () => {
  it('forwards Cookie, preserves multipart FormData boundary, and rewrites multiple Set-Cookie headers', async () => {
    const mockFetch = vi.fn(
      async (input: string | URL | Request, init?: RequestInit) => {
        expect(String(input)).toBe(
          'http://sweetsync.railway.internal/api.php?action=variant_photo_upload',
        )
        const sentHeaders = new Headers(init?.headers)
        expect(sentHeaders.get('cookie')).toBe('PHPSESSID=session42')
        expect(sentHeaders.get('host')).toBeNull()
        expect(sentHeaders.get('content-type')).toContain(
          'multipart/form-data; boundary=---test',
        )
        expect(sentHeaders.get('x-forwarded-proto')).toBe('https')

        const upstreamHeaders = new Headers({
          'content-type': 'application/json; charset=utf-8',
          'content-encoding': 'gzip',
          'access-control-allow-origin':
            'https://sweetsync-frontend-production.up.railway.app',
        })
        upstreamHeaders.append(
          'set-cookie',
          'PHPSESSID=rotated99; path=/; Domain=sweetsync-production.up.railway.app; HttpOnly; SameSite=None',
        )
        return new Response(
          JSON.stringify({
            success: true,
            photo_url:
              'https://sweetsync-production.up.railway.app/uploads/products/var-1.jpg',
          }),
          {
            status: 200,
            headers: upstreamHeaders,
          },
        )
      },
    )

    const multipartPayload =
      '-----test\r\nContent-Disposition: form-data; name="variant_id"\r\n\r\n5\r\n-----test--\r\n'
    const req = new Request(
      'http://0.0.0.0:3000/api/proxy?action=variant_photo_upload',
      {
        method: 'POST',
        headers: {
          host: 'sweetsync-frontend-production.up.railway.app',
          'x-forwarded-proto': 'https',
          'sec-fetch-site': 'same-origin',
          origin: 'https://sweetsync-frontend-production.up.railway.app',
          'x-requested-with': 'SweetSync',
          cookie: 'PHPSESSID=session42',
          'content-type': 'multipart/form-data; boundary=---test',
        },
        body: multipartPayload,
      },
    )

    const response = await handlePhpApiProxy(req, {
      env: {
        NODE_ENV: 'production',
        PHP_API_URL: 'http://sweetsync.railway.internal/api.php',
      },
      fetchImpl: mockFetch,
    })

    expect(response.status).toBe(200)
    expect(response.headers.get('content-encoding')).toBeNull()
    expect(response.headers.get('access-control-allow-origin')).toBeNull()
    expect(response.headers.getSetCookie()).toEqual([
      'PHPSESSID=rotated99; Path=/; HttpOnly; Secure; SameSite=Lax',
    ])
    const json = await response.json()
    expect(json.success).toBe(true)
  })

  it('rejects invalid action names', async () => {
    const req = new Request('http://localhost:3000/api/proxy?action=../etc/passwd')
    const response = await handlePhpApiProxy(req, {
      env: { NODE_ENV: 'development' },
    })
    expect(response.status).toBe(400)
  })
})
