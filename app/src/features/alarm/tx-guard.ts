import {
  getBase58Decoder,
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  type Transaction,
} from '@solana/kit'

export const JUPITER_V6_PROGRAM_ID = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4'
export const SYSTEM_PROGRAM_ID = '11111111111111111111111111111111'
export const SPL_TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
export const TOKEN_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
export const ATA_PROGRAM_ID = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'
export const WSOL_MINT = 'So11111111111111111111111111111111111111112'

export const ALLOWED_SWAP_PROGRAM_IDS = new Set<string>([
  'ComputeBudget111111111111111111111111111111',
  SYSTEM_PROGRAM_ID,
  SPL_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  ATA_PROGRAM_ID,
  JUPITER_V6_PROGRAM_ID,
  'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr',
])

const TOKEN_PROGRAM_IDS = new Set<string>([SPL_TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID])
const INSPECTED_PROGRAM_IDS = new Set<string>([
  SYSTEM_PROGRAM_ID,
  SPL_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  ATA_PROGRAM_ID,
])

function readU32LE(data: Uint8Array, offset: number): number | null {
  if (data.length < offset + 4) return null
  return (
    (data[offset] |
      (data[offset + 1] << 8) |
      (data[offset + 2] << 16) |
      (data[offset + 3] << 24)) >>>
    0
  )
}

function decodePubkeyAt(data: Uint8Array, offset: number): string | null {
  if (data.length < offset + 32) return null
  try {
    return getBase58Decoder().decode(data.subarray(offset, offset + 32))
  } catch {
    return null
  }
}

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

  // Rule 3: Program allowlist + deep instruction inspection for System, SPL Token, Token-2022, and ATA
  const programIds: string[] = []
  const unauthorizedPrograms: string[] = []
  if (compiledMessage.version !== 'legacy' && compiledMessage.version !== 0) {
    reasons.push(
      `Unsupported transaction message version (${String(compiledMessage.version)}): only legacy and v0 Jupiter transactions are allowed.`,
    )
  } else {
    const verifiedOwnWsolAccounts = new Set<string>()
    const resolvedInstructions: {
      progId: string
      accounts: string[]
      data: Uint8Array
      hasUnresolvedAccount: boolean
    }[] = []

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

      const rawIndices = ix.accountIndices ?? []
      const accounts: string[] = []
      let hasUnresolvedAccount = false
      for (const accIdx of rawIndices) {
        if (typeof accIdx === 'number' && accIdx >= 0 && accIdx < staticAccounts.length) {
          accounts.push(staticAccounts[accIdx])
        } else {
          hasUnresolvedAccount = true
        }
      }

      if (INSPECTED_PROGRAM_IDS.has(progId) && hasUnresolvedAccount) {
        reasons.push(
          `Instruction targeting ${progId} references an unresolved Address Lookup Table account — blocked for safety.`,
        )
        continue
      }

      resolvedInstructions.push({
        progId,
        accounts,
        data: ix.data ? new Uint8Array(ix.data) : new Uint8Array(0),
        hasUnresolvedAccount,
      })
    }

    if (unauthorizedPrograms.length > 0) {
      reasons.push(`Unauthorized program(s) blocked by TxGuard: ${unauthorizedPrograms.join(', ')}.`)
    }
    if (!programIds.includes(JUPITER_V6_PROGRAM_ID)) {
      reasons.push('Transaction does not invoke Jupiter Swap v6 program — blocked to prevent blind drain.')
    }

    // Pass 1: Validate ATA creations and System CreateAccountWithSeed/CreateAccount to identify self-owned WSOL accounts
    for (const { progId, accounts, data } of resolvedInstructions) {
      if (progId === ATA_PROGRAM_ID) {
        const disc = data.length === 0 ? 0 : data.length === 1 ? data[0] : -1
        if (disc === 0 || disc === 1) {
          if (accounts.length < 4) {
            reasons.push('Malformed ATA Create instruction (missing required accounts).')
            continue
          }
          const ataAddress = accounts[1]
          const walletOwner = accounts[2]
          const mintAddress = accounts[3]
          if (walletOwner !== expectedOwner) {
            reasons.push(
              `ATA creation for foreign wallet (${walletOwner}) blocked — only connected wallet ATAs are allowed.`,
            )
            continue
          }
          if (mintAddress === WSOL_MINT) {
            verifiedOwnWsolAccounts.add(ataAddress)
          }
        } else if (disc === 2) {
          if (accounts.length < 3 || accounts[2] !== expectedOwner) {
            reasons.push('ATA RecoverNested for foreign owner blocked.')
          }
        } else {
          reasons.push(`Unsupported ATA instruction discriminator (${disc}) blocked.`)
        }
      } else if (progId === SYSTEM_PROGRAM_ID) {
        const disc = readU32LE(data, 0)
        if (disc === 3) {
          // SystemProgram.CreateAccountWithSeed: trailing 32 bytes = owner program pubkey
          const ownerProg = data.length >= 36 ? decodePubkeyAt(data, data.length - 32) : null
          if (
            accounts.length < 3 ||
            accounts[0] !== expectedOwner ||
            accounts[2] !== expectedOwner ||
            !ownerProg ||
            !TOKEN_PROGRAM_IDS.has(ownerProg)
          ) {
            reasons.push('Unauthorized SystemProgram.CreateAccountWithSeed instruction blocked.')
          } else {
            verifiedOwnWsolAccounts.add(accounts[1])
          }
        } else if (disc === 0) {
          // SystemProgram.CreateAccount: 4 (disc) + 8 (lamports) + 8 (space) + 32 (owner) = 52 bytes
          const ownerProg = data.length === 52 ? decodePubkeyAt(data, 20) : null
          if (
            accounts.length < 2 ||
            accounts[0] !== expectedOwner ||
            !ownerProg ||
            !TOKEN_PROGRAM_IDS.has(ownerProg)
          ) {
            reasons.push('Unauthorized SystemProgram.CreateAccount instruction blocked.')
          } else {
            verifiedOwnWsolAccounts.add(accounts[1])
          }
        }
      }
    }

    // Pass 2: Validate System transfers and top-level SPL Token / Token-2022 instructions
    for (const { progId, accounts, data } of resolvedInstructions) {
      if (progId === SYSTEM_PROGRAM_ID) {
        const disc = readU32LE(data, 0)
        if (disc === null) {
          reasons.push('Malformed SystemProgram instruction data (<4 bytes) blocked.')
          continue
        }
        if (disc === 0 || disc === 3) {
          // Validated in Pass 1
          continue
        }
        if (disc === 2) {
          // SystemProgram.Transfer: only allowed to self or self-owned WSOL account created in this tx
          if (accounts.length < 2) {
            reasons.push('Malformed SystemProgram.Transfer instruction blocked.')
            continue
          }
          const from = accounts[0]
          const to = accounts[1]
          if (from !== expectedOwner || (to !== expectedOwner && !verifiedOwnWsolAccounts.has(to))) {
            reasons.push(
              `Unauthorized SystemProgram.Transfer to ${to} blocked to prevent SOL drain.`,
            )
          }
          continue
        }
        reasons.push(`Disallowed SystemProgram instruction (${disc}) blocked by TxGuard.`)
      } else if (TOKEN_PROGRAM_IDS.has(progId)) {
        if (data.length < 1) {
          reasons.push('Malformed SPL Token instruction (empty data) blocked.')
          continue
        }
        const disc = data[0]
        if (disc === 17) {
          // SyncNative (WSOL wrap)
          if (accounts.length < 1) {
            reasons.push('Malformed SPL Token SyncNative instruction blocked.')
          }
        } else if (disc === 9) {
          // CloseAccount: destination (accounts[1]) and authority (accounts[2]) MUST be expectedOwner
          if (
            accounts.length < 3 ||
            accounts[1] !== expectedOwner ||
            accounts[2] !== expectedOwner
          ) {
            const dest = accounts[1] ?? 'unknown'
            reasons.push(
              `SPL Token CloseAccount drain to ${dest} blocked — reclaimed SOL must return to connected wallet.`,
            )
          }
        } else if (disc === 1) {
          // InitializeAccount: owner = accounts[2]
          if (accounts.length < 3 || accounts[2] !== expectedOwner) {
            reasons.push('SPL Token InitializeAccount for foreign owner blocked.')
          }
        } else if (disc === 16 || disc === 18) {
          // InitializeAccount2 / InitializeAccount3: 32-byte owner pubkey at offset 1
          const ownerKey = decodePubkeyAt(data, 1)
          if (ownerKey !== expectedOwner) {
            reasons.push('SPL Token InitializeAccount2/3 for foreign owner blocked.')
          }
        } else if (disc === 22) {
          // ImmutableOwner (safe)
        } else {
          // Block Transfer(3), Approve(4), SetAuthority(6), TransferChecked(12), ApproveChecked(13), Mint/Burn, etc.
          reasons.push(
            `Top-level SPL Token instruction (${disc}) blocked by TxGuard to prevent token drain.`,
          )
        }
      }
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
