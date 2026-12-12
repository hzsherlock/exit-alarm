import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { Chip } from 'heroui-native/chip'
import { useState } from 'react'
import { Text, View } from 'react-native'

import { useGetPrimarySkrDomain } from '@/features/wallet/data-access/use-get-primary-skr-domain'
import { useHasSeekerGenesisToken } from '@/features/wallet/data-access/use-has-seeker-genesis-token'
import { formatError } from '@/features/wallet/util/format-error'
import { requestSiwsNonce, verifySiwsSeeker } from './api-client'
import { $seekerProByWallet, setWalletSeekerPro } from './store'
import { useSkrBalance } from './use-skr-balance'

export function SeekerVerifyCard() {
  const { account, signIn } = useMobileWallet()
  const seekerProMap = useStore($seekerProByWallet)
  const [verifying, setVerifying] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const walletSeekerPro = account ? Boolean(seekerProMap[account.address.toString()]) : false

  const skrDomainQuery = useGetPrimarySkrDomain(
    account?.address ?? ('11111111111111111111111111111111' as never),
  )
  const sgtQuery = useHasSeekerGenesisToken(
    account?.address ?? ('11111111111111111111111111111111' as never),
  )
  const skrBalanceQuery = useSkrBalance(account?.address)

  async function handleVerifySeekerPro() {
    if (!account) return
    setVerifying(true)
    setStatusMessage(null)
    try {
      // 1. Server issues single-use SIWS nonce bound to solana:mainnet
      const issued = await requestSiwsNonce()
      const walletAddr = account.address.toString()

      // 2. Wallet signs SIWS payload via MWA
      const output = await signIn({
        ...issued,
        address: walletAddr,
      })

      // 3. Server verifies signature AND checks Token-2022 SGT mints on mainnet
      const verified = await verifySiwsSeeker({
        address: walletAddr,
        nonce: issued.nonce,
        signature: Array.from(output.signature),
        signedMessage: Array.from(output.signedMessage),
      })

      setWalletSeekerPro(walletAddr, verified.isSeekerPro)
      setStatusMessage(
        verified.isSeekerPro
          ? `Seeker Pro unlocked for this wallet! Verified ${verified.sgtMints.length} SGT mint(s): up to 30 watched tokens + Turbo Priority Exit.`
          : 'SIWS signature verified cleanly, but this wallet holds no Mainnet Seeker Genesis Token.',
      )
    } catch (error) {
      setStatusMessage(`Verification note: ${formatError(error)}`)
    } finally {
      setVerifying(false)
    }
  }

  return (
    <Card className="gap-3 p-4">
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-row items-center gap-2">
          <Ionicons color="#22C55E" name="phone-portrait-outline" size={20} />
          <Card.Title className="text-lg font-bold">Seeker Pro (SGT + .skr)</Card.Title>
        </View>
        {walletSeekerPro || sgtQuery.data ? (
          <Chip color="success" size="sm" variant="soft">
            UNLOCKED
          </Chip>
        ) : (
          <Chip color="default" size="sm" variant="soft">
            STANDARD
          </Chip>
        )}
      </View>

      <Text className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
        Verifies Solana Seeker hardware ownership server-side via Sign-In-With-Solana (SIWS) + Token-2022 Seeker Genesis Token check. Unlocks unlimited watched tokens (up to 30) + Turbo Priority Exit on Mainnet swaps.
      </Text>

      {account ? (
        <View className="gap-1 rounded-xl bg-neutral-100 p-3 dark:bg-neutral-900">
          <Text className="text-xs text-neutral-500 dark:text-neutral-400">
            {`.skr Domain: ${skrDomainQuery.data ?? 'None registered'}`}
          </Text>
          <Text className="text-xs text-neutral-500 dark:text-neutral-400">
            {`Onchain SGT Preview: ${sgtQuery.data ? 'Detected' : 'Not detected on wallet'}`}
          </Text>
          <Text className="text-xs text-neutral-500 dark:text-neutral-400">
            {`SKR Balance (Mainnet): ${(skrBalanceQuery.data ?? 0).toLocaleString('en-US', { maximumFractionDigits: 2 })} SKR`}
          </Text>
        </View>
      ) : null}

      <Button
        isDisabled={!account || verifying}
        onPress={() => void handleVerifySeekerPro()}
        size="sm"
        variant="primary"
      >
        <Button.Label>
          {verifying ? 'Verifying SIWS + SGT...' : 'Verify Seeker Pro (SIWS + SGT)'}
        </Button.Label>
      </Button>

      {statusMessage ? (
        <Text className="text-xs text-neutral-600 dark:text-neutral-300">{statusMessage}</Text>
      ) : null}
    </Card>
  )
}
