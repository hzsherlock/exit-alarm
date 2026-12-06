import { type Env, USDC_MINT } from './types'

const TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
const TOKEN_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
const BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

export function isValidSolanaAddress(address: string): boolean {
  return BASE58_REGEX.test(address.trim())
}

export interface RawWalletTokenAccount {
  mint: string
  rawBalance: string
  uiBalance: number
  decimals: number
  programType: 'spl-token' | 'token-2022'
}

interface RpcResponse<T> {
  result?: T
  error?: { code: number; message: string }
}

const FALLBACK_MAINNET_RPCS = [
  'https://api.mainnet-beta.solana.com',
  'https://solana.drpc.org',
]

async function rpcCall<T>(rpcUrls: string[], method: string, params: unknown[]): Promise<T> {
  let lastError: Error | null = null

  for (const rpcUrl of rpcUrls) {
    try {
      const res = await fetch(rpcUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'solana-kit/8.6.0',
          'solana-client': 'js/8.6.0',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method,
          params,
        }),
      })

      if (!res.ok) {
        const snippet = (await res.text().catch(() => '')).slice(0, 120)
        lastError = new Error(`Solana RPC HTTP ${res.status} (${rpcUrl}): ${snippet}`)
        if (res.status === 403 || res.status === 429 || res.status >= 500) {
          continue
        }
        throw lastError
      }

      const json = (await res.json()) as RpcResponse<T>
      if (json.error) {
        lastError = new Error(`Solana RPC error ${json.error.code}: ${json.error.message}`)
        continue
      }
      if (json.result === undefined) {
        lastError = new Error('Solana RPC returned empty result')
        continue
      }
      return json.result
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err))
    }
  }

  throw lastError ?? new Error('All Solana RPC endpoints failed')
}

export async function fetchWalletHoldings(
  env: Env,
  owner: string,
  cluster?: string,
): Promise<{ solBalance: number; tokens: RawWalletTokenAccount[] }> {
  const isDevnet = cluster === 'devnet' || cluster === 'solana:devnet'
  const primary = isDevnet
    ? 'https://api.devnet.solana.com'
    : env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com'
  const rpcUrls = isDevnet
    ? [primary]
    : Array.from(new Set([primary, ...FALLBACK_MAINNET_RPCS]))

  type ParsedTokenAccount = {
    account?: {
      data?: {
        parsed?: {
          info?: {
            mint?: string
            tokenAmount?: {
              amount?: string
              decimals?: number
              uiAmount?: number | null
              uiAmountString?: string
            }
          }
        }
      }
    }
  }

  const [solRes, splRes, token2022Res] = await Promise.all([
    rpcCall<{ value: number }>(rpcUrls, 'getBalance', [owner, { commitment: 'confirmed' }]),
    rpcCall<{ value: ParsedTokenAccount[] }>(rpcUrls, 'getTokenAccountsByOwner', [
      owner,
      { programId: TOKEN_PROGRAM_ID },
      { encoding: 'jsonParsed', commitment: 'confirmed' },
    ]),
    rpcCall<{ value: ParsedTokenAccount[] }>(rpcUrls, 'getTokenAccountsByOwner', [
      owner,
      { programId: TOKEN_2022_PROGRAM_ID },
      { encoding: 'jsonParsed', commitment: 'confirmed' },
    ]),
  ])

  const aggregated = new Map<string, RawWalletTokenAccount>()

  const ingest = (accounts: ParsedTokenAccount[], programType: 'spl-token' | 'token-2022') => {
    for (const entry of accounts) {
      const info = entry.account?.data?.parsed?.info
      const mint = info?.mint
      const amount = info?.tokenAmount
      if (!mint || !amount) continue

      const raw = BigInt(amount.amount ?? '0')
      const decimals = amount.decimals ?? 0
      // Skip 0-balance accounts and likely NFTs (decimals === 0 and balance === 1)
      if (raw <= 0n) continue
      if (decimals === 0 && raw === 1n) continue

      const uiBalance =
        amount.uiAmount !== null && amount.uiAmount !== undefined
          ? amount.uiAmount
          : Number(raw) / Math.pow(10, decimals)

      const existing = aggregated.get(mint)
      if (existing) {
        const mergedRaw = BigInt(existing.rawBalance) + raw
        existing.rawBalance = mergedRaw.toString()
        existing.uiBalance = existing.uiBalance + uiBalance
      } else {
        aggregated.set(mint, {
          mint,
          rawBalance: raw.toString(),
          uiBalance,
          decimals,
          programType,
        })
      }
    }
  }

  ingest(splRes.value ?? [], 'spl-token')
  ingest(token2022Res.value ?? [], 'token-2022')

  return {
    solBalance: (solRes.value ?? 0) / 1e9,
    tokens: Array.from(aggregated.values()),
  }
}

export interface JupiterQuoteResult {
  inputMint: string
  outputMint: string
  inAmount: string
  outAmount: string
  outAmountUsdc: number
  priceImpactPct: number
  slippageBps: number
  routeLabels: string[]
  swapTransaction: string | null
  lastValidBlockHeight: number | null
  dryRunOnly: boolean
  note?: string
}

export async function fetchJupiterExitQuote(
  env: Env,
  params: {
    inputMint: string
    amount: string
    owner?: string
    outputMint?: string
    slippageBps?: number
    dryRun?: boolean
  },
): Promise<JupiterQuoteResult> {
  const base = (env.JUPITER_API_BASE || 'https://lite-api.jup.ag/swap/v1').replace(/\/+$/, '')
  const outputMint = params.outputMint || USDC_MINT
  const slippageBps = Math.min(2500, Math.max(10, params.slippageBps ?? 150))

  const quoteUrl =
    `${base}/quote?inputMint=${encodeURIComponent(params.inputMint)}` +
    `&outputMint=${encodeURIComponent(outputMint)}` +
    `&amount=${encodeURIComponent(params.amount)}` +
    `&slippageBps=${slippageBps}`

  const quoteRes = await fetch(quoteUrl, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  })

  if (!quoteRes.ok) {
    const errText = await quoteRes.text()
    throw new Error(`Jupiter quote failed (${quoteRes.status}): ${errText.slice(0, 180)}`)
  }

  const quoteJson = (await quoteRes.json()) as {
    inputMint: string
    outputMint: string
    inAmount: string
    outAmount: string
    priceImpactPct?: string
    routePlan?: Array<{ swapInfo?: { label?: string } }>
  }

  const routeLabels = (quoteJson.routePlan ?? [])
    .map((step) => step.swapInfo?.label)
    .filter((x): x is string => Boolean(x))

  const outAmountUsdc =
    outputMint === USDC_MINT ? Number(quoteJson.outAmount) / 1e6 : Number(quoteJson.outAmount)

  let swapTransaction: string | null = null
  let lastValidBlockHeight: number | null = null
  let note: string | undefined

  if (!params.dryRun && params.owner && isValidSolanaAddress(params.owner)) {
    const swapRes = await fetch(`${base}/swap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        quoteResponse: quoteJson,
        userPublicKey: params.owner,
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
        prioritizationFeeLamports: 'auto',
      }),
    })

    if (swapRes.ok) {
      const swapJson = (await swapRes.json()) as {
        swapTransaction?: string
        lastValidBlockHeight?: number
      }
      swapTransaction = swapJson.swapTransaction ?? null
      lastValidBlockHeight = swapJson.lastValidBlockHeight ?? null
    } else {
      const errBody = await swapRes.text()
      note = `Quote fetched, but swap tx assembly returned HTTP ${swapRes.status}: ${errBody.slice(0, 120)}`
    }
  }

  return {
    inputMint: quoteJson.inputMint,
    outputMint: quoteJson.outputMint,
    inAmount: quoteJson.inAmount,
    outAmount: quoteJson.outAmount,
    outAmountUsdc,
    priceImpactPct: Number(quoteJson.priceImpactPct ?? 0),
    slippageBps,
    routeLabels,
    swapTransaction,
    lastValidBlockHeight,
    dryRunOnly: Boolean(params.dryRun || !swapTransaction),
    note,
  }
}
