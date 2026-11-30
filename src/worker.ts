import { Hono } from 'hono';
import type { FinancialDatabase } from './backend/accounts/accounts.ts';
import { handleFinancialHttp } from './backend/http/accounts-handler.ts';
import { configuredOrigin, createWorkerAuth, passwordRecoveryEnabled, type WorkerBindings } from './backend/auth/worker-auth.ts';

const app = new Hono<{ Bindings: WorkerBindings }>();

// Same-origin only: avoids bypassing Better Auth trustedOrigins and our own
// strict Origin policy. We deliberately do not enable wildcard CORS.
app.use('/api/*', async (c, next) => {
  let origin: string;
  try { origin = configuredOrigin(c.env); }
  catch { return c.json({ error: 'UNAVAILABLE' }, 503, { 'cache-control': 'no-store' }); }
  if (new URL(c.req.url).origin !== origin) {
    return c.json({ error: 'FORBIDDEN_ORIGIN' }, 403, { 'cache-control': 'no-store' });
  }
  await next();
});

app.all('/api/auth/*', (c) => {
  const path = new URL(c.req.url).pathname;
  const recoveryRoute = /^\/api\/auth\/(?:request-password-reset|reset-password)(?:\/|$)/.test(path);
  if (recoveryRoute) {
    const headers = { 'cache-control': 'no-store' };
    if (!passwordRecoveryEnabled(c.env)) {
      return c.json({ error: 'NOT_FOUND' }, 404, headers);
    }
    // The future SPA submits the fragment token in the POST body. No GET
    // callback or token-bearing URL is needed for this application.
    if (path !== '/api/auth/request-password-reset' && path !== '/api/auth/reset-password') {
      return c.json({ error: 'NOT_FOUND' }, 404, headers);
    }
    if (c.req.method !== 'POST') {
      return c.json({ error: 'METHOD_NOT_ALLOWED' }, 405, headers);
    }
    // Better Auth's CSRF policy for requests without session cookies is not
    // necessarily the same as the financial API's strict Origin boundary.
    if (c.req.header('origin') !== configuredOrigin(c.env)) {
      return c.json({ error: 'FORBIDDEN_ORIGIN' }, 403, headers);
    }
  }
  return createWorkerAuth(c.env, promise => c.executionCtx.waitUntil(promise)).handler(c.req.raw);
});

// These are the ONLY financial endpoints. There is no unprotected wildcard.
// Actual ownership comes from Better Auth's database-backed getSession, not
// from x-user-id, body.ownerId, or a resource ID supplied in the URL.
app.all('/api/accounts', async (c) => {
  const auth = createWorkerAuth(c.env);
  return handleFinancialHttp(
    c.req.raw,
    c.env.DB as unknown as FinancialDatabase,
    async (headers) => auth.api.getSession({ headers, query: { disableCookieCache: true } }),
    configuredOrigin(c.env),
  );
});
app.all('/api/accounts/:accountId', async (c) => {
  const auth = createWorkerAuth(c.env);
  return handleFinancialHttp(
    c.req.raw,
    c.env.DB as unknown as FinancialDatabase,
    async (headers) => auth.api.getSession({ headers, query: { disableCookieCache: true } }),
    configuredOrigin(c.env),
  );
});

// Use the same verified-session boundary as the account endpoints.
for (const path of ['/api/movements', '/api/movements/:movementId', '/api/movements/:movementId/refund-eligibility']) {
  app.all(path, (c) => {
    const auth = createWorkerAuth(c.env);
    return handleFinancialHttp(
      c.req.raw,
      c.env.DB as unknown as FinancialDatabase,
      async (headers) => auth.api.getSession({ headers, query: { disableCookieCache: true } }),
      configuredOrigin(c.env),
    );
  });
}

// Upcoming bills and confirmed partial/full settlements reuse Better Auth sessions.
for (const path of ['/api/obligations', '/api/obligations/:obligationId', '/api/obligations/:obligationId/payments']) {
  app.all(path, (c) => {
    const auth = createWorkerAuth(c.env);
    return handleFinancialHttp(
      c.req.raw,
      c.env.DB as unknown as FinancialDatabase,
      async (headers) => auth.api.getSession({ headers, query: { disableCookieCache: true } }),
      configuredOrigin(c.env),
    );
  });
}

// Internal transfers are one atomic event across two accounts of the same user.
// The session, CSRF and owner checks are shared with the existing financial API.
for (const path of ['/api/transfers', '/api/transfers/:transferId']) {
  app.all(path, (c) => {
    const auth = createWorkerAuth(c.env);
    return handleFinancialHttp(
      c.req.raw,
      c.env.DB as unknown as FinancialDatabase,
      async (headers) => auth.api.getSession({ headers, query: { disableCookieCache: true } }),
      configuredOrigin(c.env),
    );
  });
}

// Compensating events use the same verified Better Auth session and CSRF boundary.
for (const path of [
  '/api/refunds', '/api/refunds/:refundId', '/api/obligations/:obligationId/cancel',
]) {
  app.all(path, (c) => {
    const auth = createWorkerAuth(c.env);
    return handleFinancialHttp(
      c.req.raw,
      c.env.DB as unknown as FinancialDatabase,
      async (headers) => auth.api.getSession({ headers, query: { disableCookieCache: true } }),
      configuredOrigin(c.env),
    );
  });
}

// G2: append-only renegotiation, replacement installments and linked cash settlements.
for(const path of ['/api/renegotiations','/api/renegotiations/:agreementId','/api/renegotiations/:agreementId/payments']){
  app.all(path,c=>{
    const auth=createWorkerAuth(c.env);
    return handleFinancialHttp(c.req.raw,c.env.DB as unknown as FinancialDatabase,
      async headers=>auth.api.getSession({headers,query:{disableCookieCache:true}}),
      configuredOrigin(c.env));
  });
}

// Owner-scoped G1 loans and principal repayments are real cash asset transfers,
// but never salaries, ordinary income, or speculative receivables in bank balances.
for(const path of ['/api/loans','/api/loans/:loanId','/api/loans/:loanId/repayments']){
  app.all(path,c=>{
    const auth=createWorkerAuth(c.env);
    return handleFinancialHttp(c.req.raw,c.env.DB as unknown as FinancialDatabase,
      async headers=>auth.api.getSession({headers,query:{disableCookieCache:true}}),
      configuredOrigin(c.env));
  });
}

// Read-only consolidated dashboard: same verified Better Auth session boundary.
app.all('/api/dashboard', (c) => {
  const auth = createWorkerAuth(c.env);
  return handleFinancialHttp(
    c.req.raw,
    c.env.DB as unknown as FinancialDatabase,
    async (headers) => auth.api.getSession({ headers, query: { disableCookieCache: true } }),
    configuredOrigin(c.env),
  );
});

// Paginated financial trail and in-app D-10/D-5 warnings.
for (const path of ['/api/timeline', '/api/alerts']) {
  app.all(path, (c) => {
    const auth = createWorkerAuth(c.env);
    return handleFinancialHttp(
      c.req.raw, c.env.DB as unknown as FinancialDatabase,
      async (headers) => auth.api.getSession({ headers, query: { disableCookieCache: true } }),
      configuredOrigin(c.env),
    );
  });
}


for(const path of [
 '/api/intentions','/api/intentions/:intentionId','/api/intentions/:intentionId/events',
 '/api/planning-summary',
 '/api/planning/simulate',
 '/api/planning/potential',
]){
 app.all(path,c=>{
  const auth=createWorkerAuth(c.env);
  return handleFinancialHttp(c.req.raw,c.env.DB as unknown as FinancialDatabase,
   async headers=>auth.api.getSession({headers,query:{disableCookieCache:true}}),
   configuredOrigin(c.env));
 });
}

// Private, read-only XLSX/PDF export: identical verified Better Auth boundary.
app.all('/api/reports/export', (c) => {
  const auth = createWorkerAuth(c.env);
  return handleFinancialHttp(
    c.req.raw, c.env.DB as unknown as FinancialDatabase,
    async (headers) => auth.api.getSession({ headers, query: { disableCookieCache: true } }),
    configuredOrigin(c.env),
  );
});

// Cards, immutable purchases and cycle-derived invoices all share verified auth.
for(const path of [
 '/api/cards','/api/cards/:cardId',
 '/api/cards/:cardId/purchases','/api/cards/:cardId/purchases/:purchaseId',
 '/api/cards/:cardId/invoices','/api/cards/:cardId/invoices/:cycle',
 '/api/cards/:cardId/invoices/:cycle/payments',
 '/api/cards/:cardId/invoices/:cycle/reconciliation',
]){
 app.all(path,(c)=>{
  const auth=createWorkerAuth(c.env);
  return handleFinancialHttp(c.req.raw,c.env.DB as unknown as FinancialDatabase,
   async headers=>auth.api.getSession({headers,query:{disableCookieCache:true}}),
   configuredOrigin(c.env));
 });
}

for(const path of ['/api/works','/api/works/:workId','/api/works/:workId/states','/api/works/:workId/movements','/api/work-movements/available']){
 app.all(path,c=>{
  const auth=createWorkerAuth(c.env);
  return handleFinancialHttp(c.req.raw,c.env.DB as unknown as FinancialDatabase,
   async headers=>auth.api.getSession({headers,query:{disableCookieCache:true}}),configuredOrigin(c.env));
 });
}
for(const path of [
 '/api/income-sources/:sourceId/salary-revisions',
 '/api/income-sources/:sourceId/expectations/:occurrenceKey/salary/withholdings',
 '/api/obligations/:obligationId/withholdings',
 '/api/income-sources/:sourceId/expectations/:occurrenceKey/salary',
 '/api/income-sources','/api/income-sources/:sourceId',
 '/api/income-sources/:sourceId/expectations',
 '/api/income-sources/:sourceId/expectations/:occurrenceKey/events',
 '/api/income-sources/:sourceId/expectations/:occurrenceKey/receipts',
 '/api/income-calendar','/api/income-receipts/available',
]){
 app.all(path,c=>{
  const auth=createWorkerAuth(c.env);
  return handleFinancialHttp(c.req.raw,c.env.DB as unknown as FinancialDatabase,
    async headers=>auth.api.getSession({headers,query:{disableCookieCache:true}}),
    configuredOrigin(c.env));
 });
}
app.notFound((c) => c.json({ error: 'NOT_FOUND' }, 404));
export default app;
