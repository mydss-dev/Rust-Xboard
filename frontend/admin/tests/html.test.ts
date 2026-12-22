import { it, expect } from 'vitest'
import { hasContentMarkers, wrapHtml } from '../src/domain/html'
it('detects access comments and subscription placeholders before offering visual conversion', () => {
  expect(hasContentMarkers('<!--access start-->x<!--access end-->')).toBe(true)
  expect(hasContentMarkers('<a href="{{subscribeUrl}}">订阅</a>')).toBe(true)
  expect(hasContentMarkers('<p>普通正文</p>')).toBe(false)
})
it('inserts formatting only at the selected source range without reserializing unknown HTML', () => {
  const original = '<!--keep--><p data-extra="x">你好</p>'
  const start = original.indexOf('你好'),
    r = wrapHtml(original, start, start + 2, 'strong')
  expect(r.value).toBe('<!--keep--><p data-extra="x"><strong>你好</strong></p>')
  expect(r.value.slice(r.start, r.end)).toBe('你好')
  expect(() => wrapHtml(original, 0, 0, 'script')).toThrow('不支持')
})
