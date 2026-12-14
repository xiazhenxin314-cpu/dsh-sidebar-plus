import { deflateRawSync } from 'node:zlib'

export interface ZipInputEntry {
  /** Forward-slash relative path inside the archive (trailing `/` for directories). */
  readonly name: string
  /** Raw file contents (empty buffer for directory entries). */
  readonly data: Buffer
  /** Modification timestamp in milliseconds since epoch. */
  readonly mtimeMs?: number
  /** Whether this entry represents a directory. */
  readonly isDir?: boolean
}

const CRC32_TABLE = new Uint32Array(256)
for (let i = 0; i < 256; i += 1) {
  let c = i
  for (let bit = 0; bit < 8; bit += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  }
  CRC32_TABLE[i] = c >>> 0
}

function crc32(data: Buffer): number {
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function toDosTimeDate(mtimeMs?: number): { dosTime: number; dosDate: number } {
  const date = mtimeMs !== undefined ? new Date(mtimeMs) : new Date()
  const year = Math.min(2107, Math.max(1980, date.getFullYear()))
  const month = date.getMonth() + 1
  const day = date.getDate()
  const hours = date.getHours()
  const minutes = date.getMinutes()
  const seconds = Math.floor(date.getSeconds() / 2)
  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f)
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f)
  return { dosTime, dosDate }
}

const UTF8_FLAG = 0x0800

/**
 * Build a standard PKZIP buffer (UTF-8 filenames, DEFLATE or STORE) with zero
 * external dependencies. Compatible with Windows Explorer, macOS Finder, and unzip.
 */
export function buildZipBuffer(entries: readonly ZipInputEntry[]): Buffer {
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const isDir = entry.isDir === true || entry.name.endsWith('/')
    const normalizedName = entry.name.replace(/\\/g, '/').replace(/^\/+/, '')
    const entryName = isDir && !normalizedName.endsWith('/') ? `${normalizedName}/` : normalizedName
    const nameBuf = Buffer.from(entryName, 'utf8')
    const rawData = isDir ? Buffer.alloc(0) : entry.data
    const crc = crc32(rawData)
    const { dosTime, dosDate } = toDosTimeDate(entry.mtimeMs)

    let method = 0
    let body = rawData
    if (!isDir && rawData.length > 0) {
      const deflated = deflateRawSync(rawData, { level: 6 })
      if (deflated.length < rawData.length) {
        method = 8
        body = deflated
      }
    }

    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0) // Local file header signature
    localHeader.writeUInt16LE(20, 4) // Version needed to extract (2.0)
    localHeader.writeUInt16LE(UTF8_FLAG, 6) // General purpose bit flag (UTF-8)
    localHeader.writeUInt16LE(method, 8) // Compression method
    localHeader.writeUInt16LE(dosTime, 10)
    localHeader.writeUInt16LE(dosDate, 12)
    localHeader.writeUInt32LE(crc, 14)
    localHeader.writeUInt32LE(body.length, 18)
    localHeader.writeUInt32LE(rawData.length, 22)
    localHeader.writeUInt16LE(nameBuf.length, 26)
    localHeader.writeUInt16LE(0, 28) // Extra field length

    localParts.push(localHeader, nameBuf, body)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0) // Central directory header signature
    centralHeader.writeUInt16LE(0x0314, 4) // Version made by (Unix, 2.0)
    centralHeader.writeUInt16LE(20, 6) // Version needed
    centralHeader.writeUInt16LE(UTF8_FLAG, 8)
    centralHeader.writeUInt16LE(method, 10)
    centralHeader.writeUInt16LE(dosTime, 12)
    centralHeader.writeUInt16LE(dosDate, 14)
    centralHeader.writeUInt32LE(crc, 16)
    centralHeader.writeUInt32LE(body.length, 20)
    centralHeader.writeUInt32LE(rawData.length, 24)
    centralHeader.writeUInt16LE(nameBuf.length, 28)
    centralHeader.writeUInt16LE(0, 30) // Extra field length
    centralHeader.writeUInt16LE(0, 32) // File comment length
    centralHeader.writeUInt16LE(0, 34) // Disk number start
    centralHeader.writeUInt16LE(0, 36) // Internal file attributes
    const extAttrs = isDir ? (0o040755 << 16) | 0x10 : 0o100644 << 16
    centralHeader.writeUInt32LE(extAttrs >>> 0, 38)
    centralHeader.writeUInt32LE(offset, 42)

    centralParts.push(centralHeader, nameBuf)
    offset += localHeader.length + nameBuf.length + body.length
  }

  const centralDir = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0) // End of central directory signature
  eocd.writeUInt16LE(0, 4) // Disk number
  eocd.writeUInt16LE(0, 6) // Disk with central directory
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralDir.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20) // Comment length

  return Buffer.concat([...localParts, centralDir, eocd])
}
