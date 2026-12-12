import { newId, now } from './util';
export function auditStmt(db: D1Database, actor: string | null, action: string, entity: string, entityId: string | null, data?: unknown, at = now()) {
  return db.prepare('INSERT INTO audit_events(id,at,actor_user_id,action,entity,entity_id,data_json) VALUES(?,?,?,?,?,?,?)')
    .bind(newId('aud'), at, actor, action, entity, entityId, data === undefined ? null : JSON.stringify(data));
}
export async function audit(db: D1Database, actor: string | null, action: string, entity: string, entityId: string | null, data?: unknown) {
  await auditStmt(db, actor, action, entity, entityId, data).run();
}
