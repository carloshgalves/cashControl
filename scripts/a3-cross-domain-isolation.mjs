// A3: real Better Auth cookies + Workerd + disposable Wrangler/D1.
// No remote database, no third-party user data, no credentials in logs.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import {chromium} from 'playwright';
const BASE='http://127.0.0.1:8787',TAG=randomUUID().slice(0,8);
const marker='A3_PRIVATE_ONLY_ALICE_'+TAG;
const users=[
 {email:'a3-alice-'+TAG+'@example.test',password:'A3!Secure-'+randomUUID(),name:'A3 Alice'},
 {email:'a3-bob-'+TAG+'@example.test',password:'A3!Secure-'+randomUUID(),name:'A3 Bob'},
];
let assertions=0;
const unique=label=>'a3-'+label+'-'+randomUUID();
async function req(path,{method='GET',cookie,body,origin=BASE,headers={}}={}){
 const h={origin,...headers};
 if(cookie)h.cookie=cookie;
 if(body!==undefined)h['content-type']='application/json';
 const response=await fetch(BASE+path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body),redirect:'manual'});
 const bytes=Buffer.from(await response.arrayBuffer());
 const ct=response.headers.get('content-type')??'';
 let data=null;
 if(ct.includes('application/json')){
  try{data=JSON.parse(bytes.toString('utf8'));}catch{throw new Error('INVALID_JSON_RESPONSE_STATUS_'+response.status);}
 }
 return {status:response.status,data,bytes,headers:response.headers,
  cookies:(response.headers.getSetCookie?.()??[]).map(x=>x.split(';',1)[0]).join('; ')};
}
function status(r,code,what){
 assertions++;assert.equal(r.status,code,what+': status='+r.status+' code='+r.data?.error);
 return r;
}
function assertPrivate(r,what){
 assertions++;
 assert(![200,201,202,204].includes(r.status),what+': forbidden cross-tenant success '+r.status);
 assert(!r.bytes.includes(marker),what+': private marker leaked in error payload');
}
async function create(path,body,cookie){
 const r=await req(path,{method:'POST',cookie,body});
 status(r,201,'create '+path);
 return r.data;
}

async function browserIdentitySwitch(){
 // Use the SAME two Better Auth accounts as the API suite. This avoids signup
 // rate-limit interference and tests real cookie state in the browser.
 const APP='http://127.0.0.1:5173';
 let ready=false;
 for(let i=0;i<80;i++){
  try{if((await fetch(APP)).ok){ready=true;break;}}catch{}
  await pause(600);
 }
 assert(ready,'Local Vite preview not ready');
 const browser=await chromium.launch({headless:true});
 const context=await browser.newContext({
  viewport:{width:1366,height:900},locale:'pt-BR',timezoneId:'America/Fortaleza'
 });
 const page=await context.newPage();
 page.setDefaultTimeout(18000);
 const pageErrors=[];
 page.on('pageerror',error=>pageErrors.push(error.message));
 const login=async user=>{
  await page.getByLabel('E-mail').fill(user.email);
  await page.getByLabel('Senha').fill(user.password);
  await page.getByRole('button',{name:'Entrar com segurança'}).click();
  await page.getByRole('heading',{name:'Seu dinheiro tem um ritmo.'}).waitFor();
 };
 const logout=async()=>{
  await page.getByRole('button',{name:'Sair com segurança'}).last().click();
  await page.getByRole('button',{name:'Entrar com segurança'}).waitFor();
 };
 try{
  console.log('A3_BROWSER_STEP: OPEN_LOGIN_ALICE');
  await page.goto(APP,{waitUntil:'domcontentloaded'});
  await login(users[0]);
  console.log('A3_BROWSER_STEP: ALICE_LOGIN_COMPLETE');
  console.log('A3_BROWSER_STEP: OPEN_ALICE_ACCOUNTS');
  await page.getByRole('button',{name:'Minhas contas'}).click();
  await page.getByText('Conta '+marker).first().waitFor();
  console.log('A3_BROWSER_STEP: ALICE_ACCOUNTS_VISIBLE');
  console.log('A3_BROWSER_STEP: ALICE_LOGOUT');
  await logout();
  console.log('A3_BROWSER_STEP: BOB_LOGIN');
  await login(users[1]);
  console.log('A3_BROWSER_STEP: BOB_LOGIN_COMPLETE');
  console.log('A3_BROWSER_STEP: OPEN_BOB_ACCOUNTS');
  await page.getByRole('button',{name:'Minhas contas'}).click();
  assert.equal((await page.locator('body').innerText()).includes(marker),false,
   'Alice account name persisted in Bob DOM after session switch');
  const request=await page.request.get(APP+'/api/accounts');
  assert.equal(request.status(),200);
  assert.deepEqual((await request.json()).accounts,[],
   'Bob browser session may not access Alice records');
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false,
   'Switching users caused horizontal overflow at 390px');
  // Avoid exhausting Better Auth's shared sign-in throttle in a disposable CI
  // fixture: two API sign-ins + two browser sign-ins already exercise both
  // principals. Reload Bob on mobile to detect retained UI/session cache instead.
  console.log('A3_BROWSER_STEP: BOB_MOBILE_RELOAD');
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:'Seu dinheiro tem um ritmo.'}).waitFor();
  assert.equal((await page.locator('body').innerText()).includes(marker),false,
   'Alice private record returned after Bob mobile reload');
  const bobReload=await page.request.get(APP+'/api/accounts');
  assert.equal(bobReload.status(),200);
  assert.deepEqual((await bobReload.json()).accounts,[]);
  assert.deepEqual(pageErrors,[]);
  console.log('A3_BROWSER_SESSION_SWITCH_PASS');
 }finally{
  await context.close();
  await browser.close();
 }
}

async function main(){
 let ready=false;
 for(let i=0;i<90;i++){
  try{if((await req('/api/accounts')).status===401){ready=true;break;}}catch{}
  await pause(650);
 }
 assert(ready,'Disposable Workerd not ready');
 for(const u of users)status(await req('/api/auth/sign-up/email',{method:'POST',body:u}),200,'signup');
 const aliceLogin=status(await req('/api/auth/sign-in/email',{method:'POST',body:{email:users[0].email,password:users[0].password}}),200,'alice login');
 const bobLogin=status(await req('/api/auth/sign-in/email',{method:'POST',body:{email:users[1].email,password:users[1].password}}),200,'bob login');
 const alice=aliceLogin.cookies,bob=bobLogin.cookies;
 assert(alice&&bob&&alice!==bob,'Real user sessions must have distinct cookies');
 // All routes protected, even on unknown existing object IDs and POST-only plans.
 const anonPaths=['/api/accounts','/api/movements','/api/obligations','/api/cards','/api/loans',
  '/api/renegotiations','/api/income-sources','/api/intentions','/api/planning-summary',
  '/api/dashboard?from=2026-11-01&to=2027-02-28',
  '/api/timeline?from=2026-11-01&to=2027-02-28&asOf=2026-11-24',
  '/api/alerts?asOf=2026-11-24','/api/reports/export?format=xlsx&from=2026-11-01&to=2027-02-28&asOf=2026-11-24'];
 for(const path of anonPaths)status(await req(path),401,'anonymous '+path);
 for(const path of ['/api/planning/potential','/api/planning/simulate','/api/renegotiations'])
  status(await req(path,{method:'POST',body:{include:true}}),401,'anonymous POST '+path);
 status(await req('/api/accounts',{cookie:'better-auth.session_token=not-a-valid-session'}),401,'forged cookie');

 const wallet=(await create('/api/accounts',{
  idempotencyKey:unique('wallet'),name:'Conta '+marker,kind:'general',
  funding:{mode:'external',amount:'2000.00'},ownerId:'some-other-owner'},alice)).account;
 const accountId=wallet.accountId;
 const movement=(await create('/api/movements',{
  idempotencyKey:unique('incoming'),accountId,direction:'income',amount:'123.45',method:'pix',
  description:'Renda '+marker,occurredOn:'2026-11-20'},alice)).movement;
 const bill=(await create('/api/obligations',{
  idempotencyKey:unique('bill'),title:'Despesa '+marker,amount:'80.00',dueOn:'2026-12-20'},alice)).obligation;
 const card=(await create('/api/cards',{
  idempotencyKey:unique('card'),name:'Cartao '+marker,limit:'3000.00',closingDay:25,dueDay:5},alice)).card;
 await create('/api/cards/'+card.cardId+'/purchases',{
  idempotencyKey:unique('purchase'),title:'Compra '+marker,
  purchasedOn:'2026-11-19',total:'1500.00',installments:1},alice);
 await create('/api/cards/'+card.cardId+'/invoices/2026-11/payments',{
  idempotencyKey:unique('invoice-payment'),accountId,amount:'900.00',method:'pix',paidOn:'2026-11-20'},alice);
 const plan=(await create('/api/renegotiations',{
  idempotencyKey:unique('reneg'),subject:{kind:'card_invoice',cardId:card.cardId,cycle:'2026-11'},
  expectedOutstanding:'600.00',fees:'90.00',agreedOn:'2026-11-20',
  installments:[{dueOn:'2026-12-10',amount:'230.00'},
   {dueOn:'2027-01-10',amount:'230.00'},{dueOn:'2027-02-10',amount:'230.00'}]},alice)).renegotiation;
 const loan=(await create('/api/loans',{
  idempotencyKey:unique('loan'),borrower:'Terceiro '+marker,title:'Emprestimo '+marker,
  sourceAccountId:accountId,principal:'100.00',lentOn:'2026-11-20',dueOn:'2026-12-20'},alice)).loan;
 const source=(await create('/api/income-sources',{
  idempotencyKey:unique('source'),name:'Renda '+marker,
  relationship:'freelance',payKind:'variable',periodicity:'none'},alice)).source;
 const intention=(await create('/api/intentions',{
  idempotencyKey:unique('intention'),title:'Objetivo '+marker,
  amount:'350.00',plannedOn:'2027-01-10'},alice)).intention;
 const ids=[accountId,movement.movementId,bill.obligationId,card.cardId,
  plan.agreementId,loan.loanId,source.sourceId,intention.intentionId];
 assert(ids.every(id=>typeof id==='string'&&id.length>0));
 console.log('A3_SYNTHETIC_FIXTURES_PASS');

 // Direct IDOR: all owned resources can be read by Alice, never by Bob.
 const ownerPaths=[
  '/api/accounts/'+accountId,'/api/movements/'+movement.movementId,
  '/api/obligations/'+bill.obligationId,'/api/obligations/'+bill.obligationId+'/payments',
  '/api/cards/'+card.cardId,'/api/cards/'+card.cardId+'/purchases',
  '/api/cards/'+card.cardId+'/invoices',
  '/api/cards/'+card.cardId+'/invoices/2026-11',
  '/api/cards/'+card.cardId+'/invoices/2026-11/payments',
  '/api/renegotiations/'+plan.agreementId,
  '/api/renegotiations/'+plan.agreementId+'/payments',
  '/api/loans/'+loan.loanId,'/api/loans/'+loan.loanId+'/repayments',
  '/api/income-sources/'+source.sourceId,
  '/api/intentions/'+intention.intentionId,'/api/intentions/'+intention.intentionId+'/events',
 ];
 for(const path of ownerPaths){
  status(await req(path,{cookie:alice}),200,'Alice owns '+path);
  status(await req(path,{cookie:bob}),404,'Bob cannot inspect '+path);
  status(await req(path,{cookie:bob,headers:{'x-user-id':users[0].email,'x-owner-id':users[0].email}}),
    404,'spoofed owner header '+path);
 }
 console.log('A3_DIRECT_IDS_AND_SPOOFING_PASS');

 // Pagination/list and derived views are scoped. Check all of them, not only /accounts.
 const collectionPaths=[
  ['/api/accounts','accounts'],['/api/movements','movements'],
  ['/api/obligations','obligations'],['/api/cards','cards'],
  ['/api/renegotiations','renegotiations'],['/api/loans','loans'],
  ['/api/income-sources','sources'],['/api/intentions','intentions'],
  ['/api/refunds','refunds'],['/api/transfers','transfers'],
 ];
 for(const [path,key] of collectionPaths){
  const a=status(await req(path,{cookie:alice}),200,'Alice collection '+path);
  const b=status(await req(path,{cookie:bob}),200,'Bob collection '+path);
  assert(Array.isArray(a.data[key])&&Array.isArray(b.data[key]),'Collection format '+path);
  assert.equal(b.data[key].length,0,'Bob saw an Alice record in '+path);
  assert(!b.bytes.includes(marker),'Marker in Bob collection '+path);
  assertions++;
 }
 const queries=[
  '/api/dashboard?from=2026-11-01&to=2027-02-28',
  '/api/timeline?from=2026-11-01&to=2027-02-28&asOf=2026-11-24',
  '/api/alerts?asOf=2026-11-24',
  '/api/planning-summary',
  '/api/income-calendar?from=2026-11-01&to=2027-02-28',
 ];
 for(const path of queries){
  const b=status(await req(path,{cookie:bob}),200,'Bob derived '+path);
  assert(!b.bytes.includes(marker),'Bob aggregate contains Alice marker: '+path);
  assert.equal(b.headers.get('cache-control'),'no-store','private response cache control '+path);
  assertions++;
 }
 const bobDashboard=(await req(queries[0],{cookie:bob})).data.dashboard;
 const aliceDashboard=(await req(queries[0],{cookie:alice})).data.dashboard;
 assert.equal(bobDashboard.balances.totalCents,0,'Bob must have zero cash');
 assert.equal(aliceDashboard.balances.totalCents,112345,'Alice must own her cash');
 for(let i=0;i<4;i++){
  const v=(await req(queries[0],{cookie:i%2?alice:bob})).data.dashboard.balances.totalCents;
  assert.equal(v,i%2?112345:0,'No response cache reuse across alternating sessions');
 }
 console.log('A3_COLLECTIONS_AGGREGATES_CACHE_PASS');

 // F3: API is opt-in and must never reveal another person's historical income source.
 const potential={include:true,sourceId:source.sourceId,asOf:'2026-11-24',
   from:'2026-11-24',to:'2026-12-13'};
 status(await req('/api/planning/potential',{method:'POST',cookie:alice,body:potential}),200,'Alice F3 potential');
 status(await req('/api/planning/potential',{method:'POST',cookie:bob,body:potential}),404,'Bob F3 foreign source');
 // No privileged state leaks by using someone else's bank account or debt ID on write.
 const forbiddenWrites=[
  ['/api/movements',{idempotencyKey:unique('attack-cash'),accountId,
    direction:'expense',amount:'1.00',method:'pix',description:'attempt',occurredOn:'2026-11-20'}],
  ['/api/loans',{idempotencyKey:unique('attack-loan'),borrower:'X',title:'X',
    sourceAccountId:accountId,principal:'1.00',lentOn:'2026-11-20',dueOn:'2026-11-21'}],
  ['/api/loans/'+loan.loanId+'/repayments',{idempotencyKey:unique('attack-repayment'),
    destinationAccountId:accountId,amount:'1.00',receivedOn:'2026-11-21'}],
  ['/api/obligations/'+bill.obligationId+'/payments',{idempotencyKey:unique('attack-bill'),
    accountId,amount:'1.00',method:'pix',paidOn:'2026-11-21'}],
  ['/api/cards/'+card.cardId+'/invoices/2026-11/payments',{idempotencyKey:unique('attack-invoice'),
    accountId,amount:'1.00',method:'pix',paidOn:'2026-11-21'}],
  ['/api/renegotiations/'+plan.agreementId+'/payments',{idempotencyKey:unique('attack-agreement'),
    installmentNo:1,accountId,amount:'1.00',method:'pix',paidOn:'2026-12-10'}],
  ['/api/intentions/'+intention.intentionId+'/events',{idempotencyKey:unique('attack-intent'),
    action:'reserve',reserveAmount:'1.00'}],
  ['/api/renegotiations',{idempotencyKey:unique('attack-new-reneg'),
    subject:{kind:'card_invoice',cardId:card.cardId,cycle:'2026-11'},
    expectedOutstanding:'600.00',fees:'0.00',agreedOn:'2026-11-20',
    installments:[{dueOn:'2026-12-10',amount:'600.00'}]}],
 ];
 for(const [path,body] of forbiddenWrites){
  assertPrivate(await req(path,{method:'POST',cookie:bob,body}),path);
 }
 const badOrigin=await req('/api/movements',{method:'POST',cookie:alice,
  origin:'https://attacker.invalid',body:forbiddenWrites[0][1]});
 status(badOrigin,403,'CSRF unsafe origin rejected');
 assert.equal((await req(queries[0],{cookie:alice})).data.dashboard.balances.totalCents,
  112345,'Failed cross-account writes must not debit Alice');
 console.log('A3_CROSS_TENANT_WRITES_AND_CSRF_PASS');

 // Filtered exports must not reveal foreign account existence or return documents.
 for(const format of ['xlsx','pdf']){
  const path='/api/reports/export?format='+format+
   '&from=2026-11-01&to=2027-02-28&asOf=2026-11-24&accountId='+accountId;
  const permitted=status(await req(path,{cookie:alice}),200,'Alice private '+format+' export');
  assert(permitted.bytes.length>100,'Alice export should contain bytes');
  const denied=status(await req(path,{cookie:bob}),404,'Bob foreign '+format+' export');
  assert(!denied.bytes.includes(marker),'Export error leaked private data');
  const own=status(await req(path.replace('&accountId='+accountId,''),{cookie:bob}),200,'Bob own '+format+' export');
  assert.equal(own.headers.get('cache-control'),'private, no-store, max-age=0');
  assert(!own.bytes.includes(marker),'Bob own export directly leaked Alice marker');
  assertions++;
 }
 console.log('A3_EXPORT_OWNER_SCOPE_PASS');

 const logout=status(await req('/api/auth/sign-out',{method:'POST',cookie:alice,body:{}}),200,'Alice logout');
 status(await req('/api/accounts',{cookie:alice}),401,'stale Alice cookie rejected after signout');
 status(await req('/api/loans',{cookie:alice}),401,'stale Alice cookie rejected for G1');
 status(await req('/api/reports/export?format=pdf&from=2026-11-01&to=2026-11-30&asOf=2026-11-24',{cookie:alice}),
  401,'stale Alice cookie rejected for export');
 status(await req('/api/accounts',{cookie:bob}),200,'Bob session unaffected by Alice logout');
 console.log('A3_SESSION_REVOCATION_PASS');
 await browserIdentitySwitch();
 console.log('A3_INTEGRATION_PASS assertions='+assertions);
 console.log('NO_REMOTE_D1 NO_PRODUCTION_DEPLOY NO_REAL_USER_DATA');
}
main().catch(err=>{
 // Never print cookies, passwords, database records, or financial payloads.
 console.error('A3_INTEGRATION_FAILED:',String(err?.message??err).slice(0,250));
 process.exitCode=1;
});
