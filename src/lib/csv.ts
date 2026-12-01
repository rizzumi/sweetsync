/**
 * Safe CSV export helper with UTF-8 BOM for clean Excel rendering
 * and protection against spreadsheet formula injection.
 */
function sanitizeCsvCell(value: string | number | boolean | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value)
  // Neutralize Excel formula prefixes while preserving legitimate negative numbers (e.g. -5, -12.50)
  const isFormulaRisk =
    /^[=@\t\r]/.test(raw) || (/^[+-]/.test(raw) && !/^[+-]\d+(\.\d+)?$/.test(raw))
  const safe = isFormulaRisk ? `'${raw}` : raw
  return `"${safe.replace(/"/g, '""')}"`
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>,
): void {
  const lines = [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map((row) => row.map(sanitizeCsvCell).join(',')),
  ]
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
