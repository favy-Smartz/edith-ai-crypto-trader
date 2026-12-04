import { useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { Send, Sparkles } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import type {
  AIAnalysisRecord,
  PythonServiceStatus,
  RiskConfigRecord,
  TradeIntentRecord,
  TradeSide,
  TradeStrategy,
  TradingStateRecord,
} from '../../shared/types.ts';
import {
  DisconnectedEngineNotice,
  ErrorBanner,
  Panel,
  SectionHeader,
  StatusText,
  formatUtc,
} from '../ui/Primitives.tsx';

export function AITradingView({
  user,
  tradingState,
  riskConfig,
  pythonStatus,
  recentTrades,
  onOrderCreated,
  onNavigateMonitoring,
}: {
  user: User;
  tradingState: TradingStateRecord;
  riskConfig: RiskConfigRecord;
  pythonStatus: PythonServiceStatus;
  recentTrades: TradeIntentRecord[];
  onOrderCreated: () => void;
  onNavigateMonitoring: () => void;
}) {
  const [strategy, setStrategy] = useState<TradeStrategy>('SOL_SPOT');
  const [venue, setVenue] = useState('Binance');
  const [symbol, setSymbol] = useState(riskConfig.allowedPairs[0] ?? 'SOL/USDT');
  const [side, setSide] = useState<TradeSide>('BUY');
  const [orderType, setOrderType] = useState<'LIMIT' | 'MARKET'>('LIMIT');
  const [quantity, setQuantity] = useState('2.5');
  const [limitPrice, setLimitPrice] = useState('145.00');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successNote, setSuccessNote] = useState<string | null>(null);

  const [evaluatingAI, setEvaluatingAI] = useState(false);
  const [aiEvaluation, setAiEvaluation] = useState<AIAnalysisRecord | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const handleSubmitOrder = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSuccessNote(null);

    try {
      const res = await apiFetch<{
        trade: TradeIntentRecord;
        forwardedToPython: boolean;
        pythonNote: string | null;
      }>(user, '/api/trades/intent', {
        method: 'POST',
        body: JSON.stringify({
          strategy,
          venue,
          symbol,
          side,
          orderType,
          quantity: Number(quantity),
          limitPrice: orderType === 'LIMIT' ? Number(limitPrice) : null,
        }),
      });

      setSuccessNote(
        res.forwardedToPython
          ? `Order ${res.trade.clientOrderId} routed to Python FastAPI engine (${res.trade.status}).`
          : `Order ${res.trade.clientOrderId} passed gateway risk checks and saved to PostgreSQL (${res.trade.status}). Python engine offline: ${res.pythonNote ?? 'Not configured'}`
      );
      onOrderCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Order intent rejected');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRunAdvisoryCheck = async () => {
    setEvaluatingAI(true);
    setAiError(null);
    try {
      const res = await apiFetch<{ analysis: AIAnalysisRecord }>(
        user,
        '/api/ai/analyze',
        {
          method: 'POST',
          body: JSON.stringify({
            promptType: 'TRADE_EVALUATION',
            symbol,
            operatorPrompt: `Evaluate proposed ${tradingState.mode} ${strategy} ${side} order for ${quantity} ${symbol} (${orderType}${orderType === 'LIMIT' ? ` @ ${limitPrice}` : ''}) on ${venue} against current risk limits.`,
          }),
        }
      );
      setAiEvaluation(res.analysis);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI evaluation failed');
    } finally {
      setEvaluatingAI(false);
    }
  };

  const spotTrades = recentTrades.filter((t) => t.strategy === 'SOL_SPOT');

  return (
    <div className="space-y-6">
      {!pythonStatus.connected && (
        <DisconnectedEngineNotice
          title="Execution Engine Standby"
          description="Orders validated by the gateway risk guardrails are persisted in PostgreSQL and queued in Redis. Live or paper fill execution occurs once the Python FastAPI trading service is connected."
          errorDetail={pythonStatus.error}
          onNavigateMonitoring={onNavigateMonitoring}
        />
      )}

      {error && <ErrorBanner message={error} />}
      {successNote && (
        <div className="bg-emerald-950/30 border border-emerald-500/30 rounded-xl p-4 text-sm text-emerald-200">
          {successNote}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        <Panel className="xl:col-span-2">
          <SectionHeader
            title="Submit Order Intent"
            subtitle={`Active mode: ${tradingState.mode} · Deterministic risk checks enforced server-side`}
          />

          <form onSubmit={handleSubmitOrder} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                  Strategy
                </label>
                <select
                  value={strategy}
                  onChange={(e) => setStrategy(e.target.value as TradeStrategy)}
                  className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm text-[#F3F1FA] focus:outline-none focus:border-violet-500"
                >
                  <option value="SOL_SPOT">SOL/USDT Spot</option>
                  <option value="SOLANA_DEX_ARB">Solana DEX Arbitrage</option>
                  <option value="CEX_ARB">CEX Cross-Exchange Arb</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                  Execution Venue
                </label>
                <select
                  value={venue}
                  onChange={(e) => setVenue(e.target.value)}
                  className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm text-[#F3F1FA] focus:outline-none focus:border-violet-500"
                >
                  <option value="Binance">Binance Spot</option>
                  <option value="Bybit">Bybit Spot</option>
                  <option value="OKX">OKX Spot</option>
                  <option value="Jupiter-Solana">Jupiter (Solana DEX)</option>
                  <option value="Raydium-Orca">Raydium / Orca</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                  Pair
                </label>
                <select
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value)}
                  className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm text-[#F3F1FA] focus:outline-none focus:border-violet-500"
                >
                  {riskConfig.allowedPairs.map((pair) => (
                    <option key={pair} value={pair}>
                      {pair}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                  Side
                </label>
                <div className="grid grid-cols-2 gap-1 p-1 bg-[#13111E] border border-[#2B2542] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setSide('BUY')}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                      side === 'BUY'
                        ? 'bg-emerald-600/25 text-emerald-300 border border-emerald-500/40'
                        : 'text-[#9892B0] hover:text-[#F3F1FA]'
                    }`}
                  >
                    BUY
                  </button>
                  <button
                    type="button"
                    onClick={() => setSide('SELL')}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                      side === 'SELL'
                        ? 'bg-rose-600/25 text-rose-300 border border-rose-500/40'
                        : 'text-[#9892B0] hover:text-[#F3F1FA]'
                    }`}
                  >
                    SELL
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                  Order Type
                </label>
                <select
                  value={orderType}
                  onChange={(e) => setOrderType(e.target.value as 'LIMIT' | 'MARKET')}
                  className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm text-[#F3F1FA] focus:outline-none focus:border-violet-500"
                >
                  <option value="LIMIT">LIMIT</option>
                  <option value="MARKET">MARKET</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                  Quantity
                </label>
                <input
                  type="number"
                  step="0.0001"
                  min="0.0001"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#F3F1FA] focus:outline-none focus:border-violet-500"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                  Limit Price (USDT)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  disabled={orderType === 'MARKET'}
                  value={limitPrice}
                  onChange={(e) => setLimitPrice(e.target.value)}
                  className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#F3F1FA] disabled:opacity-40 focus:outline-none focus:border-violet-500"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-[#1D192E] flex items-center justify-between text-xs text-[#9892B0]">
              <span>Max Position Limit</span>
              <span className="font-mono tabular-nums text-[#F3F1FA]">
                ${riskConfig.maxPositionUsdt.toLocaleString('en-US')} USDT
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="submit"
                disabled={submitting || tradingState.killSwitchEngaged}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-violet-600 hover:bg-violet-500 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                {submitting
                  ? 'Validating & Routing...'
                  : `Submit ${tradingState.mode} Intent`}
              </button>
              <button
                type="button"
                disabled={evaluatingAI}
                onClick={handleRunAdvisoryCheck}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-violet-200 bg-[#181526] hover:bg-[#221D36] border border-[#2E2747] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {evaluatingAI ? 'Analyzing...' : 'AI Pre-Trade Check'}
              </button>
            </div>
          </form>
        </Panel>

        <Panel className="xl:col-span-3">
          <SectionHeader
            title="AI Pre-Trade Advisory & Spot Intents"
            subtitle="AI output is strictly advisory; deterministic Python & PostgreSQL rules govern execution"
          />

          {aiError && <ErrorBanner message={aiError} />}

          {aiEvaluation ? (
            <div className="border-t border-[#1D192E] pt-4 space-y-3 mb-6">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9892B0]">
                <span>
                  Provider: <strong className="text-[#F3F1FA]">{aiEvaluation.provider.toUpperCase()}</strong> ·{' '}
                  {aiEvaluation.model} · {aiEvaluation.latencyMs} ms
                </span>
                <StatusText
                  tone={
                    aiEvaluation.structured.bias === 'BULLISH'
                      ? 'emerald'
                      : aiEvaluation.structured.bias === 'BEARISH' ||
                          aiEvaluation.structured.bias === 'DEFENSIVE'
                        ? 'amber'
                        : 'neutral'
                  }
                  label={`${aiEvaluation.structured.bias} · ${aiEvaluation.structured.confidenceLabel}`}
                />
              </div>
              <p className="text-sm text-[#E5E0F5] leading-relaxed">
                {aiEvaluation.summary}
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <div>
                  <div className="text-xs font-medium text-[#9892B0] mb-1.5">
                    Key Observations
                  </div>
                  <ul className="space-y-1 text-xs text-[#D6D1E8] list-disc list-inside">
                    {aiEvaluation.structured.keyObservations.map((obs, idx) => (
                      <li key={idx}>{obs}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <div className="text-xs font-medium text-[#9892B0] mb-1.5">
                    Risk Factors
                  </div>
                  <ul className="space-y-1 text-xs text-rose-200/90 list-disc list-inside">
                    {aiEvaluation.structured.riskFactors.map((rf, idx) => (
                      <li key={idx}>{rf}</li>
                    ))}
                  </ul>
                </div>
              </div>
              <p className="text-xs text-[#736D8C] pt-1">
                {aiEvaluation.structured.disclaimer}
              </p>
            </div>
          ) : (
            <div className="py-5 border-t border-[#1D192E] text-sm text-[#9892B0] mb-4">
              Run <span className="text-[#F3F1FA]">AI Pre-Trade Check</span> to evaluate slippage, position sizing, and liquidity posture via Gemini or Claude before routing.
            </div>
          )}

          <div className="border-t border-[#1D192E] pt-4">
            <h3 className="text-sm font-semibold text-[#F3F1FA] mb-3">
              Recent SOL Spot Intents
            </h3>
            {spotTrades.length === 0 ? (
              <p className="text-xs text-[#736D8C]">No SOL spot intents recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#241F36] text-xs text-[#8D86A8]">
                      <th className="py-2 pr-3 font-medium">Order ID</th>
                      <th className="py-2 pr-3 font-medium">Mode</th>
                      <th className="py-2 pr-3 font-medium">Side</th>
                      <th className="py-2 pr-3 font-medium text-right">Qty</th>
                      <th className="py-2 pr-3 font-medium">Status</th>
                      <th className="py-2 font-medium text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A162B] text-xs">
                    {spotTrades.slice(0, 8).map((t) => (
                      <tr key={t.id}>
                        <td className="py-2 pr-3 font-mono text-[#F3F1FA]">
                          {t.clientOrderId}
                        </td>
                        <td className="py-2 pr-3 text-[#9892B0]">{t.mode}</td>
                        <td
                          className={`py-2 pr-3 font-medium ${
                            t.side === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {t.side}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums text-[#F3F1FA]">
                          {t.quantity}
                        </td>
                        <td className="py-2 pr-3 font-mono text-violet-300">
                          {t.status}
                        </td>
                        <td className="py-2 text-right font-mono tabular-nums text-[#736D8C]">
                          {formatUtc(t.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
