import { SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { ThrottlerModuleOptions } from '@nestjs/throttler';

const LOGIN_THROTTLE_KEY = 'loginThrottle';

/** Marks a route for the strict login limiter (per IP + email). */
export const LoginRateLimit = () => SetMetadata(LOGIN_THROTTLE_KEY, true);

const isLoginRoute = (ctx: ExecutionContext): boolean =>
  Reflect.getMetadata(LOGIN_THROTTLE_KEY, ctx.getHandler()) === true;

/**
 * - `default`: every route, 120 requests / minute per client IP.
 * - `login`: routes marked with @LoginRateLimit(), 5 attempts / minute per IP + email.
 * Exceeding either returns 429 `{ error: { code: "RATE_LIMITED" } }`.
 * In-memory storage: fine for one API instance; use a shared store (e.g. Redis) when scaling out.
 * Behind a reverse proxy, `req.ip` is the real client IP via Express `trust proxy` (fixed hop count, common/trust-proxy.ts).
 */
export const throttlerOptions: ThrottlerModuleOptions = {
  throttlers: [
    { name: 'default', ttl: 60_000, limit: 120 },
    {
      name: 'login',
      ttl: 60_000,
      limit: 5,
      skipIf: (ctx) => !isLoginRoute(ctx),
      getTracker: (req: Record<string, any>) => {
        const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        return `${req.ip}|${email}`;
      },
    },
  ],
};
