/**
 * Instagram do parceiro (DEC-064): o painel aceita "@perfil", "perfil" ou o link do perfil.
 * Daqui sai só o nome do perfil (letras, números, ponto e sublinhado, até 30), ou null se não der para confiar.
 */
export function instagramHandle(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.trim();
  const m = s.match(/^(?:https?:\/\/)?(?:www\.|m\.)?(?:instagram\.com|instagr\.am)\/([^/?#]+)/i);
  if (m) s = m[1]!;
  s = s.replace(/^@+/, '').replace(/\/+$/, '');
  return /^[A-Za-z0-9._]{1,30}$/.test(s) ? s : null;
}

export const instagramUrl = (handle: string) => `https://www.instagram.com/${handle}/`;
