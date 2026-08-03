import 'server-only'
import { database } from '@getech/database'
import type { PilotSession } from '@/lib/auth/session'

export async function reserveResearchRun(session: PilotSession): Promise<{ allowed: true; used: number; limit: number } | { allowed: false; used: number; limit: number }> {
  if (session.dailyResearchLimit <= 0) return { allowed: false, used: 0, limit: 0 }
  const result = await database().query(
    `insert into pilot_usage_daily (workspace_id, usage_date, research_runs, last_activity_at)
     values ($1, current_date, 1, now())
     on conflict (workspace_id, usage_date) do update
       set research_runs = pilot_usage_daily.research_runs + 1, last_activity_at = now()
       where pilot_usage_daily.research_runs < $2
     returning research_runs`,
    [session.workspaceId, session.dailyResearchLimit],
  )
  if (result.rowCount) return { allowed: true, used: result.rows[0].research_runs, limit: session.dailyResearchLimit }
  const current = await database().query(`select research_runs from pilot_usage_daily where workspace_id = $1 and usage_date = current_date`, [session.workspaceId])
  return { allowed: false, used: current.rows[0]?.research_runs ?? 0, limit: session.dailyResearchLimit }
}

export async function recordPilotEvent(session: PilotSession, eventType: string, outcome: string, metadata: Record<string, string | number | boolean> = {}): Promise<void> {
  await database().query(
    `insert into pilot_audit_events (workspace_id, user_id, event_type, outcome, metadata) values ($1, $2, $3, $4, $5::jsonb)`,
    [session.workspaceId, session.userId, eventType, outcome, JSON.stringify(metadata)],
  )
}
