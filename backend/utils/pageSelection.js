function parsePageSelection(input, totalPages) {
  if (typeof input !== 'string' && !Array.isArray(input)) {
    throw new Error('Selected pages must be an array or page-range string')
  }

  const pages = new Set()
  if (Array.isArray(input)) {
    for (const page of input) {
      if (!Number.isInteger(page) || page < 1 || page > totalPages) {
        throw new Error(`Page ${page} is outside 1-${totalPages}`)
      }
      pages.add(page)
    }
  } else {
    const text = input.trim()
    if (!text) throw new Error('At least one page must be selected')
    for (const rawPart of text.split(',')) {
      const part = rawPart.trim()
      if (/^\d+$/.test(part)) {
        const page = Number(part)
        if (page < 1 || page > totalPages) throw new Error(`Page ${page} is outside 1-${totalPages}`)
        pages.add(page)
      } else {
        const match = part.match(/^(\d+)\s*-\s*(\d+)$/)
        if (!match) throw new Error(`Invalid page range: "${part}"`)
        const start = Number(match[1])
        const end = Number(match[2])
        if (start < 1 || end > totalPages || start > end) {
          throw new Error(`Invalid page range: "${part}"`)
        }
        for (let page = start; page <= end; page += 1) pages.add(page)
      }
    }
  }

  return [...pages].sort((a, b) => a - b)
}

module.exports = { parsePageSelection }
