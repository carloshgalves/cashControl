import { betterAuth } from 'better-auth';
import { withCloudflare } from 'better-auth-cloudflare';
import type { D1Database } from '@cloudflare/workers-types';

/** D1 and secrets must be injected by the Cloudflare Worker, never by the client. */
export type WorkerBindings = {
  DB: D1Database;
  BETTER_AUTH_URL: string;
  BETTER_AUTH_SECRET: string;
  ALLOW_SIGN_UP?: string;
  ENABLE_PASSWORD_RECOVERY?: string;
  PASSWORD_RECOVERY_MAILER?: { fetch(request: Request): Promise<Response> };
};

export function configuredOrigin(env: WorkerBindings): string {
  if (!env.BETTER_AUTH_URL || !env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 32) {
    throw new Error('Missing security configuration');
  }
  const base = new URL(env.BETTER_AUTH_URL);
  if (base.username || base.password || base.pathname !== '/' || base.search || base.hash) {
    throw new Error('Invalid auth base URL');
  }
  if (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(base.hostname))) {
    throw new Error('Auth base URL must use HTTPS outside of localhost');
  }
  return base.origin;
}

/** Recovery stays disabled without explicit opt-in AND a trusted service binding.
 * The service is not a user-controlled URL or public HTTP endpoint. */
export function passwordRecoveryEnabled(env: WorkerBindings): boolean {
  return env.ENABLE_PASSWORD_RECOVERY === 'true' &&
    typeof env.PASSWORD_RECOVERY_MAILER?.fetch === 'function';
}

type Defer = (promise: Promise<unknown>) => void;

async function deliverRecovery(
  mailer: NonNullable<WorkerBindings['PASSWORD_RECOVERY_MAILER']>,
  origin: string,
  email: string,
  token: string,
) {
  // A fixed same-origin SPA destination. The token remains in the fragment,
  // never in the initial HTTP request, and the future UI must clear it promptly.
  const link = new URL('/reset-password', origin);
  link.hash = new URLSearchParams({ token }).toString();
  const response = await mailer.fetch(new Request('https://recovery-mail.internal/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ to: email, kind: 'password_reset', url: link.href }),
  }));
  if (!response.ok) throw new Error('RECOVERY_DELIVERY_FAILED');
}

/** Better Auth owns password hashing, token issuance, sessions and revocation. */
export function createWorkerAuth(env: WorkerBindings, defer?: Defer) {
  const origin = configuredOrigin(env);
  return betterAuth({
    ...withCloudflare({
      d1Native: env.DB,
      // Default Cloudflare plugin settings require request.cf and collect
      // geolocation. Neither is needed for this financial application.
      autoDetectIpAddress: false,
      geolocationTracking: false,
    }, {
      baseURL: origin,
      secret: env.BETTER_AUTH_SECRET,
      trustedOrigins: [origin],
      emailAndPassword: {
        enabled: true,
        disableSignUp: env.ALLOW_SIGN_UP !== 'true',
        minPasswordLength: 12,
        maxPasswordLength: 128,
        autoSignIn: false,
        // Explicit, short-lived recovery token and revocation of all old sessions.
        resetPasswordTokenExpiresIn: 15 * 60,
        revokeSessionsOnPasswordReset: true,
        ...(passwordRecoveryEnabled(env) && defer ? {
          sendResetPassword: async ({ user, token }: { user: { email: string }; token: string }) => {
            // Never wait for the mailer in the public response or expose its error
            // (account enumeration). Keep execution alive on Workers.
            defer(deliverRecovery(env.PASSWORD_RECOVERY_MAILER!, origin, user.email, token)
              .catch(() => { console.warn('RECOVERY_DELIVERY_FAILED'); }));
          },
        } : {}),
      },
      session: { cookieCache: { enabled: false } },
      rateLimit: {
        enabled: true,
        storage: 'database',
        window: 60,
        max: 60,
        customRules: {
          '/sign-in/email': { window: 60, max: 5 },
          '/sign-up/email': { window: 3600, max: 3 },
          '/request-password-reset': { window: 60, max: 5 },
          '/reset-password': { window: 60, max: 5 },
        },
      },
      advanced: { useSecureCookies: origin.startsWith('https:') },
    }),
  });
}
