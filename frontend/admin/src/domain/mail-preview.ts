import DOMPurify from 'dompurify'
import { renderMailSample } from '@/domain/mail'
export function mailPreviewDocument(source: string) {
  const clean = DOMPurify.sanitize(renderMailSample(source), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: [
      'style',
      'link',
      'meta',
      'base',
      'iframe',
      'object',
      'embed',
      'form',
      'input',
      'button',
      'textarea',
      'select',
      'img',
      'video',
      'audio',
      'source',
    ],
    FORBID_ATTR: ['href', 'src', 'srcset', 'target', 'action', 'formaction', 'background', 'ping'],
    ALLOW_DATA_ATTR: false,
  })
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; font-src 'none'; form-action 'none'; base-uri 'none'"><meta name="referrer" content="no-referrer"><style>body{font:14px/1.7 system-ui,sans-serif;color:#222;background:#fff;margin:0;padding:16px;overflow-wrap:anywhere}table{max-width:100%}pre{white-space:pre-wrap}</style></head><body>${clean}</body></html>`
}
