export function parsePageSelection(value, totalPages) {
  if (!value.trim()) return []

  const pages = new Set()
  for (const part of value.split(',')) {
    const segment = part.trim()
    if (!segment) continue
    if (/^\d+$/.test(segment)) {
      const page = Number(segment)
      if (page >= 1 && page <= totalPages) pages.add(page)
    } else {
      const match = segment.match(/^(\d+)\s*-\s*(\d+)$/)
      if (!match) throw new Error(`Invalid page range: "${segment}"`)
      const start = Number(match[1])
      const end = Number(match[2])
      if (start < 1 || end > totalPages || start > end) {
        throw new Error(`Page range "${segment}" is outside 1-${totalPages}`)
      }
      for (let page = start; page <= end; page += 1) pages.add(page)
    }
  }
  return [...pages].sort((a, b) => a - b)
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
