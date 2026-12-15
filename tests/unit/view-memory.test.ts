import { beforeEach, describe, expect, it } from 'vitest';
import { clearViews, readView, saveView, viewEpoch } from '../../src/web/view-memory';
describe('Memória de apresentação', () => {
  beforeEach(clearViews);
  it('isola chaves e expira a reutilização em 60 segundos', () => {
    saveView('ana:/api/offers?city=a', { n: 1 }, viewEpoch(), 100);
    expect(readView('ana:/api/offers?city=a', 60099)).toEqual({ n: 1 });
    expect(readView('ana:/api/offers?city=b', 200)).toBeUndefined();
    expect(readView('bia:/api/offers?city=a', 200)).toBeUndefined();
    expect(readView('ana:/api/offers?city=a', 60100)).toBeUndefined();
  });
  it('invalida e impede uma leitura antiga de repovoar o cache', () => {
    const old = viewEpoch();
    saveView('a', 1, old, 100);
    clearViews();
    saveView('a', 2, old, 101);
    expect(readView('a', 102)).toBeUndefined();
    saveView('a', 3, viewEpoch(), 103);
    expect(readView('a', 104)).toBe(3);
  });
  it('limita o número de entradas', () => {
    for (let i = 0; i < 33; i++) saveView(String(i), i, viewEpoch(), 100);
    expect(readView('0', 101)).toBeUndefined();
    expect(readView('32', 101)).toBe(32);
  });
});
