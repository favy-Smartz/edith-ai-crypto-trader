import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { RefreshCw } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import type { PortfolioSnapshot, TradingMode } from '../../shared/types.ts';
import {
  DisconnectedEngineNotice,
  ErrorBanner,
  MetricCell,
  Panel,
  SectionHeader,
  SkeletonRows,
  formatUtc,
} from '../ui/Primitives.tsx';

export function PortfolioView({
  user,
  tradingMode,
  onNavigateMonitoring,
}: {
  user: User;
  tradingMode: TradingMode;
  onNavigateMonitoring: () => void;
}) {
  const [snapshot, setSnapshot] = useState<PortfolioSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadPortfolio = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<PortfolioSnapshot>(user, '/api/portfolio');
      setSnapshot(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load portfolio');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadPortfolio();
  }, [loadPortfolio, tradingMode]);

  const formatMoney = (v: number | null | undefined) =>
    v === null || v === undefined
      ? '—'
      : `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricCell
          label={`Total Equity (${tradingMode})`}
          value={formatMoney(snapshot?.totalEquityUsdt)}
          subtext={snapshot?.connected ? `Updated ${formatUtc(snapshot.updatedAt)}` : 'Awaiting ledger sync'}
          tone="violet"
        />
        <MetricCell
          label="Realized PnL"
          value={formatMoney(snapshot?.realizedPnlUsdt)}
          subtext="Verified settled fills from Python ledger"
          tone={
            snapshot?.realizedPnlUsdt && snapshot.realizedPnlUsdt > 0
              ? 'emerald'
              : snapshot?.realizedPnlUsdt && snapshot.realizedPnlUsdt < 0
                ? 'crimson'
                : 'neutral'
          }
        />
        <MetricCell
          label="Unrealized PnL"
          value={formatMoney(snapshot?.unrealizedPnlUsdt)}
          subtext="Mark-to-market open inventory"
          tone="neutral"
        />
      </div>

      {error && <ErrorBanner message={error} onRetry={loadPortfolio} />}

      {snapshot && !snapshot.connected && (
        <DisconnectedEngineNotice
          title="Portfolio Ledger Awaits Python FastAPI Connection"
          description="Exchange balances, Solana wallet holdings, and paper ledger PnL are maintained inside the Python FastAPI service and PostgreSQL trading ledger. No balances are fabricated when the service is offline."
          errorDetail={snapshot.error}
          onNavigateMonitoring={onNavigateMonitoring}
        />
      )}

      <Panel>
        <SectionHeader
          title="Venue & Wallet Balances"
          subtitle={`Read-only inventory snapshot for ${tradingMode} ledger`}
          action={
            <button
              type="button"
              onClick={() => void loadPortfolio()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#D6D1E8] bg-[#13111E] hover:bg-[#1E1A2E] border border-[#241F36] rounded-lg transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh Ledger
            </button>
          }
        />

        {loading ? (
          <SkeletonRows rows={4} />
        ) : !snapshot || snapshot.balances.length === 0 ? (
          <div className="py-10 text-center border-t border-[#1D192E]">
            <p className="text-sm text-[#9892B0]">
              No venue balances reported for {tradingMode} mode.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#241F36] text-xs text-[#8D86A8]">
                  <th className="py-2.5 pr-4 font-medium">Asset</th>
                  <th className="py-2.5 pr-4 font-medium">Venue / Wallet</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Available</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Locked</th>
                  <th className="py-2.5 font-medium text-right">USD Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A162B] text-sm">
                {snapshot.balances.map((b, i) => (
                  <tr key={`${b.venue}-${b.asset}-${i}`} className="hover:bg-[#13111E]">
                    <td className="py-2.5 pr-4 font-medium text-[#F3F1FA]">{b.asset}</td>
                    <td className="py-2.5 pr-4 text-[#9892B0]">{b.venue}</td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#F3F1FA]">
                      {b.free.toFixed(6)}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#9892B0]">
                      {b.locked.toFixed(6)}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-[#F3F1FA]">
                      {formatMoney(b.usdValue)}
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
