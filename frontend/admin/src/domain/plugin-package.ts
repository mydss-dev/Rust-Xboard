export const lifecycleCode = (v: unknown) => {
  if (typeof v !== 'string' || !/^[a-z0-9_]+$/.test(v))
    throw Error('插件标识仅支持小写字母、数字和下划线')
  return v
}
export const pluginDirectory = (v: string) =>
  lifecycleCode(v)
    .split(/[_-]/)
    .filter(Boolean)
    .map((s) => s[0].toUpperCase() + s.slice(1))
    .join('')
