import { isIP } from 'node:net'

export type ClientDevice = {
  browser: string
  operatingSystem: string
  deviceClass: 'desktop' | 'mobile' | 'tablet' | 'bot' | 'unknown'
}

export type LoginObservation = ClientDevice & {
  ipAddress: string
  countryCode: string | null
  region: string | null
  city: string | null
}

function validIp(candidate: string | null): string | null {
  if (!candidate) return null
  const value = candidate.trim()
  if (!isIP(value)) return null
  return value.toLowerCase().startsWith('::ffff:') ? value.slice(7) : value
}

/**
 * Production has exactly one edge hop: Traefik connects directly to Next.js.
 * Traefik appends its observed peer to X-Forwarded-For, so the rightmost value
 * is the only value a public caller cannot place before our proxy. If another
 * trusted proxy is added, this rule and its deployment test must change too.
 */
export function clientIp(request: Request): string | null {
  const forwarded = request.headers.get('x-forwarded-for')
  if (forwarded) {
    const chain = forwarded.split(',')
    const observed = validIp(chain.at(-1) ?? null)
    if (observed) return observed
  }
  return validIp(request.headers.get('x-real-ip'))
}

export function describeDevice(userAgent: string | null): ClientDevice {
  const ua = (userAgent ?? '').slice(0, 512)
  const browser = /Edg\//i.test(ua) ? 'Edge'
    : /(?:Chrome|CriOS)\//i.test(ua) ? 'Chrome'
      : /Firefox\//i.test(ua) ? 'Firefox'
        : /Safari\//i.test(ua) && /Version\//i.test(ua) ? 'Safari'
          : /bot|crawler|spider|slurp/i.test(ua) ? 'Bot'
            : 'Unknown'
  const operatingSystem = /Windows NT/i.test(ua) ? 'Windows'
    : /Android/i.test(ua) ? 'Android'
      : /(?:iPhone|iPad|iPod)/i.test(ua) ? 'iOS/iPadOS'
        : /Mac OS X/i.test(ua) ? 'macOS'
          : /Linux/i.test(ua) ? 'Linux'
            : 'Unknown'
  const deviceClass: ClientDevice['deviceClass'] = /bot|crawler|spider|slurp/i.test(ua) ? 'bot'
    : /iPad|Tablet/i.test(ua) ? 'tablet'
      : /Mobile|iPhone|Android/i.test(ua) ? 'mobile'
        : ua ? 'desktop' : 'unknown'
  return { browser, operatingSystem, deviceClass }
}

export function observationFrom(request: Request): LoginObservation | null {
  const ipAddress = clientIp(request)
  if (!ipAddress) return null
  return {
    ipAddress,
    // The current edge does not authoritatively supply location headers. Keep
    // these nullable rather than trusting caller-controlled values; an
    // authorised operator can resolve the retained IP when investigating.
    countryCode: null,
    region: null,
    city: null,
    ...describeDevice(request.headers.get('user-agent')),
  }
}
