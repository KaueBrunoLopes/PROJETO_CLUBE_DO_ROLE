import { describe, expect, it } from 'vitest';
import { world, type World } from '../helpers/fixtures';
import { adminRoute } from '../../src/worker/routes/admin';
import { createPartnerLead } from '../../src/worker/routes/parceria';
import { ApiError } from '../../src/worker/lib/http';
import type { Auth } from '../../src/worker/lib/auth';

const adm: Auth = { user: { id: 'usr_adm', email: 'adm@example.com', name: 'Admin', blocked_at: null }, session: { token_hash: 'x', user_id: 'usr_adm', expires_at: Date.now() + 1e9, mfa_at: Date.now() }, roles: [{ role: 'ADMIN', location_id: null }] };
const req = (method: string, path: string, data?: unknown, ip = '203.0.113.20') =>
  new Request(`https://app.test${path}`, { method, headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: data === undefined ? undefined : JSON.stringify(data) });
async function out(p: Promise<Response>) {
  try { const r = await p; return { status: r.status, body: (r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text()) as any }; } // eslint-disable-line @typescript-eslint/no-explicit-any
  catch (e) { if (e instanceof ApiError) return { status: e.status, body: { error: e.code } as any }; throw e; } // eslint-disable-line @typescript-eslint/no-explicit-any
}
const admin = (w: World, method: string, path: string, data?: unknown) => out(adminRoute(w.env, req(method, `/api/admin/${path}`, data), adm, `/api/admin/${path.split('?')[0]}`).then(r => r!));
const lead = (w: World, data: Record<string, unknown>, ip?: string) => out(createPartnerLead(w.env, req('POST', '/api/public/partner-lead', data, ip)));
const base = { city: 'tres-lagoas', business: 'Bar do Teste', contactName: 'Fulana', phone: '(67) 99999-1234', consent: true };

describe('Quero ser parceiro (rodapé da venda)', () => {
  it('exige consentimento e telefone válido; normaliza telefone, Instagram e e-mail', async () => {
    const w = await world();
    expect((await lead(w, { ...base, consent: false })).status).toBe(422);
    expect((await lead(w, { ...base, phone: '123' })).status).toBe(422);
    expect((await lead(w, { ...base, city: 'nao-existe' })).status).toBe(404);
    expect((await lead(w, { ...base, email: 'Dono@Bar.com', instagram: 'https://instagram.com/bardoteste/', segment: '', message: 'Oi' })).status).toBe(200);
    const r = await w.db.prepare('SELECT phone,email,instagram,segment,message,status FROM partner_leads').first<Record<string, unknown>>();
    expect(r).toEqual({ phone: '67999991234', email: 'dono@bar.com', instagram: 'bardoteste', segment: null, message: 'Oi', status: 'NEW' });
  });
  it('limita envios por IP', async () => {
    const w = await world();
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) codes.push((await lead(w, { ...base, business: `Bar ${i}` }, '198.51.100.40')).status);
    expect(codes.slice(0, 3)).toEqual([200, 200, 200]);
    expect(codes.slice(3)).toEqual([429, 429]);
  });
  it('admin lista, marca contatado, arquiva, exporta e apaga', async () => {
    const w = await world();
    await lead(w, { ...base, message: 'Tenho "duas" unidades,\nno centro' });
    const l = await admin(w, 'GET', 'partner-leads');
    expect(l.body.leads).toHaveLength(1);
    const id = l.body.leads[0].id as string;
    expect((await admin(w, 'POST', `partner-leads/${id}/status`, { status: 'CONTACTED' })).status).toBe(200);
    expect((await admin(w, 'POST', `partner-leads/${id}/status`, { status: 'ARCHIVED' })).status).toBe(200);
    expect((await admin(w, 'GET', 'partner-leads')).body.leads).toHaveLength(0);
    expect((await admin(w, 'GET', 'partner-leads?all=1')).body.leads).toHaveLength(1);
    const csv = await adminRoute(w.env, req('GET', '/api/admin/partner-leads/export'), adm, '/api/admin/partner-leads/export');
    const text = await csv!.text();
    expect(text).toContain('"Tenho ""duas"" unidades, no centro"');
    expect(await w.count("SELECT COUNT(*) n FROM audit_events WHERE action LIKE 'PARTNER_LEAD%'")).toBe(3);
    expect((await admin(w, 'DELETE', `partner-leads/${id}`)).status).toBe(200);
    expect(await w.count('SELECT COUNT(*) n FROM partner_leads')).toBe(0);
    expect((await admin(w, 'DELETE', `partner-leads/${id}`)).status).toBe(404);
  });
});
