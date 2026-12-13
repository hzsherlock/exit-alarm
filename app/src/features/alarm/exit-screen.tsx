import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import { getAddMemoInstruction } from '@solana-program/memo'
import { getBase58Decoder, type Instruction } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useLocalSearchParams } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { Chip } from 'heroui-native/chip'
import { useMemo, useState } from 'react'
import { ActivityIndicator, Linking, ScrollView, Share, Switch, Text, View } from 'react-native'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { useHasSeekerGenesisToken } from '@/features/wallet/data-access/use-has-seeker-genesis-token'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { executeWalletSignMessage } from '@/features/wallet/util/execute-wallet-sign-message'
import { formatError } from '@/features/wallet/util/format-error'
import { fetchExitQuote, fetchTokenDetail } from './api-client'
import { $seekerProByWallet, $xrayOwner, prependExitReceipt } from './store'
import { uiAmountToRawUnitsString, verifySwapTransactionWithTxGuard } from './tx-guard'
import { CoinGeckoAttribution } from './ui/coingecko-attribution'
import { asciiUpper, formatPriceUsd, formatTokenBalance, formatUsdCompact } from './ui/format'
import { useLiveMintBalance } from './wallet-tokens'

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
    pct?: string
  }>()

  const wallet = useMobileWallet()
  const { account, chain, client, connect, sendTransactions, signAndSendTransaction, signMessages } = wallet
  const { tintColor } = useTheme()

  const xrayOwner = useStore($xrayOwner)
  const seekerProMap = useStore($seekerProByWallet)
  const sgtQuery = useHasSeekerGenesisToken(
    account?.address ?? ('11111111111111111111111111111111' as never),
  )
  const isSeekerPro = Boolean(account && (seekerProMap[account.address.toString()] || sgtQuery.data))

  const tokenMint = Array.isArray(params.mint) ? params.mint[0] : (params.mint ?? '')
  const paramProgramType = Array.isArray(params.programType) ? params.programType[0] : params.programType
  const isDemoHint = paramProgramType === 'demo-watchlist'

  const tokenDetailQuery = useQuery({
    queryKey: ['exit-alarm-token-detail', tokenMint],
    enabled: Boolean(tokenMint),
    staleTime: 30_000,
    queryFn: () => fetchTokenDetail(tokenMint),
  })
  const verifiedDetail = tokenDetailQuery.data

  const liveBalanceQuery = useLiveMintBalance(
    tokenMint,
    Boolean(account && !xrayOwner && !isDemoHint),
  )
  const liveBal = liveBalanceQuery.data
  const hasLivePositive = Boolean(
    liveBal && /^\d+$/.test(liveBal.rawBalance) && BigInt(liveBal.rawBalance) > 0n,
  )

  // Deep-link params (symbol/priceUsd/rawBalance) are untrusted: always resolve from RPC or Worker API
  const effectiveRawBalance = hasLivePositive ? liveBal!.rawBalance : ''
  const effectiveUiBalance = hasLivePositive ? liveBal!.uiBalance : 0
  const effectiveDecimals = hasLivePositive
    ? liveBal!.decimals
    : (verifiedDetail?.decimals ?? 6)
  const effectivePriceUsd =
    hasLivePositive && typeof liveBal!.priceUsd === 'number' && liveBal!.priceUsd > 0
      ? liveBal!.priceUsd
      : (verifiedDetail?.priceUsd ?? 0)
  const symbol =
    (hasLivePositive && liveBal!.symbol) || verifiedDetail?.symbol || tokenMint.slice(0, 6)
  const riskScore = verifiedDetail?.risk.score ?? 0

  const hasRealBalance = !isDemoHint && hasLivePositive

  const isMainnet = chain === 'solana:mainnet'
  const isLiveMainnetSwap = isMainnet && hasRealBalance && Boolean(account) && !xrayOwner
  const isDryRunMode = !isLiveMainnetSwap

  const initialPctRaw = Number(Array.isArray(params.pct) ? params.pct[0] : params.pct)
  const initialPct = initialPctRaw === 25 || initialPctRaw === 50 || initialPctRaw === 100 ? initialPctRaw : 100

  const [pct, setPct] = useState<number>(initialPct)
  const [turboEnabled, setTurboEnabled] = useState<boolean>(false)
  const [submitting, setSubmitting] = useState(false)
  const [statusError, setStatusError] = useState<string | null>(null)
  const [resultState, setResultState] = useState<{
    kind: 'mainnet-swap' | 'dry-run-sign' | 'devnet-memo'
    signature: string
    explorerUrl: string | null
    summary: string
  } | null>(null)

  const activeTurbo = turboEnabled && isSeekerPro

  // Compute raw amount to quote using BigInt precision (real balance or realistic demo size)
  const parsedEffectiveRaw =
    Boolean(effectiveRawBalance) &&
    /^\d+$/.test(effectiveRawBalance) &&
    BigInt(effectiveRawBalance) > 0n
      ? BigInt(effectiveRawBalance)
      : null
  const fallbackUiAmount =
    effectiveUiBalance > 0
      ? effectiveUiBalance
      : effectivePriceUsd > 0
        ? Math.max(100, Math.round(25 / effectivePriceUsd))
        : 100
  const fallbackRawStr = uiAmountToRawUnitsString(fallbackUiAmount, effectiveDecimals)
  const fallbackRawBigInt =
    /^\d+$/.test(fallbackRawStr) && BigInt(fallbackRawStr) > 0n ? BigInt(fallbackRawStr) : 1n
  const baseRawAmount =
    hasRealBalance && parsedEffectiveRaw
      ? parsedEffectiveRaw
      : (parsedEffectiveRaw ?? fallbackRawBigInt)
  const quoteRawAmount = ((baseRawAmount * BigInt(pct)) / 100n).toString()
  const displayUiAmount = (fallbackUiAmount * pct) / 100

  const quoteQuery = useQuery({
    queryKey: [
      'exit-alarm-quote',
      tokenMint,
      quoteRawAmount,
      isDryRunMode,
      activeTurbo,
      account?.address ?? 'none',
    ],
    enabled: Boolean(tokenMint) && BigInt(quoteRawAmount) > 0n,
    staleTime: 15_000,
    queryFn: () =>
      fetchExitQuote({
        inputMint: tokenMint,
        amount: quoteRawAmount,
        owner: account?.address.toString(),
        slippageBps: 150,
        dryRun: isDryRunMode,
        turbo: activeTurbo,
      }),
  })

  const quote = quoteQuery.data

  const txGuard = useMemo(() => {
    if (!isLiveMainnetSwap || !quote?.swapTransaction || !account) return null
    return verifySwapTransactionWithTxGuard({
      swapTransactionBase64: quote.swapTransaction,
      expectedOwner: account.address.toString(),
      assembledAtMs: quote.assembledAtMs,
    })
  }, [account, isLiveMainnetSwap, quote])

  async function handleMainnetJupiterExit() {
    if (!account || !quote?.swapTransaction) return
    setSubmitting(true)
    setStatusError(null)
    try {
      let activeQuote = quote
      if (!activeQuote.assembledAtMs || Date.now() - activeQuote.assembledAtMs > 12_000) {
        const displayedOutUsdc = activeQuote.outAmountUsdc
        const refreshed = await fetchExitQuote({
          inputMint: tokenMint,
          amount: quoteRawAmount,
          owner: account.address.toString(),
          slippageBps: 150,
          dryRun: false,
          turbo: activeTurbo,
        })
        if (displayedOutUsdc > 0 && refreshed.outAmountUsdc < displayedOutUsdc * 0.97) {
          void quoteQuery.refetch()
          setStatusError(
            `Quote output dropped >3% while refreshing ($${displayedOutUsdc.toFixed(2)} -> $${refreshed.outAmountUsdc.toFixed(2)} USDC). Review the updated quote and tap Exit again to confirm.`,
          )
          return
        }
        activeQuote = refreshed
      }

      const guard = verifySwapTransactionWithTxGuard({
        swapTransactionBase64: activeQuote.swapTransaction ?? '',
        expectedOwner: account.address.toString(),
        assembledAtMs: activeQuote.assembledAtMs,
      })

      if (!guard.ok || !guard.decodedTransaction) {
        setStatusError(`TxGuard blocked transaction: ${guard.reasons.join(' ')}`)
        return
      }

      let slotBigInt = 0n
      if (typeof activeQuote.minContextSlot === 'number' && activeQuote.minContextSlot > 0) {
        slotBigInt = BigInt(Math.max(0, Math.trunc(activeQuote.minContextSlot - 2)))
      } else {
        try {
          const latest = await client.rpc.getLatestBlockhash({ commitment: 'confirmed' }).send()
          slotBigInt = latest.context.slot
        } catch {
          slotBigInt = 0n
        }
      }

      const sigBytes = await signAndSendTransaction(guard.decodedTransaction as never, slotBigInt)
      const signature = getBase58Decoder().decode(sigBytes)
      const explorerUrl = `https://solscan.io/tx/${signature}`

      prependExitReceipt({
        id: `exit-${Date.now()}-${signature.slice(0, 8)}`,
        mint: tokenMint,
        symbol,
        kind: 'mainnet-swap',
        signature,
        explorerUrl,
        outAmountUsdc: activeQuote.outAmountUsdc,
        createdAt: new Date().toISOString(),
      })

      setResultState({
        kind: 'mainnet-swap',
        signature,
        explorerUrl,
        summary: `Submitted Mainnet Jupiter exit of ${symbol} (${pct}%) -> ~${activeQuote.outAmountUsdc.toFixed(2)} USDC.`,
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
      const estUsdcNum = quote ? quote.outAmountUsdc : displayUiAmount * effectivePriceUsd
      const estUsdc = estUsdcNum.toFixed(4)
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

      prependExitReceipt({
        id: `dry-${Date.now()}-${signatureBase64.slice(0, 8)}`,
        mint: tokenMint,
        symbol,
        kind: 'dry-run-sign',
        signature: signatureBase64,
        explorerUrl: null,
        outAmountUsdc: estUsdcNum,
        createdAt: new Date().toISOString(),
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
      const explorerUrl = `https://solscan.io/tx/${signature}?cluster=devnet`
      const estUsdcNum = quote ? quote.outAmountUsdc : displayUiAmount * effectivePriceUsd

      prependExitReceipt({
        id: `memo-${Date.now()}-${signature.slice(0, 8)}`,
        mint: tokenMint,
        symbol,
        kind: 'devnet-memo',
        signature,
        explorerUrl,
        outAmountUsdc: estUsdcNum,
        createdAt: new Date().toISOString(),
      })

      setResultState({
        kind: 'devnet-memo',
        signature,
        explorerUrl,
        summary: `Devnet exit memo transaction broadcast and signed via MWA.`,
      })
    } catch (error) {
      setStatusError(formatError(error))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleShareExitProof() {
    if (!resultState) return
    const lines = [
      `Exit Alarm Proof — ${symbol} (${pct}%)`,
      resultState.summary,
      `Signature: ${resultState.signature}`,
      ...(resultState.explorerUrl ? [`Solscan: ${resultState.explorerUrl}`] : []),
    ]
    await Share.share({ message: lines.join('\n') })
  }

  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-black"
      contentContainerClassName="gap-4 px-4 py-3 pb-12"
    >
      {/* Read-Only X-Ray Mode Banner */}
      {xrayOwner ? (
        <Card className="gap-1.5 border border-amber-500/50 bg-amber-500/10 p-4">
          <View className="flex-row items-center gap-2">
            <Ionicons color="#F59E0B" name="eye-outline" size={18} />
            <Text className="text-sm font-bold text-amber-600 dark:text-amber-400">
              Read-Only X-Ray Mode Active
            </Text>
          </View>
          <Text className="text-xs leading-relaxed text-amber-800 dark:text-amber-200">
            {`Inspecting external wallet ${xrayOwner.slice(0, 6)}...${xrayOwner.slice(-4)}. Live Mainnet swaps are disabled in X-Ray mode to prevent signing mismatched positions.`}
          </Text>
        </Card>
      ) : null}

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
            ? `Cluster is ${asciiUpper(chain.replace('solana:', ''))}, X-Ray mode is active, or wallet holds 0 real ${symbol}. Dry-Run Exit executes real Mobile Wallet Adapter signing so judges and Fake Wallet testers can verify end-to-end exit authorization safely without Mainnet swap errors.`
            : 'Live Mainnet Jupiter v1 route assembled by the Exit Alarm Worker, verified locally by TxGuard, and signed with Mobile Wallet Adapter.'}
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
        {effectivePriceUsd > 0 ? (
          <View className="flex-row items-center justify-between">
            <Text className="text-xs text-neutral-500 dark:text-neutral-400">Spot Price</Text>
            <Text className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              {formatPriceUsd(effectivePriceUsd)}
            </Text>
          </View>
        ) : null}

        {/* Seeker Pro Turbo Priority Exit */}
        <View className="mt-1 flex-row items-center justify-between border-t border-neutral-200/70 pt-3 dark:border-neutral-800">
          <View className="flex-1 pr-3">
            <View className="flex-row items-center gap-1.5">
              <Ionicons color={isSeekerPro ? '#22C55E' : '#9CA3AF'} name="flash" size={14} />
              <Text className="text-xs font-bold text-neutral-900 dark:text-white">
                Seeker Pro Turbo Priority Exit
              </Text>
            </View>
            <Text className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
              {isSeekerPro
                ? 'Boosts Jupiter priority fee cap for faster rug-pull landing.'
                : 'Verify Seeker Genesis Token (SGT) in Settings to unlock Turbo priority fees.'}
            </Text>
          </View>
          <Switch
            disabled={!isSeekerPro}
            onValueChange={setTurboEnabled}
            thumbColor={activeTurbo ? '#22C55E' : '#9CA3AF'}
            trackColor={{ false: '#374151', true: '#22C55E55' }}
            value={activeTurbo}
          />
        </View>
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
            {effectivePriceUsd > 0 ? (
              <View className="flex-row items-center justify-between">
                <Text className="text-xs text-neutral-500 dark:text-neutral-400">
                  Paper Spot Value
                </Text>
                <Text className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  {formatUsdCompact(displayUiAmount * effectivePriceUsd)}
                </Text>
              </View>
            ) : null}
            <View className="flex-row items-center justify-between">
              <Text className="text-xs text-neutral-500 dark:text-neutral-400">Est. Output</Text>
              <Text className="text-lg font-extrabold text-green-500">
                {`${quote.outAmountUsdc.toFixed(4)} USDC`}
              </Text>
            </View>
            <View className="flex-row items-center justify-between">
              <Text className="text-xs text-neutral-500 dark:text-neutral-400">Price Impact</Text>
              <Text className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                {`${Number(quote.priceImpactPct).toFixed(3)}%`}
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

            {/* Local TxGuard Verification Status */}
            {txGuard ? (
              txGuard.ok ? (
                <View className="mt-1 flex-row items-center gap-1.5 rounded-lg border border-green-500/40 bg-green-500/10 px-3 py-2">
                  <Ionicons color="#22C55E" name="shield-checkmark" size={16} />
                  <Text className="text-xs font-bold text-green-600 dark:text-green-400">
                    ✓ TxGuard Verified
                  </Text>
                  <Text className="ml-auto text-[11px] text-neutral-500 dark:text-neutral-400">
                    {`${txGuard.programIds.length} allowlisted program(s)`}
                  </Text>
                </View>
              ) : (
                <View className="mt-1 gap-1 rounded-lg border border-red-500/50 bg-red-500/10 px-3 py-2.5">
                  <View className="flex-row items-center gap-1.5">
                    <Ionicons color="#EF4444" name="warning" size={16} />
                    <Text className="text-xs font-bold text-red-500">✕ TxGuard Blocked</Text>
                  </View>
                  {txGuard.reasons.map((reason, idx) => (
                    <Text key={idx} className="text-[11px] text-red-600 dark:text-red-300">
                      {`• ${reason}`}
                    </Text>
                  ))}
                </View>
              )
            ) : null}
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
          isDisabled={submitting || Boolean(txGuard && !txGuard.ok)}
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
          <View className="flex-row gap-2">
            {resultState.explorerUrl ? (
              <Button
                className="flex-1"
                onPress={() => void Linking.openURL(resultState.explorerUrl!)}
                size="sm"
                variant="outline"
              >
                <Button.Label>View on Solscan</Button.Label>
              </Button>
            ) : null}
            <Button
              className="flex-1"
              onPress={() => void handleShareExitProof()}
              size="sm"
              variant="outline"
            >
              <View className="flex-row items-center gap-1.5">
                <Ionicons color={tintColor} name="share-social-outline" size={15} />
                <Button.Label>Share Exit Proof</Button.Label>
              </View>
            </Button>
          </View>
        </Card>
      ) : null}

      <CoinGeckoAttribution />
    </ScrollView>
  )
}
