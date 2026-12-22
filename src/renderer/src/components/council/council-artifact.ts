const previewPolicy = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  "base-uri 'none'",
  "form-action 'none'"
].join('; ')

export function sandboxDocument(code: string) {
  // Put the policy before any model-supplied markup, including its own head.
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${previewPolicy}"><meta name="referrer" content="no-referrer">${code}`
}

export function councilPreviewDocument(source: string): string | null {
  const lines = source.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(lines[i])
    if (!fence) {
      continue
    }
    const start = i + 1
    const language = fence[2].trim().toLowerCase()
    while (++i < lines.length) {
      const end = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(lines[i])
      if (end?.[1].startsWith(fence[1])) {
        break
      }
    }
    if (i === lines.length || (language !== 'html' && language !== 'svg')) {
      continue
    }
    const code = lines.slice(start, i).join('\n').trim()
    const standalone =
      language === 'html'
        ? /<(!doctype\s+html|html|body|canvas|script)(?=[\s>])/i.test(code)
        : /^(?:<\?xml[^>]*>\s*)?<svg(?=[\s>])[^>]*(?:\/>|>[\s\S]*<\/svg>)$/i.test(code)
    if (standalone) {
      return sandboxDocument(code)
    }
  }
  return null
}
