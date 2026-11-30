// Real Better Auth + Wrangler local D1. No real email or data. Never print response bodies or tokens.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
const BASE=process.argv.includes('--disabled')?'http://127.0.0.1:8788':'http://127.0.0.1:8787';
const KEY=process.env.A2_FIXTURE_KEY;
assert(KEY && KEY.length>=32,'Missing disposable test fixture key');
const tag=randomUUID().slice(0,8), user='a2-alice-'+tag+'@example.test',
 bob='a2-bob-'+tag+'@example.test', unknown='a2-none-'+tag+'@example.test';
const old='A2!Old-'+randomUUID(), next='A2!New-'+randomUUID(), other='A2!Other-'+randomUUID();
async function call(path,{body,method=body===undefined?'GET':'POST',cookie,origin=BASE,headers={}}={}){
 const h={origin,...headers}; if(cookie)h.cookie=cookie;
 if(body!==undefined)h['content-type']='application/json';
 const response=await fetch(BASE+path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body),redirect:'manual'});
 const data=await response.json().catch(()=>null);
 return {status:response.status,data,cookie:(response.headers.getSetCookie?.()??[]).map(x=>x.split(';',1)[0]).join('; ')};
}
function check(r,code,label){if(r.status!==code)throw Error(label+': expected '+code+' got '+r.status);return r;}
const fixture=(path,body)=>call('/__a2_fixture/'+path,{body,headers:{'x-fixture-key':KEY}});
async function mailbox(email,count){
 for(let i=0;i<60;i++){
  const r=check(await fixture('mailbox',{email}),200,'mailbox');
  if(r.data.length>=count)return r.data;
  await sleep(100);
 }
 throw Error('expected recovery mail not delivered to fixture');
}
async function login(email,password){return call('/api/auth/sign-in/email',{body:{email,password}});}
const requestReset=email=>call('/api/auth/request-password-reset',{body:{email,redirectTo:BASE+'/reset-password'}});
const reset=(token,newPassword=next)=>call('/api/auth/reset-password',{body:{token,newPassword}});
async function main(){
 let ready=false;
 for(let i=0;i<90;i++){try{if((await call('/api/accounts')).status===401){ready=true;break;}}catch{}await sleep(500);}
 assert(ready,'Worker not ready');
 if(process.argv.includes('--disabled')){
  check(await requestReset(user),404,'default disabled request');
  check(await reset('invalid'),404,'default disabled reset');
  console.log('A2_RECOVERY_DISABLED_BY_DEFAULT_PASS');
  return;
 }
 for(const [email,password,name] of [[user,old,'Synthetic Alice'],[bob,other,'Synthetic Bob']])
  check(await call('/api/auth/sign-up/email',{body:{email,password,name}}),200,'sign up');
 const a=check(await login(user,old),200,'Alice login').cookie;
 const a2=check(await login(user,old),200,'Alice second session').cookie;
 const b=check(await login(bob,other),200,'Bob login').cookie;
 assert(a&&a2&&b&&a!==a2,'Distinct real cookies expected');
 check(await call('/api/accounts',{cookie:a,body:{idempotencyKey:'a2-'+tag+'-wallet',name:'Synthetic wallet',
  kind:'general',funding:{mode:'external',amount:'100.25'}}}),201,'create Alice balance');
 const existent=check(await requestReset(user),200,'request existing account');
 const missing=check(await requestReset(unknown),200,'request unknown account');
 assert.deepEqual(existent.data,missing.data,'Recovery response differs by existence');
 const sent=await mailbox(user,1);
 check(await fixture('mailbox',{email:unknown}),200,'unknown mailbox');
 assert.equal((await fixture('mailbox',{email:unknown})).data.length,0,'Unknown user received mail');
 const link=new URL(sent[0].url);
 assert.equal(link.origin,BASE);assert.equal(link.pathname,'/reset-password');assert.equal(link.search,'');
 const token=new URLSearchParams(link.hash.slice(1)).get('token');
 assert(token,'Missing recovery token in protected mail');
 assert(!JSON.stringify(existent.data).includes(token),'Token returned by public API');
 check(await call('/__a2_fixture/mailbox',{body:{email:user}}),404,'test mailbox protected');
 const invalid=await reset('not-a-valid-reset-token');assert(invalid.status>=400&&invalid.status<500,'Invalid token accepted');
 const bad=await call('/api/auth/reset-password',{body:{token,newPassword:next},origin:'https://evil.invalid'});
 assert.equal(bad.status,403,'Cross-origin reset rejected');
 check(await reset(token),200,'valid reset');
 for(const c of [a,a2])check(await call('/api/accounts',{cookie:c}),401,'revoke old Alice session');
 check(await call('/api/accounts',{cookie:b}),200,'Bob unaffected');
 const replay=await reset(token,'A2!Replay-'+randomUUID());
 assert(replay.status>=400&&replay.status<500,'Reset replay accepted');
 const oldLogin=await login(user,old);assert(oldLogin.status>=400&&oldLogin.status<500&&oldLogin.status!==429,'Old password rejection not established');
 const fresh=check(await login(user,next),200,'new password login').cookie;
 const records=check(await call('/api/accounts',{cookie:fresh}),200,'financial data retained').data;
 assert.equal(records.accounts.length,1);assert.equal(records.accounts[0].balanceCents,10025);
 // Exercise a second native reset token expired in the disposable database.
 check(await requestReset(user),200,'request expiring token');
 const second=new URL((await mailbox(user,2))[0].url);
 const expiredToken=new URLSearchParams(second.hash.slice(1)).get('token');
 assert(expiredToken && expiredToken!==token,'Expected distinct new reset token');
 const expireResult=check(await fixture('expire',{token:expiredToken}),200,'expire fixture reset token');
 assert.equal(expireResult.data.changed,1,'Reset token row not expired');
 const expired=await reset(expiredToken,'A2!Expired-'+randomUUID());
 assert(expired.status>=400&&expired.status<500&&expired.status!==429,'Expired token rejection not established');
 check(await call('/api/accounts',{cookie:fresh}),200,'expired reset must not revoke valid session');
 console.log('A2_EXPIRED_RESET_TOKEN_PASS');
 // Explicit expiry against the persisted session, then verify the financial boundary.
 check(await fixture('expire-sessions',{email:user}),200,'expire fixture session');
 check(await call('/api/accounts',{cookie:fresh}),401,'expired session rejected');
 check(await call('/api/accounts',{cookie:b}),200,'Bob unaffected by expiry');
 console.log('A2_NON_ENUMERATION_AND_PRIVATE_DELIVERY_PASS');
 console.log('A2_RESET_REPLAY_CSRF_AND_SESSION_REVOCATION_PASS');
 console.log('A2_EXPIRED_SESSION_AND_FINANCIAL_CONTINUITY_PASS');
}
main().catch(e=>{console.error('A2_TEST_FAILED:',String(e.message).slice(0,180));process.exitCode=1;});
