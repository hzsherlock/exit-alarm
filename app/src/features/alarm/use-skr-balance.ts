import { address, type Address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'
import { mainnetRpc } from '@/features/wallet/data-access/mainnet-rpc'
import { SKR_MINT } from './types'

const SKR_MINT_ADDRESS = address(SKR_MINT)

export function useSkrBalance(owner?: Address) {
  return useQuery({
    queryKey: ['exit-alarm-skr-balance', owner ?? 'none'],
    enabled: Boolean(owner),
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      if (!owner) return 0
      try {
        const res = await mainnetRpc
          .getTokenAccountsByOwner(
            owner,
            { mint: SKR_MINT_ADDRESS },
            { encoding: 'jsonParsed', commitment: 'confirmed' },
          )
          .send()
        let total = 0
        for (const item of res.value ?? []) {
          const parsed = (
            item as {
              account?: { data?: { parsed?: { info?: { tokenAmount?: { uiAmount?: number | null } } } } }
            }
          )?.account?.data?.parsed?.info?.tokenAmount?.uiAmount
          if (typeof parsed === 'number' && Number.isFinite(parsed)) {
            total += parsed
          }
        }
        return total
      } catch {
        return 0
      }
    },
  })
}
