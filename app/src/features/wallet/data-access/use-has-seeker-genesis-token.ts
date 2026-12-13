import { hasSeekerGenesisToken } from '@solana-mobile/skr-genesis-token'
import type { Address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'

import { mainnetRpc } from '@/features/wallet/data-access/mainnet-rpc'

const SYSTEM_PLACEHOLDER = '11111111111111111111111111111111'

export function useHasSeekerGenesisToken(address?: Address | null) {
  const valid = Boolean(address) && String(address) !== SYSTEM_PLACEHOLDER
  return useQuery({
    enabled: valid,
    queryFn: () => hasSeekerGenesisToken(mainnetRpc, address!),
    queryKey: ['has-seeker-genesis-token', address ?? 'none'],
    retry: 1,
    staleTime: 60 * 60 * 1000,
  })
}
