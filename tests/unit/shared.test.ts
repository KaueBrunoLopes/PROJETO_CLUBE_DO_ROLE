import { describe, expect, it } from 'vitest';
import { formatBRL, parseBRL } from '../../src/shared/money';
import { isWithinSchedule, localDateToEpoch, parseDays, parseTime, epochToLocalDate } from '../../src/shared/schedule';
import { cleanFrom } from '../../src/worker/lib/email';

const TZ = 'America/Campo_Grande';
describe('dinheiro', () => {
  it('formata e lê reais', () => {
    expect(formatBRL(12000).replace(/\s/g, ' ')).toBe('R$ 120,00');
    expect(parseBRL('R$ 1.234,56')).toBe(123456);
    expect(parseBRL('30')).toBe(3000);
    expect(parseBRL('12.5')).toBe(1250);
    expect(parseBRL('abc')).toBeNull();
  });
});
describe('agenda da oferta', () => {
  it('lê dias e horários da planilha', () => {
    expect(parseDays('TODOS')).toBe(127);
    expect(parseDays('seg, qua')).toBe(0b101);
    expect(parseDays('FERIADO')).toBeNull();
    expect(parseTime('18:00')).toBe(1080);
    expect(parseTime('')).toBeNull();
    expect(parseTime('25:00')).toBe('invalid');
  });
  it('respeita fuso da cidade e janela que passa da meia-noite', () => {
    // 08/01/2027 é sexta-feira.
    const fri2330 = localDateToEpoch('2027-01-08', TZ)! + (23 * 60 + 30) * 60000;
    const sat0100 = localDateToEpoch('2027-01-09', TZ)! + 60 * 60000;
    const onlyFriNight = { days_mask: 1 << 4, start_min: 22 * 60, end_min: 2 * 60 };
    expect(isWithinSchedule(onlyFriNight, fri2330, TZ)).toBe(true);
    expect(isWithinSchedule(onlyFriNight, sat0100, TZ)).toBe(true);
    expect(isWithinSchedule(onlyFriNight, sat0100 + 2 * 3600000, TZ)).toBe(false);
    expect(isWithinSchedule({ days_mask: 127, start_min: null, end_min: null }, sat0100, TZ)).toBe(true);
    expect(epochToLocalDate(fri2330, TZ)).toBe('2027-01-08');
  });
});

describe('cleanFrom', () => {
  it('remove pontuação colada no fim do remetente', () => {
    expect(cleanFrom('Clube do Rolê <onboarding@resend.dev>.')).toBe('Clube do Rolê <onboarding@resend.dev>');
    expect(cleanFrom(' contato@clube.com.br. ')).toBe('contato@clube.com.br');
    expect(cleanFrom('Clube <a@b.com>')).toBe('Clube <a@b.com>');
  });
});
