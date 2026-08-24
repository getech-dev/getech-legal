export function publicOrigin(request: Request): string {
  const configured = process.env.APP_PUBLIC_ORIGIN
  if (configured) return new URL(configured).origin
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
  const host = forwardedHost || request.headers.get('host')
  const forwardedProtocol = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  const protocol = forwardedProtocol || new URL(request.url).protocol.replace(':', '')
  return host ? new URL(`${protocol}://${host}`).origin : new URL(request.url).origin
}

export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')
  if (!origin) return false
  // Production writes must not trust request-derived Host/X-Forwarded-Host.
  // The deployment must pin its canonical origin explicitly.
  if (process.env.NODE_ENV === 'production' && !process.env.APP_PUBLIC_ORIGIN) return false
  try {
    return new URL(origin).origin === publicOrigin(request)
  } catch {
    return false
  }
}
