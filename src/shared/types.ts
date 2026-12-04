export type TradingMode = 'PAPER' | 'LIVE';

export type NavSection =
  | 'overview'
  | 'ai-trading'
  | 'arbitrage'
  | 'portfolio'
  | 'market-intelligence'
  | 'trade-history'
  | 'risk-management'
  | 'approvals'
  | 'ai-settings'
  | 'system-monitoring';

export type UserRole = 'admin' | 'operator' | 'viewer';

export interface AuthUserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  createdAt: string;
  lastLoginAt: string;
}

export interface TradingStateRecord {
  id: number;
  mode: TradingMode;
  activeApprovalId: number | null;
  killSwitchEngaged: boolean;
  updatedByUid: string;
  updatedAt: string;
}

export interface RiskConfigRecord {
  id: number;
  maxPositionUsdt: number;
  maxDailyLossUsdt: number;
  maxSlippageBps: number;
  minArbSpreadBps: number;
  maxOpenOrders: number;
  circuitBreakerPct: number;
  allowedPairs: string[];
  updatedByUid: string;
  updatedAt: string;
}

export type ApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVOKED';
export type StrategyScope = 'SOL_SPOT' | 'SOLANA_DEX_ARB' | 'CEX_ARB' | 'ALL';

export interface DeploymentApprovalRecord {
  id: number;
  requestedByUid: string;
  requestedByEmail: string;
  strategyScope: StrategyScope;
  capitalLimitUsdt: number;
  riskSnapshotJson: string;
  justification: string;
  status: ApprovalStatus;
  reviewedByUid: string | null;
  reviewedByEmail: string | null;
  reviewNotes: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export type AIProviderName = 'gemini' | 'claude';
export type ThinkingDepth = 'LOW' | 'MEDIUM' | 'HIGH';

export interface AISettingsRecord {
  id: number;
  primaryProvider: AIProviderName;
  fallbackProvider: AIProviderName | 'none';
  geminiModel: string;
  claudeModel: string;
  thinkingLevel: ThinkingDepth;
  advisoryOnly: boolean;
  maxContextOrders: number;
  systemPolicy: string;
  updatedByUid: string;
  updatedAt: string;
}

export interface AIProviderStatus {
  geminiConfigured: boolean;
  claudeConfigured: boolean;
  activePrimary: AIProviderName;
  activeFallback: AIProviderName | 'none';
}

export interface StructuredMarketBrief {
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'DEFENSIVE';
  confidenceLabel: string;
  regime: string;
  keyObservations: string[];
  riskFactors: string[];
  suggestedAction: string;
  disclaimer: string;
}

export interface AIAnalysisRecord {
  id: number;
  provider: string;
  model: string;
  promptType: 'MARKET_BRIEF' | 'TRADE_EVALUATION' | 'RISK_STRESS' | 'ARB_REVIEW';
  symbol: string;
  summary: string;
  structured: StructuredMarketBrief;
  latencyMs: number;
  requestedByUid: string;
  createdAt: string;
}

export type TradeStrategy = 'SOL_SPOT' | 'SOLANA_DEX_ARB' | 'CEX_ARB';
export type TradeSide = 'BUY' | 'SELL' | 'ARB_CYCLE';

export interface TradeIntentRecord {
  id: number;
  clientOrderId: string;
  mode: TradingMode;
  strategy: TradeStrategy;
  venue: string;
  symbol: string;
  side: TradeSide;
  orderType: string;
  quantity: number;
  limitPrice: number | null;
  expectedEdgeBps: number | null;
  status: string;
  pythonOrderId: string | null;
  executedPrice: number | null;
  pnlUsdt: number | null;
  errorMessage: string | null;
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogRecord {
  id: number;
  actorUid: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string;
  detailsJson: string;
  ipAddress: string;
  createdAt: string;
}

export interface PythonServiceStatus {
  configured: boolean;
  connected: boolean;
  wsConnected: boolean;
  serviceUrlHost: string | null;
  latencyMs: number | null;
  version: string | null;
  mode: TradingMode | null;
  lastHeartbeat: string | null;
  error: string | null;
}

export interface MarketTicker {
  symbol: string;
  venue: string;
  lastPrice: number;
  bid: number;
  ask: number;
  volume24h: number;
  change24hPct: number;
  timestamp: string;
}

export interface ArbitrageOpportunity {
  id: string;
  type: 'SOLANA_DEX' | 'CEX_CROSS';
  pair: string;
  buyVenue: string;
  sellVenue: string;
  buyPrice: number;
  sellPrice: number;
  grossSpreadBps: number;
  estimatedFeesBps: number;
  netSpreadBps: number;
  maxSizeUsdt: number;
  detectedAt: string;
}

export interface PortfolioBalance {
  asset: string;
  venue: string;
  free: number;
  locked: number;
  usdValue: number | null;
}

export interface PortfolioSnapshot {
  connected: boolean;
  mode: TradingMode;
  totalEquityUsdt: number | null;
  realizedPnlUsdt: number | null;
  unrealizedPnlUsdt: number | null;
  balances: PortfolioBalance[];
  updatedAt: string | null;
  error: string | null;
}

export interface SystemHealthPayload {
  gateway: {
    status: 'HEALTHY';
    uptimeSeconds: number;
    nodeVersion: string;
    timestamp: string;
  };
  database: {
    connected: boolean;
    latencyMs: number | null;
    error: string | null;
  };
  redis: {
    configured: boolean;
    connected: boolean;
    latencyMs: number | null;
    error: string | null;
  };
  pythonService: PythonServiceStatus;
  aiProviders: AIProviderStatus;
}
