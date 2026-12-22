// Laravel 12.54.1 TrimStrings uses Str::trim, including these invisible
// boundary characters. Keep the submitted source intact; use this only when
// checking the response of a request that passes through that middleware.
const boundary =
  '[\\s\\u0085\\u0000\\u00ad\\u034f\\u061c\\u115f\\u1160\\u17b4\\u17b5\\u180e\\u2000-\\u200f\\u202f\\u205f\\u2060-\\u2065\\u206a-\\u206f\\u3000\\u2800\\u3164\\ufeff\\uffa0\\u{1d159}\\u{1d173}-\\u{1d17a}\\u{e0020}]'
const boundaries = new RegExp('^' + boundary + '+|' + boundary + '+$', 'gu')
export const requestText = (value: string) => value.replace(boundaries, '')
export function matchesRequestText(expected: string, actual: unknown) {
  return typeof actual === 'string' && (actual === expected || actual === requestText(expected))
}
export function requestValue(value: unknown): unknown {
  if (typeof value === 'string') return requestText(value) || null
  if (Array.isArray(value)) return value.map(requestValue)
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, requestValue(item)]))
  return value
}
