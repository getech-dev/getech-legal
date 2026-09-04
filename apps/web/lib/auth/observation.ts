import 'server-only'
import { database } from '@getech/database'
import { observationFrom } from './observation-data'

export { clientIp } from './observation-data'

export async function recordLoginObservation(userId: string, request: Request): Promise<void> {
  const observation = observationFrom(request)
  if (!observation) throw new Error('No validated proxy-observed client address')
  await database().query(
    `insert into pilot_login_observations
       (workspace_id, user_id, ip_address, browser, operating_system, device_class)
     select workspace_id, id, $2::inet, $3, $4, $5
       from pilot_users where id = $1`,
    [userId, observation.ipAddress, observation.browser, observation.operatingSystem, observation.deviceClass],
  )
}
