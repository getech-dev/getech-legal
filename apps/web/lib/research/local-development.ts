/** Explicit ephemeral preview only; never bypass durable storage in production. */
export function localResearchWithoutDatabase(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === 'development' && env.LOCAL_RESEARCH_DEV === 'true' &&
    env.PILOT_AUTH_ENABLED === 'false' && !env.DATABASE_URL
}
