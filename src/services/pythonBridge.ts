import crypto from 'node:crypto';
import WebSocket from 'ws';
import type {
  ArbitrageOpportunity,
  MarketTicker,
  PortfolioSnapshot,
  PythonServiceStatus,
  RiskConfigRecord,
  TradingMode,
} from '../shared/types.ts';

function isPrivateOrDisallowedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === '169.254.169.254' || lower === 'metadata.google.internal') {
    return true;
  }
  return false;
}

function getConfiguredBaseUrl(): URL | null {
  const raw = process.env.PYTHON_TRADING_SERVICE_URL?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (isPrivateOrDisallowedHost(parsed.hostname)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function buildSignedServiceHeaders(bodyText = ''): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  const apiKey = process.env.PYTHON_TRADING_API_KEY?.trim();
  if (apiKey) {
    headers['X-Service-Token'] = apiKey;
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const timestamp = Math.floor(Date.now() / 1000).toString();
  headers['X-Edith-Timestamp'] = timestamp;

  const hmacSecret = process.env.PYTHON_TRADING_HMAC_SECRET?.trim();
  if (hmacSecret) {
    const signature = crypto
      .createHmac('sha256', hmacSecret)
      .update(`${timestamp}.${bodyText}`)
      .digest('hex');
    headers['X-Edith-Signature'] = signature;
  }

  return headers;
}

export class PythonTradingBridge {
  private ws: WebSocket | null = null;
  private wsConnected = false;
  private latestTickers: MarketTicker[] = [];
  private latestArbitrage: ArbitrageOpportunity[] = [];
  private lastWsMessageAt: string | null = null;
  private listeners = new Set<(event: { type: string; payload: unknown }) => void>();

  subscribe(listener: (event: { type: string; payload: unknown }) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(type: string, payload: unknown): void {
    for (const listener of this.listeners) {
      listener({ type, payload });
    }
  }

  connectWebSocketIfConfigured(): void {
    const wsUrlRaw = process.env.PYTHON_TRADING_WS_URL?.trim();
    if (!wsUrlRaw) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    try {
      const wsUrl = new URL(wsUrlRaw);
      if (wsUrl.protocol !== 'wss:' && wsUrl.protocol !== 'ws:') {
        return;
      }
      if (isPrivateOrDisallowedHost(wsUrl.hostname)) {
        return;
      }

      const headers = buildSignedServiceHeaders('');
      this.ws = new WebSocket(wsUrl.toString(), { headers });

      this.ws.on('open', () => {
        this.wsConnected = true;
        this.lastWsMessageAt = new Date().toISOString();
        this.emit('python_ws_status', { connected: true });
      });

      this.ws.on('message', (data) => {
        this.lastWsMessageAt = new Date().toISOString();
        try {
          const parsed = JSON.parse(data.toString()) as { type?: string; data?: unknown };
          if (parsed.type === 'tickers' && Array.isArray(parsed.data)) {
            this.latestTickers = parsed.data as MarketTicker[];
            this.emit('tickers', this.latestTickers);
          } else if (parsed.type === 'arbitrage' && Array.isArray(parsed.data)) {
            this.latestArbitrage = parsed.data as ArbitrageOpportunity[];
            this.emit('arbitrage', this.latestArbitrage);
          } else if (parsed.type) {
            this.emit(parsed.type, parsed.data ?? parsed);
          }
        } catch {
          // Ignore malformed upstream WS frames safely
        }
      });

      this.ws.on('close', () => {
        this.wsConnected = false;
        this.emit('python_ws_status', { connected: false });
      });

      this.ws.on('error', () => {
        this.wsConnected = false;
      });
    } catch {
      this.wsConnected = false;
    }
  }

  private async requestJson<T>(
    path: string,
    options: { method?: 'GET' | 'POST'; body?: unknown; timeoutMs?: number } = {}
  ): Promise<{ ok: true; data: T; latencyMs: number } | { ok: false; error: string }> {
    const baseUrl = getConfiguredBaseUrl();
    if (!baseUrl) {
      return {
        ok: false,
        error: 'PYTHON_TRADING_SERVICE_URL is not configured in server environment.',
      };
    }

    const target = new URL(path, baseUrl);
    const bodyText = options.body ? JSON.stringify(options.body) : '';
    const start = Date.now();

    try {
      const response = await fetch(target.toString(), {
        method: options.method ?? 'GET',
        headers: buildSignedServiceHeaders(bodyText),
        body: options.method === 'POST' ? bodyText : undefined,
        signal: AbortSignal.timeout(options.timeoutMs ?? 6000),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        return {
          ok: false,
          error: `Python service HTTP ${response.status}: ${text || response.statusText}`,
        };
      }

      const data = (await response.json()) as T;
      return { ok: true, data, latencyMs: Date.now() - start };
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : 'Unable to reach Python FastAPI trading service.',
      };
    }
  }

  async getStatus(): Promise<PythonServiceStatus> {
    const baseUrl = getConfiguredBaseUrl();
    if (!baseUrl) {
      return {
        configured: false,
        connected: false,
        wsConnected: false,
        serviceUrlHost: null,
        latencyMs: null,
        version: null,
        mode: null,
        lastHeartbeat: null,
        error: 'PYTHON_TRADING_SERVICE_URL is not configured.',
      };
    }

    const res = await this.requestJson<{ version?: string; mode?: TradingMode }>('/health');
    if (!res.ok) {
      return {
        configured: true,
        connected: false,
        wsConnected: this.wsConnected,
        serviceUrlHost: baseUrl.host,
        latencyMs: null,
        version: null,
        mode: null,
        lastHeartbeat: this.lastWsMessageAt,
        error: res.error,
      };
    }

    return {
      configured: true,
      connected: true,
      wsConnected: this.wsConnected,
      serviceUrlHost: baseUrl.host,
      latencyMs: res.latencyMs,
      version: res.data.version ?? 'fastapi',
      mode: res.data.mode ?? null,
      lastHeartbeat: new Date().toISOString(),
      error: null,
    };
  }

  async fetchTickers(): Promise<{ connected: boolean; tickers: MarketTicker[]; error: string | null }> {
    const res = await this.requestJson<{ tickers: MarketTicker[] }>('/api/v1/market/tickers');
    if (!res.ok) {
      return {
        connected: false,
        tickers: this.latestTickers,
        error: res.error,
      };
    }
    this.latestTickers = Array.isArray(res.data.tickers) ? res.data.tickers : [];
    return {
      connected: true,
      tickers: this.latestTickers,
      error: null,
    };
  }

  async fetchArbitrageOpportunities(): Promise<{
    connected: boolean;
    opportunities: ArbitrageOpportunity[];
    error: string | null;
  }> {
    const res = await this.requestJson<{ opportunities: ArbitrageOpportunity[] }>(
      '/api/v1/arbitrage/opportunities'
    );
    if (!res.ok) {
      return {
        connected: false,
        opportunities: this.latestArbitrage,
        error: res.error,
      };
    }
    this.latestArbitrage = Array.isArray(res.data.opportunities)
      ? res.data.opportunities
      : [];
    return {
      connected: true,
      opportunities: this.latestArbitrage,
      error: null,
    };
  }

  async fetchPortfolio(mode: TradingMode): Promise<PortfolioSnapshot> {
    const res = await this.requestJson<PortfolioSnapshot>(
      `/api/v1/portfolio?mode=${encodeURIComponent(mode)}`
    );
    if (!res.ok) {
      return {
        connected: false,
        mode,
        totalEquityUsdt: null,
        realizedPnlUsdt: null,
        unrealizedPnlUsdt: null,
        balances: [],
        updatedAt: null,
        error: res.error,
      };
    }
    return {
      ...res.data,
      connected: true,
      mode,
      error: null,
    };
  }

  async submitOrderIntent(payload: {
    clientOrderId: string;
    mode: TradingMode;
    strategy: string;
    venue: string;
    symbol: string;
    side: string;
    orderType: string;
    quantity: number;
    limitPrice: number | null;
    expectedEdgeBps: number | null;
    approvalId: number | null;
  }): Promise<{
    forwarded: boolean;
    pythonOrderId?: string;
    status?: string;
    executedPrice?: number | null;
    pnlUsdt?: number | null;
    error?: string;
  }> {
    const res = await this.requestJson<{
      order_id: string;
      status: string;
      executed_price?: number | null;
      pnl_usdt?: number | null;
    }>('/api/v1/orders', {
      method: 'POST',
      body: payload,
      timeoutMs: 10000,
    });

    if (!res.ok) {
      return {
        forwarded: false,
        error: res.error,
      };
    }

    return {
      forwarded: true,
      pythonOrderId: res.data.order_id,
      status: res.data.status,
      executedPrice: res.data.executed_price ?? null,
      pnlUsdt: res.data.pnl_usdt ?? null,
    };
  }

  async syncRiskConfig(risk: RiskConfigRecord): Promise<{ synced: boolean; error?: string }> {
    const res = await this.requestJson('/api/v1/risk/config', {
      method: 'POST',
      body: risk,
    });
    return res.ok ? { synced: true } : { synced: false, error: res.error };
  }

  async syncExecutionState(state: {
    mode: TradingMode;
    killSwitchEngaged: boolean;
    activeApprovalId: number | null;
  }): Promise<{ synced: boolean; error?: string }> {
    const res = await this.requestJson('/api/v1/system/mode', {
      method: 'POST',
      body: state,
    });
    return res.ok ? { synced: true } : { synced: false, error: res.error };
  }

  getCachedTickers(): MarketTicker[] {
    return this.latestTickers;
  }

  getCachedArbitrage(): ArbitrageOpportunity[] {
    return this.latestArbitrage;
  }
}

export const pythonBridge = new PythonTradingBridge();
