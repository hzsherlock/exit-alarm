import { getBase64Decoder } from '@solana/kit'
import type { Account, SignInOutput, SignInPayload, SolanaClusterId } from '@wallet-ui/react-native-kit'

import { ToolsUiActionCard } from '@/features/tools/ui/tools-ui-action-card'
import { useWalletSignIn } from '@/features/wallet/data-access/use-wallet-sign-in'

export function ToolsFeatureSignIn({
  account,
  cluster,
  signIn,
}: {
  account: Account
  cluster: SolanaClusterId
  signIn: (signInPayload: SignInPayload) => Promise<SignInOutput>
}) {
  const { isPending, mutateAsync } = useWalletSignIn({ account, cluster, signIn })

  return (
    <ToolsUiActionCard
      actionLabel="Run SIWS Self-Test"
      defaultText="Authorize Exit Alarm emergency shield session"
      description="Verify Sign-In-With-Solana (SIWS) handshake with your installed mobile wallet."
      isLoading={isPending}
      onSubmit={async (statement) => {
        const result = await mutateAsync(statement)

        return {
          description: `Verified ${result.account.address.toString()}. Signature: ${getBase64Decoder().decode(result.signature)}`,
          status: 'success',
          title: 'SIWS Handshake OK',
        }
      }}
      title="SIWS Auth Self-Test"
    />
  )
}
