/**
 * Express `trust proxy` for the global rate limiter (`req.ip`, see common/rate-limit.ts).
 *
 * Only a fixed hop count is ever trusted (never `true`): Render's proxy appends to X-Forwarded-For instead of
 * replacing it, so trusting the whole chain would let a client choose its own IP with a forged header. With N hops,
 * Express takes the N-th address from the right, which a client cannot influence.
 *
 * - TRUST_PROXY_HOPS set: that number of hops (integer 0..MAX_TRUST_PROXY_HOPS; 0 disables). Invalid values fail at boot.
 * - Unset on Render (Render sets RENDER=true on its services): 1 hop (Render's load balancer).
 * - Unset elsewhere (local development, direct connections): not trusted; `req.ip` is the socket address.
 */
export const MAX_TRUST_PROXY_HOPS = 5;

export function trustProxyHops(env: Record<string, string | undefined>): number {
  const raw = env.TRUST_PROXY_HOPS?.trim();
  if (raw === undefined || raw === '') return env.RENDER === 'true' ? 1 : 0;
  if (!/^\d+$/.test(raw) || Number(raw) > MAX_TRUST_PROXY_HOPS) {
    throw new Error(`TRUST_PROXY_HOPS must be an integer from 0 to ${MAX_TRUST_PROXY_HOPS}`);
  }
  return Number(raw);
}

/** Applies the hop count to an Express-based Nest app; nothing is changed when it is 0. */
export function applyTrustProxy(app: { set(setting: string, value: unknown): unknown }, env: Record<string, string | undefined>): number {
  const hops = trustProxyHops(env);
  if (hops > 0) app.set('trust proxy', hops);
  return hops;
}
