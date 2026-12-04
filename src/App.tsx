import { useCallback, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  Activity,
  ArrowLeftRight,
  BrainCircuit,
  CandlestickChart,
  CheckSquare,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  OctagonAlert,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Wallet,
  X,
} from 'lucide-react';
import { auth, googleAuthProvider } from './lib/firebase.ts';
import { apiFetch, useGatewayWebSocket, type StreamEvent } from './lib/api.ts';
import type {
  ArbitrageOpportunity,
  AuthUserProfile,
  MarketTicker,
  NavSection,
} from './shared/types.ts';
import { OverviewView, type OverviewData } from './components/views/OverviewView.tsx';
import { AITradingView } from './components/views/AITradingView.tsx';
import { ArbitrageView } from './components/views/ArbitrageView.tsx';
import { PortfolioView } from './components/views/PortfolioView.tsx';
import { MarketIntelligenceView } from './components/views/MarketIntelligenceView.tsx';
import { TradeHistoryView } from './components/views/TradeHistoryView.tsx';
import { RiskManagementView } from './components/views/RiskManagementView.tsx';
import { ApprovalsView } from './components/views/ApprovalsView.tsx';
import { AISettingsView } from './components/views/AISettingsView.tsx';
import { SystemMonitoringView } from './components/views/SystemMonitoringView.tsx';
import { ErrorBanner, SkeletonRows } from './components/ui/Primitives.tsx';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'ai-trading', label: 'AI Trading', icon: CandlestickChart },
  { id: 'arbitrage', label: 'Arbitrage', icon: ArrowLeftRight },
  { id: 'portfolio', label: 'Portfolio', icon: Wallet },
  { id: 'market-intelligence', label: 'Market Intelligence', icon: BrainCircuit },
  { id: 'trade-history', label: 'Trade History', icon: History },
  { id: 'risk-management', label: 'Risk Management', icon: ShieldAlert },
  { id: 'approvals', label: 'Approvals', icon: CheckSquare },
  { id: 'ai-settings', label: 'AI Settings', icon: Sliders },
  { id: 'system-monitoring', label: 'System Monitoring', icon: Activity },
];

export default function App() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [profile, setProfile] = useState<AuthUserProfile | null>(null);
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeNav, setActiveNav] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setOverview(null);
      }
    });
    return unsub;
  }, []);

  const loadDashboard = useCallback(async () => {
    if (!firebaseUser) return;
    setLoadingOverview(true);
    setLoadError(null);
    try {
      const [meRes, ovRes] = await Promise.all([
        apiFetch<{ user: AuthUserProfile }>(firebaseUser, '/api/me'),
        apiFetch<OverviewData>(firebaseUser, '/api/overview'),
      ]);
      setProfile(meRes.user);
      setOverview(ovRes);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to reach EDITH Gateway'
      );
    } finally {
      setLoadingOverview(false);
    }
  }, [firebaseUser]);

  useEffect(() => {
    if (firebaseUser) {
      void loadDashboard();
    }
  }, [firebaseUser, loadDashboard]);

  const handleWsEvent = useCallback((event: StreamEvent) => {
    setOverview((prev) => {
      if (!prev) return prev;
      if (event.type === 'tickers' && Array.isArray(event.payload)) {
        return { ...prev, tickers: event.payload as MarketTicker[], tickersConnected: true };
      }
      if (event.type === 'arbitrage' && Array.isArray(event.payload)) {
        return {
          ...prev,
          arbitrage: event.payload as ArbitrageOpportunity[],
          arbitrageConnected: true,
        };
      }
      if (event.type === 'auth_ok' && event.payload && typeof event.payload === 'object') {
        const p = event.payload as {
          tickers?: MarketTicker[];
          arbitrage?: ArbitrageOpportunity[];
        };
        return {
          ...prev,
          tickers: Array.isArray(p.tickers) && p.tickers.length > 0 ? p.tickers : prev.tickers,
          arbitrage:
            Array.isArray(p.arbitrage) && p.arbitrage.length > 0
              ? p.arbitrage
              : prev.arbitrage,
        };
      }
      return prev;
    });
  }, []);

  const { wsConnected } = useGatewayWebSocket(firebaseUser, handleWsEvent);

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Google sign-in could not complete.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const handleQuickKillSwitch = async () => {
    if (!firebaseUser || !overview) return;
    const nextEngaged = !overview.tradingState.killSwitchEngaged;
    try {
      await apiFetch(firebaseUser, '/api/system/kill-switch', {
        method: 'POST',
        body: JSON.stringify({ engaged: nextEngaged }),
      });
      await loadDashboard();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to toggle kill switch');
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#06060A] flex items-center justify-center p-6">
        <div className="w-full max-w-md">
          <SkeletonRows rows={3} />
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <div className="min-h-screen bg-[#06060A] text-[#F3F1FA] flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-[#0D0C14] border border-[#241F36] rounded-xl p-8 space-y-6">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#F3F1FA]">
              EDITH AI Crypto Trader
            </h1>
            <p className="text-sm text-[#9892B0] mt-2 leading-relaxed">
              Institutional execution gateway for SOL/USDT spot, Solana DEX arbitrage, and cross-exchange monitoring.
            </p>
          </div>

          <div className="border-t border-[#1D192E] pt-5 space-y-2.5 text-xs text-[#9892B0]">
            <div className="flex justify-between">
              <span>Default Execution Mode</span>
              <span className="font-mono text-amber-400">PAPER MODE</span>
            </div>
            <div className="flex justify-between">
              <span>Live Trading Gate</span>
              <span className="font-mono text-[#F3F1FA]">Approval Required</span>
            </div>
            <div className="flex justify-between">
              <span>Credential Boundary</span>
              <span className="font-mono text-emerald-400">Server-Side Only</span>
            </div>
          </div>

          {authError && <ErrorBanner message={authError} />}

          <button
            type="button"
            disabled={signingIn}
            onClick={() => void handleSignIn()}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-violet-600 hover:bg-violet-500 disabled:opacity-50 rounded-lg transition-colors"
          >
            {signingIn ? 'Authenticating...' : 'Sign in with Google'}
          </button>
        </div>
      </div>
    );
  }

  const activeItem = NAV_ITEMS.find((n) => n.id === activeNav) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#06060A] text-[#F3F1FA] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-[#09080F] border-r border-[#1E1A2E]">
        <div className="h-16 px-5 flex items-center border-b border-[#1E1A2E]">
          <span className="text-base font-bold tracking-tight text-[#F3F1FA] whitespace-nowrap">
            EDITH AI Trader
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveNav(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-violet-600/20 text-violet-200 border border-violet-500/35'
                    : 'text-[#9892B0] hover:text-[#F3F1FA] hover:bg-[#13111E] border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#1E1A2E] space-y-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-[#F3F1FA] truncate">
              {profile?.email ?? firebaseUser.email}
            </div>
            <div className="text-[11px] font-mono text-[#8D86A8] mt-0.5">
              Role: {profile?.role ?? 'operator'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#D6D1E8] bg-[#13111E] hover:bg-[#1E1A2E] border border-[#241F36] rounded-lg transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/75"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 bg-[#09080F] border-r border-[#1E1A2E] flex flex-col h-full">
            <div className="h-16 px-5 flex items-center justify-between border-b border-[#1E1A2E]">
              <span className="text-base font-bold text-[#F3F1FA]">
                EDITH AI Trader
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-[#9892B0] hover:text-[#F3F1FA]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveNav(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors ${
                      isActive
                        ? 'bg-violet-600/20 text-violet-200 border border-violet-500/35'
                        : 'text-[#9892B0] hover:text-[#F3F1FA]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-[#1E1A2E]">
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#D6D1E8] bg-[#13111E] border border-[#241F36] rounded-lg"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-4 sm:px-6 border-b border-[#1E1A2E] bg-[#09080F] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 text-[#9892B0] hover:text-[#F3F1FA] bg-[#13111E] border border-[#241F36] rounded-lg"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm text-[#9892B0] truncate">
              <span>EDITH Desk</span>
              <span className="mx-2 text-[#4C4566]">/</span>
              <span className="font-semibold text-[#F3F1FA]">{activeItem.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {overview && (
              <span
                className={`hidden sm:inline-block font-mono text-xs font-semibold whitespace-nowrap ${
                  overview.tradingState.killSwitchEngaged
                    ? 'text-rose-400'
                    : overview.tradingState.mode === 'LIVE'
                      ? 'text-emerald-400'
                      : 'text-amber-400'
                }`}
              >
                {overview.tradingState.killSwitchEngaged
                  ? 'HALTED'
                  : `${overview.tradingState.mode} MODE`}
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadDashboard()}
              className="p-2 text-[#9892B0] hover:text-[#F3F1FA] bg-[#13111E] border border-[#241F36] rounded-lg transition-colors"
              title="Refresh gateway state"
            >
              <RefreshCw
                className={`w-4 h-4 ${loadingOverview ? 'animate-spin' : ''}`}
              />
            </button>
            {overview && (
              <button
                type="button"
                onClick={() => void handleQuickKillSwitch()}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  overview.tradingState.killSwitchEngaged
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    : 'bg-rose-600 hover:bg-rose-500 text-white'
                }`}
              >
                <OctagonAlert className="w-3.5 h-3.5" />
                {overview.tradingState.killSwitchEngaged ? 'Clear Halt' : 'Kill Switch'}
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto space-y-6">
          {loadError && (
            <ErrorBanner message={loadError} onRetry={loadDashboard} />
          )}

          {!overview || !profile ? (
            <SkeletonRows rows={6} />
          ) : (
            <>
              {activeNav === 'overview' && (
                <OverviewView data={overview} onNavigate={setActiveNav} />
              )}
              {activeNav === 'ai-trading' && (
                <AITradingView
                  user={firebaseUser}
                  tradingState={overview.tradingState}
                  riskConfig={overview.riskConfig}
                  pythonStatus={overview.pythonStatus}
                  recentTrades={overview.recentTrades}
                  onOrderCreated={() => void loadDashboard()}
                  onNavigateMonitoring={() => setActiveNav('system-monitoring')}
                />
              )}
              {activeNav === 'arbitrage' && (
                <ArbitrageView
                  user={firebaseUser}
                  opportunities={overview.arbitrage}
                  connected={overview.arbitrageConnected}
                  fetchError={overview.arbitrageError}
                  pythonStatus={overview.pythonStatus}
                  riskConfig={overview.riskConfig}
                  tradingState={overview.tradingState}
                  onRefresh={() => void loadDashboard()}
                  onNavigateMonitoring={() => setActiveNav('system-monitoring')}
                />
              )}
              {activeNav === 'portfolio' && (
                <PortfolioView
                  user={firebaseUser}
                  tradingMode={overview.tradingState.mode}
                  onNavigateMonitoring={() => setActiveNav('system-monitoring')}
                />
              )}
              {activeNav === 'market-intelligence' && (
                <MarketIntelligenceView
                  user={firebaseUser}
                  aiProviderStatus={overview.aiProviderStatus}
                />
              )}
              {activeNav === 'trade-history' && (
                <TradeHistoryView user={firebaseUser} />
              )}
              {activeNav === 'risk-management' && (
                <RiskManagementView
                  user={firebaseUser}
                  riskConfig={overview.riskConfig}
                  tradingState={overview.tradingState}
                  onUpdated={() => void loadDashboard()}
                />
              )}
              {activeNav === 'approvals' && (
                <ApprovalsView
                  user={firebaseUser}
                  profile={profile}
                  approvals={overview.approvals}
                  tradingState={overview.tradingState}
                  auditLogs={overview.recentAudits}
                  onUpdated={() => void loadDashboard()}
                />
              )}
              {activeNav === 'ai-settings' && (
                <AISettingsView
                  user={firebaseUser}
                  aiSettings={overview.aiSettings}
                  aiProviderStatus={overview.aiProviderStatus}
                  onUpdated={() => void loadDashboard()}
                />
              )}
              {activeNav === 'system-monitoring' && (
                <SystemMonitoringView
                  user={firebaseUser}
                  wsConnected={wsConnected}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
