import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { validateOrderAgainstRisk } from '../src/db/repository.ts';
import { AIRouterService, type AIProvider } from '../src/services/ai/provider.ts';
import {
  PythonTradingBridge,
  buildSignedServiceHeaders,
} from '../src/services/pythonBridge.ts';
import type {
  AISettingsRecord,
  DeploymentApprovalRecord,
  RiskConfigRecord,
} from '../src/shared/types.ts';

const baseRisk: RiskConfigRecord = {
  id: 1,
  maxPositionUsdt: 2500,
  maxDailyLossUsdt: 500,
  maxSlippageBps: 35,
  minArbSpreadBps: 20,
  maxOpenOrders: 6,
  circuitBreakerPct: 4.5,
  allowedPairs: ['SOL/USDT', 'SOL/USDC'],
  updatedByUid: 'tester',
  updatedAt: new Date().toISOString(),
};

const approvedDeployment: DeploymentApprovalRecord = {
  id: 7,
  requestedByUid: 'u1',
  requestedByEmail: 'op@edith.local',
  strategyScope: 'SOL_SPOT',
  capitalLimitUsdt: 1500,
  riskSnapshotJson: '{}',
  justification: 'Paper tests verified',
  status: 'APPROVED',
  reviewedByUid: 'admin1',
  reviewedByEmail: 'admin@edith.local',
  reviewNotes: 'Approved',
  createdAt: new Date().toISOString(),
  reviewedAt: new Date().toISOString(),
};

test('validateOrderAgainstRisk blocks orders when kill switch is engaged', () => {
  const result = validateOrderAgainstRisk({
    mode: 'PAPER',
    killSwitchEngaged: true,
    activeApproval: null,
    risk: baseRisk,
    symbol: 'SOL/USDT',
    quantity: 2,
    limitPrice: 140,
    expectedEdgeBps: null,
    strategy: 'SOL_SPOT',
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.reason, /Kill Switch/i);
  }
});

test('validateOrderAgainstRisk blocks LIVE trading without APPROVED deployment', () => {
  const result = validateOrderAgainstRisk({
    mode: 'LIVE',
    killSwitchEngaged: false,
    activeApproval: null,
    risk: baseRisk,
    symbol: 'SOL/USDT',
    quantity: 2,
    limitPrice: 140,
    expectedEdgeBps: null,
    strategy: 'SOL_SPOT',
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.reason, /APPROVED/i);
  }
});

test('validateOrderAgainstRisk blocks LIVE order exceeding approved capital limit', () => {
  const result = validateOrderAgainstRisk({
    mode: 'LIVE',
    killSwitchEngaged: false,
    activeApproval: approvedDeployment,
    risk: baseRisk,
    symbol: 'SOL/USDT',
    quantity: 12,
    limitPrice: 150, // 1800 > 1500 approval cap
    expectedEdgeBps: null,
    strategy: 'SOL_SPOT',
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.reason, /capital limit/i);
  }
});

test('validateOrderAgainstRisk enforces minArbSpreadBps and allowedPairs', () => {
  const badPair = validateOrderAgainstRisk({
    mode: 'PAPER',
    killSwitchEngaged: false,
    activeApproval: null,
    risk: baseRisk,
    symbol: 'DOGE/USDT',
    quantity: 100,
    limitPrice: 0.2,
    expectedEdgeBps: null,
    strategy: 'SOL_SPOT',
  });
  assert.equal(badPair.ok, false);

  const lowSpread = validateOrderAgainstRisk({
    mode: 'PAPER',
    killSwitchEngaged: false,
    activeApproval: null,
    risk: baseRisk,
    symbol: 'SOL/USDT',
    quantity: 5,
    limitPrice: 140,
    expectedEdgeBps: 10,
    strategy: 'SOLANA_DEX_ARB',
  });
  assert.equal(lowSpread.ok, false);

  const validPaper = validateOrderAgainstRisk({
    mode: 'PAPER',
    killSwitchEngaged: false,
    activeApproval: null,
    risk: baseRisk,
    symbol: 'SOL/USDT',
    quantity: 5,
    limitPrice: 140,
    expectedEdgeBps: null,
    strategy: 'SOL_SPOT',
  });
  assert.equal(validPaper.ok, true);
});

test('AIRouterService routes primary provider and falls back on error when configured', async () => {
  const settings: AISettingsRecord = {
    id: 1,
    primaryProvider: 'gemini',
    fallbackProvider: 'claude',
    geminiModel: 'gemini-4-hydrogen',
    claudeModel: 'claude-sonnet-4-20250514',
    thinkingLevel: 'MEDIUM',
    advisoryOnly: true,
    maxContextOrders: 25,
    systemPolicy: 'Advisory only.',
    updatedByUid: 'system',
    updatedAt: new Date().toISOString(),
  };

  const failingGemini: AIProvider = {
    name: 'gemini',
    isConfigured: () => false,
    analyze: async () => {
      throw new Error('GEMINI_API_KEY missing');
    },
  };

  const mockClaude: AIProvider = {
    name: 'claude',
    isConfigured: () => true,
    analyze: async () => ({
      provider: 'claude',
      model: 'claude-sonnet-4-20250514',
      summary: 'Claude fallback brief.',
      structured: {
        bias: 'NEUTRAL',
        confidenceLabel: 'Low (Feed Offline)',
        regime: 'Standby',
        keyObservations: ['Fallback invoked cleanly'],
        riskFactors: ['Live feed disconnected'],
        suggestedAction: 'Stay in Paper Mode',
        disclaimer: 'Advisory only.',
      },
      latencyMs: 42,
    }),
  };

  const router = new AIRouterService({
    gemini: failingGemini,
    claude: mockClaude,
  });

  const res = await router.runAnalysis(settings, {
    promptType: 'MARKET_BRIEF',
    symbol: 'SOL/USDT',
    tradingMode: 'PAPER',
    operatorPrompt: 'Assess posture',
    marketContext: {
      pythonConnected: false,
      tickers: [],
      arbitrageCount: 0,
      riskLimits: {},
    },
  });

  assert.equal(res.provider, 'claude');
  assert.equal(res.summary, 'Claude fallback brief.');
});

test('buildSignedServiceHeaders generates valid HMAC-SHA256 signature and PythonTradingBridge never fabricates prices', async () => {
  const prevSecret = process.env.PYTHON_TRADING_HMAC_SECRET;
  const prevKey = process.env.PYTHON_TRADING_API_KEY;
  const prevUrl = process.env.PYTHON_TRADING_SERVICE_URL;

  try {
    process.env.PYTHON_TRADING_HMAC_SECRET = 'test-hmac-secret';
    process.env.PYTHON_TRADING_API_KEY = 'test-api-key';
    delete process.env.PYTHON_TRADING_SERVICE_URL;

    const payload = JSON.stringify({ symbol: 'SOL/USDT', qty: 1 });
    const headers = buildSignedServiceHeaders(payload);
    assert.equal(headers['X-Service-Token'], 'test-api-key');
    assert.ok(headers['X-Edith-Timestamp']);

    const expectedSig = crypto
      .createHmac('sha256', 'test-hmac-secret')
      .update(`${headers['X-Edith-Timestamp']}.${payload}`)
      .digest('hex');
    assert.equal(headers['X-Edith-Signature'], expectedSig);

    const bridge = new PythonTradingBridge();
    const status = await bridge.getStatus();
    assert.equal(status.configured, false);
    assert.equal(status.connected, false);

    const tickers = await bridge.fetchTickers();
    assert.equal(tickers.connected, false);
    assert.deepEqual(tickers.tickers, []);
  } finally {
    if (prevSecret === undefined) delete process.env.PYTHON_TRADING_HMAC_SECRET;
    else process.env.PYTHON_TRADING_HMAC_SECRET = prevSecret;
    if (prevKey === undefined) delete process.env.PYTHON_TRADING_API_KEY;
    else process.env.PYTHON_TRADING_API_KEY = prevKey;
    if (prevUrl === undefined) delete process.env.PYTHON_TRADING_SERVICE_URL;
    else process.env.PYTHON_TRADING_SERVICE_URL = prevUrl;
  }
});
