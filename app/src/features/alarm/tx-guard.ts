import {
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  type Transaction,
} from '@solana/kit'

export const JUPITER_V6_PROGRAM_ID = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4'

export const ALLOWED_SWAP_PROGRAM_IDS = new Set<string>([
  'ComputeBudget111111111111111111111111111111',
  '11111111111111111111111111111111',
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
  'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL',
  JUPITER_V6_PROGRAM_ID,
  'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr',
])

export interface TxGuardVerificationResult {
  ok: boolean
  decodedTransaction: Transaction | null
  feePayer: string | null
  numSigners: number
  version: 'legacy' | number | null
  programIds: string[]
  quoteAgeMs: number | null
  isStaleQuote: boolean
  reasons: string[]
}

export function verifySwapTransactionWithTxGuard(params: {
  swapTransactionBase64: string
  expectedOwner: string
  assembledAtMs?: number | null
  maxAgeMs?: number
  nowMs?: number
}): TxGuardVerificationResult {
  const rawBase64 = (params.swapTransactionBase64 ?? '').trim()
  const expectedOwner = (params.expectedOwner ?? '').trim()
  const maxAgeMs = params.maxAgeMs ?? 25_000
  const nowMs = params.nowMs ?? Date.now()
  const quoteAgeMs =
    typeof params.assembledAtMs === 'number' && Number.isFinite(params.assembledAtMs)
      ? Math.max(0, nowMs - params.assembledAtMs)
      : null
  const isStaleQuote = quoteAgeMs !== null && quoteAgeMs > maxAgeMs

  if (!rawBase64 || !expectedOwner) {
    return {
      ok: false,
      decodedTransaction: null,
      feePayer: null,
      numSigners: 0,
      version: null,
      programIds: [],
      quoteAgeMs,
      isStaleQuote,
      reasons: ['Missing swapTransaction payload or expected wallet owner.'],
    }
  }

  let decodedTransaction: Transaction
  let compiledMessage: ReturnType<ReturnType<typeof getCompiledTransactionMessageDecoder>['decode']>
  try {
    const txBytes = getBase64Encoder().encode(rawBase64)
    decodedTransaction = getTransactionDecoder().decode(txBytes)
    compiledMessage = getCompiledTransactionMessageDecoder().decode(decodedTransaction.messageBytes)
  } catch (err) {
    return {
      ok: false,
      decodedTransaction: null,
      feePayer: null,
      numSigners: 0,
      version: null,
      programIds: [],
      quoteAgeMs,
      isStaleQuote,
      reasons: [
        `Malformed Solana transaction bytes: ${err instanceof Error ? err.message : String(err)}`,
      ],
    }
  }

  const reasons: string[] = []
  const staticAccounts = compiledMessage.staticAccounts.map((acc) => String(acc))
  const feePayer = staticAccounts[0] ?? null
  const numSigners = compiledMessage.header.numSignerAccounts

  // Rule 1: Fee payer MUST equal connected wallet
  if (!feePayer || feePayer !== expectedOwner) {
    reasons.push(
      `Fee payer mismatch: tx feePayer (${feePayer ?? 'none'}) !== connected wallet (${expectedOwner}).`,
    )
  }

  // Rule 2: Exactly 1 signer allowed (no hidden co-signer)
  if (numSigners !== 1) {
    reasons.push(`Unexpected signer count (${numSigners}): multi-signer transactions are blocked.`)
  }

  // Rule 3: Every instruction programAddressIndex must resolve in staticAccounts and be allowlisted,
  // and at least one instruction must target Jupiter Swap v6
  const programIds: string[] = []
  const unauthorizedPrograms: string[] = []
  if (compiledMessage.version !== 'legacy' && compiledMessage.version !== 0) {
    reasons.push(
      `Unsupported transaction message version (${String(compiledMessage.version)}): only legacy and v0 Jupiter transactions are allowed.`,
    )
  } else {
    for (const ix of compiledMessage.instructions) {
      const idx = ix.programAddressIndex
      if (typeof idx !== 'number' || idx < 0 || idx >= staticAccounts.length) {
        reasons.push(`Instruction programAddressIndex (${String(idx)}) out of staticAccounts bounds.`)
        continue
      }
      const progId = staticAccounts[idx]
      if (!programIds.includes(progId)) {
        programIds.push(progId)
      }
      if (!ALLOWED_SWAP_PROGRAM_IDS.has(progId) && !unauthorizedPrograms.includes(progId)) {
        unauthorizedPrograms.push(progId)
      }
    }

    if (unauthorizedPrograms.length > 0) {
      reasons.push(`Unauthorized program(s) blocked by TxGuard: ${unauthorizedPrograms.join(', ')}.`)
    }
    if (!programIds.includes(JUPITER_V6_PROGRAM_ID)) {
      reasons.push('Transaction does not invoke Jupiter Swap v6 program — blocked to prevent blind drain.')
    }
  }

  // Rule 4: Freshness gate
  if (isStaleQuote) {
    reasons.push(
      `Quote is stale (${Math.round((quoteAgeMs ?? 0) / 1000)}s old > ${Math.round(maxAgeMs / 1000)}s limit).`,
    )
  }

  return {
    ok: reasons.length === 0,
    decodedTransaction: reasons.length === 0 ? decodedTransaction : null,
    feePayer,
    numSigners,
    version: compiledMessage.version,
    programIds,
    quoteAgeMs,
    isStaleQuote,
    reasons,
  }
}

function expandScientific(input: string): string {
  const trimmed = input.trim()
  const m = /^(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(trimmed)
  if (!m) return trimmed
  const intPart = m[1]
  const fracPart = m[2] ?? ''
  const exp = Number(m[3])
  if (!Number.isFinite(exp)) return '0'
  const digits = intPart + fracPart
  const pos = intPart.length + exp
  if (pos <= 0) return '0.' + '0'.repeat(-pos) + digits
  if (pos >= digits.length) return digits + '0'.repeat(pos - digits.length)
  return digits.slice(0, pos) + '.' + digits.slice(pos)
}

export function uiAmountToRawUnitsString(uiAmount: number | string, decimals: number): string {
  const safeDecimals = Math.max(0, Math.min(18, Math.trunc(Number.isFinite(decimals) ? decimals : 0)))
  let str: string
  if (typeof uiAmount === 'number') {
    if (!Number.isFinite(uiAmount) || uiAmount <= 0) return '0'
    str = expandScientific(uiAmount.toString())
  } else {
    str = String(uiAmount).trim()
    if (!str || str.startsWith('-')) return '0'
    str = expandScientific(str)
  }
  const match = /^(\d+)(?:\.(\d+))?$/.exec(str)
  if (!match) return '0'
  const whole = match[1]
  const frac = match[2] ?? ''
  const padded = (frac + '0'.repeat(safeDecimals)).slice(0, safeDecimals)
  const combined = (whole + padded).replace(/^0+/, '') || '0'
  const roundDigit = frac.length > safeDecimals ? frac[safeDecimals] : '0'
  let raw = BigInt(combined)
  if (roundDigit >= '5') raw += 1n
  return raw.toString()
}
