const defaultPrecision = 2
const makeFormatter = (precision: number) => new Intl.NumberFormat('zh-CN', {
  maximumFractionDigits: precision,
  useGrouping: false,
})
const defaultFormatter = makeFormatter(defaultPrecision)

export function formatDeclaredMetricValue(value: unknown, displayPrecision?: unknown): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null

  const formatter = typeof displayPrecision === 'number' && Number.isInteger(displayPrecision)
    && displayPrecision >= 0 && displayPrecision <= 6 && displayPrecision !== defaultPrecision
    ? makeFormatter(displayPrecision)
    : defaultFormatter
  const formatted = formatter.format(value)
  return formatted === '-0' ? '0' : formatted
}
