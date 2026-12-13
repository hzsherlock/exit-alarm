import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import { getBase58Decoder } from '@solana/kit'
import { useQueries } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { Chip } from 'heroui-native/chip'
import { useMemo, useState } from 'react'
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, Share, Text, View } from 'react-native'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { useHasSeekerGenesisToken } from '@/features/wallet/data-access/use-has-seeker-genesis-token'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { executeWalletSignMessage } from '@/features/wallet/util/execute-wallet-sign-message'
import { formatError } from '@/features/wallet/util/format-error'
import { fetchExitQuote } from './api-client'
import { $demoMode, $seekerProByWallet, $xrayOwner, prependExitReceipt } from './store'
import { uiAmountToRawUnitsString, verifySwapTransactionWithTxGuard } from './tx-guard'
import type { ExitQuoteResponse, TokenHolding } from './types'
import { CoinGeckoAttribution } from './ui/coingecko-attribution'
import { asciiUpper, formatTokenBalance, formatUsdCompact } from './ui/format'
import { RiskBadge } from './ui/risk-badge'
import { useExitAlarmPortfolio } from './wallet-tokens'

type ThresholdFilter = 70 | 45

type BagExecState =
  | { status: 'queued' }
  | { status: 'quoting' }
  | { status: 'signing' }
  | { status: 'evacuated'; signature: string; explorerUrl: string; outAmountUsdc: number }
  | { status: 'blocked'; reason: string }
  | { status: 'failed'; reason: string }

function resolveQuoteRawAmount(token: TokenHolding): string {
  if (/^\d+$/.test(token.rawBalance) && BigInt(token.rawBalance) > 0n) {
    return token.rawBalance
  }
  const fallbackUi =
    token.uiBalance > 0
      ? token.uiBalance
      : token.priceUsd > 0
        ? Math.max(100, Math.round(25 / token.priceUsd))
        : 100
  const raw = uiAmountToRawUnitsString(fallbackUi, token.decimals)
  return /^\d+$/.test(raw) && BigInt(raw) > 0n ? raw : '1'
}

function estimateFallbackRealizable(token: TokenHolding): number {
  if (token.exitReality) return token.exitReality.estRealizableUsd
  const spot = token.usdValue
  const depth = token.liquidityUsd / 2
  if (depth <= 0 || spot <= 0) return 0
  return ((depth * spot) / (depth + spot)) * 0.997
}

export function PanicExitScreen() {
  const wallet = useMobileWallet()
  const { account, chain, client, connect, signAndSendTransaction, signMessages } = wallet
  const { tintColor } = useTheme()

  const demoMode = useStore($demoMode)
  const xrayOwner = useStore($xrayOwner)
  const seekerProMap = useStore($seekerProByWallet)
  const sgtQuery = useHasSeekerGenesisToken(
    account?.address ?? ('11111111111111111111111111111111' as never),
  )
  const isSeekerPro = Boolean(account && (seekerProMap[account.address.toString()] || sgtQuery.data))

  const portfolioQuery = useExitAlarmPortfolio(demoMode)
  const portfolio = portfolioQuery.data
  const allTokens = useMemo(() => portfolio?.tokens ?? [], [portfolio?.tokens])

  const criticalCount = useMemo(
    () => allTokens.filter((t) => t.risk.score >= 70).length,
    [allTokens],
  )

  const [manualThreshold, setManualThreshold] = useState<ThresholdFilter | null>(null)
  const activeThreshold: ThresholdFilter =
    manualThreshold !== null ? manualThreshold : criticalCount > 0 ? 70 : 45

  const eligibleTokens = useMemo(
    () => allTokens.filter((t) => t.risk.score >= activeThreshold),
    [allTokens, activeThreshold],
  )

  const [deselectedMints, setDeselectedMints] = useState<Record<string, boolean>>({})
  const selectedTokens = useMemo(
    () => eligibleTokens.filter((t) => !deselectedMints[t.mint]),
    [eligibleTokens, deselectedMints],
  )

  const isMainnet = chain === 'solana:mainnet'

  const isTokenLiveSwappable = (token: TokenHolding): boolean =>
    isMainnet &&
    Boolean(account) &&
    !xrayOwner &&
    token.programType !== 'demo-watchlist' &&
    /^\d+$/.test(token.rawBalance) &&
    BigInt(token.rawBalance) > 0n

  const liveSwappableSelected = useMemo(
    () => selectedTokens.filter((t) => isTokenLiveSwappable(t)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedTokens, isMainnet, account?.address, xrayOwner],
  )

  const isLiveMainnetBatch =
    isMainnet && Boolean(account) && !xrayOwner && liveSwappableSelected.length > 0

  const quoteQueries = useQueries({
    queries: selectedTokens.map((token) => {
      const rawAmount = resolveQuoteRawAmount(token)
      const dryRun = !(
        isMainnet &&
        Boolean(account) &&
        !xrayOwner &&
        token.programType !== 'demo-watchlist'
      )
      return {
        queryKey: [
          'exit-alarm-panic-quote',
          token.mint,
          rawAmount,
          dryRun,
          isSeekerPro,
          account?.address ?? 'none',
        ],
        staleTime: 15_000,
        queryFn: () =>
          fetchExitQuote({
            inputMint: token.mint,
            amount: rawAmount,
            owner: account?.address.toString(),
            slippageBps: 150,
            dryRun,
            turbo: isSeekerPro,
          }),
      }
    }),
  })

  const quoteByMint = useMemo(() => {
    const map = new Map<
      string,
      { quote: ExitQuoteResponse | undefined; isLoading: boolean; isError: boolean }
    >()
    selectedTokens.forEach((token, idx) => {
      const q = quoteQueries[idx]
      map.set(token.mint, {
        quote: q?.data,
        isLoading: Boolean(q?.isLoading || q?.isFetching),
        isError: Boolean(q?.isError),
      })
    })
    return map
  }, [selectedTokens, quoteQueries])

  const txGuardByMint = useMemo(() => {
    const map = new Map<string, ReturnType<typeof verifySwapTransactionWithTxGuard>>()
    if (!account) return map
    for (const token of selectedTokens) {
      if (!isTokenLiveSwappable(token)) continue
      const q = quoteByMint.get(token.mint)?.quote
      if (!q?.swapTransaction) continue
      map.set(
        token.mint,
        verifySwapTransactionWithTxGuard({
          swapTransactionBase64: q.swapTransaction,
          expectedOwner: account.address.toString(),
          assembledAtMs: q.assembledAtMs,
        }),
      )
    }
    return map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, selectedTokens, quoteByMint, isMainnet, xrayOwner])

  const totalPaperSpotUsd = useMemo(
    () => selectedTokens.reduce((sum, t) => sum + (t.exitReality?.spotValueUsd ?? t.usdValue), 0),
    [selectedTokens],
  )

  const totalRescueUsdc = useMemo(
    () =>
      selectedTokens.reduce((sum, t) => {
        const q = quoteByMint.get(t.mint)?.quote
        if (q && Number.isFinite(q.outAmountUsdc) && q.outAmountUsdc > 0) {
          return sum + q.outAmountUsdc
        }
        return sum + estimateFallbackRealizable(t)
      }, 0),
    [selectedTokens, quoteByMint],
  )

  const [executing, setExecuting] = useState(false)
  const [bagStates, setBagStates] = useState<Record<string, BagExecState>>({})
  const [execError, setExecError] = useState<string | null>(null)
  const [liveSummary, setLiveSummary] = useState<{
    evacuated: { symbol: string; mint: string; signature: string; explorerUrl: string; outAmountUsdc: number }[]
    failedCount: number
    totalRescuedUsdc: number
  } | null>(null)
  const [batchDryRunProof, setBatchDryRunProof] = useState<{
    signature: string
    bagCount: number
    totalEstUsdc: number
    summary: string
  } | null>(null)

  function toggleMintSelected(mint: string) {
    if (executing) return
    setDeselectedMints((prev) => ({ ...prev, [mint]: !prev[mint] }))
  }

  async function handleLiveEvacuationQueue() {
    if (!account || liveSwappableSelected.length === 0 || executing) return
    setExecuting(true)
    setExecError(null)
    setLiveSummary(null)
    setBatchDryRunProof(null)

    const initial: Record<string, BagExecState> = {}
    for (const token of liveSwappableSelected) {
      initial[token.mint] = { status: 'queued' }
    }
    setBagStates(initial)

    const evacuated: {
      symbol: string
      mint: string
      signature: string
      explorerUrl: string
      outAmountUsdc: number
    }[] = []
    let failedCount = 0

    for (const token of liveSwappableSelected) {
      try {
        setBagStates((prev) => ({ ...prev, [token.mint]: { status: 'quoting' } }))
        const rawAmount = resolveQuoteRawAmount(token)
        let activeQuote = quoteByMint.get(token.mint)?.quote

        if (
          !activeQuote ||
          !activeQuote.swapTransaction ||
          !activeQuote.assembledAtMs ||
          Date.now() - activeQuote.assembledAtMs > 12_000
        ) {
          const displayedOutUsdc = activeQuote?.outAmountUsdc ?? 0
          const refreshed = await fetchExitQuote({
            inputMint: token.mint,
            amount: rawAmount,
            owner: account.address.toString(),
            slippageBps: 150,
            dryRun: false,
            turbo: isSeekerPro,
          })
          if (displayedOutUsdc > 0 && refreshed.outAmountUsdc < displayedOutUsdc * 0.97) {
            failedCount += 1
            for (const q of quoteQueries) void q.refetch()
            setBagStates((prev) => ({
              ...prev,
              [token.mint]: {
                status: 'blocked',
                reason: `Quote dropped >3% during refresh ($${displayedOutUsdc.toFixed(2)} -> $${refreshed.outAmountUsdc.toFixed(2)} USDC). Review updated quote and retry.`,
              },
            }))
            continue
          }
          activeQuote = refreshed
        }

        const guard = verifySwapTransactionWithTxGuard({
          swapTransactionBase64: activeQuote.swapTransaction ?? '',
          expectedOwner: account.address.toString(),
          assembledAtMs: activeQuote.assembledAtMs,
        })

        if (!guard.ok || !guard.decodedTransaction) {
          failedCount += 1
          setBagStates((prev) => ({
            ...prev,
            [token.mint]: {
              status: 'blocked',
              reason: guard.reasons.join(' ') || 'Blocked by local TxGuard.',
            },
          }))
          continue
        }

        setBagStates((prev) => ({ ...prev, [token.mint]: { status: 'signing' } }))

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
          id: `panic-${Date.now()}-${signature.slice(0, 8)}`,
          mint: token.mint,
          symbol: token.symbol,
          kind: 'mainnet-swap',
          signature,
          explorerUrl,
          outAmountUsdc: activeQuote.outAmountUsdc,
          createdAt: new Date().toISOString(),
        })

        evacuated.push({
          symbol: token.symbol,
          mint: token.mint,
          signature,
          explorerUrl,
          outAmountUsdc: activeQuote.outAmountUsdc,
        })

        setBagStates((prev) => ({
          ...prev,
          [token.mint]: {
            status: 'evacuated',
            signature,
            explorerUrl,
            outAmountUsdc: activeQuote.outAmountUsdc,
          },
        }))
      } catch (err) {
        failedCount += 1
        setBagStates((prev) => ({
          ...prev,
          [token.mint]: { status: 'failed', reason: formatError(err) },
        }))
      }
    }

    const totalRescuedUsdc = evacuated.reduce((sum, item) => sum + item.outAmountUsdc, 0)
    setLiveSummary({ evacuated, failedCount, totalRescuedUsdc })
    setExecuting(false)
  }

  async function handleBatchDryRunSign() {
    if (!account || selectedTokens.length === 0 || executing) return
    setExecuting(true)
    setExecError(null)
    setLiveSummary(null)
    setBatchDryRunProof(null)

    try {
      const tokenLines = selectedTokens.map((t) => {
        const q = quoteByMint.get(t.mint)?.quote
        const est = q?.outAmountUsdc ?? estimateFallbackRealizable(t)
        return `bag=${t.symbol} (${t.mint}) risk=${t.risk.score}/100 estUsdc=${est.toFixed(4)}`
      })

      const manifest = [
        'EXIT_ALARM_BATCH_PANIC_ORDER_V1',
        `cluster=${chain}`,
        `owner=${account.address}`,
        `bagsCount=${selectedTokens.length}`,
        `totalEstUsdc=${totalRescueUsdc.toFixed(4)}`,
        `timestamp=${new Date().toISOString()}`,
        ...tokenLines,
      ].join('\n')

      const signatureBase64 = await executeWalletSignMessage({
        text: manifest,
        signMessages,
      })

      prependExitReceipt({
        id: `batch-${Date.now()}-${signatureBase64.slice(0, 8)}`,
        mint: selectedTokens[0]?.mint ?? 'batch-panic',
        symbol: `${selectedTokens.length} BAGS`,
        kind: 'batch-panic',
        signature: signatureBase64,
        explorerUrl: null,
        outAmountUsdc: totalRescueUsdc,
        createdAt: new Date().toISOString(),
      })

      setBatchDryRunProof({
        signature: signatureBase64,
        bagCount: selectedTokens.length,
        totalEstUsdc: totalRescueUsdc,
        summary: `Signed deterministic batch evacuation manifest for ${selectedTokens.length} risky bag(s) (~${totalRescueUsdc.toFixed(2)} USDC) in 1 MWA tap.`,
      })
    } catch (err) {
      setExecError(formatError(err))
    } finally {
      setExecuting(false)
    }
  }

  async function handleShareRescueProof() {
    if (liveSummary) {
      const lines = [
        `Exit Alarm Panic Evacuation — ${liveSummary.evacuated.length} bag(s) rescued (~${liveSummary.totalRescuedUsdc.toFixed(2)} USDC)`,
        ...liveSummary.evacuated.map(
          (item) => `• ${item.symbol} (~${item.outAmountUsdc.toFixed(2)} USDC): ${item.explorerUrl}`,
        ),
      ]
      await Share.share({ message: lines.join('\n') })
      return
    }
    if (batchDryRunProof) {
      const lines = [
        `Exit Alarm Batch Panic Proof — ${batchDryRunProof.bagCount} bag(s) (~${batchDryRunProof.totalEstUsdc.toFixed(2)} USDC)`,
        batchDryRunProof.summary,
        `MWA Signature: ${batchDryRunProof.signature}`,
      ]
      await Share.share({ message: lines.join('\n') })
    }
  }

  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-black"
      contentContainerClassName="gap-4 px-4 py-3 pb-12"
      refreshControl={
        <RefreshControl
          onRefresh={() => void portfolioQuery.refetch()}
          refreshing={portfolioQuery.isRefetching}
          tintColor={tintColor}
        />
      }
    >
      {/* Read-Only X-Ray Banner */}
      {xrayOwner ? (
        <Card className="gap-1.5 border border-amber-500/50 bg-amber-500/10 p-4">
          <View className="flex-row items-center gap-2">
            <Ionicons color="#F59E0B" name="eye-outline" size={18} />
            <Text className="text-sm font-bold text-amber-600 dark:text-amber-400">
              Read-Only X-Ray Mode
            </Text>
          </View>
          <Text className="text-xs leading-relaxed text-amber-800 dark:text-amber-200">
            {`Viewing external wallet ${ellipsify(xrayOwner, 5)}. Live Mainnet swaps are locked — Dry-Run preview and manifest signing only.`}
          </Text>
        </Card>
      ) : null}

      {/* Evacuation Summary Hero */}
      <Card className="gap-3 border border-red-500/40 p-4">
        <View className="flex-row items-center justify-between gap-2">
          <View className="flex-row items-center gap-2">
            <Ionicons color="#EF4444" name="flash" size={20} />
            <Text className="text-base font-extrabold text-neutral-900 dark:text-white">
              EVACUATION SUMMARY
            </Text>
          </View>
          <Chip color={isLiveMainnetBatch ? 'danger' : 'warning'} size="sm" variant="soft">
            {isLiveMainnetBatch ? 'Live Mainnet Queue' : 'Batch Dry-Run (MWA)'}
          </Chip>
        </View>

        <View className="flex-row items-end justify-between border-t border-neutral-200/70 pt-3 dark:border-neutral-800">
          <View>
            <Text className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
              BAGS QUEUED
            </Text>
            <Text className="text-2xl font-extrabold text-neutral-900 dark:text-white">
              {selectedTokens.length}
            </Text>
          </View>
          <View>
            <Text className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
              PAPER SPOT USD
            </Text>
            <Text className="text-lg font-bold text-neutral-700 dark:text-neutral-300">
              {formatUsdCompact(totalPaperSpotUsd)}
            </Text>
          </View>
          <View className="items-end">
            <Text className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
              EST. REALIZABLE RESCUE
            </Text>
            <Text className="text-xl font-extrabold text-green-500">
              {`~${totalRescueUsdc.toFixed(2)} USDC`}
            </Text>
          </View>
        </View>
      </Card>

      {/* Threshold Filter Toggle */}
      <View className="flex-row gap-2">
        <Button
          className="flex-1"
          isDisabled={executing}
          onPress={() => setManualThreshold(70)}
          size="sm"
          variant={activeThreshold === 70 ? 'danger' : 'outline'}
        >
          <Button.Label>{`Critical (Risk ≥ 70)`}</Button.Label>
        </Button>
        <Button
          className="flex-1"
          isDisabled={executing}
          onPress={() => setManualThreshold(45)}
          size="sm"
          variant={activeThreshold === 45 ? 'danger' : 'outline'}
        >
          <Button.Label>{`High + Critical (≥ 45)`}</Button.Label>
        </Button>
      </View>

      {/* Loading / Empty States */}
      {portfolioQuery.isLoading ? (
        <View className="items-center gap-2 py-8">
          <ActivityIndicator color={tintColor} size="large" />
          <Text className="text-xs text-neutral-500 dark:text-neutral-400">
            Scanning portfolio for evacuation targets...
          </Text>
        </View>
      ) : eligibleTokens.length === 0 ? (
        <Card className="gap-2 p-5">
          <View className="flex-row items-center gap-2">
            <Ionicons color="#22C55E" name="shield-checkmark" size={20} />
            <Text className="text-base font-bold text-neutral-900 dark:text-white">
              No Bags Above Risk Threshold
            </Text>
          </View>
          <Text className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
            {activeThreshold === 70
              ? 'Zero tokens currently have Risk ≥ 70. Switch to High + Critical (≥ 45) to inspect medium-high risk bags.'
              : 'All monitored tokens are currently below Risk 45.'}
          </Text>
        </Card>
      ) : (
        <View className="gap-3">
          {eligibleTokens.map((token) => {
            const isSelected = !deselectedMints[token.mint]
            const qState = quoteByMint.get(token.mint)
            const q = qState?.quote
            const guard = txGuardByMint.get(token.mint)
            const bagExec = bagStates[token.mint]
            const liveCapable = isTokenLiveSwappable(token)

            return (
              <Card key={token.mint} className="gap-2.5 p-4">
                <View className="flex-row items-center justify-between gap-2">
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: isSelected }}
                    className="flex-1 flex-row items-center gap-2.5"
                    onPress={() => toggleMintSelected(token.mint)}
                  >
                    <Ionicons
                      color={isSelected ? '#EF4444' : '#9CA3AF'}
                      name={isSelected ? 'checkbox' : 'square-outline'}
                      size={22}
                    />
                    <View className="flex-1">
                      <View className="flex-row items-center gap-1.5">
                        <Text className="text-base font-bold text-neutral-900 dark:text-white" numberOfLines={1}>
                          {token.symbol}
                        </Text>
                        {token.programType === 'token-2022' ? (
                          <View className="rounded bg-purple-500/15 px-1.5 py-0.5">
                            <Text className="text-[10px] font-bold text-purple-500">TOKEN-2022</Text>
                          </View>
                        ) : null}
                      </View>
                      <Text className="text-xs text-neutral-500 dark:text-neutral-400" numberOfLines={1}>
                        {`${formatTokenBalance(token.uiBalance)} · Spot ${formatUsdCompact(token.usdValue)}`}
                      </Text>
                    </View>
                  </Pressable>
                  <RiskBadge compact level={token.risk.level} score={token.risk.score} />
                </View>

                {isSelected ? (
                  <View className="gap-1.5 border-t border-neutral-200/70 pt-2.5 dark:border-neutral-800">
                    {qState?.isLoading && !q ? (
                      <View className="flex-row items-center gap-2">
                        <ActivityIndicator color={tintColor} size="small" />
                        <Text className="text-xs text-neutral-500 dark:text-neutral-400">
                          Fetching live Jupiter /quote...
                        </Text>
                      </View>
                    ) : q ? (
                      <View className="flex-row items-center justify-between">
                        <Text className="text-xs font-bold text-green-500">
                          {`Est. ${q.outAmountUsdc.toFixed(4)} USDC`}
                        </Text>
                        <Text className="text-xs text-neutral-600 dark:text-neutral-300">
                          {`Impact: ${Number(q.priceImpactPct).toFixed(3)}%`}
                        </Text>
                      </View>
                    ) : (
                      <Text className="text-xs text-amber-500">
                        {`Thin pool quote unavailable — est. ~${estimateFallbackRealizable(token).toFixed(2)} USDC`}
                      </Text>
                    )}

                    {/* TxGuard Pill for Live Mainnet Quotes */}
                    {liveCapable && guard ? (
                      guard.ok ? (
                        <View className="flex-row items-center gap-1.5 self-start rounded-md border border-green-500/40 bg-green-500/10 px-2 py-1">
                          <Ionicons color="#22C55E" name="shield-checkmark" size={13} />
                          <Text className="text-[11px] font-bold text-green-600 dark:text-green-400">
                            ✓ TxGuard Verified
                          </Text>
                        </View>
                      ) : (
                        <View className="gap-0.5 rounded-md border border-red-500/40 bg-red-500/10 px-2 py-1">
                          <Text className="text-[11px] font-bold text-red-500">✕ Blocked</Text>
                          <Text className="text-[10px] text-red-500" numberOfLines={2}>
                            {guard.reasons.join(' ')}
                          </Text>
                        </View>
                      )
                    ) : null}

                    {/* Per-Bag Evacuation Queue Status */}
                    {bagExec ? (
                      <View className="flex-row items-center justify-between rounded-lg bg-neutral-100 px-2.5 py-1.5 dark:bg-neutral-900">
                        <Text className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                          {bagExec.status === 'queued'
                            ? 'Queued...'
                            : bagExec.status === 'quoting'
                              ? 'Refreshing fresh /quote...'
                              : bagExec.status === 'signing'
                                ? 'Awaiting MWA signature...'
                                : bagExec.status === 'evacuated'
                                  ? `✓ Evacuated (~${bagExec.outAmountUsdc.toFixed(2)} USDC)`
                                  : bagExec.status === 'blocked'
                                    ? `✕ TxGuard Blocked`
                                    : `✕ Failed: ${bagExec.reason}`}
                        </Text>
                        {bagExec.status === 'evacuated' ? (
                          <Pressable
                            accessibilityRole="link"
                            onPress={() => void Linking.openURL(bagExec.explorerUrl)}
                          >
                            <Text className="text-xs font-bold text-blue-500">Solscan ↗</Text>
                          </Pressable>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </Card>
            )
          })}
        </View>
      )}

      {/* Primary Evacuation Action CTA */}
      {selectedTokens.length > 0 ? (
        !account ? (
          <WalletUiConnectButton connect={connect} size="lg">
            Connect Wallet to Evacuate
          </WalletUiConnectButton>
        ) : isLiveMainnetBatch ? (
          <Button
            isDisabled={executing}
            onPress={() => void handleLiveEvacuationQueue()}
            size="lg"
            variant="danger"
          >
            <View className="flex-row items-center gap-2">
              <Ionicons color="#FFFFFF" name="flash" size={18} />
              <Button.Label>
                {executing
                  ? 'Evacuating Bags Sequentially...'
                  : `Start Guided Evacuation (${liveSwappableSelected.length} Bags)`}
              </Button.Label>
            </View>
          </Button>
        ) : (
          <Button
            isDisabled={executing}
            onPress={() => void handleBatchDryRunSign()}
            size="lg"
            variant="danger"
          >
            <View className="flex-row items-center gap-2">
              <Ionicons color="#FFFFFF" name="key-outline" size={18} />
              <Button.Label>
                {executing
                  ? 'Awaiting MWA Signature...'
                  : `Batch Dry-Run Exit (MWA Sign All · ${selectedTokens.length})`}
              </Button.Label>
            </View>
          </Button>
        )
      ) : null}

      {/* Execution Error */}
      {execError ? (
        <Card className="gap-1.5 border border-red-500/40 p-4">
          <Text className="text-sm font-bold text-red-500">Evacuation Signing Error</Text>
          <Text className="text-xs text-neutral-600 dark:text-neutral-300">{execError}</Text>
        </Card>
      ) : null}

      {/* Completed Live Evacuation Proof Card */}
      {liveSummary ? (
        <Card className="gap-3 border border-green-500/40 p-4">
          <View className="flex-row items-center gap-2">
            <Ionicons color="#22C55E" name="checkmark-circle" size={22} />
            <Text className="text-base font-bold text-green-500">
              {`Evacuation Complete (${liveSummary.evacuated.length} Rescued)`}
            </Text>
          </View>
          <Text className="text-xs text-neutral-600 dark:text-neutral-300">
            {`Total estimated rescue: ~${liveSummary.totalRescuedUsdc.toFixed(2)} USDC.${
              liveSummary.failedCount > 0
                ? ` ${liveSummary.failedCount} thin/blocked pool(s) skipped safely.`
                : ''
            }`}
          </Text>
          {liveSummary.evacuated.map((item) => (
            <Button
              key={item.signature}
              onPress={() => void Linking.openURL(item.explorerUrl)}
              size="sm"
              variant="outline"
            >
              <Button.Label>{`Solscan TX: ${item.symbol} (~${item.outAmountUsdc.toFixed(2)} USDC)`}</Button.Label>
            </Button>
          ))}
          <Button onPress={() => void handleShareRescueProof()} size="sm" variant="outline">
            <View className="flex-row items-center gap-1.5">
              <Ionicons color={tintColor} name="share-social-outline" size={15} />
              <Button.Label>Share Rescue Proof</Button.Label>
            </View>
          </Button>
        </Card>
      ) : null}

      {/* Completed Batch Dry-Run Proof Card */}
      {batchDryRunProof ? (
        <Card className="gap-2.5 border border-green-500/40 p-4">
          <View className="flex-row items-center gap-2">
            <Ionicons color="#22C55E" name="checkmark-circle" size={22} />
            <Text className="text-base font-bold text-green-500">
              Batch Dry-Run Proof Signed via MWA!
            </Text>
          </View>
          <Text className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
            {batchDryRunProof.summary}
          </Text>
          <View className="rounded-lg bg-neutral-100 p-2.5 dark:bg-neutral-900">
            <Text className="text-[10px] font-semibold text-neutral-500">
              {`MWA SIGNATURE (${asciiUpper(chain.replace('solana:', ''))})`}
            </Text>
            <Text className="mt-1 font-mono text-xs text-neutral-800 dark:text-neutral-200" selectable>
              {batchDryRunProof.signature}
            </Text>
          </View>
          <Button onPress={() => void handleShareRescueProof()} size="sm" variant="outline">
            <View className="flex-row items-center gap-1.5">
              <Ionicons color={tintColor} name="share-social-outline" size={15} />
              <Button.Label>Share Rescue Proof</Button.Label>
            </View>
          </Button>
        </Card>
      ) : null}

      <CoinGeckoAttribution source={portfolio?.source} />
    </ScrollView>
  )
}
