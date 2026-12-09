/**
 * Build-time switches that keep the stored Vercel deployment small.
 * Every stored deployment counts against the team's Deployment / Functions
 * Storage, so dead weight is multiplied by the number of deployments kept.
 */

/** Production runs on Neon: the embedded PGlite (~17 MB of wasm/data) is never loaded. */
export function slimPglite(env) {
  return env.VERCEL_ENV === "production" && Boolean(env.DATABASE_URL && env.DATABASE_URL.trim());
}
