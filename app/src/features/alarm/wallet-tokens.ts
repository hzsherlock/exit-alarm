import { address, type Address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { analyzeWalletPortfolio, fetchDemoWatchlistPortfolio } from './api-client'
import { SKR_MINT } from './types'

const TOKEN_PROGRAM_ID = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')
const TOKEN_2022_PROGRAM_ID = address('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb')

interface ParsedTokenAccountItem {
  account: {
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
      .send()
      .catch(() => ({ value: [] })),
    rpc
      .getTokenAccountsByOwner(
        ownerAddress,
        { programId: TOKEN_2022_PROGRAM_ID },
        { encoding: 'jsonParsed', commitment: 'confirmed' },
      )
      .send()
      .catch(() => ({ value: [] })),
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

export function useExitAlarmPortfolio(demoMode: boolean) {
  const { account, chain, client } = useMobileWallet()

  return useQuery({
    queryKey: ['exit-alarm-portfolio', chain, account?.address ?? 'disconnected', demoMode],
    staleTime: 30_000,
    queryFn: async () => {
      if (demoMode || !account) {
        return fetchDemoWatchlistPortfolio()
      }

      const holdings = await readDeviceWalletHoldings(client.rpc, account.address)
      return analyzeWalletPortfolio({
        owner: account.address.toString(),
        solBalance: holdings.solBalance,
        tokens: holdings.tokens,
      })
    },
  })
}
