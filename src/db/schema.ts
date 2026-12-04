import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  role: text('role').notNull().default('operator'), // 'admin' | 'operator' | 'viewer'
  createdAt: timestamp('created_at').defaultNow().notNull(),
  lastLoginAt: timestamp('last_login_at').defaultNow().notNull(),
});

export const tradingState = pgTable('trading_state', {
  id: serial('id').primaryKey(),
  mode: text('mode').notNull().default('PAPER'), // Strictly defaults to 'PAPER'
  activeApprovalId: integer('active_approval_id'),
  killSwitchEngaged: boolean('kill_switch_engaged').notNull().default(false),
  updatedByUid: text('updated_by_uid').notNull().default('system'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const riskConfigs = pgTable('risk_configs', {
  id: serial('id').primaryKey(),
  maxPositionUsdt: doublePrecision('max_position_usdt').notNull().default(2500),
  maxDailyLossUsdt: doublePrecision('max_daily_loss_usdt').notNull().default(500),
  maxSlippageBps: integer('max_slippage_bps').notNull().default(35),
  minArbSpreadBps: integer('min_arb_spread_bps').notNull().default(20),
  maxOpenOrders: integer('max_open_orders').notNull().default(6),
  circuitBreakerPct: doublePrecision('circuit_breaker_pct').notNull().default(4.5),
  allowedPairsJson: text('allowed_pairs_json').notNull().default('["SOL/USDT","SOL/USDC"]'),
  updatedByUid: text('updated_by_uid').notNull().default('system'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const deploymentApprovals = pgTable('deployment_approvals', {
  id: serial('id').primaryKey(),
  requestedByUid: text('requested_by_uid').notNull(),
  requestedByEmail: text('requested_by_email').notNull(),
  strategyScope: text('strategy_scope').notNull(), // 'SOL_SPOT' | 'SOLANA_DEX_ARB' | 'CEX_ARB' | 'ALL'
  capitalLimitUsdt: doublePrecision('capital_limit_usdt').notNull(),
  riskSnapshotJson: text('risk_snapshot_json').notNull(),
  justification: text('justification').notNull(),
  status: text('status').notNull().default('PENDING'), // 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVOKED'
  reviewedByUid: text('reviewed_by_uid'),
  reviewedByEmail: text('reviewed_by_email'),
  reviewNotes: text('review_notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  reviewedAt: timestamp('reviewed_at'),
});

export const aiSettings = pgTable('ai_settings', {
  id: serial('id').primaryKey(),
  primaryProvider: text('primary_provider').notNull().default('gemini'), // 'gemini' | 'claude'
  fallbackProvider: text('fallback_provider').notNull().default('claude'), // 'gemini' | 'claude' | 'none'
  geminiModel: text('gemini_model').notNull().default('gemini-4-hydrogen'),
  claudeModel: text('claude_model').notNull().default('claude-sonnet-4-20250514'),
  thinkingLevel: text('thinking_level').notNull().default('MEDIUM'), // 'LOW' | 'MEDIUM' | 'HIGH'
  advisoryOnly: boolean('advisory_only').notNull().default(true),
  maxContextOrders: integer('max_context_orders').notNull().default(25),
  systemPolicy: text('system_policy')
    .notNull()
    .default(
      'Provide strictly analytical, risk-aware institutional cryptocurrency market intelligence. Never fabricate prices, fills, or guaranteed returns. Advisory only; deterministic risk limits enforce execution.'
    ),
  updatedByUid: text('updated_by_uid').notNull().default('system'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const aiAnalyses = pgTable('ai_analyses', {
  id: serial('id').primaryKey(),
  provider: text('provider').notNull(),
  model: text('model').notNull(),
  promptType: text('prompt_type').notNull(), // 'MARKET_BRIEF' | 'TRADE_EVALUATION' | 'RISK_STRESS' | 'ARB_REVIEW'
  symbol: text('symbol').notNull().default('SOL/USDT'),
  summary: text('summary').notNull(),
  structuredJson: text('structured_json').notNull(),
  latencyMs: integer('latency_ms').notNull().default(0),
  requestedByUid: text('requested_by_uid').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const tradeIntents = pgTable('trade_intents', {
  id: serial('id').primaryKey(),
  clientOrderId: text('client_order_id').notNull().unique(),
  mode: text('mode').notNull().default('PAPER'), // 'PAPER' | 'LIVE'
  strategy: text('strategy').notNull(), // 'SOL_SPOT' | 'SOLANA_DEX_ARB' | 'CEX_ARB'
  venue: text('venue').notNull(),
  symbol: text('symbol').notNull(),
  side: text('side').notNull(), // 'BUY' | 'SELL' | 'ARB_CYCLE'
  orderType: text('order_type').notNull().default('LIMIT'),
  quantity: doublePrecision('quantity').notNull(),
  limitPrice: doublePrecision('limit_price'),
  expectedEdgeBps: doublePrecision('expected_edge_bps'),
  status: text('status').notNull().default('QUEUED_LOCAL'), // 'QUEUED_LOCAL' | 'SUBMITTED' | 'FILLED' | 'REJECTED' | 'CANCELLED' | 'BLOCKED'
  pythonOrderId: text('python_order_id'),
  executedPrice: doublePrecision('executed_price'),
  pnlUsdt: doublePrecision('pnl_usdt'),
  errorMessage: text('error_message'),
  createdByUid: text('created_by_uid').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorUid: text('actor_uid').notNull(),
  actorEmail: text('actor_email').notNull(),
  action: text('action').notNull(),
  resourceType: text('resource_type').notNull(),
  resourceId: text('resource_id').notNull(),
  detailsJson: text('details_json').notNull(),
  ipAddress: text('ip_address').notNull().default('unknown'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
