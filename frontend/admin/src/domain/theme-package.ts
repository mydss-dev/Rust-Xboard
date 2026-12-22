import { parseThemeList, themeId, type ThemePackage } from '@/domain/theme'
import { inspectZipPackage } from '@/domain/zip-package'
export async function inspectThemePackage(file: File): Promise<ThemePackage> {
  const { config, entries, root, expandedBytes: expanded } = await inspectZipPackage(file)
  const fail = (message: string): never => {
    throw Error('主题包：' + message)
  }
  if (!entries.some((e) => e.path === root + 'dashboard.blade.php' && e.size > 0))
    fail('缺少dashboard.blade.php')
  const name = themeId(config.name)
  if (['xboard', 'v2board'].includes(name.toLowerCase())) fail('不能覆盖系统主题')
  if (typeof config.version !== 'string' || !config.version.trim()) fail('缺少版本号')
  const row = parseThemeList({
    active: '',
    themes: { [name]: { ...config, is_system: false, can_delete: true } },
  }).rows[0]
  return {
    name,
    version: config.version as string,
    entryCount: entries.length,
    expandedBytes: expanded,
    schema: row.schema,
  }
}
