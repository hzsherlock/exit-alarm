import Ionicons from '@expo/vector-icons/Ionicons'
import { getAddMemoInstruction } from '@solana-program/memo'
import {
  getBase58Decoder,
  getBase64Encoder,
  getTransactionDecoder,
  type Instruction,
} from '@solana/kit'
import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useLocalSearchParams } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { Chip } from 'heroui-native/chip'
import { useState } from 'react'
import { ActivityIndicator, Linking, ScrollView, Text, View } from 'react-native'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { executeWalletSignMessage } from '@/features/wallet/util/execute-wallet-sign-message'
import { formatError } from '@/features/wallet/util/format-error'
import { fetchExitQuote } from './api-client'
import { CoinGeckoAttribution } from './ui/coingecko-attribution'
import { asciiUpper, formatPriceUsd, formatTokenBalance } from './ui/format'

const PRESETS = [25, 50, 100] as const

export function ExitFlowScreen() {
  const params = useLocalSearchParams<{
    mint: string
    symbol?: string
    decimals?: string
    priceUsd?: string
    rawBalance?: string
    uiBalance?: string
    programType?: string
    riskScore?: string
  }>()

  const wallet = useMobileWallet()
  const { account, chain, client, connect, sendTransactions, signAndSendTransaction, signMessages } = wallet
  const { tintColor } = useTheme()

  const tokenMint = Array.isArray(params.mint) ? params.mint[0] : (params.mint ?? '')
  const symbol = (Array.isArray(params.symbol) ? params.symbol[0] : params.symbol) || tokenMint.slice(0, 6)
  const decimals = Number(params.decimals ?? 6) || 6
  const priceUsd = Number(params.priceUsd ?? 0) || 0
  const programType = Array.isArray(params.programType) ? params.programType[0] : params.programType
  const riskScore = Number(params.riskScore ?? 0) || 0

  const hasRealBalance =
    programType !== 'demo-watchlist' &&
    Boolean(params.rawBalance) &&
    /^\d+$/.test(String(params.rawBalance)) &&
    BigInt(String(params.rawBalance)) > 0n

  const isMainnet = chain === 'solana:mainnet'
  const isLiveMainnetSwap = isMainnet && hasRealBalance && Boolean(account)
  const isDryRunMode = !isLiveMainnetSwap

  const [pct, setPct] = useState<number>(100)
  const [submitting, setSubmitting] = useState(false)
  const [statusError, setStatusError] = useState<string | null>(null)
  const [resultState, setResultState] = useState<{
    kind: 'mainnet-swap' | 'dry-run-sign' | 'devnet-memo'
    signature: string
    explorerUrl: string | null
    summary: string
  } | null>(null)

  // Compute raw amount to quote using real wallet balance or realistic demo position size
  const parsedParamRaw =
    Boolean(params.rawBalance) && /^\d+$/.test(String(params.rawBalance)) && BigInt(String(params.rawBalance)) > 0n
      ? BigInt(String(params.rawBalance))
      : null
  const parsedUiBalance = Number(params.uiBalance ?? 0)
  const fallbackUiAmount =
    parsedUiBalance > 0
      ? parsedUiBalance
      : priceUsd > 0
        ? Math.max(100, Math.round(25 / priceUsd))
        : 100
  const scaleFactor = Math.pow(10, Math.min(decimals, 9))
  const baseRawAmount =
    hasRealBalance && parsedParamRaw
      ? parsedParamRaw
      : parsedParamRaw ?? BigInt(Math.max(1, Math.round(fallbackUiAmount * scaleFactor)))
  const quoteRawAmount = ((baseRawAmount * BigInt(pct)) / 100n).toString()
  const displayUiAmount = (fallbackUiAmount * pct) / 100

  const quoteQuery = useQuery({
    queryKey: ['exit-alarm-quote', tokenMint, quoteRawAmount, isDryRunMode, account?.address ?? 'none'],
    enabled: Boolean(tokenMint) && BigInt(quoteRawAmount) > 0n,
    staleTime: 15_000,
    queryFn: () =>
      fetchExitQuote({
        inputMint: tokenMint,
        amount: quoteRawAmount,
        owner: account?.address.toString(),
        slippageBps: 150,
        dryRun: isDryRunMode,
      }),
  })

  const quote = quoteQuery.data

  async function handleMainnetJupiterExit() {
    if (!account || !quote?.swapTransaction) return
    setSubmitting(true)
    setStatusError(null)
    try {
      const {
        context: { slot: minContextSlot },
      } = await client.rpc.getLatestBlockhash({ commitment: 'confirmed' }).send()

      const txBytes = getBase64Encoder().encode(quote.swapTransaction)
      const decodedTx = getTransactionDecoder().decode(txBytes)
      const sigBytes = await signAndSendTransaction(decodedTx as never, minContextSlot)
      const signature = getBase58Decoder().decode(sigBytes)

      setResultState({
        kind: 'mainnet-swap',
        signature,
        explorerUrl: `https://explorer.solana.com/tx/${signature}`,
        summary: `Submitted Mainnet Jupiter exit of ${symbol} -> ~${quote.outAmountUsdc.toFixed(2)} USDC.`,
      })
    } catch (error) {
      setStatusError(formatError(error))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDryRunMwaSign() {
    if (!account) return
    setSubmitting(true)
    setStatusError(null)
    try {
      const estUsdc = quote ? quote.outAmountUsdc.toFixed(4) : (displayUiAmount * priceUsd).toFixed(4)
      const intentPayload = [
        'EXIT_ALARM_DRY_RUN_ORDER_V1',
        `cluster=${chain}`,
        `owner=${account.address}`,
        `sellToken=${symbol} (${tokenMint})`,
        `sellPct=${pct}%`,
        `estUsdcOut=${estUsdc}`,
        `riskScore=${riskScore}/100`,
        `timestamp=${new Date().toISOString()}`,
      ].join('\n')

      const signatureBase64 = await executeWalletSignMessage({
        text: intentPayload,
        signMessages,
      })

      setResultState({
        kind: 'dry-run-sign',
        signature: signatureBase64,
        explorerUrl: null,
        summary: `MWA cryptographic exit authorization signed cleanly via ${account.label ?? 'Mobile Wallet'} (Dry-Run mode — no Mainnet funds spent).`,
      })
    } catch (error) {
      setStatusError(formatError(error))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDevnetExitMemo() {
    if (!account) return
    setSubmitting(true)
    setStatusError(null)
    try {
      const memoText = `ExitAlarm DryRun: ${symbol} (${pct}%) risk=${riskScore}/100`
      const instructions: Instruction[] = [getAddMemoInstruction({ memo: memoText })]
      const signature = await sendTransactions(instructions)

      setResultState({
        kind: 'devnet-memo',
        signature,
        explorerUrl: `https://explorer.solana.com/tx/${signature}?cluster=devnet`,
        summary: `Devnet exit memo transaction broadcast and signed via MWA.`,
      })
    } catch (error) {
      setStatusError(formatError(error))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-black"
      contentContainerClassName="gap-4 px-4 py-3 pb-12"
    >
      {/* Mode Banner */}
      <Card className="gap-2.5 p-4">
        <View className="flex-row items-center justify-between gap-2">
          <Text className="text-xl font-extrabold text-neutral-900 dark:text-white">
            {`Exit ${symbol} → USDC`}
          </Text>
          <Chip color={isDryRunMode ? 'warning' : 'danger'} size="sm" variant="soft">
            {isDryRunMode ? 'Dry-Run Exit (MWA Sign)' : 'Mainnet Live Swap'}
          </Chip>
        </View>
        <Text className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
          {isDryRunMode
            ? `Cluster is ${asciiUpper(chain.replace('solana:', ''))} or wallet holds 0 real ${symbol}. Dry-Run Exit executes real Mobile Wallet Adapter signing so judges and Fake Wallet testers can verify end-to-end exit authorization safely without Mainnet swap errors.`
            : 'Live Mainnet Jupiter v1 route assembled by the Exit Alarm Worker and signed locally with Mobile Wallet Adapter.'}
        </Text>
      </Card>

      {/* Percentage Presets */}
      <Card className="gap-3 p-4">
        <Text className="text-xs font-bold tracking-wider text-neutral-500 dark:text-neutral-400">
          EXIT ALLOCATION
        </Text>
        <View className="flex-row gap-2">
          {PRESETS.map((value) => (
            <Button
              key={value}
              className="flex-1"
              onPress={() => setPct(value)}
              size="sm"
              variant={pct === value ? 'danger' : 'outline'}
            >
              <Button.Label>{`${value}%`}</Button.Label>
            </Button>
          ))}
        </View>
        <View className="flex-row items-center justify-between pt-1">
          <Text className="text-xs text-neutral-500 dark:text-neutral-400">Selling</Text>
          <Text className="text-sm font-bold text-neutral-900 dark:text-white">
            {`${formatTokenBalance(displayUiAmount)} ${symbol}`}
          </Text>
        </View>
        {priceUsd > 0 ? (
          <View className="flex-row items-center justify-between">
            <Text className="text-xs text-neutral-500 dark:text-neutral-400">Spot Price</Text>
            <Text className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              {formatPriceUsd(priceUsd)}
            </Text>
          </View>
        ) : null}
      </Card>

      {/* Jupiter Quote Summary */}
      <Card className="gap-2.5 p-4">
        <View className="flex-row items-center justify-between">
          <Text className="text-xs font-bold tracking-wider text-neutral-500 dark:text-neutral-400">
            LIVE JUPITER ROUTE QUOTE
          </Text>
          {quoteQuery.isFetching ? <ActivityIndicator color={tintColor} size="small" /> : null}
        </View>

        {quote ? (
          <View className="gap-2">
            <View className="flex-row items-center justify-between">
              <Text className="text-xs text-neutral-500 dark:text-neutral-400">Est. Output</Text>
              <Text className="text-lg font-extrabold text-green-500">
                {`${quote.outAmountUsdc.toFixed(4)} USDC`}
              </Text>
            </View>
            <View className="flex-row items-center justify-between">
              <Text className="text-xs text-neutral-500 dark:text-neutral-400">Price Impact</Text>
              <Text className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                {`${(quote.priceImpactPct * 100).toFixed(3)}%`}
              </Text>
            </View>
            <View className="flex-row items-center justify-between">
              <Text className="text-xs text-neutral-500 dark:text-neutral-400">Slippage Cap</Text>
              <Text className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                {`${(quote.slippageBps / 100).toFixed(2)}%`}
              </Text>
            </View>
            <View className="flex-row items-center justify-between">
              <Text className="text-xs text-neutral-500 dark:text-neutral-400">DEX Route</Text>
              <Text className="max-w-[65%] text-right text-xs font-semibold text-neutral-800 dark:text-neutral-200" numberOfLines={1}>
                {quote.routeLabels.length > 0 ? quote.routeLabels.join(' → ') : 'Jupiter Direct'}
              </Text>
            </View>
          </View>
        ) : quoteQuery.isError ? (
          <Text className="text-xs text-amber-500">
            Live Jupiter route unavailable for this pool (thin/fresh liquidity). Dry-Run Exit (MWA Sign) remains available below.
          </Text>
        ) : (
          <Text className="text-xs text-neutral-500 dark:text-neutral-400">Fetching live quote...</Text>
        )}
      </Card>

      {/* Action Buttons */}
      {!account ? (
        <WalletUiConnectButton connect={connect} size="lg">
          Connect Wallet to Sign Exit
        </WalletUiConnectButton>
      ) : isLiveMainnetSwap && quote?.swapTransaction ? (
        <Button
          isDisabled={submitting}
          onPress={() => void handleMainnetJupiterExit()}
          size="lg"
          variant="danger"
        >
          <View className="flex-row items-center gap-2">
            <Ionicons color="#FFFFFF" name="flash" size={18} />
            <Button.Label>
              {submitting ? 'Waiting for MWA...' : `Confirm Mainnet Exit to USDC`}
            </Button.Label>
          </View>
        </Button>
      ) : (
        <View className="gap-3">
          <Button
            isDisabled={submitting}
            onPress={() => void handleDryRunMwaSign()}
            size="lg"
            variant="danger"
          >
            <View className="flex-row items-center gap-2">
              <Ionicons color="#FFFFFF" name="key-outline" size={18} />
              <Button.Label>
                {submitting ? 'Awaiting Wallet Signature...' : 'Dry-Run Exit (MWA Sign)'}
              </Button.Label>
            </View>
          </Button>

          {chain === 'solana:devnet' ? (
            <Button
              isDisabled={submitting}
              onPress={() => void handleDevnetExitMemo()}
              size="md"
              variant="outline"
            >
              <Button.Label>Broadcast Devnet Exit Memo TX (Optional)</Button.Label>
            </Button>
          ) : null}
        </View>
      )}

      {/* Error Feedback */}
      {statusError ? (
        <Card className="gap-1.5 border border-red-500/40 p-4">
          <Text className="text-sm font-bold text-red-500">Signing Failed</Text>
          <Text className="text-xs text-neutral-600 dark:text-neutral-300">{statusError}</Text>
        </Card>
      ) : null}

      {/* Success Proof Card */}
      {resultState ? (
        <Card className="gap-2.5 border border-green-500/40 p-4">
          <View className="flex-row items-center gap-2">
            <Ionicons color="#22C55E" name="checkmark-circle" size={22} />
            <Text className="text-base font-bold text-green-500">
              {resultState.kind === 'mainnet-swap'
                ? 'Exit Swap Submitted!'
                : resultState.kind === 'devnet-memo'
                  ? 'Devnet Memo Confirmed!'
                  : 'Dry-Run Exit Signed via MWA!'}
            </Text>
          </View>
          <Text className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
            {resultState.summary}
          </Text>
          <View className="rounded-lg bg-neutral-100 p-2.5 dark:bg-neutral-900">
            <Text className="text-[10px] font-semibold text-neutral-500">SIGNATURE</Text>
            <Text className="mt-1 font-mono text-xs text-neutral-800 dark:text-neutral-200" selectable>
              {resultState.signature}
            </Text>
          </View>
          {resultState.explorerUrl ? (
            <Button
              onPress={() => void Linking.openURL(resultState.explorerUrl!)}
              size="sm"
              variant="outline"
            >
              <Button.Label>View on Solana Explorer</Button.Label>
            </Button>
          ) : null}
        </Card>
      ) : null}

      <CoinGeckoAttribution />
    </ScrollView>
  )
}
