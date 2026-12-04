import { useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { Check, Lock, ShieldCheck, X } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import type {
  AuditLogRecord,
  AuthUserProfile,
  DeploymentApprovalRecord,
  StrategyScope,
  TradingStateRecord,
} from '../../shared/types.ts';
import {
  ErrorBanner,
  Panel,
  SectionHeader,
  StatusText,
  formatUtc,
} from '../ui/Primitives.tsx';

export function ApprovalsView({
  user,
  profile,
  approvals,
  tradingState,
  auditLogs,
  onUpdated,
}: {
  user: User;
  profile: AuthUserProfile;
  approvals: DeploymentApprovalRecord[];
  tradingState: TradingStateRecord;
  auditLogs: AuditLogRecord[];
  onUpdated: () => void;
}) {
  const [strategyScope, setStrategyScope] = useState<StrategyScope>('SOL_SPOT');
  const [capitalLimitUsdt, setCapitalLimitUsdt] = useState('1500');
  const [justification, setJustification] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [reviewId, setReviewId] = useState<number | null>(null);
  const [confirmationPhrase, setConfirmationPhrase] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewing, setReviewing] = useState(false);

  const [switchingMode, setSwitchingMode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleRequestApproval = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(user, '/api/approvals', {
        method: 'POST',
        body: JSON.stringify({
          strategyScope,
          capitalLimitUsdt: Number(capitalLimitUsdt),
          justification,
        }),
      });
      setJustification('');
      setNotice('Deployment approval request created in PENDING status.');
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to request approval');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReview = async (
    id: number,
    decision: 'APPROVED' | 'REJECTED' | 'REVOKED'
  ) => {
    setReviewing(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(user, `/api/approvals/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reviewNotes,
          confirmationPhrase:
            decision === 'APPROVED' ? confirmationPhrase : undefined,
        }),
      });
      setReviewId(null);
      setConfirmationPhrase('');
      setReviewNotes('');
      setNotice(`Deployment request #${id} marked ${decision}.`);
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Review action failed');
    } finally {
      setReviewing(false);
    }
  };

  const handleSwitchMode = async (mode: 'PAPER' | 'LIVE', approvalId?: number) => {
    setSwitchingMode(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(user, '/api/trading/mode', {
        method: 'POST',
        body: JSON.stringify({ mode, approvalId: approvalId ?? null }),
      });
      setNotice(
        mode === 'LIVE'
          ? `LIVE trading activated under Approval #${approvalId}.`
          : 'Trading mode switched safely back to PAPER MODE.'
      );
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to switch trading mode');
    } finally {
      setSwitchingMode(false);
    }
  };

  const approvedDeployments = approvals.filter((a) => a.status === 'APPROVED');

  return (
    <div className="space-y-6">
      {error && <ErrorBanner message={error} />}
      {notice && (
        <div className="bg-emerald-950/30 border border-emerald-500/30 rounded-xl p-4 text-sm text-emerald-200">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <Panel>
          <SectionHeader
            title="Live Trading Authorization Gate"
            subtitle="Trading defaults to PAPER MODE. Live execution requires an explicit APPROVED deployment."
            action={
              <StatusText
                tone={tradingState.mode === 'LIVE' ? 'emerald' : 'amber'}
                label={tradingState.mode === 'LIVE' ? 'LIVE ACTIVE' : 'PAPER DEFAULT'}
              />
            }
          />

          <div className="border-t border-[#1D192E] pt-4 space-y-4">
            <div className="text-sm text-[#9892B0]">
              Authenticated operator:{' '}
              <span className="text-[#F3F1FA] font-medium">{profile.email}</span> · Role:{' '}
              <span className="font-mono text-violet-300">{profile.role}</span>
            </div>

            {tradingState.mode === 'LIVE' ? (
              <div className="flex items-center justify-between gap-4 pt-2">
                <span className="text-sm text-emerald-300">
                  Active Live Approval #{tradingState.activeApprovalId}
                </span>
                <button
                  type="button"
                  disabled={switchingMode}
                  onClick={() => void handleSwitchMode('PAPER')}
                  className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-500 rounded-lg transition-colors whitespace-nowrap"
                >
                  Revert to PAPER MODE
                </button>
              </div>
            ) : approvedDeployments.length > 0 ? (
              <div className="space-y-2 pt-2">
                <div className="text-xs font-medium text-[#9892B0]">
                  Activate an Approved Deployment:
                </div>
                {approvedDeployments.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-3 py-2 border-t border-[#1A162B]"
                  >
                    <div className="text-xs text-[#D6D1E8]">
                      #{a.id} · {a.strategyScope} · Cap ${a.capitalLimitUsdt.toLocaleString('en-US')}
                    </div>
                    <button
                      type="button"
                      disabled={
                        switchingMode ||
                        tradingState.killSwitchEngaged ||
                        profile.role !== 'admin'
                      }
                      onClick={() => void handleSwitchMode('LIVE', a.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Enable LIVE Mode
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-2.5 text-xs text-[#9892B0] pt-2">
                <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  LIVE mode is locked. Submit and approve a deployment request below before activating live execution.
                </span>
              </div>
            )}
          </div>
        </Panel>

        <Panel>
          <SectionHeader
            title="Request Live Deployment Approval"
            subtitle="Captures current risk config snapshot for explicit reviewer sign-off"
          />

          <form
            onSubmit={handleRequestApproval}
            className="space-y-4 border-t border-[#1D192E] pt-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                  Strategy Scope
                </label>
                <select
                  value={strategyScope}
                  onChange={(e) => setStrategyScope(e.target.value as StrategyScope)}
                  className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm text-[#F3F1FA] focus:outline-none focus:border-violet-500"
                >
                  <option value="SOL_SPOT">SOL/USDT Spot</option>
                  <option value="SOLANA_DEX_ARB">Solana DEX Arbitrage</option>
                  <option value="CEX_ARB">CEX Cross Arbitrage</option>
                  <option value="ALL">All Strategies</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                  Capital Limit (USDT)
                </label>
                <input
                  type="number"
                  min="50"
                  step="50"
                  value={capitalLimitUsdt}
                  onChange={(e) => setCapitalLimitUsdt(e.target.value)}
                  className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#F3F1FA] focus:outline-none focus:border-violet-500"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                Paper Validation & Operational Justification
              </label>
              <textarea
                rows={2}
                placeholder="Summarize paper simulation results, venue limits, and stop-loss verification..."
                value={justification}
                onChange={(e) => setJustification(e.target.value)}
                className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm text-[#F3F1FA] focus:outline-none focus:border-violet-500"
                required
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-xs font-semibold text-white bg-violet-600 hover:bg-violet-500 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                {submitting ? 'Submitting...' : 'Submit Approval Request'}
              </button>
            </div>
          </form>
        </Panel>
      </div>

      <Panel>
        <SectionHeader
          title="Deployment Approval Queue"
          subtitle="Admin verification requires typing APPROVE LIVE TRADING to authorize"
        />

        {approvals.length === 0 ? (
          <div className="py-8 text-center border-t border-[#1D192E]">
            <p className="text-sm text-[#9892B0]">No live deployment requests submitted yet.</p>
          </div>
        ) : (
          <div className="divide-y divide-[#1D192E]">
            {approvals.map((a) => (
              <div key={a.id} className="py-4 space-y-3">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-[#F3F1FA]">
                      <span>Approval #{a.id}</span>
                      <span className="text-[#736D8C]">·</span>
                      <span>{a.strategyScope}</span>
                      <span className="text-[#736D8C]">·</span>
                      <span className="font-mono tabular-nums">
                        Cap ${a.capitalLimitUsdt.toLocaleString('en-US')}
                      </span>
                    </div>
                    <p className="text-xs text-[#9892B0] mt-1">{a.justification}</p>
                    <p className="text-xs text-[#736D8C] mt-1">
                      Requested by {a.requestedByEmail} · {formatUtc(a.createdAt)}
                      {a.reviewedByEmail
                        ? ` · Reviewed by ${a.reviewedByEmail} (${formatUtc(a.reviewedAt)})`
                        : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <StatusText
                      tone={
                        a.status === 'APPROVED'
                          ? 'emerald'
                          : a.status === 'PENDING'
                            ? 'amber'
                            : 'crimson'
                      }
                      label={a.status}
                    />
                    {profile.role === 'admin' && a.status === 'PENDING' && (
                      <button
                        type="button"
                        onClick={() => setReviewId(reviewId === a.id ? null : a.id)}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-violet-600 hover:bg-violet-500 rounded-md transition-colors whitespace-nowrap"
                      >
                        Review Request
                      </button>
                    )}
                    {profile.role === 'admin' && a.status === 'APPROVED' && (
                      <button
                        type="button"
                        disabled={reviewing}
                        onClick={() => void handleReview(a.id, 'REVOKED')}
                        className="px-3 py-1.5 text-xs font-medium text-rose-200 bg-rose-950/50 hover:bg-rose-900/60 border border-rose-500/30 rounded-md transition-colors whitespace-nowrap"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                </div>

                {reviewId === a.id && (
                  <div className="bg-[#13111E] border border-[#2B2542] rounded-lg p-4 space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-[#9892B0] mb-1">
                          Type <span className="font-mono text-[#F3F1FA]">APPROVE LIVE TRADING</span> to approve
                        </label>
                        <input
                          type="text"
                          value={confirmationPhrase}
                          onChange={(e) => setConfirmationPhrase(e.target.value)}
                          placeholder="APPROVE LIVE TRADING"
                          className="w-full bg-[#09080F] border border-[#2B2542] rounded-lg px-3 py-2 text-xs font-mono text-[#F3F1FA]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[#9892B0] mb-1">
                          Reviewer Notes
                        </label>
                        <input
                          type="text"
                          value={reviewNotes}
                          onChange={(e) => setReviewNotes(e.target.value)}
                          placeholder="Risk checks verified..."
                          className="w-full bg-[#09080F] border border-[#2B2542] rounded-lg px-3 py-2 text-xs text-[#F3F1FA]"
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-2 justify-end">
                      <button
                        type="button"
                        disabled={reviewing}
                        onClick={() => void handleReview(a.id, 'REJECTED')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-rose-200 bg-rose-950/40 hover:bg-rose-900/60 border border-rose-500/30 rounded-md"
                      >
                        <X className="w-3.5 h-3.5" />
                        Reject
                      </button>
                      <button
                        type="button"
                        disabled={reviewing}
                        onClick={() => void handleReview(a.id, 'APPROVED')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-md"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Approve Deployment
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>

      <Panel>
        <SectionHeader
          title="Immutable Audit History"
          subtitle="Every authentication, risk update, AI brief, order intent, and mode transition"
        />

        {auditLogs.length === 0 ? (
          <div className="py-8 text-center border-t border-[#1D192E]">
            <p className="text-sm text-[#9892B0]">No audit history entries found.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#241F36] text-xs text-[#8D86A8]">
                  <th className="py-2.5 pr-4 font-medium">Action</th>
                  <th className="py-2.5 pr-4 font-medium">Actor</th>
                  <th className="py-2.5 pr-4 font-medium">Resource</th>
                  <th className="py-2.5 pr-4 font-medium">Details</th>
                  <th className="py-2.5 font-medium text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A162B] text-xs">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#13111E]">
                    <td className="py-2.5 pr-4 font-mono text-violet-300">
                      {log.action}
                    </td>
                    <td className="py-2.5 pr-4 text-[#F3F1FA]">{log.actorEmail}</td>
                    <td className="py-2.5 pr-4 font-mono text-[#9892B0]">
                      {log.resourceType} #{log.resourceId}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-[#736D8C] max-w-md truncate">
                      {log.detailsJson}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-[#736D8C]">
                      {formatUtc(log.createdAt)}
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
