import { z } from 'zod';
import { readBoundedJson,secretMatches } from '../core/security';
const Event=z.object({id:z.string().min(1).max(200),event:z.string().regex(/^PAYMENT_[A-Z_]+$/).max(100),payment:z.object({id:z.string().min(1).max(128).regex(/^pay_[A-Za-z0-9_-]+$/)})});
export function parsePaymentEvent(raw:unknown){return Event.safeParse(raw);}
const Payment=z.object({id:z.string(),status:z.string(),customer:z.string(),value:z.number().finite().nonnegative(),externalReference:z.string().nullable().optional()});
/** Read-only sandbox adapter. Never use response alone as entitlement. */
export async function fetchSandboxPayment(id:string,key:string,request:typeof fetch=fetch){
  if(!/^pay_[A-Za-z0-9_-]{1,120}$/.test(id)||!key)throw new Error('ASAAS_CONFIG');
  const r=await request('https://api-sandbox.asaas.com/v3/payments/'+encodeURIComponent(id),{headers:{access_token:key,accept:'application/json','User-Agent':'ClubeFoundation/0.1'},redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw new Error('ASAAS_QUERY_FAILED');
  const payment=Payment.parse(await r.json());
  if(payment.id!==id)throw new Error('ASAAS_PAYMENT_MISMATCH');
  return payment;
}
export async function receiveAsaasWebhook(request:Request,env:{DB:D1Database;ASAAS_WEBHOOK_TOKEN?:string}):Promise<Response>{
  if(request.method!=='POST')return Response.json({error:'METHOD'},{status:405});
  if(!await secretMatches(env.ASAAS_WEBHOOK_TOKEN,request.headers.get('asaas-access-token')))return Response.json({error:'UNAUTHORIZED'},{status:401});
  let raw:unknown;
  try{raw=await readBoundedJson(request);}catch{return Response.json({error:'INVALID_BODY'},{status:400});}
  const result=parsePaymentEvent(raw);
  if(!result.success)return Response.json({error:'INVALID_EVENT'},{status:400});
  const event=result.data;
  // Persist first, then ACK. No grant, no external call, no sensitive full payload.
  // Dedupe via DB unique key; event processing remains disabled pending policy.
  await env.DB.prepare('INSERT INTO asaas_event_inbox(event_id,event_type,payment_id,received_at) VALUES(?,?,?,?) ON CONFLICT(event_id) DO NOTHING').bind(event.id,event.event,event.payment.id,Date.now()).run();
  const persisted=await env.DB.prepare('SELECT event_type,payment_id FROM asaas_event_inbox WHERE event_id=?').bind(event.id).first<{event_type:string;payment_id:string}>();
  if(!persisted||persisted.event_type!==event.event||persisted.payment_id!==event.payment.id)return Response.json({error:'EVENT_CONFLICT'},{status:409});
  return Response.json({received:true});
}
