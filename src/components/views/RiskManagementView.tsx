import { useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { OctagonAlert, Save } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import type { RiskConfigRecord, TradingStateRecord } from '../../shared/types.ts';
import {
  ErrorBanner,
  Panel,
  SectionHeader,
  StatusText,
  formatUtc,
} from '../ui/Primitives.tsx';

export function RiskManagementView({
  user,
  riskConfig,
  tradingState,
  onUpdated,
}: {
  user: User;
  riskConfig: RiskConfigRecord;
  tradingState: TradingStateRecord;
  onUpdated: () => void;
}) {
  const [maxPositionUsdt, setMaxPositionUsdt] = useState(
    String(riskConfig.maxPositionUsdt)
  );
  const [maxDailyLossUsdt, setMaxDailyLossUsdt] = useState(
    String(riskConfig.maxDailyLossUsdt)
  );
  const [maxSlippageBps, setMaxSlippageBps] = useState(
    String(riskConfig.maxSlippageBps)
  );
  const [minArbSpreadBps, setMinArbSpreadBps] = useState(
    String(riskConfig.minArbSpreadBps)
  );
  const [maxOpenOrders, setMaxOpenOrders] = useState(String(riskConfig.maxOpenOrders));
  const [circuitBreakerPct, setCircuitBreakerPct] = useState(
    String(riskConfig.circuitBreakerPct)
  );
  const [allowedPairsText, setAllowedPairsText] = useState(
    riskConfig.allowedPairs.join(', ')
  );

  const [saving, setSaving] = useState(false);
  const [togglingKill, setTogglingKill] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      const allowedPairs = allowedPairsText
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);

      const res = await apiFetch<{
        riskConfig: RiskConfigRecord;
        pythonSync: { synced: boolean; error?: string };
      }>(user, '/api/risk', {
        method: 'PUT',
        body: JSON.stringify({
          maxPositionUsdt: Number(maxPositionUsdt),
          maxDailyLossUsdt: Number(maxDailyLossUsdt),
          maxSlippageBps: Number(maxSlippageBps),
          minArbSpreadBps: Number(minArbSpreadBps),
          maxOpenOrders: Number(maxOpenOrders),
          circuitBreakerPct: Number(circuitBreakerPct),
          allowedPairs,
        }),
      });

      setNotice(
        res.pythonSync.synced
          ? 'Risk controls saved to PostgreSQL and synced to Python FastAPI service.'
          : 'Risk controls saved to PostgreSQL. Python FastAPI service will sync on connect.'
      );
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save risk controls');
    } finally {
      setSaving(false);
    }
  };

  const handleKillSwitch = async (engaged: boolean) => {
    setTogglingKill(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(user, '/api/system/kill-switch', {
        method: 'POST',
        body: JSON.stringify({ engaged }),
      });
      setNotice(
        engaged
          ? 'Emergency Kill Switch engaged. All order routing halted and mode reset to PAPER.'
          : 'Emergency Kill Switch cleared. System remains in PAPER mode until explicitly approved.'
      );
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle kill switch');
    } finally {
      setTogglingKill(false);
    }
  };

  return (
    <div className="space-y-6">
      {error && <ErrorBanner message={error} />}
      {notice && (
        <div className="bg-violet-950/35 border border-violet-500/35 rounded-xl p-4 text-sm text-violet-100">
          {notice}
        </div>
      )}

      <Panel>
        <SectionHeader
          title="Emergency Kill Switch & Circuit Breaker"
          subtitle="Halts automated routing immediately, revokes active live deployment, and enforces PAPER mode"
          action={
            <StatusText
              tone={tradingState.killSwitchEngaged ? 'crimson' : 'emerald'}
              label={
                tradingState.killSwitchEngaged
                  ? 'KILL SWITCH ENGAGED'
                  : 'CIRCUIT READY'
              }
            />
          }
        />

        <div className="border-t border-[#1D192E] pt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="text-sm text-[#9892B0]">
            Last updated {formatUtc(tradingState.updatedAt)} · Mode:{' '}
            <span className="font-mono text-[#F3F1FA]">{tradingState.mode}</span>
          </div>
          {tradingState.killSwitchEngaged ? (
            <button
              type="button"
              disabled={togglingKill}
              onClick={() => void handleKillSwitch(false)}
              className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              {togglingKill ? 'Updating...' : 'Reset Kill Switch (Paper Mode)'}
            </button>
          ) : (
            <button
              type="button"
              disabled={togglingKill}
              onClick={() => void handleKillSwitch(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <OctagonAlert className="w-4 h-4" />
              {togglingKill ? 'Halting...' : 'Engage Emergency Kill Switch'}
            </button>
          )}
        </div>
      </Panel>

      <Panel>
        <SectionHeader
          title="Deterministic Pre-Trade Risk Guardrails"
          subtitle="Modifying risk limits while in LIVE mode automatically reverts execution to PAPER MODE until re-approved"
        />

        <form onSubmit={handleSave} className="space-y-5 border-t border-[#1D192E] pt-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                Max Position Size (USDT)
              </label>
              <input
                type="number"
                step="10"
                min="10"
                value={maxPositionUsdt}
                onChange={(e) => setMaxPositionUsdt(e.target.value)}
                className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#F3F1FA] focus:outline-none focus:border-violet-500"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                Max Daily Loss Limit (USDT)
              </label>
              <input
                type="number"
                step="10"
                min="10"
                value={maxDailyLossUsdt}
                onChange={(e) => setMaxDailyLossUsdt(e.target.value)}
                className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#F3F1FA] focus:outline-none focus:border-violet-500"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                Circuit Breaker Drawdown (%)
              </label>
              <input
                type="number"
                step="0.1"
                min="0.5"
                value={circuitBreakerPct}
                onChange={(e) => setCircuitBreakerPct(e.target.value)}
                className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#F3F1FA] focus:outline-none focus:border-violet-500"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                Max Slippage Tolerance (bps)
              </label>
              <input
                type="number"
                step="1"
                min="1"
                value={maxSlippageBps}
                onChange={(e) => setMaxSlippageBps(e.target.value)}
                className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#F3F1FA] focus:outline-none focus:border-violet-500"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                Min Arbitrage Net Spread (bps)
              </label>
              <input
                type="number"
                step="1"
                min="1"
                value={minArbSpreadBps}
                onChange={(e) => setMinArbSpreadBps(e.target.value)}
                className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#F3F1FA] focus:outline-none focus:border-violet-500"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                Max Concurrent Open Orders
              </label>
              <input
                type="number"
                step="1"
                min="1"
                value={maxOpenOrders}
                onChange={(e) => setMaxOpenOrders(e.target.value)}
                className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#F3F1FA] focus:outline-none focus:border-violet-500"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
              Allowed Trading Pairs (comma-separated)
            </label>
            <input
              type="text"
              value={allowedPairsText}
              onChange={(e) => setAllowedPairsText(e.target.value)}
              className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm font-mono text-[#F3F1FA] focus:outline-none focus:border-violet-500"
              required
            />
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[#1D192E]">
            <span className="text-xs text-[#736D8C]">
              Last modified {formatUtc(riskConfig.updatedAt)}
            </span>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-violet-600 hover:bg-violet-500 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving Limits...' : 'Save Risk Parameters'}
            </button>
          </div>
        </form>
      </Panel>
    </div>
  );
}
