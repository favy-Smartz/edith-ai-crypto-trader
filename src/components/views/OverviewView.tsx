import { ArrowUpRight, ShieldCheck } from 'lucide-react';
import type {
  AIProviderStatus,
  AISettingsRecord,
  ArbitrageOpportunity,
  AuditLogRecord,
  DeploymentApprovalRecord,
  MarketTicker,
  NavSection,
  PythonServiceStatus,
  RiskConfigRecord,
  TradeIntentRecord,
  TradingStateRecord,
} from '../../shared/types.ts';
import {
  DisconnectedEngineNotice,
  MetricCell,
  Panel,
  SectionHeader,
  StatusText,
  formatUtc,
} from '../ui/Primitives.tsx';

export interface OverviewData {
  tradingState: TradingStateRecord;
  activeApproval: DeploymentApprovalRecord | null;
  riskConfig: RiskConfigRecord;
  aiSettings: AISettingsRecord;
  aiProviderStatus: AIProviderStatus;
  approvals: DeploymentApprovalRecord[];
  recentTrades: TradeIntentRecord[];
  recentAudits: AuditLogRecord[];
  pythonStatus: PythonServiceStatus;
  tickers: MarketTicker[];
  tickersConnected: boolean;
  tickersError: string | null;
  arbitrage: ArbitrageOpportunity[];
  arbitrageConnected: boolean;
  arbitrageError: string | null;
}

export function OverviewView({
  data,
  onNavigate,
}: {
  data: OverviewData;
  onNavigate: (section: NavSection) => void;
}) {
  const pendingApprovals = data.approvals.filter((a) => a.status === 'PENDING').length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCell
          label="Execution Mode"
          value={data.tradingState.killSwitchEngaged ? 'HALTED' : data.tradingState.mode}
          subtext={
            data.tradingState.mode === 'PAPER'
              ? 'Default safe simulation boundary'
              : `Approval #${data.tradingState.activeApprovalId ?? '—'}`
          }
          tone={
            data.tradingState.killSwitchEngaged
              ? 'crimson'
              : data.tradingState.mode === 'LIVE'
                ? 'emerald'
                : 'amber'
          }
        />
        <MetricCell
          label="Python FastAPI Engine"
          value={
            !data.pythonStatus.configured
              ? 'NOT CONFIGURED'
              : data.pythonStatus.connected
                ? 'CONNECTED'
                : 'OFFLINE'
          }
          subtext={
            data.pythonStatus.connected
              ? `${data.pythonStatus.latencyMs ?? 0} ms REST · WS ${data.pythonStatus.wsConnected ? 'Open' : 'Idle'}`
              : data.pythonStatus.serviceUrlHost ?? 'Set PYTHON_TRADING_SERVICE_URL'
          }
          tone={data.pythonStatus.connected ? 'emerald' : 'neutral'}
        />
        <MetricCell
          label="Max Position Limit"
          value={`$${data.riskConfig.maxPositionUsdt.toLocaleString('en-US')}`}
          subtext={`Daily Loss Cap $${data.riskConfig.maxDailyLossUsdt.toLocaleString('en-US')} · CB ${data.riskConfig.circuitBreakerPct}%`}
          tone="violet"
        />
        <MetricCell
          label="Deployment Approvals"
          value={`${pendingApprovals} Pending`}
          subtext={`${data.recentTrades.length} recorded intents · ${data.aiSettings.primaryProvider.toUpperCase()} AI primary`}
          tone={pendingApprovals > 0 ? 'amber' : 'neutral'}
        />
      </div>

      {!data.pythonStatus.connected && (
        <DisconnectedEngineNotice
          title="Python FastAPI Trading Engine Not Attached"
          description="Market tickers, Solana DEX arbitrage feeds, CEX orderbooks, and live portfolio balances stream strictly from the independently deployed Python FastAPI service. No synthetic prices or simulated profits are fabricated here."
          errorDetail={data.pythonStatus.error}
          onNavigateMonitoring={() => onNavigate('system-monitoring')}
        />
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <Panel className="xl:col-span-2">
          <SectionHeader
            title="Verified Market Feed"
            subtitle="Authenticated quotes relayed from Python FastAPI market data workers"
            action={
              <button
                type="button"
                onClick={() => onNavigate('ai-trading')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-300 hover:text-violet-200 transition-colors whitespace-nowrap"
              >
                Open AI Trading
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            }
          />

          {data.tickers.length === 0 ? (
            <div className="py-10 text-center border-t border-[#1D192E]">
              <p className="text-sm text-[#9892B0]">
                Awaiting live market ticks from Python FastAPI service.
              </p>
              <p className="text-xs text-[#6E6887] mt-1">
                Configure PYTHON_TRADING_SERVICE_URL and PYTHON_TRADING_WS_URL on the gateway server.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#241F36] text-xs text-[#8D86A8]">
                    <th className="py-2.5 pr-4 font-medium">Symbol</th>
                    <th className="py-2.5 pr-4 font-medium">Venue</th>
                    <th className="py-2.5 pr-4 font-medium text-right">Last Price</th>
                    <th className="py-2.5 pr-4 font-medium text-right">Bid / Ask</th>
                    <th className="py-2.5 pr-4 font-medium text-right">24h Change</th>
                    <th className="py-2.5 font-medium text-right">Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A162B] text-sm">
                  {data.tickers.map((t) => (
                    <tr key={`${t.venue}-${t.symbol}`} className="hover:bg-[#13111E]">
                      <td className="py-2.5 pr-4 font-medium text-[#F3F1FA]">{t.symbol}</td>
                      <td className="py-2.5 pr-4 text-[#9892B0]">{t.venue}</td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#F3F1FA]">
                        ${t.lastPrice.toFixed(4)}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#9892B0]">
                        {t.bid.toFixed(4)} / {t.ask.toFixed(4)}
                      </td>
                      <td
                        className={`py-2.5 pr-4 text-right font-mono tabular-nums ${
                          t.change24hPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {t.change24hPct >= 0 ? '+' : ''}
                        {t.change24hPct.toFixed(2)}%
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-xs text-[#736D8C]">
                        {formatUtc(t.timestamp)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel>
          <SectionHeader
            title="Live Trading Gate"
            subtitle="Approval & safety boundary"
            action={
              <button
                type="button"
                onClick={() => onNavigate('approvals')}
                className="text-xs font-medium text-violet-300 hover:text-violet-200 whitespace-nowrap"
              >
                Manage
              </button>
            }
          />
          <div className="space-y-4 border-t border-[#1D192E] pt-4">
            <div className="flex items-center justify-between text-sm">
              <span className="text-[#9892B0]">Current Mode</span>
              <StatusText
                tone={data.tradingState.mode === 'LIVE' ? 'emerald' : 'amber'}
                label={data.tradingState.mode === 'LIVE' ? 'LIVE AUTHORIZED' : 'PAPER MODE'}
              />
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-[#9892B0]">Kill Switch</span>
              <StatusText
                tone={data.tradingState.killSwitchEngaged ? 'crimson' : 'emerald'}
                label={data.tradingState.killSwitchEngaged ? 'ENGAGED' : 'DISENGAGED'}
              />
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-[#9892B0]">Active Approval</span>
              <span className="font-mono tabular-nums text-xs text-[#F3F1FA]">
                {data.activeApproval
                  ? `#${data.activeApproval.id} · ${data.activeApproval.strategyScope}`
                  : 'None (Paper Default)'}
              </span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-[#9892B0]">AI Guardrail</span>
              <span className="inline-flex items-center gap-1 text-xs text-violet-300">
                <ShieldCheck className="w-3.5 h-3.5" />
                {data.aiSettings.advisoryOnly ? 'Advisory Only' : 'Supervised'}
              </span>
            </div>
            <div className="pt-2 border-t border-[#1D192E] flex gap-2">
              <button
                type="button"
                onClick={() => onNavigate('market-intelligence')}
                className="flex-1 px-3 py-2 text-xs font-medium text-white bg-violet-600 hover:bg-violet-500 rounded-lg transition-colors whitespace-nowrap"
              >
                Run AI Market Brief
              </button>
              <button
                type="button"
                onClick={() => onNavigate('risk-management')}
                className="px-3 py-2 text-xs font-medium text-[#D6D1E8] bg-[#181526] hover:bg-[#221D36] border border-[#2E2747] rounded-lg transition-colors whitespace-nowrap"
              >
                Risk Limits
              </button>
            </div>
          </div>
        </Panel>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <Panel>
          <SectionHeader
            title="Recent Order Intents"
            subtitle="Persisted in PostgreSQL before Python execution routing"
            action={
              <button
                type="button"
                onClick={() => onNavigate('trade-history')}
                className="text-xs font-medium text-violet-300 hover:text-violet-200 whitespace-nowrap"
              >
                View All
              </button>
            }
          />
          {data.recentTrades.length === 0 ? (
            <div className="py-8 text-center border-t border-[#1D192E]">
              <p className="text-sm text-[#9892B0]">
                No trade intents submitted yet.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('ai-trading')}
                className="mt-3 px-4 py-2 text-xs font-medium text-white bg-violet-600 hover:bg-violet-500 rounded-lg transition-colors"
              >
                Submit Paper Order Intent
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#1A162B] border-t border-[#1D192E]">
              {data.recentTrades.slice(0, 6).map((t) => (
                <div
                  key={t.id}
                  className="py-3 flex items-center justify-between gap-4 text-sm"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[#F3F1FA] truncate">
                      {t.side} {t.quantity} {t.symbol}
                    </div>
                    <div className="text-xs text-[#8D86A8] mt-0.5">
                      {t.mode} · {t.strategy} · {t.venue}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-xs text-violet-300">{t.status}</div>
                    <div className="font-mono tabular-nums text-[11px] text-[#736D8C] mt-0.5">
                      {formatUtc(t.createdAt)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel>
          <SectionHeader
            title="Recent Audit Trail"
            subtitle="Immutable operator, risk, and approval events"
            action={
              <button
                type="button"
                onClick={() => onNavigate('approvals')}
                className="text-xs font-medium text-violet-300 hover:text-violet-200 whitespace-nowrap"
              >
                Full Audit Log
              </button>
            }
          />
          {data.recentAudits.length === 0 ? (
            <div className="py-8 text-center border-t border-[#1D192E]">
              <p className="text-sm text-[#9892B0]">No audit events recorded yet.</p>
            </div>
          ) : (
            <div className="divide-y divide-[#1A162B] border-t border-[#1D192E]">
              {data.recentAudits.slice(0, 6).map((log) => (
                <div
                  key={log.id}
                  className="py-3 flex items-center justify-between gap-4 text-sm"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-xs text-[#F3F1FA] truncate">
                      {log.action}
                    </div>
                    <div className="text-xs text-[#8D86A8] mt-0.5 truncate">
                      {log.actorEmail} · {log.resourceType} #{log.resourceId}
                    </div>
                  </div>
                  <div className="font-mono tabular-nums text-[11px] text-[#736D8C] shrink-0">
                    {formatUtc(log.createdAt)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
