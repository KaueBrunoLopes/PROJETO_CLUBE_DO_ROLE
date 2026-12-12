import { describe, expect, it } from 'vitest';
import { world } from '../helpers/fixtures';
import { confirmRedemption, issueChallenge, lookupChallenge, reverseRedemption } from '../../src/worker/lib/redeem';
import { ApiError } from '../../src/worker/lib/http';

const code = async (p: Promise<unknown>) => { try { await p; return 'OK'; } catch (e) { if (e instanceof ApiError) return e.code; throw e; } };

describe('resgate no balcão', () => {
  it('fluxo feliz: QR → conferência → confirmação gera comprovante e consome o uso', async () => {
    const w = await world();
    const ch = await issueChallenge(w.env, 'usr_ana', 'off_1');
    expect(ch.qr).toMatch(/^CDR1:[a-f0-9]{64}$/);
    const look = await lookupChallenge(w.env, ['loc_a'], { qr: ch.qr });
    expect(look.customerFirstName).toBe('Ana');
    expect(look.usesLeft).toBe(1);
    const rec = await confirmRedemption(w.env, 'usr_op', ['loc_a'], { challengeId: ch.challengeId, locationId: 'loc_a', idempotencyKey: 'idem-000000000001' });
    expect(rec.useNumber).toBe(1);
    expect(rec.receiptCode).toHaveLength(8);
    expect(await w.count('SELECT COUNT(*) n FROM redemptions')).toBe(1);
    expect(await w.count("SELECT COUNT(*) n FROM outbox WHERE kind='REDEMPTION_RECEIPT'")).toBe(1);
    expect(await code(issueChallenge(w.env, 'usr_ana', 'off_1'))).toBe('ALREADY_USED');
  });

  it('código curto funciona e o mesmo desafio não é aceito duas vezes', async () => {
    const w = await world();
    const ch = await issueChallenge(w.env, 'usr_ana', 'off_1');
    const look = await lookupChallenge(w.env, ['loc_a'], { shortCode: ch.shortCode.toLowerCase() });
    expect(look.challengeId).toBe(ch.challengeId);
    await confirmRedemption(w.env, 'usr_op', ['loc_a'], { challengeId: ch.challengeId, locationId: 'loc_a', idempotencyKey: 'idem-a-0000000001' });
    expect(await code(confirmRedemption(w.env, 'usr_op', ['loc_a'], { challengeId: ch.challengeId, locationId: 'loc_a', idempotencyKey: 'idem-b-0000000001' }))).toBe('CODE_ALREADY_USED');
    expect(await code(lookupChallenge(w.env, ['loc_a'], { qr: ch.qr }))).toBe('CODE_ALREADY_USED');
  });

  it('confirmações concorrentes do mesmo desafio: exatamente um resgate', async () => {
    const w = await world();
    const ch = await issueChallenge(w.env, 'usr_ana', 'off_1');
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) =>
      code(confirmRedemption(w.env, 'usr_op', ['loc_a'], { challengeId: ch.challengeId, locationId: 'loc_a', idempotencyKey: `idem-conc-${i}-000000` }))));
    expect(results.filter(r => r === 'OK')).toHaveLength(1);
    expect(await w.count('SELECT COUNT(*) n FROM redemptions')).toBe(1);
  });

  it('o banco recusa resgate acima do limite mesmo com dois desafios abertos', async () => {
    const w = await world();
    const a = await issueChallenge(w.env, 'usr_ana', 'off_1');
    // Desafio "forjado" em paralelo (ex.: dois aparelhos), inserido direto no banco.
    await w.run(`INSERT INTO redemption_challenges(id,token_hash,short_code,user_id,entitlement_id,offer_id,offer_version_id,status,expires_at,created_at)
      VALUES('chl_x',?,'ZZZZZZ','usr_ana','ent_ana','off_1','ofv_1','ISSUED',?,?)`, 'f'.repeat(64), w.t + 60000, w.t);
    await confirmRedemption(w.env, 'usr_op', ['loc_a'], { challengeId: a.challengeId, locationId: 'loc_a', idempotencyKey: 'idem-lim-a-000001' });
    expect(await code(confirmRedemption(w.env, 'usr_op', ['loc_a'], { challengeId: 'chl_x', locationId: 'loc_a', idempotencyKey: 'idem-lim-b-000001' }))).toBe('USAGE_LIMIT');
    expect(await w.count("SELECT COUNT(*) n FROM redemption_challenges WHERE id='chl_x' AND status='ISSUED'")).toBe(1);
  });

  it('repetir a mesma chave de idempotência devolve o mesmo comprovante; chave reaproveitada em outro pedido é recusada', async () => {
    const w = await world({ usageLimit: 3 });
    const ch = await issueChallenge(w.env, 'usr_ana', 'off_1');
    const input = { challengeId: ch.challengeId, locationId: 'loc_a', idempotencyKey: 'idem-rep-00000001' };
    const r1 = await confirmRedemption(w.env, 'usr_op', ['loc_a'], input);
    const r2 = await confirmRedemption(w.env, 'usr_op', ['loc_a'], input);
    expect(r2.receiptCode).toBe(r1.receiptCode);
    const ch2 = await issueChallenge(w.env, 'usr_ana', 'off_1');
    expect(await code(confirmRedemption(w.env, 'usr_op', ['loc_a'], { ...input, challengeId: ch2.challengeId }))).toBe('IDEMPOTENCY_MISMATCH');
  });

  it('operador de outra unidade não confere nem confirma', async () => {
    const w = await world();
    const ch = await issueChallenge(w.env, 'usr_ana', 'off_1');
    expect(await code(lookupChallenge(w.env, ['loc_b'], { qr: ch.qr }))).toBe('OTHER_LOCATION');
    expect(await code(confirmRedemption(w.env, 'usr_op2', ['loc_b'], { challengeId: ch.challengeId, locationId: 'loc_b', idempotencyKey: 'idem-loc-0000001' }))).toBe('LOCATION_NOT_ALLOWED');
    expect(await code(confirmRedemption(w.env, 'usr_op2', ['loc_b'], { challengeId: ch.challengeId, locationId: 'loc_a', idempotencyKey: 'idem-loc-0000002' }))).toBe('OTHER_LOCATION');
  });

  it('desafio expirado, acesso suspenso ou oferta pausada bloqueiam', async () => {
    const w = await world();
    const ch = await issueChallenge(w.env, 'usr_ana', 'off_1');
    await w.run('UPDATE redemption_challenges SET expires_at=? WHERE id=?', w.t - 1, ch.challengeId);
    expect(await code(confirmRedemption(w.env, 'usr_op', ['loc_a'], { challengeId: ch.challengeId, locationId: 'loc_a', idempotencyKey: 'idem-exp-0000001' }))).toBe('CODE_EXPIRED');

    const ch2 = await issueChallenge(w.env, 'usr_ana', 'off_1');
    await w.run("UPDATE entitlements SET status='SUSPENDED' WHERE id='ent_ana'");
    expect(await code(confirmRedemption(w.env, 'usr_op', ['loc_a'], { challengeId: ch2.challengeId, locationId: 'loc_a', idempotencyKey: 'idem-sus-0000001' }))).toBe('ENTITLEMENT_INACTIVE');
    expect(await code(issueChallenge(w.env, 'usr_ana', 'off_1'))).toBe('NO_ACTIVE_ACCESS');

    await w.run("UPDATE entitlements SET status='ACTIVE' WHERE id='ent_ana'");
    const ch3 = await issueChallenge(w.env, 'usr_ana', 'off_1');
    await w.run("UPDATE offers SET status='PAUSED' WHERE id='off_1'");
    expect(await code(confirmRedemption(w.env, 'usr_op', ['loc_a'], { challengeId: ch3.challengeId, locationId: 'loc_a', idempotencyKey: 'idem-pau-0000001' }))).toBe('OFFER_NOT_AVAILABLE');
    expect(await w.count('SELECT COUNT(*) n FROM redemptions')).toBe(0);
  });

  it('sem acesso pago não gera cupom; novo desafio invalida o anterior', async () => {
    const w = await world();
    expect(await code(issueChallenge(w.env, 'usr_bob', 'off_1'))).toBe('NO_ACTIVE_ACCESS');
    const a = await issueChallenge(w.env, 'usr_ana', 'off_1');
    await issueChallenge(w.env, 'usr_ana', 'off_1');
    expect(await code(lookupChallenge(w.env, ['loc_a'], { qr: a.qr }))).toBe('CODE_EXPIRED');
  });

  it('nova versão da oferta não zera o limite já usado', async () => {
    const w = await world();
    const ch = await issueChallenge(w.env, 'usr_ana', 'off_1');
    await confirmRedemption(w.env, 'usr_op', ['loc_a'], { challengeId: ch.challengeId, locationId: 'loc_a', idempotencyKey: 'idem-ver-0000001' });
    await w.run(`INSERT INTO offer_versions(id,offer_id,version,title,type,value,days_mask,usage_limit,created_at) VALUES('ofv_2','off_1',2,'Chopp em dobro (novo)','2POR1',NULL,127,1,?)`, w.t);
    await w.run("UPDATE offers SET current_version_id='ofv_2' WHERE id='off_1'");
    expect(await code(issueChallenge(w.env, 'usr_ana', 'off_1'))).toBe('ALREADY_USED');
  });

  it('versão publicada é imutável e resgate não pode ser apagado', async () => {
    const w = await world();
    await expect(w.run("UPDATE offer_versions SET title='x' WHERE id='ofv_1'")).rejects.toThrow(/OFFER_VERSION_IMMUTABLE/);
    const ch = await issueChallenge(w.env, 'usr_ana', 'off_1');
    const r = await confirmRedemption(w.env, 'usr_op', ['loc_a'], { challengeId: ch.challengeId, locationId: 'loc_a', idempotencyKey: 'idem-del-0000001' });
    await expect(w.run('DELETE FROM redemptions WHERE id=?', r.redemptionId)).rejects.toThrow();
  });

  it('estorno libera o uso de novo, é auditado e não repete', async () => {
    const w = await world();
    const ch = await issueChallenge(w.env, 'usr_ana', 'off_1');
    const r = await confirmRedemption(w.env, 'usr_op', ['loc_a'], { challengeId: ch.challengeId, locationId: 'loc_a', idempotencyKey: 'idem-rev-0000001' });
    await reverseRedemption(w.env, 'usr_adm', r.redemptionId, 'Erro do atendente');
    expect(await w.count("SELECT COUNT(*) n FROM audit_events WHERE action='REDEMPTION_REVERSED'")).toBe(1);
    expect(await code(reverseRedemption(w.env, 'usr_adm', r.redemptionId, 'de novo'))).toBe('NOT_REVERSIBLE');
    expect(await w.count("SELECT COUNT(*) n FROM audit_events WHERE action='REDEMPTION_REVERSED'")).toBe(1);
    const ch2 = await issueChallenge(w.env, 'usr_ana', 'off_1');
    const r2 = await confirmRedemption(w.env, 'usr_op', ['loc_a'], { challengeId: ch2.challengeId, locationId: 'loc_a', idempotencyKey: 'idem-rev-0000002' });
    expect(r2.useNumber).toBe(2);
  });
});
