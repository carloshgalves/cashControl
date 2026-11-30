// TEST FIXTURE ONLY. Never used as the normal Worker entrypoint.
import app from '../../src/worker.ts';
import type { WorkerBindings } from '../../src/backend/auth/worker-auth.ts';
import type { ExecutionContext } from '@cloudflare/workers-types';

type Env = WorkerBindings & { A2_FIXTURE_KEY: string };
// Local fixture uses a separate ephemeral mailbox table, not production schema.
export default {
 async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  if (url.origin !== 'http://127.0.0.1:8787' || env.BETTER_AUTH_URL !== url.origin ||
      !env.A2_FIXTURE_KEY || env.A2_FIXTURE_KEY.length < 32) {
    return new Response(null, {status:404});
  }
  if (url.pathname.startsWith('/__a2_fixture/')) {
    if (request.method !== 'POST' || request.headers.get('x-fixture-key') !== env.A2_FIXTURE_KEY)
      return new Response(null,{status:404});
    const body = await request.json() as {email?:string; token?:string};
    if (url.pathname === '/__a2_fixture/mailbox') {
      if (!body.email?.endsWith('@example.test')) return new Response(null,{status:400});
      const rows = await env.DB.prepare('SELECT url FROM a2_test_mailbox WHERE recipient=? ORDER BY id DESC')
        .bind(body.email).all();
      return Response.json(rows.results, {headers:{'cache-control':'no-store'}});
    }
    if (url.pathname === '/__a2_fixture/expire') {
      // Expire only fixture tokens. All user accounts are synthetic.
      const result=await env.DB.prepare('UPDATE verification SET expiresAt=0 WHERE identifier=?')
        .bind('reset-password:'+body.token).run();
      return Response.json({changed:result.meta.changes});
    }
    if (url.pathname === '/__a2_fixture/expire-sessions') {
      if (!body.email?.endsWith('@example.test')) return new Response(null,{status:400});
      await env.DB.prepare('UPDATE session SET expiresAt=0 WHERE userId=(SELECT id FROM user WHERE email=?)')
        .bind(body.email).run();
      return Response.json({ok:true});
    }
    return new Response(null,{status:404});
  }
  const fixtureMailer = { async fetch(mail: Request): Promise<Response> {
    const message = await mail.json() as {to:string;url:string;kind:string};
    if (!message.to.endsWith('@example.test') || message.kind !== 'password_reset')
      return new Response(null,{status:400});
    await env.DB.prepare('INSERT INTO a2_test_mailbox(recipient,url) VALUES(?,?)')
      .bind(message.to,message.url).run();
    return new Response(null,{status:204});
  }};
  const injected = {...env, PASSWORD_RECOVERY_MAILER: fixtureMailer};
  return app.fetch(request,injected,ctx);
 }
};
