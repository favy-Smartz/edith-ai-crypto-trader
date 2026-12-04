import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { Download, Search } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import type { TradeIntentRecord } from '../../shared/types.ts';
import {
  ErrorBanner,
  Panel,
  SectionHeader,
  SkeletonRows,
  formatUtc,
} from '../ui/Primitives.tsx';

export function TradeHistoryView({ user }: { user: User }) {
  const [trades, setTrades] = useState<TradeIntentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modeFilter, setModeFilter] = useState<'ALL' | 'PAPER' | 'LIVE'>('ALL');
  const [search, setSearch] = useState('');

  const loadTrades = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ trades: TradeIntentRecord[] }>(user, '/api/trades');
      setTrades(res.trades);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load trade history');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadTrades();
  }, [loadTrades]);

  const filtered = trades.filter((t) => {
    if (modeFilter !== 'ALL' && t.mode !== modeFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        t.clientOrderId.toLowerCase().includes(q) ||
        t.symbol.toLowerCase().includes(q) ||
        t.venue.toLowerCase().includes(q) ||
        t.strategy.toLowerCase().includes(q) ||
        t.status.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleExportCsv = () => {
    const header = [
      'clientOrderId',
      'mode',
      'strategy',
      'venue',
      'symbol',
      'side',
      'orderType',
      'quantity',
      'limitPrice',
      'status',
      'pythonOrderId',
      'executedPrice',
      'pnlUsdt',
      'createdAt',
    ].join(',');
    const lines = filtered.map((t) =>
      [
        t.clientOrderId,
        t.mode,
        t.strategy,
        t.venue,
        t.symbol,
        t.side,
        t.orderType,
        t.quantity,
        t.limitPrice ?? '',
        t.status,
        t.pythonOrderId ?? '',
        t.executedPrice ?? '',
        t.pnlUsdt ?? '',
        t.createdAt,
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(',')
    );
    const blob = new Blob([[header, ...lines].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `edith-trade-history-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {error && <ErrorBanner message={error} onRetry={loadTrades} />}

      <Panel>
        <SectionHeader
          title="Execution & Intent Ledger"
          subtitle="PostgreSQL audit record of all paper and live trade intents"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#736D8C] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Filter ID, symbol, venue..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="bg-[#13111E] border border-[#241F36] rounded-lg pl-8 pr-3 py-1.5 text-xs text-[#F3F1FA] focus:outline-none focus:border-violet-500"
                />
              </div>
              <div className="flex items-center gap-1 p-1 bg-[#13111E] border border-[#241F36] rounded-lg">
                {(['ALL', 'PAPER', 'LIVE'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setModeFilter(m)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      modeFilter === m
                        ? 'bg-violet-600 text-white'
                        : 'text-[#9892B0] hover:text-[#F3F1FA]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={filtered.length === 0}
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D6D1E8] bg-[#13111E] hover:bg-[#1E1A2E] border border-[#241F36] disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Download CSV
              </button>
            </div>
          }
        />

        {loading ? (
          <SkeletonRows rows={5} />
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center border-t border-[#1D192E]">
            <p className="text-sm text-[#9892B0]">
              No matching trade records found.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#241F36] text-xs text-[#8D86A8]">
                  <th className="py-2.5 pr-4 font-medium">Client Order ID</th>
                  <th className="py-2.5 pr-4 font-medium">Mode</th>
                  <th className="py-2.5 pr-4 font-medium">Strategy</th>
                  <th className="py-2.5 pr-4 font-medium">Venue</th>
                  <th className="py-2.5 pr-4 font-medium">Symbol</th>
                  <th className="py-2.5 pr-4 font-medium">Side</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Qty</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Limit / Fill</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 font-medium text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A162B] text-xs">
                {filtered.map((t) => (
                  <tr key={t.id} className="hover:bg-[#13111E]">
                    <td className="py-2.5 pr-4 font-mono text-[#F3F1FA]">
                      {t.clientOrderId}
                    </td>
                    <td
                      className={`py-2.5 pr-4 font-mono ${
                        t.mode === 'LIVE' ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    >
                      {t.mode}
                    </td>
                    <td className="py-2.5 pr-4 text-[#9892B0]">{t.strategy}</td>
                    <td className="py-2.5 pr-4 text-[#D6D1E8]">{t.venue}</td>
                    <td className="py-2.5 pr-4 font-medium text-[#F3F1FA]">
                      {t.symbol}
                    </td>
                    <td
                      className={`py-2.5 pr-4 font-medium ${
                        t.side === 'BUY'
                          ? 'text-emerald-400'
                          : t.side === 'SELL'
                            ? 'text-rose-400'
                            : 'text-violet-300'
                      }`}
                    >
                      {t.side}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#F3F1FA]">
                      {t.quantity}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#9892B0]">
                      {t.executedPrice !== null
                        ? `$${t.executedPrice.toFixed(4)}`
                        : t.limitPrice !== null
                          ? `$${t.limitPrice.toFixed(2)}`
                          : 'MARKET'}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-violet-300">
                      {t.status}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-[#736D8C]">
                      {formatUtc(t.createdAt)}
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
