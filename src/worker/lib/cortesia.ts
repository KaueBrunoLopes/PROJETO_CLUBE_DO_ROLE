// Cortesias limitadas (11/12/2026): cupons escolhidos e/ou prazo próprio.
// Quem tem cortesia limitada pode comprar ou ativar um presente na mesma campanha: o direito
// vira acesso completo (mesmo registro, para os usos já feitos continuarem contando).

type EntRow = { id: string; source: string; scope: string; status: string; courtesy_from: number | null; courtesy_until: number | null };

/** Cortesia que não é o acesso completo da campanha inteira (ou que foi revogada). */
export function isLimitedCourtesy(e: EntRow | null | undefined): boolean {
  return !!e && e.source === 'COURTESY' && (e.scope === 'OFFERS' || e.courtesy_from !== null || e.courtesy_until !== null || e.status === 'REVOKED');
}

export async function entitlementOf(db: D1Database, userId: string, editionId: string) {
  return db.prepare('SELECT id,source,scope,status,courtesy_from,courtesy_until FROM entitlements WHERE user_id=? AND edition_id=?')
    .bind(userId, editionId).first<EntRow>();
}

/** Troca a cortesia limitada pelo acesso completo da compra ou do presente. */
export function upgradeCourtesyStmts(db: D1Database, entId: string, source: 'PURCHASE' | 'GIFT', purchaseId: string, validFrom: number, validUntil: number, t: number, guardSql = '', guardArgs: unknown[] = []) {
  return [
    db.prepare(`UPDATE entitlements SET source=?,purchase_id=?,scope='ALL',courtesy_from=NULL,courtesy_until=NULL,status='ACTIVE',reason=NULL,valid_from=?,valid_until=?,updated_at=?
      WHERE id=? AND source='COURTESY'${guardSql}`).bind(source, purchaseId, validFrom, validUntil, t, entId, ...guardArgs),
    db.prepare(`DELETE FROM entitlement_offers WHERE entitlement_id=? AND EXISTS (SELECT 1 FROM entitlements WHERE id=? AND scope='ALL')`).bind(entId, entId),
  ];
}
