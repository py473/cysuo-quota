export function formatMoney(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  const absolute = Math.abs(value)
  const text = absolute >= 1000 ? absolute.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : absolute.toFixed(2)
  return `${value < 0 ? '-' : ''}¥${text}`
}

export function formatBalanceText(value: number | null): string {
  if (value === null) return '—'
  return formatMoney(value)
}

export function formatAmountForSpeech(value: number | null): string {
  if (value === null) return '暂无数值'
  return `${value.toFixed(2)} 元`
}