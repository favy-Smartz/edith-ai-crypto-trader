import { useState } from 'react';
import type { User } from 'firebase/auth';
import { RefreshCw } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import type {
  ArbitrageOpportunity,
  PythonServiceStatus,
  RiskConfigRecord,
  TradingStateRecord,
} from '../../shared/types.ts';
import {
  DisconnectedEngineNotice,
  ErrorBanner,
  MetricCell,
  Panel,
  SectionHeader,
  formatUtc,
} from '../ui/Primitives.tsx';

export function ArbitrageView({
  user,
  opportunities,
  connected,
  fetchError,
  pythonStatus,
  riskConfig,
  tradingState,
  onRefresh,
  onNavigateMonitoring,
}: {
  user: User;
  opportunities: ArbitrageOpportunity[];
  connected: boolean;
  fetchError: string | null;
  pythonStatus: PythonServiceStatus;
  riskConfig: RiskConfigRecord;
  tradingState: TradingStateRecord;
  onRefresh: () => void;
  onNavigateMonitoring: () => void;
}) {
  const [filterType, setFilterType] = useState<'ALL' | 'SOLANA_DEX' | 'CEX_CROSS'>('ALL');
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const visible = opportunities.filter((o) =>
    filterType === 'ALL' ? true : o.type === filterType
  );

  const handleTriggerCycle = async (opp: ArbitrageOpportunity) => {
    setSubmittingId(opp.id);
    setActionError(null);
    setActionSuccess(null);
    try {
      const res = await apiFetch<{ trade: { clientOrderId: string; status: string } }>(
        user,
        '/api/trades/intent',
        {
          method: 'POST',
          body: JSON.stringify({
            strategy: opp.type === 'SOLANA_DEX' ? 'SOLANA_DEX_ARB' : 'CEX_ARB',
            venue: `${opp.buyVenue}->${opp.sellVenue}`,
            symbol: opp.pair,
            side: 'ARB_CYCLE',
            orderType: 'LIMIT',
            quantity: Number((opp.maxSizeUsdt / opp.buyPrice).toFixed(4)),
            limitPrice: opp.buyPrice,
            expectedEdgeBps: opp.netSpreadBps,
          }),
        }
      );
      setActionSuccess(
        `Arbitrage cycle intent ${res.trade.clientOrderId} recorded (${res.trade.status}).`
      );
      onRefresh();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to submit arbitrage cycle'
      );
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricCell
          label="Min Net Spread Gate"
          value={`${riskConfig.minArbSpreadBps} bps`}
          subtext="Enforced before Python DEX/CEX routing"
          tone="violet"
        />
        <MetricCell
          label="Max Slippage Tolerance"
          value={`${riskConfig.maxSlippageBps} bps`}
          subtext="Solana Jupiter & CEX IOC ceiling"
          tone="neutral"
        />
        <MetricCell
          label="Detected Opportunities"
          value={connected ? String(opportunities.length) : '—'}
          subtext={connected ? `Mode: ${tradingState.mode}` : 'Python scanner offline'}
          tone={opportunities.length > 0 ? 'emerald' : 'neutral'}
        />
      </div>

      {!pythonStatus.connected && (
        <DisconnectedEngineNotice
          title="Solana DEX & CEX Arbitrage Scanner Offline"
          description="Cross-venue quotes (Jupiter, Raydium, Orca, Meteora, Binance, Bybit, OKX) are computed strictly inside the Python FastAPI workers. Connect the Python service to inspect live spreads."
          errorDetail={fetchError ?? pythonStatus.error}
          onNavigateMonitoring={onNavigateMonitoring}
        />
      )}

      {actionError && <ErrorBanner message={actionError} />}
      {actionSuccess && (
        <div className="bg-emerald-950/30 border border-emerald-500/30 rounded-xl p-4 text-sm text-emerald-200">
          {actionSuccess}
        </div>
      )}

      <Panel>
        <SectionHeader
          title="Cross-Venue Arbitrage Matrix"
          subtitle="Net spreads calculated after exchange fees, Solana priority fees, and slippage estimates"
          action={
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-[#13111E] border border-[#241F36] rounded-lg">
                {(['ALL', 'SOLANA_DEX', 'CEX_CROSS'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setFilterType(tab)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      filterType === tab
                        ? 'bg-violet-600 text-white'
                        : 'text-[#9892B0] hover:text-[#F3F1FA]'
                    }`}
                  >
                    {tab === 'ALL'
                      ? 'All Venues'
                      : tab === 'SOLANA_DEX'
                        ? 'Solana DEX'
                        : 'CEX Cross'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={onRefresh}
                className="p-2 text-[#9892B0] hover:text-[#F3F1FA] bg-[#13111E] border border-[#241F36] rounded-lg transition-colors"
                title="Refresh arbitrage feed"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          }
        />

        {visible.length === 0 ? (
          <div className="py-12 text-center border-t border-[#1D192E]">
            <p className="text-sm text-[#9892B0]">
              {connected
                ? 'No arbitrage spreads currently exceed configured fee and slippage thresholds.'
                : 'No arbitrage opportunities available while Python FastAPI scanner is disconnected.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#241F36] text-xs text-[#8D86A8]">
                  <th className="py-2.5 pr-4 font-medium">Type</th>
                  <th className="py-2.5 pr-4 font-medium">Pair</th>
                  <th className="py-2.5 pr-4 font-medium">Route</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Buy / Sell</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Net Spread</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Max Size</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Detected</th>
                  <th className="py-2.5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A162B] text-sm">
                {visible.map((opp) => (
                  <tr key={opp.id} className="hover:bg-[#13111E]">
                    <td className="py-2.5 pr-4 font-mono text-xs text-violet-300">
                      {opp.type}
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-[#F3F1FA]">{opp.pair}</td>
                    <td className="py-2.5 pr-4 text-[#9892B0]">
                      {opp.buyVenue} → {opp.sellVenue}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#D6D1E8]">
                      {opp.buyPrice.toFixed(4)} / {opp.sellPrice.toFixed(4)}
                    </td>
                    <td
                      className={`py-2.5 pr-4 text-right font-mono tabular-nums font-semibold ${
                        opp.netSpreadBps >= riskConfig.minArbSpreadBps
                          ? 'text-emerald-400'
                          : 'text-amber-400'
                      }`}
                    >
                      {opp.netSpreadBps.toFixed(1)} bps
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#F3F1FA]">
                      ${opp.maxSizeUsdt.toLocaleString('en-US')}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-xs text-[#736D8C]">
                      {formatUtc(opp.detectedAt)}
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        disabled={submittingId === opp.id || tradingState.killSwitchEngaged}
                        onClick={() => handleTriggerCycle(opp)}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-violet-600 hover:bg-violet-500 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
                      >
                        {submittingId === opp.id ? 'Routing...' : `Execute (${tradingState.mode})`}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
