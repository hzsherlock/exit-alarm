import { getPrimarySkrDomain } from '@solana-mobile/skr-domain'
import type { Address } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'

import { mainnetRpc } from '@/features/wallet/data-access/mainnet-rpc'

const SYSTEM_PLACEHOLDER = '11111111111111111111111111111111'

export function useGetPrimarySkrDomain(address?: Address | null) {
  const valid = Boolean(address) && String(address) !== SYSTEM_PLACEHOLDER
  return useQuery({
    enabled: valid,
    queryFn: () => getPrimarySkrDomain(mainnetRpc, address!),
    queryKey: ['get-primary-skr-domain', address ?? 'none'],
    retry: 1,
    // Primary names rarely change; don't hit the public mainnet RPC on every mount.
    staleTime: 60 * 60 * 1000,
  })
}
