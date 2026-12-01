import '@tanstack/react-start/server-only'

/**
 * Same-origin reverse proxy for the SweetSync PHP backend (`api.php`).
 *
 * Why this exists:
 * - In Railway production, the TanStack Start frontend and PHP backend live on
 *   different `.up.railway.app` subdomains, which browsers treat as cross-site
 *   (because `up.railway.app` is on the Public Suffix List).
 * - Modern browsers (especially Firefox ETP and Safari) block or strip
 *   third-party `PHPSESSID` cookies on cross-site requests even with
 *   `SameSite=None; Secure`.
 * - Routing all browser API calls through `/api/proxy?action=...` makes
 *   `PHPSESSID` a first-party, same-origin `HttpOnly; SameSite=Lax` cookie on
 *   the frontend origin while keeping the existing PHP backend and Railway
 *   Volume photo uploads completely intact.
 */

const ALLOWED_METHODS = new Set(['GET', 'POST', 'HEAD'])
const ACTION_PATTERN = /^[a-z][a-z0-9_]{0,63}$/
const MAX_PROXY_BODY_BYTES = 10 * 1024 * 1024 // 10 MB cap (well above 2 MB photo limit)
const UPSTREAM_TIMEOUT_MS = 30_000
const CSRF_HEADER_NAME = 'x-requested-with'
const CSRF_HEADER_VALUE = 'SweetSync'

const FORWARDED_REQUEST_HEADERS = [
  'accept',
  'accept-language',
  'content-type',
  'cookie',
  'user-agent',
] as const

const STRIPPED_RESPONSE_HEADERS = new Set([
  'access-control-allow-credentials',
  'access-control-allow-headers',
  'access-control-allow-methods',
  'access-control-allow-origin',
  'access-control-expose-headers',
  'access-control-max-age',
  'connection',
  'content-encoding',
  'content-length',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'set-cookie',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

const LOCAL_DEV_DEFAULT_PHP_API_URL = 'http://localhost/sweetsync-api/api.php'

function jsonError(message: string, status: number, extraHeaders?: HeadersInit): Response {
  const headers = new Headers(extraHeaders)
  headers.set('content-type', 'application/json; charset=utf-8')
  headers.set('cache-control', 'no-store, private')
  return new Response(JSON.stringify({ success: false, message }), {
    status,
    headers,
  })
}

/**
 * Resolves the single trusted PHP backend `api.php` URL from server-only
 * environment variables. Never allows client-controlled destination overrides.
 */
export function resolvePhpApiUrl(
  env: Record<string, string | undefined> = process.env,
): URL | null {
  const configured = env.PHP_API_URL?.trim()
  const isProd = env.NODE_ENV === 'production'
  const raw =
    configured || (isProd ? '' : env.LOCAL_PHP_API_URL?.trim() || LOCAL_DEV_DEFAULT_PHP_API_URL)

  if (!raw) return null

  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return null
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null
  }
  if (!parsed.hostname) {
    return null
  }

  if (parsed.pathname === '' || parsed.pathname === '/') {
    parsed.pathname = '/api.php'
  }
  parsed.search = ''
  parsed.hash = ''
  return parsed
}

export function getEffectiveProto(request: Request): 'https' | 'http' {
  const forwarded = request.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
    .toLowerCase()
  if (forwarded === 'https' || forwarded === 'http') {
    return forwarded
  }
  return new URL(request.url).protocol === 'https:' ? 'https' : 'http'
}

function getEffectiveHost(request: Request): string {
  const forwardedHost = request.headers
    .get('x-forwarded-host')
    ?.split(',')[0]
    ?.trim()
  if (forwardedHost) return forwardedHost
  const host = request.headers.get('host')?.trim()
  if (host) return host
  return new URL(request.url).host
}

function getAllowedFrontendOrigins(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): Set<string> {
  const origins = new Set<string>()
  const proto = getEffectiveProto(request)
  const host = getEffectiveHost(request)
  if (host) {
    origins.add(`${proto}://${host}`.toLowerCase())
  }

  try {
    origins.add(new URL(request.url).origin.toLowerCase())
  } catch {
    // ignore malformed request URL
  }

  const configuredOrigins = env.PUBLIC_APP_ORIGIN?.trim()
  if (configuredOrigins) {
    for (const item of configuredOrigins.split(',')) {
      const trimmed = item.trim()
      if (!trimmed) continue
      try {
        origins.add(new URL(trimmed).origin.toLowerCase())
      } catch {
        // ignore invalid configured origin
      }
    }
  }

  return origins
}

/**
 * Defense-in-depth CSRF check for state-changing requests (`POST`).
 * Enforces same-origin Sec-Fetch-Site / Origin / Referer and custom header.
 */
export function validateCsrfRequest(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): { ok: true } | { ok: false; message: string } {
  const method = request.method.toUpperCase()
  if (method === 'GET' || method === 'HEAD') {
    return { ok: true }
  }

  const secFetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase()
  if (secFetchSite && secFetchSite !== 'same-origin') {
    return { ok: false, message: 'Cross-site request blocked.' }
  }

  const allowedOrigins = getAllowedFrontendOrigins(request, env)
  const origin = request.headers.get('origin')?.trim()
  if (origin) {
    try {
      const normalized = new URL(origin).origin.toLowerCase()
      if (!allowedOrigins.has(normalized)) {
        return { ok: false, message: 'Untrusted request origin.' }
      }
    } catch {
      return { ok: false, message: 'Invalid request origin.' }
    }
  } else {
    const referer = request.headers.get('referer')?.trim()
    if (referer) {
      try {
        const refOrigin = new URL(referer).origin.toLowerCase()
        if (!allowedOrigins.has(refOrigin)) {
          return { ok: false, message: 'Untrusted request referer.' }
        }
      } catch {
        return { ok: false, message: 'Invalid request referer.' }
      }
    }
  }

  const customHeader = request.headers.get(CSRF_HEADER_NAME)?.trim()
  if (customHeader !== CSRF_HEADER_VALUE) {
    return {
      ok: false,
      message: 'Missing required anti-CSRF request header.',
    }
  }

  return { ok: true }
}

/**
 * Rewrites an upstream PHP `Set-Cookie` header so the cookie belongs cleanly
 * to the frontend origin as a first-party host-only cookie:
 * - Strips any upstream `Domain=...` attribute
 * - Normalizes `Path=/`
 * - Preserves `Expires`, `Max-Age`, and `HttpOnly` (and ensures `HttpOnly` on `PHPSESSID`)
 * - Applies `Secure` if and only if the browser-to-frontend request is HTTPS
 * - Enforces `SameSite=Lax`
 */
export function rewriteSetCookie(rawCookie: string, isHttps: boolean): string {
  const segments = rawCookie.split(';')
  const nameValue = segments[0]?.trim() ?? ''
  if (!nameValue) return rawCookie

  const cookieName = nameValue.split('=')[0]?.trim().toLowerCase() ?? ''
  const isPhpSession = cookieName === 'phpsessid'

  const preservedAttrs: string[] = []
  let hasHttpOnly = false

  for (let i = 1; i < segments.length; i++) {
    const attr = segments[i]?.trim()
    if (!attr) continue
    const eqIndex = attr.indexOf('=')
    const key = (eqIndex === -1 ? attr : attr.slice(0, eqIndex))
      .trim()
      .toLowerCase()

    if (
      key === 'domain' ||
      key === 'path' ||
      key === 'samesite' ||
      key === 'secure' ||
      key === 'partitioned'
    ) {
      continue
    }

    if (key === 'httponly') {
      hasHttpOnly = true
      continue
    }

    preservedAttrs.push(attr)
  }

  const rebuilt = [nameValue, ...preservedAttrs, 'Path=/']
  if (hasHttpOnly || isPhpSession) {
    rebuilt.push('HttpOnly')
  }
  if (isHttps) {
    rebuilt.push('Secure')
  }
  rebuilt.push('SameSite=Lax')

  return rebuilt.join('; ')
}

function getUpstreamSetCookies(headers: Headers): string[] {
  if (typeof headers.getSetCookie === 'function') {
    return headers.getSetCookie()
  }
  const single = headers.get('set-cookie')
  return single ? [single] : []
}

export async function handlePhpApiProxy(
  request: Request,
  options?: {
    env?: Record<string, string | undefined>
    fetchImpl?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>
  },
): Promise<Response> {
  const env = options?.env ?? process.env
  const fetchImpl = options?.fetchImpl ?? fetch

  const method = request.method.toUpperCase()
  if (!ALLOWED_METHODS.has(method)) {
    return jsonError('Method not allowed.', 405, { Allow: 'GET, POST, HEAD' })
  }

  const csrf = validateCsrfRequest(request, env)
  if (!csrf.ok) {
    return jsonError(csrf.message, 403)
  }

  const incomingUrl = new URL(request.url)
  const action = incomingUrl.searchParams.get('action')?.trim() ?? ''
  if (!ACTION_PATTERN.test(action)) {
    return jsonError('Missing or invalid API action.', 400)
  }

  const targetBase = resolvePhpApiUrl(env)
  if (!targetBase) {
    console.error(
      '[SweetSync Proxy] PHP_API_URL is missing or invalid in production environment.',
    )
    return jsonError(
      'Server API proxy is not configured. Contact the administrator.',
      503,
    )
  }

  const targetUrl = new URL(targetBase.toString())
  incomingUrl.searchParams.forEach((value, key) => {
    targetUrl.searchParams.append(key, value)
  })

  const effectiveProto = getEffectiveProto(request)
  const isHttps = effectiveProto === 'https'

  // Forward only safe, explicit request headers (never Host, Origin, hop-by-hop)
  const upstreamHeaders = new Headers()
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name)
    if (value !== null) {
      upstreamHeaders.set(name, value)
    }
  }
  if (!upstreamHeaders.has('accept')) {
    upstreamHeaders.set('accept', 'application/json')
  }
  upstreamHeaders.set('x-forwarded-proto', effectiveProto)

  const forwardedFor = request.headers.get('x-forwarded-for')?.trim()
  if (forwardedFor) {
    upstreamHeaders.set('x-forwarded-for', forwardedFor)
  }

  let body: ArrayBuffer | undefined
  if (method === 'POST') {
    const declaredLength = Number(request.headers.get('content-length') ?? '0')
    if (Number.isFinite(declaredLength) && declaredLength > MAX_PROXY_BODY_BYTES) {
      return jsonError('Request payload is too large (max 10 MB).', 413)
    }
    const rawBuffer = await request.arrayBuffer()
    if (rawBuffer.byteLength > MAX_PROXY_BODY_BYTES) {
      return jsonError('Request payload is too large (max 10 MB).', 413)
    }
    if (rawBuffer.byteLength > 0) {
      body = rawBuffer
    }
  }

  const timeoutSignal = AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
  const signal =
    typeof AbortSignal.any === 'function'
      ? AbortSignal.any([request.signal, timeoutSignal])
      : timeoutSignal

  let upstreamResponse: Response
  try {
    upstreamResponse = await fetchImpl(targetUrl.toString(), {
      method,
      headers: upstreamHeaders,
      body,
      redirect: 'manual',
      signal,
    })
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown network error'
    console.error(`[SweetSync Proxy] Failed to reach PHP backend for action="${action}": ${reason}`)
    return jsonError(
      'Unable to reach the SweetSync API server. Please try again in a moment.',
      502,
    )
  }

  const responseHeaders = new Headers()
  upstreamResponse.headers.forEach((value, key) => {
    const lower = key.toLowerCase()
    if (STRIPPED_RESPONSE_HEADERS.has(lower)) return
    responseHeaders.append(key, value)
  })

  // Rewrite and append EVERY Set-Cookie header so PHPSESSID belongs to frontend origin
  for (const cookie of getUpstreamSetCookies(upstreamResponse.headers)) {
    responseHeaders.append('set-cookie', rewriteSetCookie(cookie, isHttps))
  }

  if (!responseHeaders.has('content-type')) {
    responseHeaders.set('content-type', 'application/json; charset=utf-8')
  }
  responseHeaders.set('cache-control', 'no-store, private')

  const responseBody =
    method === 'HEAD' ? null : await upstreamResponse.arrayBuffer()

  return new Response(responseBody, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  })
}
