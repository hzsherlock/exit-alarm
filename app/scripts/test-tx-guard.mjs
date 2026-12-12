import assert from 'node:assert/strict'
import test from 'node:test'

import {
  AccountRole,
  address,
  appendTransactionMessageInstruction,
  compileTransaction,
  createTransactionMessage,
  getBase64Decoder,
  getTransactionEncoder,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from '@solana/kit'

import {
  JUPITER_V6_PROGRAM_ID,
  uiAmountToRawUnitsString,
  verifySwapTransactionWithTxGuard,
} from '../src/features/alarm/tx-guard.ts'

const TEST_OWNER = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'
const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const SYSTEM_PROGRAM_ID = '11111111111111111111111111111111'
const VOTE_PROGRAM_ID = 'Vote111111111111111111111111111111111111111'
const DUMMY_BLOCKHASH = '11111111111111111111111111111111'

let cachedLiveSwapTxBase64 = null

async function fetchWithRetry(url, init, attempts = 3) {
  let lastErr
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fetch(url, init)
    } catch (err) {
      lastErr = err
      if (i < attempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, 400 * (i + 1)))
      }
    }
  }
  throw lastErr
}

async function fetchLiveJupiterSwapTxBase64() {
  if (cachedLiveSwapTxBase64) return cachedLiveSwapTxBase64

  const quoteUrl =
    `https://lite-api.jup.ag/swap/v1/quote` +
    `?inputMint=${BONK_MINT}&outputMint=${USDC_MINT}&amount=1000000000&slippageBps=150`
  const quoteRes = await fetchWithRetry(quoteUrl, { headers: { Accept: 'application/json' } })
  assert.equal(quoteRes.ok, true, `Jupiter quote HTTP ${quoteRes.status}`)
  const quoteResponse = await quoteRes.json()

  const swapRes = await fetchWithRetry('https://lite-api.jup.ag/swap/v1/swap', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      quoteResponse,
      userPublicKey: TEST_OWNER,
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
    }),
  })
  assert.equal(swapRes.ok, true, `Jupiter swap HTTP ${swapRes.status}`)
  const swapJson = await swapRes.json()
  assert.equal(typeof swapJson.swapTransaction, 'string', 'swapTransaction must be a base64 string')
  assert.ok(swapJson.swapTransaction.length > 0, 'swapTransaction must be non-empty')

  cachedLiveSwapTxBase64 = swapJson.swapTransaction
  return cachedLiveSwapTxBase64
}

function buildV0Base64Tx(instructions) {
  let msg = createTransactionMessage({ version: 0 })
  msg = setTransactionMessageFeePayer(address(TEST_OWNER), msg)
  msg = setTransactionMessageLifetimeUsingBlockhash(
    { blockhash: DUMMY_BLOCKHASH, lastValidBlockHeight: 100n },
    msg,
  )
  for (const ix of instructions) {
    msg = appendTransactionMessageInstruction(ix, msg)
  }
  const compiled = compileTransaction(msg)
  const bytes = getTransactionEncoder().encode(compiled)
  return getBase64Decoder().decode(bytes)
}

test('Test 1: Live Jupiter BONK -> USDC /swap approval', async () => {
  const swapTransactionBase64 = await fetchLiveJupiterSwapTxBase64()
  const res = verifySwapTransactionWithTxGuard({
    swapTransactionBase64,
    expectedOwner: TEST_OWNER,
    assembledAtMs: Date.now(),
  })

  assert.equal(res.ok, true, `Expected TxGuard ok=true, got reasons: ${res.reasons.join('; ')}`)
  assert.equal(res.feePayer, TEST_OWNER)
  assert.equal(res.numSigners, 1)
  assert.equal(res.programIds.includes(JUPITER_V6_PROGRAM_ID), true)
  assert.equal(res.reasons.length, 0)
  assert.notEqual(res.decodedTransaction, null)
})

test('Test 2: Fee-payer hijack rejection', async () => {
  const swapTransactionBase64 = await fetchLiveJupiterSwapTxBase64()
  const res = verifySwapTransactionWithTxGuard({
    swapTransactionBase64,
    expectedOwner: BONK_MINT,
    assembledAtMs: Date.now(),
  })

  assert.equal(res.ok, false)
  assert.equal(
    res.reasons.some((r) => r.includes('Fee payer mismatch')),
    true,
    `Expected 'Fee payer mismatch' in reasons, got: ${res.reasons.join('; ')}`,
  )
  assert.equal(res.decodedTransaction, null)
})

test('Test 3: Unauthorized drainer program ID rejection', () => {
  const swapTransactionBase64 = buildV0Base64Tx([
    { programAddress: address(JUPITER_V6_PROGRAM_ID), accounts: [], data: new Uint8Array([1]) },
    { programAddress: address(VOTE_PROGRAM_ID), accounts: [], data: new Uint8Array([2]) },
  ])

  const res = verifySwapTransactionWithTxGuard({
    swapTransactionBase64,
    expectedOwner: TEST_OWNER,
    assembledAtMs: Date.now(),
  })

  assert.equal(res.ok, false)
  assert.equal(
    res.reasons.some((r) => r.includes('Unauthorized program')),
    true,
    `Expected 'Unauthorized program' in reasons, got: ${res.reasons.join('; ')}`,
  )
  assert.equal(res.decodedTransaction, null)
})

test('Test 4: Blind SOL transfer without Jupiter v6 rejection', () => {
  const swapTransactionBase64 = buildV0Base64Tx([
    { programAddress: address(SYSTEM_PROGRAM_ID), accounts: [], data: new Uint8Array([0]) },
  ])

  const res = verifySwapTransactionWithTxGuard({
    swapTransactionBase64,
    expectedOwner: TEST_OWNER,
    assembledAtMs: Date.now(),
  })

  assert.equal(res.ok, false)
  assert.equal(
    res.reasons.some((r) => r.includes('Jupiter Swap v6')),
    true,
    `Expected 'Jupiter Swap v6' in reasons, got: ${res.reasons.join('; ')}`,
  )
  assert.equal(res.decodedTransaction, null)
})

test('Test 5: Hidden co-signer (numSignerAccounts = 2) and stale quote (> 25s) rejection', async () => {
  const coSignerTxBase64 = buildV0Base64Tx([
    {
      programAddress: address(JUPITER_V6_PROGRAM_ID),
      accounts: [{ address: address(BONK_MINT), role: AccountRole.READONLY_SIGNER }],
      data: new Uint8Array([1]),
    },
  ])

  const coSignerRes = verifySwapTransactionWithTxGuard({
    swapTransactionBase64: coSignerTxBase64,
    expectedOwner: TEST_OWNER,
    assembledAtMs: Date.now(),
  })

  assert.equal(coSignerRes.ok, false)
  assert.equal(coSignerRes.numSigners, 2)
  assert.equal(
    coSignerRes.reasons.some((r) => r.includes('Unexpected signer count')),
    true,
    `Expected 'Unexpected signer count' in reasons, got: ${coSignerRes.reasons.join('; ')}`,
  )

  const liveSwapTxBase64 = await fetchLiveJupiterSwapTxBase64()
  const staleRes = verifySwapTransactionWithTxGuard({
    swapTransactionBase64: liveSwapTxBase64,
    expectedOwner: TEST_OWNER,
    assembledAtMs: Date.now() - 30_000,
  })

  assert.equal(staleRes.ok, false)
  assert.equal(staleRes.isStaleQuote, true)
  assert.equal(staleRes.decodedTransaction, null)
})

test('Test 6: uiAmountToRawUnitsString BigInt precision', () => {
  assert.equal(uiAmountToRawUnitsString(12500000, 5), '1250000000000')
  assert.equal(uiAmountToRawUnitsString(1.25e-5, 9), '12500')
  const large = uiAmountToRawUnitsString('9876543210987654321.123456', 6)
  assert.equal(large, '9876543210987654321123456')
  assert.equal(large.includes('e'), false)
  assert.equal(large.includes('E'), false)
})
