// Adaptador mínimo D1 sobre node:sqlite para testes locais (não substitui D1 real em homologação).
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

type Row = Record<string, unknown>;
class Stmt {
  constructor(private db: FakeD1, private sql: string, private params: unknown[] = []) {}
  bind(...params: unknown[]) { return new Stmt(this.db, this.sql, params); }
  private norm() { return this.params.map(p => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p)) as never[]; }
  runSync() {
    const s = this.db.raw.prepare(this.sql);
    if (/^\s*(select|with)/i.test(this.sql) || /returning/i.test(this.sql)) {
      const rows = s.all(...this.norm()) as Row[];
      return { results: rows, success: true, meta: { changes: 0, last_row_id: 0 } };
    }
    const r = s.run(...this.norm());
    return { results: [] as Row[], success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
  async first<T = Row>(col?: string): Promise<T | null> {
    const r = this.runSync().results[0];
    if (!r) return null;
    return (col ? (r as Row)[col] : r) as T;
  }
  async all<T = Row>() { const r = this.runSync(); return { results: r.results as T[], success: true, meta: r.meta }; }
  async run() { return this.runSync(); }
  async raw() { return this.runSync().results.map(r => Object.values(r)); }
}
export class FakeD1 {
  raw: DatabaseSync;
  constructor() {
    this.raw = new DatabaseSync(':memory:');
    this.raw.exec('PRAGMA foreign_keys=ON');
  }
  prepare(sql: string) { return new Stmt(this, sql); }
  async batch(stmts: Stmt[]) {
    this.raw.exec('BEGIN IMMEDIATE');
    try {
      const out = stmts.map(s => s.runSync());
      this.raw.exec('COMMIT');
      return out;
    } catch (e) {
      this.raw.exec('ROLLBACK');
      throw e;
    }
  }
  async exec(sql: string) { this.raw.exec(sql); return { count: 1, duration: 0 }; }
}
export function migratedDb(): FakeD1 {
  const db = new FakeD1();
  const dir = join(__dirname, '..', '..', 'migrations');
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.raw.exec(readFileSync(join(dir, f), 'utf8'));
  return db;
}
