import type { Context } from 'hono'
import type { Env } from './types'

interface WindowEntry {
  count: number
  resetAtMs: number
}

const MAX_BUCKETS = 2_000
const WINDOW_MS = 60_000
const MEM_RATE_LIMITS = new Map<string, WindowEntry>()

export function resetRateLimitMemory(): void {
  MEM_RATE_LIMITS.clear()
}

function getClientIp(c: Context<{ Bindings: Env }>): string | null {
  const cfIp = c.req.header('cf-connecting-ip')?.trim()
  if (cfIp) return cfIp
  const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim()
  if (forwarded) return forwarded
  return null
}

export async function checkRateLimit(
  c: Context<{ Bindings: Env }>,
  bucket: string,
  maxPerMin: number,
): Promise<boolean> {
  const ip = getClientIp(c)
  const key = `${bucket}:${ip ?? 'anon'}`

  if (c.env.RATE_LIMITER) {
    try {
      const result = await c.env.RATE_LIMITER.limit({ key })
      if (!result.success) return false
    } catch {
      // Fail open on transient binding errors; isolate bucket still applies when IP is present
    }
  }

  if (!ip) {
    return true
  }

  const now = Date.now()
  const existing = MEM_RATE_LIMITS.get(key)
  if (!existing || now >= existing.resetAtMs) {
    if (MEM_RATE_LIMITS.size >= MAX_BUCKETS) {
      const oldest = MEM_RATE_LIMITS.keys().next().value
      if (oldest !== undefined) MEM_RATE_LIMITS.delete(oldest)
    }
    MEM_RATE_LIMITS.set(key, { count: 1, resetAtMs: now + WINDOW_MS })
    return true
  }

  existing.count += 1
  return existing.count <= maxPerMin
}
