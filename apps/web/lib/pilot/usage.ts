import 'server-only'
import { database } from '@getech/database'
import type { PilotSession } from '@/lib/auth/session'

/**
 * Count a research run against today. It does not refuse one.
 *
 * There used to be a per-workspace daily cap here: ten runs, chosen because
 * CourtListener allows 300 requests a day and a full run costs about thirty.
 * The arithmetic was right and the mechanism was wrong. A fixed number cannot
 * see what the shared CourtListener token has already spent on background jobs,
 * so it refused an eleventh run on a quiet day when the provider had plenty
 * left, and happily allowed a fourth on a busy one when the provider had
 * nothing. It was a guess at the real limit standing in front of the real
 * limit.
 *
 * The provider's own capacity is the constraint now, read live from
 * CourtListener and shown in the composer. `daily_research_limit` still exists
 * on the workspace row and is still written by the provisioning API; nothing
 * reads it. Do not reintroduce a cap here without a reason that the provider
 * reading cannot serve.
 *
 * The count itself stays: `pilot_usage_daily` is what the admin dashboard and
 * `scripts/pilot-report.mjs` read to say what the pilot actually did.
 */
export async function recordResearchRun(session: PilotSession): Promise<{ used: number }> {
  const result = await database().query(
    `insert into pilot_usage_daily (workspace_id, usage_date, research_runs, last_activity_at)
     values ($1, current_date, 1, now())
     on conflict (workspace_id, usage_date) do update
       set research_runs = pilot_usage_daily.research_runs + 1, last_activity_at = now()
     returning research_runs`,
    [session.workspaceId],
  )
  return { used: Number(result.rows[0]?.research_runs ?? 0) }
}

export async function recordPilotEvent(session: PilotSession, eventType: string, outcome: string, metadata: Record<string, string | number | boolean> = {}): Promise<void> {
  await database().query(
    `insert into pilot_audit_events (workspace_id, user_id, event_type, outcome, metadata) values ($1, $2, $3, $4, $5::jsonb)`,
    [session.workspaceId, session.userId, eventType, outcome, JSON.stringify(metadata)],
  )
}
