import { NextResponse } from 'next/server'
import { deleteSession } from '@/lib/auth/session'
import { publicOrigin, sameOrigin } from '@/lib/auth/origin'

export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return new Response('Invalid request origin.', { status: 403 })
  await deleteSession()
  return NextResponse.redirect(new URL('/login', publicOrigin(request)), 303)
}
