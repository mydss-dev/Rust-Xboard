import DOMPurify from 'dompurify'
export const hasContentMarkers = (html: string) => /<!--|\{\{/.test(html)
export function wrapHtml(value: string, start: number, end: number, tag: string) {
  if (!['strong', 'em', 'h2', 'p', 'code', 'blockquote'].includes(tag)) throw Error('不支持的格式')
  const selected = value.slice(start, end) || '文字'
  return {
    value: value.slice(0, start) + `<${tag}>${selected}</${tag}>` + value.slice(end),
    start: start + tag.length + 2,
    end: start + tag.length + 2 + selected.length,
  }
}
export function editableHtml(html: string) {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'p',
      'div',
      'span',
      'br',
      'strong',
      'b',
      'em',
      'i',
      'u',
      's',
      'h1',
      'h2',
      'h3',
      'h4',
      'ul',
      'ol',
      'li',
      'a',
      'blockquote',
      'pre',
      'code',
      'hr',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
    ],
    ALLOWED_ATTR: ['href', 'title', 'colspan', 'rowspan'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  })
}
export function previewHtml(html: string) {
  const clean = DOMPurify.sanitize(editableHtml(html), {
    FORBID_ATTR: ['href', 'target'],
    ALLOW_DATA_ATTR: false,
  })
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; form-action 'none'; base-uri 'none'"><style>body{font:14px/1.8 system-ui,sans-serif;color:#222;padding:16px;overflow-wrap:anywhere}pre{white-space:pre-wrap;background:#f4f4f4;padding:12px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ddd;padding:8px}blockquote{border-left:3px solid #ddd;margin:0;padding-left:16px}a{text-decoration:underline}</style></head><body>${clean}</body></html>`
}
