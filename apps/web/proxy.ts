import { NextResponse, type NextRequest } from 'next/server'
import { PILOT_COOKIE } from '@/lib/auth/constants'

export function proxy(request: NextRequest) {
  if (process.env.PILOT_AUTH_ENABLED !== 'true') return NextResponse.next()
  const path = request.nextUrl.pathname
  if (path === '/login' || path === '/api/auth/login' || path === '/api/health') return NextResponse.next()
  if (!request.cookies.has(PILOT_COOKIE)) return NextResponse.redirect(new URL('/login', request.url))
  return NextResponse.next()
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] }
