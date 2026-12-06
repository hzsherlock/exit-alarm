import {
  useWalletSignAndSendTransaction,
  type UseWalletSignAndSendTransactionProps,
} from '@/features/wallet/data-access/use-wallet-sign-and-send-transaction'
import { ToolsUiActionCard } from '@/features/tools/ui/tools-ui-action-card'

export function ToolsFeatureSignAndSendTransaction(props: UseWalletSignAndSendTransactionProps) {
  const { isPending, mutateAsync } = useWalletSignAndSendTransaction(props)

  return (
    <ToolsUiActionCard
      actionLabel="Test Sign & Broadcast"
      defaultText="ExitAlarm Diagnostics: Emergency Broadcast Check"
      description="Verify full MWA sign-and-send pipeline against the active Solana RPC cluster."
      isLoading={isPending}
      onSubmit={async (text) => {
        const signature = await mutateAsync(text)

        return {
          description: `Signature: ${signature}`,
          status: 'success',
          title: 'Broadcast Pipeline OK',
        }
      }}
      title="Emergency Broadcast Check"
    />
  )
}
