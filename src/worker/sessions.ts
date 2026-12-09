import { randomToken, sha256 } from '../core/security';
/** Internal building block. Call only after verified identity, not exposed as a route. */
export async function issueSession(db:D1Database,principalRef:string,nowMs:number,ttlMs:number){
  if(!principalRef||principalRef.length>128||!Number.isSafeInteger(nowMs)||!Number.isSafeInteger(ttlMs)||ttlMs<=0||ttlMs>86400000)throw new Error('Invalid session');
  const token=randomToken(),expires=nowMs+ttlMs;
  await db.prepare('INSERT INTO foundation_sessions(token_hash,principal_ref,expires_at) VALUES(?,?,?)').bind(await sha256(token),principalRef,expires).run();
  return {token,expires};
}
export async function readSession(db:D1Database,token:string,nowMs:number){
  if(!/^[a-f0-9]{64}$/.test(token)||!Number.isSafeInteger(nowMs))return null;
  return db.prepare('SELECT principal_ref,expires_at FROM foundation_sessions WHERE token_hash=? AND revoked_at IS NULL AND expires_at>?').bind(await sha256(token),nowMs).first<{principal_ref:string;expires_at:number}>();
}
export async function revokeSession(db:D1Database,token:string,nowMs:number){
  if(!/^[a-f0-9]{64}$/.test(token)||!Number.isSafeInteger(nowMs))return;
  await db.prepare('UPDATE foundation_sessions SET revoked_at=? WHERE token_hash=? AND revoked_at IS NULL').bind(nowMs,await sha256(token)).run();
}
