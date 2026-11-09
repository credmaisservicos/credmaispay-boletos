export function goalProgress(actual, target) {
  return { percent: target > 0 ? Math.round(actual * 100 / target) : null, remaining: Math.max(0, target - actual), excess: Math.max(0, actual - target) };
}

export function fieldGoalMonth(requested, now = new Date()) {
  if (typeof requested === 'string' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(requested) && requested >= '2020-01') return requested;
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).formatToParts(now);
  return `${parts.find(part => part.type === 'year').value}-${parts.find(part => part.type === 'month').value}`;
}
