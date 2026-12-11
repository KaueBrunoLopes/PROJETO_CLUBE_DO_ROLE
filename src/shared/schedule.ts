/** Dias da semana: bit 0 = segunda ... bit 6 = domingo. 127 = todos. */
export const DAY_CODES = ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB', 'DOM'] as const;
export const DAY_LABELS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'] as const;
const WEEKDAY_INDEX: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

export function parseDays(input: string | null | undefined): number | null {
  const s = (input ?? '').trim().toUpperCase();
  if (!s || s === 'TODOS') return 127;
  let mask = 0;
  for (const part of s.split(/[,;\s]+/).filter(Boolean)) {
    const i = DAY_CODES.indexOf(part.normalize('NFD').replace(/[̀-ͯ]/g, '') as (typeof DAY_CODES)[number]);
    if (i < 0) return null;
    mask |= 1 << i;
  }
  return mask || null;
}
export function parseTime(input: string | null | undefined): number | null | 'invalid' {
  const s = (input ?? '').trim();
  if (!s) return null;
  const m = /^(\d{1,2})[:h](\d{2})?$/.exec(s);
  if (!m) return 'invalid';
  const h = Number(m[1]), min = Number(m[2] ?? '0');
  if (h > 24 || min > 59 || (h === 24 && min > 0)) return 'invalid';
  return h * 60 + min;
}
export function formatMinutes(m: number): string {
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
export function describeDays(mask: number): string {
  if (mask === 127) return 'todos os dias';
  return DAY_LABELS.filter((_, i) => mask & (1 << i)).join(', ');
}
/** Dia da semana (0=seg) e minutos do dia no fuso informado. */
export function localParts(nowMs: number, timeZone: string): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(nowMs));
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? '';
  return { day: WEEKDAY_INDEX[get('weekday')] ?? 0, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}
export type Schedule = { days_mask: number; start_min: number | null; end_min: number | null };
/** Janela que cruza a meia-noite (ex.: 22:00–02:00) pertence ao dia em que começou. */
export function isWithinSchedule(s: Schedule, nowMs: number, timeZone: string): boolean {
  const { day, minutes } = localParts(nowMs, timeZone);
  const has = (d: number) => (s.days_mask & (1 << d)) !== 0;
  if (s.start_min === null || s.end_min === null) return has(day);
  if (s.start_min < s.end_min) return has(day) && minutes >= s.start_min && minutes < s.end_min;
  if (minutes >= s.start_min) return has(day);
  const prev = (day + 6) % 7;
  return minutes < s.end_min && has(prev);
}

/**
 * "Vale hoje" (DEC-043): dá para usar em algum momento entre agora e o fim do dia local.
 * Oferta de dia certo cujo horário já acabou hoje não conta; a que começa mais tarde, sim.
 */
export function isValidToday(s: Schedule, nowMs: number, timeZone: string): boolean {
  if (isWithinSchedule(s, nowMs, timeZone)) return true;
  const { day, minutes } = localParts(nowMs, timeZone);
  if ((s.days_mask & (1 << day)) === 0) return false;
  if (s.start_min === null || s.end_min === null) return true;
  if (s.start_min < s.end_min) return minutes < s.end_min;
  return true; // janela que cruza a meia-noite: se não está nela agora, começa mais tarde hoje
}

/** Offset (ms) do fuso em relação ao UTC num instante. */
function tzOffsetMs(utcMs: number, timeZone: string): number {
  const p = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(utcMs));
  const g = (t: string) => Number(p.find(x => x.type === t)?.value);
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - utcMs;
}
/** "2027-01-05" no fuso da cidade → epoch ms da meia-noite local. */
export function localDateToEpoch(date: string, timeZone: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const guess = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  let t = guess - tzOffsetMs(guess, timeZone);
  t = guess - tzOffsetMs(t, timeZone);
  return t;
}
/** Epoch → "YYYY-MM-DD" no fuso. */
export function epochToLocalDate(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}

/** Data local legível (dd/mm/aaaa). */
export function formatDate(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat('pt-BR', { timeZone, day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(ms));
}
