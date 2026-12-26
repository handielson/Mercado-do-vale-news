'use strict';
// calendario-loja-v1 (26/12/2026, dono: "Tem que seguir o calendário da loja, já temos essa fonte").
// Fonte: Admin > Horário de funcionamento (company_settings): business_hours, holiday_overrides (feriados em que a loja ABRE)
// e local_holidays (dias em que a loja FECHA). Mesma regra do site (utils/storeStatus.ts + utils/holidayService.ts).
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const FIXOS = { '01-01': 'Confraternização Universal', '04-21': 'Tiradentes', '05-01': 'Dia do Trabalho', '09-07': 'Independência do Brasil',
  '10-12': 'Nossa Senhora Aparecida', '11-02': 'Finados', '11-15': 'Proclamação da República', '11-20': 'Consciência Negra', '12-25': 'Natal' };
const DA_PASCOA = { '-48': 'Carnaval', '-47': 'Carnaval', '-2': 'Sexta-feira Santa', 0: 'Páscoa', 60: 'Corpus Christi' };
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (date, n) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };

function easter(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), s = h + l - 7 * m + 114;
  return `${year}-${String(Math.floor(s / 31)).padStart(2, '0')}-${String((s % 31) + 1).padStart(2, '0')}`;
}
function nationalHoliday(date) {
  if (FIXOS[date.slice(5)]) return FIXOS[date.slice(5)];
  const pascoa = easter(Number(date.slice(0, 4)));
  for (const [n, nome] of Object.entries(DA_PASCOA)) if (addDays(pascoa, Number(n)) === date) return nome;
  return null;
}
const parse = (v, fb) => { if (typeof v !== 'string') return v ?? fb; try { return JSON.parse(v) ?? fb; } catch { return fb; } };

/** Nome do feriado em que a loja fecha nessa data, ou null. */
function closedHoliday(settings, date) {
  const locais = parse(settings?.local_holidays, []);
  const local = Array.isArray(locais) ? locais.find((h) => h?.date === date) : null;
  if (local) return String(local.label || 'Feriado');
  const abre = parse(settings?.holiday_overrides, []);
  const nacional = nationalHoliday(date);
  return nacional && !(Array.isArray(abre) && abre.includes(date)) ? nacional : null;
}
/**
 * business_hours valendo para hoje e os próximos 6 dias (Recife): o dia da semana que cai em feriado sai como fechado.
 * O robô lê só o dia da semana; assim todos os nós (entrega, horário, retirada, localização) seguem o calendário.
 * Mantém o tipo de entrada (texto ou objeto) e não mexe em nada quando não há feriado na janela.
 */
function applyStoreCalendar(settings, now = new Date()) {
  const original = settings?.business_hours;
  const hours = parse(original, null);
  if (!hours || typeof hours !== 'object' || Array.isArray(hours)) return original;
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Recife', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  let next = null;
  for (let i = 0; i < 7; i += 1) {
    const date = addDays(hoje, i);
    const nome = closedHoliday(settings, date);
    const day = DAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];
    if (nome && hours[day]?.isOpen === true) (next ||= { ...hours })[day] = { ...hours[day], isOpen: false, holiday: nome, holidayDate: date };
  }
  if (!next) return original;
  return typeof original === 'string' ? JSON.stringify(next) : next;
}
module.exports = { applyStoreCalendar, closedHoliday, nationalHoliday };
