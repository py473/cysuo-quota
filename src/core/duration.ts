const MINUTE_MS = 60_000

const HOUR_MS = 3_600_000

export function formatDuration(remainingMs: number): string {
  const clamped = remainingMs > 0 ? remainingMs : 0
  if (clamped < MINUTE_MS) return '不到 1 分'
  const totalMinutes = Math.floor(clamped / MINUTE_MS)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes - hours * 60
  if (hours === 0) return `${minutes} 分`
  if (minutes === 0) return `${hours} 小时`
  return `${hours} 小时 ${minutes} 分`
}

export function formatCountdown(remainingMs: number): string {
  const clamped = remainingMs > 0 ? remainingMs : 0
  if (clamped >= HOUR_MS) {
    const totalMinutes = Math.floor(clamped / MINUTE_MS)
    const hours = Math.floor(totalMinutes / 60)
    const minutes = String(totalMinutes - hours * 60).padStart(2, '0')
    return `${hours}:${minutes}`
  }
  const totalSeconds = Math.floor(clamped / 1000)
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0')
  const seconds = String(totalSeconds % 60).padStart(2, '0')
  return `${minutes}:${seconds}`
}