import { isRecord } from '@/api/client'
const fail = (message: string): never => {
  throw Error('ZIP包：' + message)
}
const decoder = new TextDecoder('utf-8', { fatal: true })
function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (const b of bytes) {
    crc ^= b
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}
export async function inspectZipPackage(file: File) {
  if (!/^[a-zA-Z0-9_.-]+\.zip$/.test(file.name) || file.size > 10 * 1024 * 1024 || file.size < 22)
    fail('请选择10MiB以内、英文/数字/点/横线文件名的ZIP')
  const bytes = new Uint8Array(await file.arrayBuffer()),
    v = new DataView(bytes.buffer)
  let end = -1
  for (let p = bytes.length - 22; p >= Math.max(0, bytes.length - 65557); p--) {
    if (
      v.getUint32(p, true) === 0x06054b50 &&
      p + 22 + v.getUint16(p + 20, true) === bytes.length
    ) {
      end = p
      break
    }
  }
  if (end < 0) fail('ZIP目录不完整')
  if (v.getUint16(end + 4, true) || v.getUint16(end + 6, true)) fail('不支持分卷ZIP')
  const count = v.getUint16(end + 10, true),
    centralSize = v.getUint32(end + 12, true),
    start = v.getUint32(end + 16, true)
  if (!count || count > 2000 || count !== v.getUint16(end + 8, true) || start + centralSize !== end)
    fail('目录无效、ZIP64或超过2000项')
  const entries: {
      path: string
      offset: number
      packed: number
      size: number
      method: number
      crc: number
    }[] = [],
    seen = new Set<string>()
  let pos = start,
    expanded = 0
  for (let i = 0; i < count; i++) {
    if (pos + 46 > end || v.getUint32(pos, true) !== 0x02014b50) fail('目录损坏')
    const flags = v.getUint16(pos + 8, true),
      method = v.getUint16(pos + 10, true),
      crc = v.getUint32(pos + 16, true),
      packed = v.getUint32(pos + 20, true),
      size = v.getUint32(pos + 24, true),
      n = v.getUint16(pos + 28, true),
      extra = v.getUint16(pos + 30, true),
      comment = v.getUint16(pos + 32, true),
      offset = v.getUint32(pos + 42, true),
      attrs = v.getUint32(pos + 38, true)
    if (pos + 46 + n + extra + comment > end) fail('目录越界')
    let name = ''
    try {
      name = decoder.decode(bytes.slice(pos + 46, pos + 46 + n))
    } catch {
      fail('文件路径必须为UTF-8或ASCII')
    }
    if (flags & 1 || ![0, 8].includes(method) || v.getUint16(pos + 34, true) !== 0)
      fail('不支持加密、分卷或该压缩方式')
    if (
      !name ||
      name.includes('\\') ||
      name.startsWith('/') ||
      name.includes(':') ||
      name.includes('\0') ||
      name
        .replace(/\/$/, '')
        .split('/')
        .some((p) => p === '..' || p === '.' || p === '') ||
      seen.has(name.toLowerCase()) ||
      ((attrs >>> 16) & 0xf000) === 0xa000
    )
      fail('路径不安全、大小写重复或含符号链接')
    seen.add(name.toLowerCase())
    expanded += size
    if (
      expanded > 100 * 1024 * 1024 ||
      packed === 0xffffffff ||
      size === 0xffffffff ||
      offset + 30 > start
    )
      fail('解压体积过大或文件偏移无效')
    if (
      v.getUint32(offset, true) !== 0x04034b50 ||
      v.getUint16(offset + 6, true) !== flags ||
      v.getUint16(offset + 8, true) !== method
    )
      fail('本地文件头不匹配')
    const ln = v.getUint16(offset + 26, true),
      le = v.getUint16(offset + 28, true),
      dataStart = offset + 30 + ln + le
    if (
      dataStart + packed > start ||
      decoder.decode(bytes.slice(offset + 30, offset + 30 + ln)) !== name
    )
      fail('文件内容越界或路径不匹配')
    entries.push({ path: name, offset: dataStart, packed, size, method, crc })
    pos += 46 + n + extra + comment
  }
  if (pos !== end) fail('目录长度不匹配')
  const configs = entries.filter((e) => e.path.split('/').at(-1) === 'config.json')
  if (configs.length !== 1) fail('需要且只允许一个config.json')
  const entry = configs[0],
    root = entry.path.slice(0, -'config.json'.length)
  if (entries.some((e) => root && !e.path.startsWith(root) && e.path !== root.slice(0, -1)))
    fail('文件必须在同一根目录')
  if (entry.size > 1024 * 1024) fail('配置超过1MiB')
  let output = bytes.slice(entry.offset, entry.offset + entry.packed)
  if (entry.method === 8) {
    const reader = new Blob([output])
        .stream()
        .pipeThrough(new DecompressionStream('deflate-raw'))
        .getReader(),
      chunks: Uint8Array[] = []
    let total = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.length
        if (total > 1024 * 1024) {
          await reader.cancel()
          fail('配置解压体积过大')
        }
        chunks.push(value)
      }
    } finally {
      reader.releaseLock()
    }
    output = new Uint8Array(total)
    let at = 0
    for (const chunk of chunks) {
      output.set(chunk, at)
      at += chunk.length
    }
  }
  if (output.length !== entry.size || crc32(output) !== entry.crc) fail('配置长度或CRC校验不匹配')
  let config: unknown
  try {
    config = JSON.parse(decoder.decode(output))
  } catch {
    fail('config.json不是有效JSON')
  }
  if (!isRecord(config)) return fail('配置需要对象')
  return { config, entries, root, expandedBytes: expanded }
}
