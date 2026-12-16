import { describe, expect, it } from 'vitest';
import { instagramHandle, instagramUrl } from '../../src/shared/instagram';

describe('instagram do parceiro (DEC-064)', () => {
  it('aceita @perfil, perfil e link', () => {
    expect(instagramHandle('@tomodachi.sushi')).toBe('tomodachi.sushi');
    expect(instagramHandle(' tomodachi_sushi ')).toBe('tomodachi_sushi');
    expect(instagramHandle('https://www.instagram.com/tomodachi/')).toBe('tomodachi');
    expect(instagramHandle('instagram.com/tomodachi?igsh=abc')).toBe('tomodachi');
    expect(instagramHandle('http://m.instagram.com/Lacus')).toBe('Lacus');
  });
  it('recusa o que não é perfil', () => {
    expect(instagramHandle('')).toBeNull();
    expect(instagramHandle(null)).toBeNull();
    expect(instagramHandle('javascript:alert(1)')).toBeNull();
    expect(instagramHandle('https://evil.com/x')).toBeNull();
    expect(instagramHandle('dois perfis')).toBeNull();
    expect(instagramHandle('a'.repeat(31))).toBeNull();
  });
  it('monta o link oficial', () => {
    expect(instagramUrl('tomodachi')).toBe('https://www.instagram.com/tomodachi/');
  });
});
