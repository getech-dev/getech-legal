import { redirect } from 'next/navigation'
import { readSession } from '@/lib/auth/session'
import './login.css'

export const metadata = { title: 'Sign in' }

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await readSession()) redirect('/workspace?engine=legal')
  const { error } = await searchParams
  return (
    <main className="pilot-login">
      <section className="pilot-card" aria-labelledby="pilot-title">
        <div className="pilot-mark">G</div>
        <p className="pilot-kicker">Private pilot</p>
        <h1 id="pilot-title">Welcome to Getech</h1>
        <p className="pilot-copy">Legal work and research, grounded in verifiable authority.</p>
        <form action="/api/auth/login" method="post">
          <label htmlFor="username">Username</label>
          <input id="username" name="username" autoComplete="username" required maxLength={64} autoFocus />
          <label htmlFor="password">Password</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required maxLength={256} />
          {error && <p className="pilot-error" role="alert">The username or password is not correct.</p>}
          <button type="submit">Enter workspace</button>
        </form>
        <p className="pilot-note">Invitation-only evaluation · Activity and service health are monitored.</p>
      </section>
    </main>
  )
}
