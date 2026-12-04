import { desc, eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  aiAnalyses,
  aiSettings,
  auditLogs,
  deploymentApprovals,
  riskConfigs,
  tradeIntents,
  tradingState,
  users,
} from './schema.ts';
import type {
  AIAnalysisRecord,
  AISettingsRecord,
  AuditLogRecord,
  AuthUserProfile,
  DeploymentApprovalRecord,
  RiskConfigRecord,
  StructuredMarketBrief,
  TradeIntentRecord,
  TradingMode,
  TradingStateRecord,
  UserRole,
} from '../shared/types.ts';

const OWNER_EMAIL = 'favoibe2020@gmail.com';

export function validateOrderAgainstRisk(params: {
  mode: TradingMode;
  killSwitchEngaged: boolean;
  activeApproval: DeploymentApprovalRecord | null;
  risk: RiskConfigRecord;
  symbol: string;
  quantity: number;
  limitPrice: number | null;
  expectedEdgeBps: number | null;
  strategy: string;
}): { ok: true } | { ok: false; reason: string } {
  if (params.killSwitchEngaged) {
    return {
      ok: false,
      reason: 'Emergency Kill Switch is engaged. All order routing is halted.',
    };
  }

  if (params.mode === 'LIVE') {
    if (!params.activeApproval || params.activeApproval.status !== 'APPROVED') {
      return {
        ok: false,
        reason: 'LIVE mode requires an active APPROVED deployment record.',
      };
    }
    if (
      params.activeApproval.strategyScope !== 'ALL' &&
      params.activeApproval.strategyScope !== params.strategy
    ) {
      return {
        ok: false,
        reason: `Approved deployment scope (${params.activeApproval.strategyScope}) does not authorize strategy ${params.strategy}.`,
      };
    }
  }

  if (!params.risk.allowedPairs.includes(params.symbol)) {
    return {
      ok: false,
      reason: `Symbol ${params.symbol} is not in Risk Management allowedPairs (${params.risk.allowedPairs.join(', ')}).`,
    };
  }

  if (!Number.isFinite(params.quantity) || params.quantity <= 0) {
    return { ok: false, reason: 'Quantity must be a positive finite number.' };
  }

  const notionalEstimate =
    params.limitPrice && params.limitPrice > 0
      ? params.quantity * params.limitPrice
      : params.quantity;

  if (notionalEstimate > params.risk.maxPositionUsdt) {
    return {
      ok: false,
      reason: `Estimated notional (${notionalEstimate.toFixed(2)} USDT) exceeds maxPositionUsdt (${params.risk.maxPositionUsdt} USDT).`,
    };
  }

  if (
    params.mode === 'LIVE' &&
    params.activeApproval &&
    notionalEstimate > params.activeApproval.capitalLimitUsdt
  ) {
    return {
      ok: false,
      reason: `Order notional (${notionalEstimate.toFixed(2)} USDT) exceeds approved live capital limit (${params.activeApproval.capitalLimitUsdt} USDT).`,
    };
  }

  if (
    (params.strategy === 'SOLANA_DEX_ARB' || params.strategy === 'CEX_ARB') &&
    params.expectedEdgeBps !== null &&
    params.expectedEdgeBps < params.risk.minArbSpreadBps
  ) {
    return {
      ok: false,
      reason: `Expected arbitrage edge (${params.expectedEdgeBps} bps) is below minArbSpreadBps (${params.risk.minArbSpreadBps} bps).`,
    };
  }

  return { ok: true };
}

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName = ''
): Promise<AuthUserProfile> {
  try {
    const existingCountRes = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users);
    const isFirstUser = (existingCountRes[0]?.count ?? 0) === 0;
    const defaultRole: UserRole =
      email.toLowerCase() === OWNER_EMAIL.toLowerCase() || isFirstUser
        ? 'admin'
        : 'operator';

    const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existing[0]) {
      const updated = await db
        .update(users)
        .set({
          email,
          displayName: displayName || existing[0].displayName,
          lastLoginAt: new Date(),
        })
        .where(eq(users.uid, uid))
        .returning();
      const row = updated[0];
      return {
        uid: row.uid,
        email: row.email,
        displayName: row.displayName,
        role: row.role as UserRole,
        createdAt: row.createdAt.toISOString(),
        lastLoginAt: row.lastLoginAt.toISOString(),
      };
    }

    const inserted = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName,
        role: defaultRole,
        lastLoginAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          lastLoginAt: new Date(),
        },
      })
      .returning();

    const row = inserted[0];
    return {
      uid: row.uid,
      email: row.email,
      displayName: row.displayName,
      role: row.role as UserRole,
      createdAt: row.createdAt.toISOString(),
      lastLoginAt: row.lastLoginAt.toISOString(),
    };
  } catch (error) {
    console.error('Database error in getOrCreateUser:', error);
    throw new Error('Failed to synchronize operator profile.', { cause: error });
  }
}

export async function recordAuditLog(entry: {
  actorUid: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string;
  details: Record<string, unknown>;
  ipAddress?: string;
}): Promise<AuditLogRecord> {
  try {
    const inserted = await db
      .insert(auditLogs)
      .values({
        actorUid: entry.actorUid,
        actorEmail: entry.actorEmail,
        action: entry.action,
        resourceType: entry.resourceType,
        resourceId: entry.resourceId,
        detailsJson: JSON.stringify(entry.details),
        ipAddress: entry.ipAddress ?? 'unknown',
      })
      .returning();

    const row = inserted[0];
    return {
      id: row.id,
      actorUid: row.actorUid,
      actorEmail: row.actorEmail,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      detailsJson: row.detailsJson,
      ipAddress: row.ipAddress,
      createdAt: row.createdAt.toISOString(),
    };
  } catch (error) {
    console.error('Database error in recordAuditLog:', error);
    throw new Error('Failed to persist audit log entry.', { cause: error });
  }
}

export async function getAuditLogs(limit = 50): Promise<AuditLogRecord[]> {
  try {
    const rows = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit);
    return rows.map((row) => ({
      id: row.id,
      actorUid: row.actorUid,
      actorEmail: row.actorEmail,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      detailsJson: row.detailsJson,
      ipAddress: row.ipAddress,
      createdAt: row.createdAt.toISOString(),
    }));
  } catch (error) {
    console.error('Database error in getAuditLogs:', error);
    throw new Error('Failed to load audit logs.', { cause: error });
  }
}

export async function getOrInitTradingState(): Promise<TradingStateRecord> {
  try {
    const existing = await db.select().from(tradingState).limit(1);
    if (existing[0]) {
      return {
        id: existing[0].id,
        mode: existing[0].mode as TradingMode,
        activeApprovalId: existing[0].activeApprovalId,
        killSwitchEngaged: existing[0].killSwitchEngaged,
        updatedByUid: existing[0].updatedByUid,
        updatedAt: existing[0].updatedAt.toISOString(),
      };
    }

    const inserted = await db
      .insert(tradingState)
      .values({
        mode: 'PAPER',
        activeApprovalId: null,
        killSwitchEngaged: false,
        updatedByUid: 'system',
      })
      .returning();

    const row = inserted[0];
    return {
      id: row.id,
      mode: row.mode as TradingMode,
      activeApprovalId: row.activeApprovalId,
      killSwitchEngaged: row.killSwitchEngaged,
      updatedByUid: row.updatedByUid,
      updatedAt: row.updatedAt.toISOString(),
    };
  } catch (error) {
    console.error('Database error in getOrInitTradingState:', error);
    throw new Error('Failed to read trading state.', { cause: error });
  }
}

export async function updateTradingState(params: {
  mode: TradingMode;
  activeApprovalId: number | null;
  killSwitchEngaged: boolean;
  updatedByUid: string;
}): Promise<TradingStateRecord> {
  try {
    const current = await getOrInitTradingState();
    const updated = await db
      .update(tradingState)
      .set({
        mode: params.mode,
        activeApprovalId: params.activeApprovalId,
        killSwitchEngaged: params.killSwitchEngaged,
        updatedByUid: params.updatedByUid,
        updatedAt: new Date(),
      })
      .where(eq(tradingState.id, current.id))
      .returning();

    const row = updated[0];
    return {
      id: row.id,
      mode: row.mode as TradingMode,
      activeApprovalId: row.activeApprovalId,
      killSwitchEngaged: row.killSwitchEngaged,
      updatedByUid: row.updatedByUid,
      updatedAt: row.updatedAt.toISOString(),
    };
  } catch (error) {
    console.error('Database error in updateTradingState:', error);
    throw new Error('Failed to update trading state.', { cause: error });
  }
}

function mapRiskRow(row: typeof riskConfigs.$inferSelect): RiskConfigRecord {
  let allowedPairs: string[] = ['SOL/USDT', 'SOL/USDC'];
  try {
    const parsed = JSON.parse(row.allowedPairsJson);
    if (Array.isArray(parsed)) {
      allowedPairs = parsed.filter((v): v is string => typeof v === 'string');
    }
  } catch {
    allowedPairs = ['SOL/USDT', 'SOL/USDC'];
  }
  return {
    id: row.id,
    maxPositionUsdt: row.maxPositionUsdt,
    maxDailyLossUsdt: row.maxDailyLossUsdt,
    maxSlippageBps: row.maxSlippageBps,
    minArbSpreadBps: row.minArbSpreadBps,
    maxOpenOrders: row.maxOpenOrders,
    circuitBreakerPct: row.circuitBreakerPct,
    allowedPairs,
    updatedByUid: row.updatedByUid,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getOrInitRiskConfig(): Promise<RiskConfigRecord> {
  try {
    const existing = await db.select().from(riskConfigs).limit(1);
    if (existing[0]) {
      return mapRiskRow(existing[0]);
    }
    const inserted = await db
      .insert(riskConfigs)
      .values({
        maxPositionUsdt: 2500,
        maxDailyLossUsdt: 500,
        maxSlippageBps: 35,
        minArbSpreadBps: 20,
        maxOpenOrders: 6,
        circuitBreakerPct: 4.5,
        allowedPairsJson: JSON.stringify(['SOL/USDT', 'SOL/USDC']),
        updatedByUid: 'system',
      })
      .returning();
    return mapRiskRow(inserted[0]);
  } catch (error) {
    console.error('Database error in getOrInitRiskConfig:', error);
    throw new Error('Failed to read risk configuration.', { cause: error });
  }
}

export async function saveRiskConfig(
  input: Omit<RiskConfigRecord, 'id' | 'updatedAt'>
): Promise<RiskConfigRecord> {
  try {
    const current = await getOrInitRiskConfig();
    const updated = await db
      .update(riskConfigs)
      .set({
        maxPositionUsdt: input.maxPositionUsdt,
        maxDailyLossUsdt: input.maxDailyLossUsdt,
        maxSlippageBps: input.maxSlippageBps,
        minArbSpreadBps: input.minArbSpreadBps,
        maxOpenOrders: input.maxOpenOrders,
        circuitBreakerPct: input.circuitBreakerPct,
        allowedPairsJson: JSON.stringify(input.allowedPairs),
        updatedByUid: input.updatedByUid,
        updatedAt: new Date(),
      })
      .where(eq(riskConfigs.id, current.id))
      .returning();
    return mapRiskRow(updated[0]);
  } catch (error) {
    console.error('Database error in saveRiskConfig:', error);
    throw new Error('Failed to save risk configuration.', { cause: error });
  }
}

function mapApprovalRow(
  row: typeof deploymentApprovals.$inferSelect
): DeploymentApprovalRecord {
  return {
    id: row.id,
    requestedByUid: row.requestedByUid,
    requestedByEmail: row.requestedByEmail,
    strategyScope: row.strategyScope as DeploymentApprovalRecord['strategyScope'],
    capitalLimitUsdt: row.capitalLimitUsdt,
    riskSnapshotJson: row.riskSnapshotJson,
    justification: row.justification,
    status: row.status as DeploymentApprovalRecord['status'],
    reviewedByUid: row.reviewedByUid,
    reviewedByEmail: row.reviewedByEmail,
    reviewNotes: row.reviewNotes,
    createdAt: row.createdAt.toISOString(),
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
  };
}

export async function listApprovals(): Promise<DeploymentApprovalRecord[]> {
  try {
    const rows = await db
      .select()
      .from(deploymentApprovals)
      .orderBy(desc(deploymentApprovals.createdAt))
      .limit(50);
    return rows.map(mapApprovalRow);
  } catch (error) {
    console.error('Database error in listApprovals:', error);
    throw new Error('Failed to load deployment approvals.', { cause: error });
  }
}

export async function getApprovalById(
  id: number
): Promise<DeploymentApprovalRecord | null> {
  try {
    const rows = await db
      .select()
      .from(deploymentApprovals)
      .where(eq(deploymentApprovals.id, id))
      .limit(1);
    return rows[0] ? mapApprovalRow(rows[0]) : null;
  } catch (error) {
    console.error('Database error in getApprovalById:', error);
    throw new Error('Failed to load deployment approval.', { cause: error });
  }
}

export async function createApprovalRequest(input: {
  requestedByUid: string;
  requestedByEmail: string;
  strategyScope: DeploymentApprovalRecord['strategyScope'];
  capitalLimitUsdt: number;
  riskSnapshotJson: string;
  justification: string;
}): Promise<DeploymentApprovalRecord> {
  try {
    const inserted = await db
      .insert(deploymentApprovals)
      .values({
        requestedByUid: input.requestedByUid,
        requestedByEmail: input.requestedByEmail,
        strategyScope: input.strategyScope,
        capitalLimitUsdt: input.capitalLimitUsdt,
        riskSnapshotJson: input.riskSnapshotJson,
        justification: input.justification,
        status: 'PENDING',
      })
      .returning();
    return mapApprovalRow(inserted[0]);
  } catch (error) {
    console.error('Database error in createApprovalRequest:', error);
    throw new Error('Failed to create deployment approval request.', { cause: error });
  }
}

export async function reviewApprovalRequest(input: {
  id: number;
  status: 'APPROVED' | 'REJECTED' | 'REVOKED';
  reviewedByUid: string;
  reviewedByEmail: string;
  reviewNotes: string;
}): Promise<DeploymentApprovalRecord | null> {
  try {
    const updated = await db
      .update(deploymentApprovals)
      .set({
        status: input.status,
        reviewedByUid: input.reviewedByUid,
        reviewedByEmail: input.reviewedByEmail,
        reviewNotes: input.reviewNotes,
        reviewedAt: new Date(),
      })
      .where(eq(deploymentApprovals.id, input.id))
      .returning();
    return updated[0] ? mapApprovalRow(updated[0]) : null;
  } catch (error) {
    console.error('Database error in reviewApprovalRequest:', error);
    throw new Error('Failed to update approval request.', { cause: error });
  }
}

export async function getOrInitAISettings(): Promise<AISettingsRecord> {
  try {
    const existing = await db.select().from(aiSettings).limit(1);
    if (existing[0]) {
      const row = existing[0];
      return {
        id: row.id,
        primaryProvider: row.primaryProvider as AISettingsRecord['primaryProvider'],
        fallbackProvider: row.fallbackProvider as AISettingsRecord['fallbackProvider'],
        geminiModel: row.geminiModel,
        claudeModel: row.claudeModel,
        thinkingLevel: row.thinkingLevel as AISettingsRecord['thinkingLevel'],
        advisoryOnly: row.advisoryOnly,
        maxContextOrders: row.maxContextOrders,
        systemPolicy: row.systemPolicy,
        updatedByUid: row.updatedByUid,
        updatedAt: row.updatedAt.toISOString(),
      };
    }

    const inserted = await db
      .insert(aiSettings)
      .values({
        primaryProvider: 'gemini',
        fallbackProvider: 'claude',
        geminiModel: 'gemini-4-hydrogen',
        claudeModel: 'claude-sonnet-4-20250514',
        thinkingLevel: 'MEDIUM',
        advisoryOnly: true,
        maxContextOrders: 25,
        updatedByUid: 'system',
      })
      .returning();
    const row = inserted[0];
    return {
      id: row.id,
      primaryProvider: row.primaryProvider as AISettingsRecord['primaryProvider'],
      fallbackProvider: row.fallbackProvider as AISettingsRecord['fallbackProvider'],
      geminiModel: row.geminiModel,
      claudeModel: row.claudeModel,
      thinkingLevel: row.thinkingLevel as AISettingsRecord['thinkingLevel'],
      advisoryOnly: row.advisoryOnly,
      maxContextOrders: row.maxContextOrders,
      systemPolicy: row.systemPolicy,
      updatedByUid: row.updatedByUid,
      updatedAt: row.updatedAt.toISOString(),
    };
  } catch (error) {
    console.error('Database error in getOrInitAISettings:', error);
    throw new Error('Failed to read AI settings.', { cause: error });
  }
}

export async function saveAISettings(
  input: Omit<AISettingsRecord, 'id' | 'updatedAt'>
): Promise<AISettingsRecord> {
  try {
    const current = await getOrInitAISettings();
    const updated = await db
      .update(aiSettings)
      .set({
        primaryProvider: input.primaryProvider,
        fallbackProvider: input.fallbackProvider,
        geminiModel: input.geminiModel,
        claudeModel: input.claudeModel,
        thinkingLevel: input.thinkingLevel,
        advisoryOnly: input.advisoryOnly,
        maxContextOrders: input.maxContextOrders,
        systemPolicy: input.systemPolicy,
        updatedByUid: input.updatedByUid,
        updatedAt: new Date(),
      })
      .where(eq(aiSettings.id, current.id))
      .returning();
    const row = updated[0];
    return {
      id: row.id,
      primaryProvider: row.primaryProvider as AISettingsRecord['primaryProvider'],
      fallbackProvider: row.fallbackProvider as AISettingsRecord['fallbackProvider'],
      geminiModel: row.geminiModel,
      claudeModel: row.claudeModel,
      thinkingLevel: row.thinkingLevel as AISettingsRecord['thinkingLevel'],
      advisoryOnly: row.advisoryOnly,
      maxContextOrders: row.maxContextOrders,
      systemPolicy: row.systemPolicy,
      updatedByUid: row.updatedByUid,
      updatedAt: row.updatedAt.toISOString(),
    };
  } catch (error) {
    console.error('Database error in saveAISettings:', error);
    throw new Error('Failed to save AI settings.', { cause: error });
  }
}

export async function saveAIAnalysis(input: {
  provider: string;
  model: string;
  promptType: AIAnalysisRecord['promptType'];
  symbol: string;
  summary: string;
  structured: StructuredMarketBrief;
  latencyMs: number;
  requestedByUid: string;
}): Promise<AIAnalysisRecord> {
  try {
    const inserted = await db
      .insert(aiAnalyses)
      .values({
        provider: input.provider,
        model: input.model,
        promptType: input.promptType,
        symbol: input.symbol,
        summary: input.summary,
        structuredJson: JSON.stringify(input.structured),
        latencyMs: input.latencyMs,
        requestedByUid: input.requestedByUid,
      })
      .returning();
    const row = inserted[0];
    return {
      id: row.id,
      provider: row.provider,
      model: row.model,
      promptType: row.promptType as AIAnalysisRecord['promptType'],
      symbol: row.symbol,
      summary: row.summary,
      structured: input.structured,
      latencyMs: row.latencyMs,
      requestedByUid: row.requestedByUid,
      createdAt: row.createdAt.toISOString(),
    };
  } catch (error) {
    console.error('Database error in saveAIAnalysis:', error);
    throw new Error('Failed to store AI analysis.', { cause: error });
  }
}

export async function listAIAnalyses(limit = 20): Promise<AIAnalysisRecord[]> {
  try {
    const rows = await db
      .select()
      .from(aiAnalyses)
      .orderBy(desc(aiAnalyses.createdAt))
      .limit(limit);
    return rows.map((row) => {
      let structured: StructuredMarketBrief;
      try {
        structured = JSON.parse(row.structuredJson) as StructuredMarketBrief;
      } catch {
        structured = {
          bias: 'NEUTRAL',
          confidenceLabel: 'Unparsed',
          regime: 'Unknown',
          keyObservations: [],
          riskFactors: [],
          suggestedAction: row.summary,
          disclaimer: 'Advisory only.',
        };
      }
      return {
        id: row.id,
        provider: row.provider,
        model: row.model,
        promptType: row.promptType as AIAnalysisRecord['promptType'],
        symbol: row.symbol,
        summary: row.summary,
        structured,
        latencyMs: row.latencyMs,
        requestedByUid: row.requestedByUid,
        createdAt: row.createdAt.toISOString(),
      };
    });
  } catch (error) {
    console.error('Database error in listAIAnalyses:', error);
    throw new Error('Failed to load AI analyses.', { cause: error });
  }
}

function mapTradeRow(row: typeof tradeIntents.$inferSelect): TradeIntentRecord {
  return {
    id: row.id,
    clientOrderId: row.clientOrderId,
    mode: row.mode as TradingMode,
    strategy: row.strategy as TradeIntentRecord['strategy'],
    venue: row.venue,
    symbol: row.symbol,
    side: row.side as TradeIntentRecord['side'],
    orderType: row.orderType,
    quantity: row.quantity,
    limitPrice: row.limitPrice,
    expectedEdgeBps: row.expectedEdgeBps,
    status: row.status,
    pythonOrderId: row.pythonOrderId,
    executedPrice: row.executedPrice,
    pnlUsdt: row.pnlUsdt,
    errorMessage: row.errorMessage,
    createdByUid: row.createdByUid,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function createTradeIntent(input: {
  clientOrderId: string;
  mode: TradingMode;
  strategy: TradeIntentRecord['strategy'];
  venue: string;
  symbol: string;
  side: TradeIntentRecord['side'];
  orderType: string;
  quantity: number;
  limitPrice: number | null;
  expectedEdgeBps: number | null;
  status: string;
  pythonOrderId?: string | null;
  executedPrice?: number | null;
  pnlUsdt?: number | null;
  errorMessage?: string | null;
  createdByUid: string;
}): Promise<TradeIntentRecord> {
  try {
    const inserted = await db
      .insert(tradeIntents)
      .values({
        clientOrderId: input.clientOrderId,
        mode: input.mode,
        strategy: input.strategy,
        venue: input.venue,
        symbol: input.symbol,
        side: input.side,
        orderType: input.orderType,
        quantity: input.quantity,
        limitPrice: input.limitPrice,
        expectedEdgeBps: input.expectedEdgeBps,
        status: input.status,
        pythonOrderId: input.pythonOrderId ?? null,
        executedPrice: input.executedPrice ?? null,
        pnlUsdt: input.pnlUsdt ?? null,
        errorMessage: input.errorMessage ?? null,
        createdByUid: input.createdByUid,
      })
      .returning();
    return mapTradeRow(inserted[0]);
  } catch (error) {
    console.error('Database error in createTradeIntent:', error);
    throw new Error('Failed to record trade intent.', { cause: error });
  }
}

export async function listTradeIntents(limit = 100): Promise<TradeIntentRecord[]> {
  try {
    const rows = await db
      .select()
      .from(tradeIntents)
      .orderBy(desc(tradeIntents.createdAt))
      .limit(limit);
    return rows.map(mapTradeRow);
  } catch (error) {
    console.error('Database error in listTradeIntents:', error);
    throw new Error('Failed to load trade history.', { cause: error });
  }
}

export async function checkDatabaseHealth(): Promise<{
  connected: boolean;
  latencyMs: number | null;
  error: string | null;
}> {
  const start = Date.now();
  try {
    await db.execute(sql`SELECT 1`);
    return {
      connected: true,
      latencyMs: Date.now() - start,
      error: null,
    };
  } catch (error) {
    return {
      connected: false,
      latencyMs: null,
      error: error instanceof Error ? error.message : 'Database connection check failed',
    };
  }
}
