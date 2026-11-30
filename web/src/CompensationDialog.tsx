import {useEffect,useRef,useState} from 'react';
import type {FormEvent,KeyboardEvent} from 'react';
import {ApiError,request,allPages} from './api.ts';
import type {Account,Movement,Obligation,PaymentMethod} from './api.ts';
import {money,parseAmount,today,friendlyDate} from './finance.ts';
import './compensations.css';

export type CompensationTarget={kind:'cancel';id:string;title:string}|{kind:'refund';id:string;title:string};
type Eligibility={eligible:boolean;reason:string|null;outstandingCents?:number;remainingCents?:number;movement?:Movement;obligationId?:string|null};
type RefundRecord={refundId:string;amountCents:number;refundedOn:string;method:PaymentMethod;reason:string|null};
const methods:Record<PaymentMethod,string>={pix:'Pix',cash:'Espécie',debit:'Débito',bank_transfer:'Transferência externa'};
const reasons:Record<string,string>={canceled:'Esta obrigação já foi cancelada.',renegotiated:'Este registro foi renegociado e exige uma reversão específica.',payment_history:'Há pagamentos ou retenções anteriores. O cancelamento simples não está disponível, mesmo após devolução integral.',settled:'Não há compromisso pendente.',not_expense:'Somente despesas pagas podem receber reembolso.',card_payment:'Pagamentos de fatura exigem uma reversão específica.',fully_refunded:'O valor original já foi integralmente devolvido.'};

export function CompensationDialog({target,accounts,onClose,onComplete,onUnauthorized}:{target:CompensationTarget;accounts:Account[];onClose:()=>void;onComplete:()=>void;onUnauthorized:()=>void}){
 const cancel=target.kind==='cancel',path=cancel?'/api/obligations/'+target.id+'/cancel':'/api/movements/'+target.id+'/refund-eligibility';
 const [elig,setElig]=useState<Eligibility|null>(null),[bill,setBill]=useState<Obligation|null>(null),[history,setHistory]=useState<RefundRecord[]>([]);
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[reload,setReload]=useState(0);
 const [amount,setAmount]=useState(''),[account,setAccount]=useState(''),[method,setMethod]=useState<PaymentMethod|''>('');
 const [date,setDate]=useState(today),[reason,setReason]=useState(''),[busy,setBusy]=useState(false);
 const key=useRef(crypto.randomUUID()),locked=useRef(false),alive=useRef(true),panel=useRef<HTMLDivElement>(null);
 const converted=parseAmount(amount),cents=converted?Math.round(Number(converted)*100):0;
 const valid=!!elig?.eligible&&!!date&&(cancel||!!converted&&cents<=(elig.remainingCents??0)&&accounts.some(a=>a.accountId===account)&&!!method&&date>=(elig.movement?.occurredOn??''));
 useEffect(()=>{alive.current=true;const previous=document.activeElement,overflow=document.body.style.overflow;
  document.body.style.overflow='hidden';panel.current?.focus();
  return()=>{alive.current=false;document.body.style.overflow=overflow;if(previous instanceof HTMLElement&&previous.isConnected)previous.focus();};
 },[]);
 useEffect(()=>{
  const controller=new AbortController();setLoading(true);setElig(null);setError('');
  async function load(){
   try{
    const result=await request<{eligibility:Eligibility}>(path,{signal:controller.signal});
    const e=result.eligibility;
    const [obligation,refunds]=await Promise.all([
      cancel||e.obligationId?request<{obligation:Obligation}>('/api/obligations/'+(cancel?target.id:e.obligationId),{signal:controller.signal}):Promise.resolve(null),
      cancel?Promise.resolve([]):allPages<RefundRecord>('/api/refunds?originalMovementId='+target.id,'refunds',controller.signal)
    ]);
    if(controller.signal.aborted)return;
    setBill(obligation?.obligation??null);setHistory(refunds);setElig(e);
   }catch(cause){
    if(controller.signal.aborted)return;
    if(cause instanceof ApiError&&cause.status===401){onUnauthorized();return;}
    setError('Não foi possível consultar a elegibilidade. Nenhuma operação foi registrada.');
   }finally{if(!controller.signal.aborted)setLoading(false);}
  }
  void load();return()=>controller.abort();
 },[path,cancel,target.id,reload,onUnauthorized]);
 function change(set:(s:string)=>void,value:string){if(locked.current)return;key.current=crypto.randomUUID();set(value);setError('');}
 function keyboard(e:KeyboardEvent<HTMLDivElement>){
  if(e.key==='Escape'&&!locked.current){e.preventDefault();onClose();}
  if(e.key!=='Tab')return;
  const items=Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)')??[]).filter(x=>x.getClientRects().length);
  if(!items.length)return;
  if(e.shiftKey&&(document.activeElement===items[0]||document.activeElement===panel.current)){e.preventDefault();items[items.length-1]?.focus();}
  else if(!e.shiftKey&&(document.activeElement===items[items.length-1]||document.activeElement===panel.current)){e.preventDefault();items[0]?.focus();}
 }
 async function submit(e:FormEvent){
  e.preventDefault();if(locked.current||!valid||loading)return;
  locked.current=true;setBusy(true);setError('');
  try{
   await request(cancel?path:'/api/refunds',{method:'POST',body:cancel?{idempotencyKey:key.current,canceledOn:date,reason:reason.trim()||null}:{idempotencyKey:key.current,originalMovementId:target.id,accountId:account,amount:converted,method,refundedOn:date,reason:reason.trim()||null}});
   if(alive.current)onComplete();
  }catch(cause){
   if(!alive.current)return;
   if(cause instanceof ApiError&&cause.status===401){onUnauthorized();return;}
   setError(cause instanceof ApiError&&cause.status===409?'O registro mudou ou não admite esta operação. Consulte os valores atuais antes de tentar novamente.':'Não foi possível confirmar. Se houve falha de conexão, tente novamente sem alterar os dados.');
  }finally{locked.current=false;if(alive.current)setBusy(false);}
 }
 const row=(label:string,value:string,cls='')=><div className="b5-row"><span>{label}</span><strong className={cls}>{value}</strong></div>;
 return <div className="overlay" onMouseDown={e=>{if(e.target===e.currentTarget&&!locked.current)onClose();}}>
  <div className="dialog b5-dialog" role="dialog" aria-modal="true" aria-labelledby="b5-title" ref={panel} tabIndex={-1} onKeyDown={keyboard}>
   <div className="dialog-head"><div><span className="eyebrow">Detalhes da operação</span><h2 id="b5-title">{cancel?'Cancelar obrigação':'Registrar reembolso recebido'}</h2></div><button type="button" className="close-btn" aria-label="Fechar diálogo" disabled={busy} onClick={onClose}>×</button></div>
   <h3>{target.title}</h3>
   {loading&&<p role="status">Consultando registro e elegibilidade…</p>}
   {elig&&<><p className="muted b5-date">{cancel&&bill?'Vencimento: '+friendlyDate(bill.dueOn):elig.movement?'Despesa paga em '+friendlyDate(elig.movement.occurredOn):''}</p>
    <div className="b5-summary">{cancel&&bill?<>{row('Valor original',money(bill.totalCents))}{row('Pago líquido',money(bill.paidCents))}{row('Pendente',money(elig.outstandingCents??0))}</>:elig.movement?<>{row('Despesa original',money(elig.movement.amountCents))}{row('Já devolvido',money(elig.movement.refundedCents))}{row('Disponível para devolver',money(elig.remainingCents??0))}</>:null}</div>
    {!elig.eligible&&<p className="form-context" role="status">{reasons[elig.reason??'']??'Operação indisponível para este registro.'}</p>}
    {!!history.length&&<details className="b5-history"><summary>Histórico de reembolsos ({history.length})</summary>{history.map(r=><div className="b5-row" key={r.refundId}><span>{friendlyDate(r.refundedOn)} · {methods[r.method]}{r.reason?' · '+r.reason:''}</span><strong>{money(r.amountCents)}</strong></div>)}</details>}
    {elig.eligible&&<form className="entry-form" onSubmit={submit}>
     <fieldset disabled={busy} className="b5-fields">
      {!cancel&&<><label htmlFor="b5-amount">Valor recebido (R$)</label><input id="b5-amount" inputMode="decimal" required value={amount} onChange={e=>change(setAmount,e.target.value)} placeholder="0,00"/>
       {amount&&(!converted||cents>(elig.remainingCents??0))&&<p className="form-error">Informe um valor positivo de até {money(elig.remainingCents??0)}.</p>}
       <label htmlFor="b5-account">Conta que recebeu</label><select id="b5-account" required value={account} onChange={e=>change(setAccount,e.target.value)}><option value="">Selecione a conta</option>{accounts.map(a=><option key={a.accountId} value={a.accountId}>{a.name}</option>)}</select>
       <label htmlFor="b5-method">Meio real de recebimento</label><select id="b5-method" required value={method} onChange={e=>change(v=>setMethod(v as PaymentMethod|''),e.target.value)}><option value="">Selecione o meio</option>{Object.entries(methods).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></>}
      <label htmlFor="b5-date">{cancel?'Data do cancelamento':'Data efetiva do recebimento'}</label><input id="b5-date" type="date" required min={cancel?undefined:elig.movement?.occurredOn} value={date} onChange={e=>change(setDate,e.target.value)}/>
      {!cancel&&date<(elig.movement?.occurredOn??'')&&<p className="form-error">A devolução não pode ser anterior à despesa.</p>}
      <label htmlFor="b5-reason">Motivo (opcional)</label><input id="b5-reason" maxLength={120} value={reason} onChange={e=>change(setReason,e.target.value)}/>
     </fieldset>
     <section className="b5-impact"><h3>Efeito da confirmação</h3>{cancel?<>{row('Compromissos pendentes','−'+money(elig.outstandingCents??0),'warning')}{row('Alteração do saldo em contas',money(0))}</>:<>{row('Saldo em contas',converted?'+'+money(cents):'—','positive')}{row('Ainda reembolsável',converted&&cents<=(elig.remainingCents??0)?money((elig.remainingCents??0)-cents):'—')}{row('Receita de trabalho',money(0))}{bill&&row('Obrigação pendente após devolução',converted&&cents<=(elig.remainingCents??0)?money(bill.outstandingCents+cents):'—','warning')}</>}</section>
     <p className="form-context">{cancel?'O compromisso sai das pendências sem movimentar dinheiro. O registro e o motivo permanecem no histórico.':bill?'A devolução reduz o pagamento líquido e pode reabrir a pendência. Não cancela o contrato.':'Registre somente o dinheiro já recebido. A devolução não representa nova renda.'}</p>
     <div className="b5-actions"><button type="button" className="outline-btn" disabled={busy} onClick={onClose}>Voltar</button><button type="submit" className="primary-btn" disabled={!valid||busy}>{busy?'Confirmando…':cancel?'Confirmar cancelamento':'Confirmar valor recebido'}</button></div>
    </form>}
   </>}
   {error&&<div className="form-error" role="alert">{error} <button className="text-btn" type="button" disabled={busy} onClick={()=>setReload(x=>x+1)}>Consultar valores atuais</button></div>}
  </div>
 </div>;
}
