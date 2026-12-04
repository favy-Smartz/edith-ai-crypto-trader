import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { RefreshCw } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import type { SystemHealthPayload } from '../../shared/types.ts';
import {
  ErrorBanner,
  MetricCell,
  Panel,
  SectionHeader,
  SkeletonRows,
  StatusText,
  formatUtc,
} from '../ui/Primitives.tsx';

export function SystemMonitoringView({
  user,
  wsConnected,
}: {
  user: User;
  wsConnected: boolean;
}) {
  const [health, setHealth] = useState<SystemHealthPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadHealth = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<SystemHealthPayload>(user, '/api/system/health');
      setHealth(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Health probe failed');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-[#F3F1FA]">
            Infrastructure & Service Telemetry
          </h2>
          <p className="text-sm text-[#9892B0] mt-0.5">
            Live server-side connectivity checks across Gateway, Cloud SQL PostgreSQL, Redis, and Python FastAPI
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadHealth()}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-[#F3F1FA] bg-[#13111E] hover:bg-[#1E1A2E] border border-[#241F36] rounded-lg transition-colors whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Run Live Probe
        </button>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadHealth} />}

      {loading && !health ? (
        <SkeletonRows rows={4} />
      ) : (
        health && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <MetricCell
                label="Node.js Gateway"
                value={health.gateway.status}
                subtext={`Uptime ${health.gateway.uptimeSeconds}s · ${health.gateway.nodeVersion}`}
                tone="emerald"
              />
              <MetricCell
                label="Cloud SQL PostgreSQL"
                value={health.database.connected ? 'CONNECTED' : 'ERROR'}
                subtext={
                  health.database.connected
                    ? `${health.database.latencyMs ?? 0} ms SELECT 1`
                    : health.database.error ?? 'Connection failed'
                }
                tone={health.database.connected ? 'emerald' : 'crimson'}
              />
              <MetricCell
                label="Redis Cache & Queue"
                value={
                  !health.redis.configured
                    ? 'NOT CONFIGURED'
                    : health.redis.connected
                      ? 'CONNECTED'
                      : 'ERROR'
                }
                subtext={
                  health.redis.connected
                    ? `${health.redis.latencyMs ?? 0} ms PING`
                    : health.redis.error ?? 'Set REDIS_URL'
                }
                tone={health.redis.connected ? 'emerald' : 'neutral'}
              />
              <MetricCell
                label="Python FastAPI Service"
                value={
                  !health.pythonService.configured
                    ? 'NOT CONFIGURED'
                    : health.pythonService.connected
                      ? 'CONNECTED'
                      : 'UNREACHABLE'
                }
                subtext={
                  health.pythonService.connected
                    ? `${health.pythonService.latencyMs ?? 0} ms · ${health.pythonService.serviceUrlHost}`
                    : health.pythonService.error ?? 'Set PYTHON_TRADING_SERVICE_URL'
                }
                tone={health.pythonService.connected ? 'emerald' : 'amber'}
              />
            </div>

            <Panel>
              <SectionHeader
                title="Transport & Secret Status"
                subtitle={`Probe timestamp: ${formatUtc(health.gateway.timestamp)}`}
              />

              <div className="divide-y divide-[#1D192E] border-t border-[#1D192E] text-sm">
                <div className="py-3 flex items-center justify-between gap-4">
                  <span className="text-[#9892B0]">Browser ↔ Gateway WebSocket (/ws/stream)</span>
                  <StatusText
                    tone={wsConnected ? 'emerald' : 'amber'}
                    label={wsConnected ? 'Authenticated Stream Open' : 'Reconnecting'}
                  />
                </div>
                <div className="py-3 flex items-center justify-between gap-4">
                  <span className="text-[#9892B0]">Gateway ↔ Python WebSocket Bridge</span>
                  <StatusText
                    tone={health.pythonService.wsConnected ? 'emerald' : 'neutral'}
                    label={
                      health.pythonService.wsConnected
                        ? 'Streaming'
                        : 'Awaiting PYTHON_TRADING_WS_URL'
                    }
                  />
                </div>
                <div className="py-3 flex items-center justify-between gap-4">
                  <span className="text-[#9892B0]">Gemini API Secret (GEMINI_API_KEY)</span>
                  <StatusText
                    tone={health.aiProviders.geminiConfigured ? 'emerald' : 'amber'}
                    label={health.aiProviders.geminiConfigured ? 'Present on Server' : 'Missing'}
                  />
                </div>
                <div className="py-3 flex items-center justify-between gap-4">
                  <span className="text-[#9892B0]">Claude API Secret (ANTHROPIC_API_KEY)</span>
                  <StatusText
                    tone={health.aiProviders.claudeConfigured ? 'emerald' : 'neutral'}
                    label={health.aiProviders.claudeConfigured ? 'Present on Server' : 'Not Configured'}
                  />
                </div>
              </div>
            </Panel>

            <Panel>
              <SectionHeader
                title="Python FastAPI Trading Service Integration Contract"
                subtitle="Authenticated REST & WebSocket endpoints expected by the Node.js gateway"
              />
              <div className="overflow-x-auto border-t border-[#1D192E] pt-3">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#241F36] text-[#8D86A8]">
                      <th className="py-2 pr-4 font-medium">Method / Protocol</th>
                      <th className="py-2 pr-4 font-medium">Endpoint</th>
                      <th className="py-2 font-medium">Responsibility</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A162B] font-mono">
                    <tr>
                      <td className="py-2 pr-4 text-emerald-400">GET</td>
                      <td className="py-2 pr-4 text-[#F3F1FA]">/health</td>
                      <td className="py-2 font-sans text-[#9892B0]">Liveness, FastAPI version, active execution mode</td>
                    </tr>
                    <tr>
                      <td className="py-2 pr-4 text-emerald-400">GET</td>
                      <td className="py-2 pr-4 text-[#F3F1FA]">/api/v1/market/tickers</td>
                      <td className="py-2 font-sans text-[#9892B0]">SOL/USDT & DEX/CEX verified ticker snapshots</td>
                    </tr>
                    <tr>
                      <td className="py-2 pr-4 text-emerald-400">GET</td>
                      <td className="py-2 pr-4 text-[#F3F1FA]">/api/v1/arbitrage/opportunities</td>
                      <td className="py-2 font-sans text-[#9892B0]">Solana DEX & CEX net-spread opportunities</td>
                    </tr>
                    <tr>
                      <td className="py-2 pr-4 text-emerald-400">GET</td>
                      <td className="py-2 pr-4 text-[#F3F1FA]">/api/v1/portfolio?mode=PAPER|LIVE</td>
                      <td className="py-2 font-sans text-[#9892B0]">Venue balances, realized & unrealized PnL</td>
                    </tr>
                    <tr>
                      <td className="py-2 pr-4 text-violet-300">POST</td>
                      <td className="py-2 pr-4 text-[#F3F1FA]">/api/v1/orders</td>
                      <td className="py-2 font-sans text-[#9892B0]">Signed order intent execution with HMAC verification</td>
                    </tr>
                    <tr>
                      <td className="py-2 pr-4 text-violet-300">POST</td>
                      <td className="py-2 pr-4 text-[#F3F1FA]">/api/v1/risk/config</td>
                      <td className="py-2 font-sans text-[#9892B0]">Sync deterministic risk limits to Python workers</td>
                    </tr>
                    <tr>
                      <td className="py-2 pr-4 text-violet-300">POST</td>
                      <td className="py-2 pr-4 text-[#F3F1FA]">/api/v1/system/mode</td>
                      <td className="py-2 font-sans text-[#9892B0]">Sync PAPER/LIVE state and Emergency Kill Switch</td>
                    </tr>
                    <tr>
                      <td className="py-2 pr-4 text-amber-400">WS</td>
                      <td className="py-2 pr-4 text-[#F3F1FA]">PYTHON_TRADING_WS_URL</td>
                      <td className="py-2 font-sans text-[#9892B0]">Real-time ticker, arbitrage, and order fill stream</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </Panel>
          </>
        )
      )}
    </div>
  );
}
