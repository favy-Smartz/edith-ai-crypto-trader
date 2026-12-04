import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { requireAuth, requireRole, type AuthRequest } from './src/middleware/auth.ts';
import {
  checkDatabaseHealth,
  createApprovalRequest,
  createTradeIntent,
  getApprovalById,
  getAuditLogs,
  getOrInitAISettings,
  getOrInitRiskConfig,
  getOrInitTradingState,
  listAIAnalyses,
  listApprovals,
  listTradeIntents,
  recordAuditLog,
  reviewApprovalRequest,
  saveAIAnalysis,
  saveAISettings,
  saveRiskConfig,
  updateTradingState,
  validateOrderAgainstRisk,
} from './src/db/repository.ts';
import { aiRouter } from './src/services/ai/provider.ts';
import { pythonBridge } from './src/services/pythonBridge.ts';
import { checkRedisHealth, enqueueTradingJob } from './src/services/redisClient.ts';
import type {
  AIProviderName,
  StrategyScope,
  SystemHealthPayload,
  ThinkingDepth,
  TradeSide,
  TradeStrategy,
  TradingMode,
} from './src/shared/types.ts';

const PORT = Number(process.env.PORT ?? 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

function getClientIp(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? 'unknown';
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  const authedClients = new Set<WebSocket>();

  function broadcastEvent(type: string, payload: unknown): void {
    const message = JSON.stringify({ type, payload, timestamp: new Date().toISOString() });
    for (const client of authedClients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    }
  }

  pythonBridge.subscribe((event) => {
    broadcastEvent(event.type, event.payload);
  });
  pythonBridge.connectWebSocketIfConfigured();

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
    if (url.pathname !== '/ws/stream') {
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      let authenticated = false;
      const authTimeout = setTimeout(() => {
        if (!authenticated) {
          ws.close(4001, 'Authentication timeout');
        }
      }, 5000);

      ws.on('message', async (raw) => {
        if (authenticated) return;
        try {
          const parsed = JSON.parse(raw.toString()) as { type?: string; token?: string };
          if (parsed.type === 'auth' && typeof parsed.token === 'string' && parsed.token.trim()) {
            await adminAuth.verifyIdToken(parsed.token.trim());
            authenticated = true;
            clearTimeout(authTimeout);
            authedClients.add(ws);
            ws.send(
              JSON.stringify({
                type: 'auth_ok',
                payload: {
                  tickers: pythonBridge.getCachedTickers(),
                  arbitrage: pythonBridge.getCachedArbitrage(),
                },
                timestamp: new Date().toISOString(),
              })
            );
          } else {
            ws.close(4001, 'Invalid auth payload');
          }
        } catch {
          ws.close(4001, 'Invalid Firebase ID token');
        }
      });

      ws.on('close', () => {
        clearTimeout(authTimeout);
        authedClients.delete(ws);
      });
    });
  });

  // Non-sensitive liveness probe
  app.get('/api/health/public', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'EDITH AI Crypto Trader Gateway',
      timestamp: new Date().toISOString(),
    });
  });

  // Authenticated operator profile
  app.get('/api/me', requireAuth, (req: AuthRequest, res) => {
    res.json({ user: req.userProfile });
  });

  // Aggregated dashboard overview
  app.get('/api/overview', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const [
        tradingState,
        riskConfig,
        aiSettings,
        approvals,
        recentTrades,
        recentAudits,
        pythonStatus,
        tickersRes,
        arbRes,
      ] = await Promise.all([
        getOrInitTradingState(),
        getOrInitRiskConfig(),
        getOrInitAISettings(),
        listApprovals(),
        listTradeIntents(15),
        getAuditLogs(15),
        pythonBridge.getStatus(),
        pythonBridge.fetchTickers(),
        pythonBridge.fetchArbitrageOpportunities(),
      ]);

      const activeApproval =
        tradingState.activeApprovalId !== null
          ? approvals.find((a) => a.id === tradingState.activeApprovalId) ?? null
          : null;

      res.json({
        tradingState,
        activeApproval,
        riskConfig,
        aiSettings,
        aiProviderStatus: aiRouter.getStatus(aiSettings),
        approvals,
        recentTrades,
        recentAudits,
        pythonStatus,
        tickers: tickersRes.tickers,
        tickersConnected: tickersRes.connected,
        tickersError: tickersRes.error,
        arbitrage: arbRes.opportunities,
        arbitrageConnected: arbRes.connected,
        arbitrageError: arbRes.error,
      });
    } catch (error) {
      console.error('Error in GET /api/overview:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load dashboard overview',
      });
    }
  });

  app.get('/api/market/tickers', requireAuth, async (_req: AuthRequest, res) => {
    const result = await pythonBridge.fetchTickers();
    res.json(result);
  });

  app.get('/api/arbitrage/opportunities', requireAuth, async (_req: AuthRequest, res) => {
    const result = await pythonBridge.fetchArbitrageOpportunities();
    res.json(result);
  });

  app.get('/api/portfolio', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const state = await getOrInitTradingState();
      const snapshot = await pythonBridge.fetchPortfolio(state.mode);
      res.json(snapshot);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to fetch portfolio',
      });
    }
  });

  app.get('/api/trades', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const trades = await listTradeIntents(100);
      res.json({ trades });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load trade intents',
      });
    }
  });

  app.post('/api/trades/intent', requireAuth, requireRole(['admin', 'operator']), async (req: AuthRequest, res) => {
    try {
      const body = req.body as {
        strategy?: TradeStrategy;
        venue?: string;
        symbol?: string;
        side?: TradeSide;
        orderType?: string;
        quantity?: number;
        limitPrice?: number | null;
        expectedEdgeBps?: number | null;
      };

      const strategy = body.strategy;
      const venue = typeof body.venue === 'string' ? body.venue.trim() : '';
      const symbol = typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
      const side = body.side;
      const orderType = typeof body.orderType === 'string' ? body.orderType.trim().toUpperCase() : 'LIMIT';
      const quantity = Number(body.quantity);
      const limitPrice =
        body.limitPrice === null || body.limitPrice === undefined || body.limitPrice === ('' as unknown)
          ? null
          : Number(body.limitPrice);
      const expectedEdgeBps =
        body.expectedEdgeBps === null || body.expectedEdgeBps === undefined
          ? null
          : Number(body.expectedEdgeBps);

      if (!strategy || !['SOL_SPOT', 'SOLANA_DEX_ARB', 'CEX_ARB'].includes(strategy)) {
        res.status(400).json({ error: 'Invalid trading strategy.' });
        return;
      }
      if (!venue) {
        res.status(400).json({ error: 'Venue is required.' });
        return;
      }
      if (!symbol) {
        res.status(400).json({ error: 'Symbol is required.' });
        return;
      }
      if (!side || !['BUY', 'SELL', 'ARB_CYCLE'].includes(side)) {
        res.status(400).json({ error: 'Invalid order side.' });
        return;
      }
      if (limitPrice !== null && (!Number.isFinite(limitPrice) || limitPrice <= 0)) {
        res.status(400).json({ error: 'Limit price must be positive when provided.' });
        return;
      }

      const [state, risk] = await Promise.all([
        getOrInitTradingState(),
        getOrInitRiskConfig(),
      ]);

      const activeApproval =
        state.activeApprovalId !== null ? await getApprovalById(state.activeApprovalId) : null;

      const validation = validateOrderAgainstRisk({
        mode: state.mode,
        killSwitchEngaged: state.killSwitchEngaged,
        activeApproval,
        risk,
        symbol,
        quantity,
        limitPrice,
        expectedEdgeBps,
        strategy,
      });

      const clientOrderId = `EDITH-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      if (!validation.ok) {
        const blocked = await createTradeIntent({
          clientOrderId,
          mode: state.mode,
          strategy,
          venue,
          symbol,
          side,
          orderType,
          quantity,
          limitPrice,
          expectedEdgeBps,
          status: 'BLOCKED_BY_RISK',
          errorMessage: validation.reason,
          createdByUid: req.userProfile!.uid,
        });

        await recordAuditLog({
          actorUid: req.userProfile!.uid,
          actorEmail: req.userProfile!.email,
          action: 'TRADE_INTENT_BLOCKED',
          resourceType: 'trade_intent',
          resourceId: blocked.clientOrderId,
          details: { reason: validation.reason, mode: state.mode, symbol, quantity },
          ipAddress: getClientIp(req),
        });

        res.status(400).json({ error: validation.reason, trade: blocked });
        return;
      }

      const bridgeResult = await pythonBridge.submitOrderIntent({
        clientOrderId,
        mode: state.mode,
        strategy,
        venue,
        symbol,
        side,
        orderType,
        quantity,
        limitPrice,
        expectedEdgeBps,
        approvalId: state.activeApprovalId,
      });

      await enqueueTradingJob('edith:order_intents', {
        clientOrderId,
        mode: state.mode,
        strategy,
        symbol,
        quantity,
        forwarded: bridgeResult.forwarded,
      });

      const status = bridgeResult.forwarded
        ? bridgeResult.status ?? 'SUBMITTED'
        : 'AWAITING_PYTHON_ENGINE';

      const created = await createTradeIntent({
        clientOrderId,
        mode: state.mode,
        strategy,
        venue,
        symbol,
        side,
        orderType,
        quantity,
        limitPrice,
        expectedEdgeBps,
        status,
        pythonOrderId: bridgeResult.pythonOrderId ?? null,
        executedPrice: bridgeResult.executedPrice ?? null,
        pnlUsdt: bridgeResult.pnlUsdt ?? null,
        errorMessage: bridgeResult.forwarded ? null : bridgeResult.error ?? null,
        createdByUid: req.userProfile!.uid,
      });

      await recordAuditLog({
        actorUid: req.userProfile!.uid,
        actorEmail: req.userProfile!.email,
        action: 'TRADE_INTENT_SUBMITTED',
        resourceType: 'trade_intent',
        resourceId: created.clientOrderId,
        details: {
          mode: state.mode,
          strategy,
          venue,
          symbol,
          side,
          quantity,
          forwardedToPython: bridgeResult.forwarded,
          status,
        },
        ipAddress: getClientIp(req),
      });

      broadcastEvent('trade_intent_created', created);
      res.status(201).json({
        trade: created,
        forwardedToPython: bridgeResult.forwarded,
        pythonNote: bridgeResult.error ?? null,
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to process trade intent',
      });
    }
  });

  app.get('/api/risk', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const [riskConfig, tradingState] = await Promise.all([
        getOrInitRiskConfig(),
        getOrInitTradingState(),
      ]);
      res.json({ riskConfig, tradingState });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load risk configuration',
      });
    }
  });

  app.put('/api/risk', requireAuth, requireRole(['admin', 'operator']), async (req: AuthRequest, res) => {
    try {
      const body = req.body as {
        maxPositionUsdt?: number;
        maxDailyLossUsdt?: number;
        maxSlippageBps?: number;
        minArbSpreadBps?: number;
        maxOpenOrders?: number;
        circuitBreakerPct?: number;
        allowedPairs?: string[];
      };

      const maxPositionUsdt = Number(body.maxPositionUsdt);
      const maxDailyLossUsdt = Number(body.maxDailyLossUsdt);
      const maxSlippageBps = Math.round(Number(body.maxSlippageBps));
      const minArbSpreadBps = Math.round(Number(body.minArbSpreadBps));
      const maxOpenOrders = Math.round(Number(body.maxOpenOrders));
      const circuitBreakerPct = Number(body.circuitBreakerPct);
      const allowedPairs = Array.isArray(body.allowedPairs)
        ? body.allowedPairs.map((p) => String(p).trim().toUpperCase()).filter(Boolean)
        : [];

      if (
        !Number.isFinite(maxPositionUsdt) ||
        maxPositionUsdt <= 0 ||
        !Number.isFinite(maxDailyLossUsdt) ||
        maxDailyLossUsdt <= 0 ||
        !Number.isFinite(maxSlippageBps) ||
        maxSlippageBps < 1 ||
        !Number.isFinite(minArbSpreadBps) ||
        minArbSpreadBps < 1 ||
        !Number.isFinite(maxOpenOrders) ||
        maxOpenOrders < 1 ||
        !Number.isFinite(circuitBreakerPct) ||
        circuitBreakerPct <= 0 ||
        allowedPairs.length === 0
      ) {
        res.status(400).json({ error: 'All risk limits must be valid positive values.' });
        return;
      }

      const saved = await saveRiskConfig({
        maxPositionUsdt,
        maxDailyLossUsdt,
        maxSlippageBps,
        minArbSpreadBps,
        maxOpenOrders,
        circuitBreakerPct,
        allowedPairs,
        updatedByUid: req.userProfile!.uid,
      });

      // Safety invariant: changing risk parameters while in LIVE mode reverts to PAPER mode until re-approved
      let state = await getOrInitTradingState();
      if (state.mode === 'LIVE') {
        if (state.activeApprovalId !== null) {
          await reviewApprovalRequest({
            id: state.activeApprovalId,
            status: 'REVOKED',
            reviewedByUid: req.userProfile!.uid,
            reviewedByEmail: req.userProfile!.email,
            reviewNotes: 'Auto-revoked because risk limits were modified.',
          });
        }
        state = await updateTradingState({
          mode: 'PAPER',
          activeApprovalId: null,
          killSwitchEngaged: state.killSwitchEngaged,
          updatedByUid: req.userProfile!.uid,
        });
      }

      const pythonSync = await pythonBridge.syncRiskConfig(saved);

      await recordAuditLog({
        actorUid: req.userProfile!.uid,
        actorEmail: req.userProfile!.email,
        action: 'RISK_CONFIG_UPDATED',
        resourceType: 'risk_config',
        resourceId: String(saved.id),
        details: { ...saved, pythonSynced: pythonSync.synced },
        ipAddress: getClientIp(req),
      });

      broadcastEvent('risk_updated', { riskConfig: saved, tradingState: state });
      res.json({ riskConfig: saved, tradingState: state, pythonSync });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to update risk configuration',
      });
    }
  });

  app.post('/api/system/kill-switch', requireAuth, requireRole(['admin', 'operator']), async (req: AuthRequest, res) => {
    try {
      const engaged = Boolean((req.body as { engaged?: boolean }).engaged);
      const current = await getOrInitTradingState();

      if (engaged && current.activeApprovalId !== null) {
        await reviewApprovalRequest({
          id: current.activeApprovalId,
          status: 'REVOKED',
          reviewedByUid: req.userProfile!.uid,
          reviewedByEmail: req.userProfile!.email,
          reviewNotes: 'Revoked by Emergency Kill Switch activation.',
        });
      }

      const updated = await updateTradingState({
        mode: engaged ? 'PAPER' : current.mode,
        activeApprovalId: engaged ? null : current.activeApprovalId,
        killSwitchEngaged: engaged,
        updatedByUid: req.userProfile!.uid,
      });

      const pythonSync = await pythonBridge.syncExecutionState({
        mode: updated.mode,
        killSwitchEngaged: updated.killSwitchEngaged,
        activeApprovalId: updated.activeApprovalId,
      });

      await recordAuditLog({
        actorUid: req.userProfile!.uid,
        actorEmail: req.userProfile!.email,
        action: engaged ? 'KILL_SWITCH_ENGAGED' : 'KILL_SWITCH_CLEARED',
        resourceType: 'trading_state',
        resourceId: String(updated.id),
        details: { engaged, mode: updated.mode, pythonSynced: pythonSync.synced },
        ipAddress: getClientIp(req),
      });

      broadcastEvent('trading_state_updated', updated);
      res.json({ tradingState: updated, pythonSync });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to toggle kill switch',
      });
    }
  });

  app.get('/api/approvals', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const [approvals, tradingState] = await Promise.all([
        listApprovals(),
        getOrInitTradingState(),
      ]);
      res.json({ approvals, tradingState });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load approvals',
      });
    }
  });

  app.post('/api/approvals', requireAuth, requireRole(['admin', 'operator']), async (req: AuthRequest, res) => {
    try {
      const body = req.body as {
        strategyScope?: StrategyScope;
        capitalLimitUsdt?: number;
        justification?: string;
      };

      const strategyScope = body.strategyScope;
      const capitalLimitUsdt = Number(body.capitalLimitUsdt);
      const justification = typeof body.justification === 'string' ? body.justification.trim() : '';

      if (!strategyScope || !['SOL_SPOT', 'SOLANA_DEX_ARB', 'CEX_ARB', 'ALL'].includes(strategyScope)) {
        res.status(400).json({ error: 'Valid strategyScope is required.' });
        return;
      }
      if (!Number.isFinite(capitalLimitUsdt) || capitalLimitUsdt <= 0) {
        res.status(400).json({ error: 'capitalLimitUsdt must be a positive number.' });
        return;
      }
      if (justification.length < 12) {
        res.status(400).json({
          error: 'Justification must be at least 12 characters explaining deployment scope and controls.',
        });
        return;
      }

      const risk = await getOrInitRiskConfig();
      const created = await createApprovalRequest({
        requestedByUid: req.userProfile!.uid,
        requestedByEmail: req.userProfile!.email,
        strategyScope,
        capitalLimitUsdt,
        riskSnapshotJson: JSON.stringify(risk),
        justification,
      });

      await recordAuditLog({
        actorUid: req.userProfile!.uid,
        actorEmail: req.userProfile!.email,
        action: 'DEPLOYMENT_APPROVAL_REQUESTED',
        resourceType: 'deployment_approval',
        resourceId: String(created.id),
        details: { strategyScope, capitalLimitUsdt },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({ approval: created });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to create approval request',
      });
    }
  });

  app.post('/api/approvals/:id/review', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid approval ID.' });
        return;
      }

      const body = req.body as {
        decision?: 'APPROVED' | 'REJECTED' | 'REVOKED';
        reviewNotes?: string;
        confirmationPhrase?: string;
      };

      const decision = body.decision;
      const reviewNotes = typeof body.reviewNotes === 'string' ? body.reviewNotes.trim() : '';

      if (!decision || !['APPROVED', 'REJECTED', 'REVOKED'].includes(decision)) {
        res.status(400).json({ error: 'Decision must be APPROVED, REJECTED, or REVOKED.' });
        return;
      }

      if (decision === 'APPROVED' && body.confirmationPhrase !== 'APPROVE LIVE TRADING') {
        res.status(400).json({
          error: 'Explicit confirmation phrase "APPROVE LIVE TRADING" is required to approve.',
        });
        return;
      }

      const existing = await getApprovalById(id);
      if (!existing) {
        res.status(404).json({ error: 'Deployment approval request not found.' });
        return;
      }

      const updated = await reviewApprovalRequest({
        id,
        status: decision,
        reviewedByUid: req.userProfile!.uid,
        reviewedByEmail: req.userProfile!.email,
        reviewNotes: reviewNotes || `Marked ${decision} by ${req.userProfile!.email}`,
      });

      let state = await getOrInitTradingState();
      if (decision === 'REVOKED' && state.activeApprovalId === id) {
        state = await updateTradingState({
          mode: 'PAPER',
          activeApprovalId: null,
          killSwitchEngaged: state.killSwitchEngaged,
          updatedByUid: req.userProfile!.uid,
        });
        await pythonBridge.syncExecutionState({
          mode: state.mode,
          killSwitchEngaged: state.killSwitchEngaged,
          activeApprovalId: state.activeApprovalId,
        });
      }

      await recordAuditLog({
        actorUid: req.userProfile!.uid,
        actorEmail: req.userProfile!.email,
        action: `DEPLOYMENT_APPROVAL_${decision}`,
        resourceType: 'deployment_approval',
        resourceId: String(id),
        details: { reviewNotes, strategyScope: existing.strategyScope },
        ipAddress: getClientIp(req),
      });

      res.json({ approval: updated, tradingState: state });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to review approval request',
      });
    }
  });

  app.post('/api/trading/mode', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
    try {
      const body = req.body as { mode?: TradingMode; approvalId?: number | null };
      const targetMode = body.mode;

      if (targetMode !== 'PAPER' && targetMode !== 'LIVE') {
        res.status(400).json({ error: 'Mode must be PAPER or LIVE.' });
        return;
      }

      const currentState = await getOrInitTradingState();

      if (targetMode === 'PAPER') {
        const updated = await updateTradingState({
          mode: 'PAPER',
          activeApprovalId: null,
          killSwitchEngaged: currentState.killSwitchEngaged,
          updatedByUid: req.userProfile!.uid,
        });
        const pythonSync = await pythonBridge.syncExecutionState({
          mode: 'PAPER',
          killSwitchEngaged: updated.killSwitchEngaged,
          activeApprovalId: null,
        });
        await recordAuditLog({
          actorUid: req.userProfile!.uid,
          actorEmail: req.userProfile!.email,
          action: 'TRADING_MODE_PAPER',
          resourceType: 'trading_state',
          resourceId: String(updated.id),
          details: { previousMode: currentState.mode },
          ipAddress: getClientIp(req),
        });
        broadcastEvent('trading_state_updated', updated);
        res.json({ tradingState: updated, pythonSync });
        return;
      }

      // LIVE mode requires kill switch disengaged AND valid APPROVED deployment
      if (currentState.killSwitchEngaged) {
        res.status(403).json({
          error: 'Cannot enable LIVE mode while Emergency Kill Switch is engaged.',
        });
        return;
      }

      const approvalId = Number(body.approvalId);
      if (!Number.isInteger(approvalId) || approvalId <= 0) {
        res.status(400).json({
          error: 'An approved deployment ID is required to activate LIVE trading.',
        });
        return;
      }

      const approval = await getApprovalById(approvalId);
      if (!approval || approval.status !== 'APPROVED') {
        res.status(403).json({
          error: 'Live trading remains disabled until a deployment request is explicitly APPROVED.',
        });
        return;
      }

      const updated = await updateTradingState({
        mode: 'LIVE',
        activeApprovalId: approval.id,
        killSwitchEngaged: false,
        updatedByUid: req.userProfile!.uid,
      });

      const pythonSync = await pythonBridge.syncExecutionState({
        mode: 'LIVE',
        killSwitchEngaged: false,
        activeApprovalId: approval.id,
      });

      await recordAuditLog({
        actorUid: req.userProfile!.uid,
        actorEmail: req.userProfile!.email,
        action: 'TRADING_MODE_LIVE_ACTIVATED',
        resourceType: 'trading_state',
        resourceId: String(updated.id),
        details: {
          approvalId: approval.id,
          strategyScope: approval.strategyScope,
          capitalLimitUsdt: approval.capitalLimitUsdt,
        },
        ipAddress: getClientIp(req),
      });

      broadcastEvent('trading_state_updated', updated);
      res.json({ tradingState: updated, activeApproval: approval, pythonSync });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to switch trading mode',
      });
    }
  });

  app.get('/api/ai/settings', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const settings = await getOrInitAISettings();
      res.json({
        settings,
        providerStatus: aiRouter.getStatus(settings),
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load AI settings',
      });
    }
  });

  app.put('/api/ai/settings', requireAuth, requireRole(['admin', 'operator']), async (req: AuthRequest, res) => {
    try {
      const body = req.body as {
        primaryProvider?: AIProviderName;
        fallbackProvider?: AIProviderName | 'none';
        geminiModel?: string;
        claudeModel?: string;
        thinkingLevel?: ThinkingDepth;
        advisoryOnly?: boolean;
        maxContextOrders?: number;
        systemPolicy?: string;
      };

      const primaryProvider = body.primaryProvider === 'claude' ? 'claude' : 'gemini';
      const fallbackProvider =
        body.fallbackProvider === 'gemini' ||
        body.fallbackProvider === 'claude' ||
        body.fallbackProvider === 'none'
          ? body.fallbackProvider
          : 'none';
      const geminiModel =
        typeof body.geminiModel === 'string' && body.geminiModel.trim()
          ? body.geminiModel.trim()
          : 'gemini-4-hydrogen';
      const claudeModel =
        typeof body.claudeModel === 'string' && body.claudeModel.trim()
          ? body.claudeModel.trim()
          : 'claude-sonnet-4-20250514';
      const thinkingLevel: ThinkingDepth =
        body.thinkingLevel === 'LOW' || body.thinkingLevel === 'HIGH'
          ? body.thinkingLevel
          : 'MEDIUM';
      const maxContextOrders = Math.max(5, Math.min(100, Math.round(Number(body.maxContextOrders ?? 25))));
      const systemPolicy =
        typeof body.systemPolicy === 'string' && body.systemPolicy.trim()
          ? body.systemPolicy.trim()
          : 'Provide strictly analytical, risk-aware institutional cryptocurrency market intelligence.';

      const saved = await saveAISettings({
        primaryProvider,
        fallbackProvider,
        geminiModel,
        claudeModel,
        thinkingLevel,
        advisoryOnly: body.advisoryOnly !== false,
        maxContextOrders,
        systemPolicy,
        updatedByUid: req.userProfile!.uid,
      });

      await recordAuditLog({
        actorUid: req.userProfile!.uid,
        actorEmail: req.userProfile!.email,
        action: 'AI_SETTINGS_UPDATED',
        resourceType: 'ai_settings',
        resourceId: String(saved.id),
        details: {
          primaryProvider: saved.primaryProvider,
          fallbackProvider: saved.fallbackProvider,
          geminiModel: saved.geminiModel,
          claudeModel: saved.claudeModel,
          thinkingLevel: saved.thinkingLevel,
        },
        ipAddress: getClientIp(req),
      });

      res.json({
        settings: saved,
        providerStatus: aiRouter.getStatus(saved),
      });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to save AI settings',
      });
    }
  });

  app.get('/api/ai/analyses', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const analyses = await listAIAnalyses(25);
      res.json({ analyses });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load AI analyses',
      });
    }
  });

  app.post('/api/ai/analyze', requireAuth, async (req: AuthRequest, res) => {
    try {
      const body = req.body as {
        promptType?: 'MARKET_BRIEF' | 'TRADE_EVALUATION' | 'RISK_STRESS' | 'ARB_REVIEW';
        symbol?: string;
        operatorPrompt?: string;
        preferredProvider?: AIProviderName;
      };

      const promptType = body.promptType ?? 'MARKET_BRIEF';
      const symbol = (body.symbol ?? 'SOL/USDT').trim().toUpperCase();
      const operatorPrompt = (body.operatorPrompt ?? '').trim();

      if (operatorPrompt.length < 6) {
        res.status(400).json({ error: 'Provide an analytical prompt of at least 6 characters.' });
        return;
      }

      const [settings, state, risk, tickersRes, arbRes] = await Promise.all([
        getOrInitAISettings(),
        getOrInitTradingState(),
        getOrInitRiskConfig(),
        pythonBridge.fetchTickers(),
        pythonBridge.fetchArbitrageOpportunities(),
      ]);

      const result = await aiRouter.runAnalysis(settings, {
        promptType,
        symbol,
        tradingMode: state.mode,
        operatorPrompt,
        preferredProvider: body.preferredProvider,
        marketContext: {
          pythonConnected: tickersRes.connected,
          tickers: tickersRes.tickers.slice(0, 10),
          arbitrageCount: arbRes.opportunities.length,
          riskLimits: {
            maxPositionUsdt: risk.maxPositionUsdt,
            maxDailyLossUsdt: risk.maxDailyLossUsdt,
            maxSlippageBps: risk.maxSlippageBps,
            minArbSpreadBps: risk.minArbSpreadBps,
            circuitBreakerPct: risk.circuitBreakerPct,
          },
        },
      });

      const saved = await saveAIAnalysis({
        provider: result.provider,
        model: result.model,
        promptType,
        symbol,
        summary: result.summary,
        structured: result.structured,
        latencyMs: result.latencyMs,
        requestedByUid: req.userProfile!.uid,
      });

      await recordAuditLog({
        actorUid: req.userProfile!.uid,
        actorEmail: req.userProfile!.email,
        action: 'AI_ANALYSIS_GENERATED',
        resourceType: 'ai_analysis',
        resourceId: String(saved.id),
        details: {
          provider: result.provider,
          model: result.model,
          promptType,
          symbol,
          latencyMs: result.latencyMs,
        },
        ipAddress: getClientIp(req),
      });

      res.status(201).json({ analysis: saved });
    } catch (error) {
      console.error('AI analysis error:', error);
      res.status(502).json({
        error: error instanceof Error ? error.message : 'AI provider execution failed',
      });
    }
  });

  app.get('/api/audit', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const logs = await getAuditLogs(100);
      res.json({ logs });
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load audit logs',
      });
    }
  });

  app.get('/api/system/health', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const [dbHealth, redisHealth, pythonStatus, settings] = await Promise.all([
        checkDatabaseHealth(),
        checkRedisHealth(),
        pythonBridge.getStatus(),
        getOrInitAISettings(),
      ]);

      const payload: SystemHealthPayload = {
        gateway: {
          status: 'HEALTHY',
          uptimeSeconds: Math.floor(process.uptime()),
          nodeVersion: process.version,
          timestamp: new Date().toISOString(),
        },
        database: dbHealth,
        redis: redisHealth,
        pythonService: pythonStatus,
        aiProviders: aiRouter.getStatus(settings),
      };

      res.json(payload);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'System health probe failed',
      });
    }
  });

  if (IS_PROD) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`EDITH AI Crypto Trader Gateway listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
