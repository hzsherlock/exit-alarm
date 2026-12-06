import { useMutation } from '@tanstack/react-query'
import type { Account, useMobileWallet } from '@wallet-ui/react-native-kit'

import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import { ToolsUiActionCard } from '@/features/tools/ui/tools-ui-action-card'
import { executeWalletSignTransaction } from '@/features/wallet/util/execute-wallet-sign-transaction'

export function ToolsFeatureSignTransaction({
  account,
  client,
  signTransactions,
}: {
  account: Account
  client: SolanaClient
  signTransactions: ReturnType<typeof useMobileWallet>['signTransactions']
}) {
  const { isPending, mutateAsync } = useMutation({
    mutationFn: (text: string) => executeWalletSignTransaction({ account, client, signTransactions, text }),
  })

  return (
    <ToolsUiActionCard
      actionLabel="Test Offline TX Sign"
      defaultText="ExitAlarm Diagnostics: Offline Sign"
      description="Compile an SPL Memo v0 transaction and verify MWA transaction signing without broadcasting."
      isLoading={isPending}
      onSubmit={async (text) => {
        const signature = await mutateAsync(text)

        return {
          description: `Signature: ${signature}`,
          status: 'success',
          title: 'Offline Transaction Sign OK',
        }
      }}
      title="Transaction Signer Check"
    />
  )
}
