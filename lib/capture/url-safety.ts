import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n))) return true
  const [a, b] = parts
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  )
}

function isPrivateIPv6(ip: string): boolean {
  const addr = ip.split('%')[0].toLowerCase()
  if (addr === '::' || addr === '::1') return true
  const mapped = addr.match(/^::ffff:(.+)$/)
  if (mapped) {
    if (mapped[1].includes('.')) return isPrivateIPv4(mapped[1])
    // URL() normalizes IPv4-mapped addresses to hex hextets, e.g. ::ffff:7f00:1
    const hextets = mapped[1].split(':')
    if (hextets.length > 2) return true
    const hi = hextets.length === 2 ? parseInt(hextets[0], 16) : 0
    const lo = parseInt(hextets[hextets.length - 1], 16)
    if (!Number.isInteger(hi) || !Number.isInteger(lo)) return true
    return isPrivateIPv4(`${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`)
  }
  const firstHextet = parseInt(addr.split(':')[0] || '0', 16)
  return (
    (firstHextet >= 0xfe80 && firstHextet <= 0xfebf) ||
    (firstHextet >= 0xfc00 && firstHextet <= 0xfdff)
  )
}

function isPrivateIP(address: string, family: number): boolean {
  return family === 6 ? isPrivateIPv6(address) : isPrivateIPv4(address)
}

export async function isSafePublicUrl(urlString: string): Promise<boolean> {
  let parsed: URL
  try {
    parsed = new URL(urlString)
  } catch {
    return false
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '')
  if (hostname === 'localhost' || hostname.endsWith('.localhost')) return false

  const ipVersion = isIP(hostname)
  if (ipVersion) return !isPrivateIP(hostname, ipVersion)

  try {
    const addresses = await lookup(hostname, { all: true })
    if (addresses.length === 0) return false
    return addresses.every((a) => !isPrivateIP(a.address, a.family))
  } catch {
    return false
  }
}
