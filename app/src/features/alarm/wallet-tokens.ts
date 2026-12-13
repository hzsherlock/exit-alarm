import { useStore } from '@nanostores/react'
import { address, type Address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { fallbackMainnetRpc, mainnetRpc } from '@/features/wallet/data-access/mainnet-rpc'
import {
  analyzeWalletPortfolio,
  fetchDemoWatchlistPortfolio,
  fetchWalletPortfolioViaWorker,
  isValidSolanaAddressClient,
} from './api-client'
import { $xrayOwner } from './store'
import { SKR_MINT } from './types'

const TOKEN_PROGRAM_ID = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')
const TOKEN_2022_PROGRAM_ID = address('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb')

interface ParsedTokenAccountItem {
  account: {
    owner?: string
    data: {
      parsed?: {
        info?: {
          mint?: string
          tokenAmount?: {
            amount?: string
            decimals?: number
            uiAmount?: number | null
          }
        }
      }
    }
  }
}

export async function readDeviceWalletHoldings(
  rpc: ReturnType<typeof useMobileWallet>['client']['rpc'],
  ownerAddress: Address,
) {
  const [balanceRes, splRes, token2022Res] = await Promise.all([
    rpc.getBalance(ownerAddress, { commitment: 'confirmed' }).send(),
    rpc
      .getTokenAccountsByOwner(
        ownerAddress,
        { programId: TOKEN_PROGRAM_ID },
        { encoding: 'jsonParsed', commitment: 'confirmed' },
      )
      .send(),
    rpc
      .getTokenAccountsByOwner(
        ownerAddress,
        { programId: TOKEN_2022_PROGRAM_ID },
        { encoding: 'jsonParsed', commitment: 'confirmed' },
      )
      .send(),
  ])

  const merged = new Map<
    string,
    {
      mint: string
      rawBalance: string
      uiBalance: number
      decimals: number
      programType: 'spl-token' | 'token-2022'
    }
  >()

  const ingest = (items: readonly unknown[], programType: 'spl-token' | 'token-2022') => {
    for (const rawItem of items) {
      const item = rawItem as ParsedTokenAccountItem
      const info = item?.account?.data?.parsed?.info
      const mint = info?.mint
      const amt = info?.tokenAmount
      if (!mint || !amt) continue

      const raw = BigInt(amt.amount ?? '0')
      const decimals = amt.decimals ?? 0
      if (raw <= 0n) continue
      if (decimals === 0 && raw === 1n) continue

      const uiBalance =
        amt.uiAmount !== null && amt.uiAmount !== undefined
          ? amt.uiAmount
          : Number(raw) / Math.pow(10, decimals)

      const existing = merged.get(mint)
      if (existing) {
        existing.rawBalance = (BigInt(existing.rawBalance) + raw).toString()
        existing.uiBalance += uiBalance
      } else {
        merged.set(mint, {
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

  const tokens = Array.from(merged.values())
  const skrToken = tokens.find((t) => t.mint === SKR_MINT)

  return {
    solBalance: Number(balanceRes.value) / 1e9,
    tokens,
    skrBalance: skrToken?.uiBalance ?? 0,
  }
}

async function readHoldingsWithDeviceFallback(
  primaryRpc: ReturnType<typeof useMobileWallet>['client']['rpc'],
  ownerAddress: Address,
) {
  const candidates = [primaryRpc, fallbackMainnetRpc, mainnetRpc]
  let lastError: unknown = null
  for (const rpc of candidates) {
    try {
      return await readDeviceWalletHoldings(rpc, ownerAddress)
    } catch (err) {
      lastError = err
    }
  }
  throw lastError instanceof Error ? lastError : new Error('All device Solana RPC endpoints failed.')
}

export function useExitAlarmPortfolio(demoMode: boolean, xrayOwnerOverride?: string | null) {
  const { account, chain, client } = useMobileWallet()
  const storeXrayOwner = useStore($xrayOwner)
  const activeXray = xrayOwnerOverride !== undefined ? xrayOwnerOverride : storeXrayOwner

  return useQuery({
    queryKey: [
      'exit-alarm-portfolio',
      chain,
      account?.address ?? 'disconnected',
      demoMode,
      activeXray ?? 'none',
    ],
    staleTime: 30_000,
    queryFn: async () => {
      if (activeXray && isValidSolanaAddressClient(activeXray)) {
        try {
          const holdings = await readHoldingsWithDeviceFallback(fallbackMainnetRpc, address(activeXray))
          return await analyzeWalletPortfolio({
            owner: activeXray,
            solBalance: holdings.solBalance,
            tokens: holdings.tokens,
          })
        } catch {
          return await fetchWalletPortfolioViaWorker(activeXray, chain)
        }
      }
      if (demoMode || !account) {
        return fetchDemoWatchlistPortfolio()
      }

      try {
        const holdings = await readHoldingsWithDeviceFallback(client.rpc, account.address)
        return await analyzeWalletPortfolio({
          owner: account.address.toString(),
          solBalance: holdings.solBalance,
          tokens: holdings.tokens,
        })
      } catch {
        // Automatic fallback when public mobile RPC returns HTTP 403 / 429
        return await fetchWalletPortfolioViaWorker(account.address.toString(), chain)
      }
    },
  })
}

export interface LiveMintBalance {
  rawBalance: string
  uiBalance: number
  decimals: number
  programType: 'spl-token' | 'token-2022'
  priceUsd?: number
  symbol?: string
}

export function useLiveMintBalance(mint: string, enabled = true) {
  const { account, chain, client } = useMobileWallet()

  return useQuery<LiveMintBalance | null>({
    queryKey: ['exit-alarm-live-mint-balance', chain, account?.address ?? 'none', mint],
    enabled: Boolean(enabled && account && isValidSolanaAddressClient(mint)),
    staleTime: 15_000,
    queryFn: async () => {
      if (!account) return null
      try {
        let res
        try {
          res = await client.rpc
            .getTokenAccountsByOwner(
              account.address,
              { mint: address(mint) },
              { encoding: 'jsonParsed', commitment: 'confirmed' },
            )
            .send()
        } catch {
          res = await fallbackMainnetRpc
            .getTokenAccountsByOwner(
              account.address,
              { mint: address(mint) },
              { encoding: 'jsonParsed', commitment: 'confirmed' },
            )
            .send()
        }

        let totalRaw = 0n
        let totalUi = 0
        let decimals = 6
        let programType: 'spl-token' | 'token-2022' = 'spl-token'

        for (const rawItem of res.value ?? []) {
          const item = rawItem as unknown as ParsedTokenAccountItem
          const amt = item?.account?.data?.parsed?.info?.tokenAmount
          if (!amt) continue
          const raw = BigInt(amt.amount ?? '0')
          if (raw <= 0n) continue
          decimals = amt.decimals ?? decimals
          totalRaw += raw
          totalUi +=
            amt.uiAmount !== null && amt.uiAmount !== undefined
              ? amt.uiAmount
              : Number(raw) / Math.pow(10, decimals)
          if (item.account?.owner === 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb') {
            programType = 'token-2022'
          }
        }

        if (totalRaw <= 0n) return null
        return {
          rawBalance: totalRaw.toString(),
          uiBalance: totalUi,
          decimals,
          programType,
        }
      } catch {
        // Fallback to Worker multi-RPC if mobile RPC returned 403/429
        const wp = await fetchWalletPortfolioViaWorker(account.address.toString(), chain)
        const match = wp.tokens.find((t) => t.mint === mint)
        if (!match || match.programType === 'demo-watchlist') return null
        if (!/^\d+$/.test(match.rawBalance) || BigInt(match.rawBalance) <= 0n) return null
        return {
          rawBalance: match.rawBalance,
          uiBalance: match.uiBalance,
          decimals: match.decimals,
          programType: match.programType,
          priceUsd: match.priceUsd,
          symbol: match.symbol,
        }
      }
    },
  })
}
