import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { BrainCircuit } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import type {
  AIAnalysisRecord,
  AIProviderName,
  AIProviderStatus,
} from '../../shared/types.ts';
import {
  ErrorBanner,
  Panel,
  SectionHeader,
  SkeletonRows,
  StatusText,
  formatUtc,
} from '../ui/Primitives.tsx';

export function MarketIntelligenceView({
  user,
  aiProviderStatus,
}: {
  user: User;
  aiProviderStatus: AIProviderStatus;
}) {
  const [analyses, setAnalyses] = useState<AIAnalysisRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [promptType, setPromptType] = useState<AIAnalysisRecord['promptType']>('MARKET_BRIEF');
  const [symbol, setSymbol] = useState('SOL/USDT');
  const [preferredProvider, setPreferredProvider] = useState<AIProviderName>(
    aiProviderStatus.activePrimary
  );
  const [operatorPrompt, setOperatorPrompt] = useState(
    'Assess current SOL/USDT liquidity risk, slippage sensitivity, and optimal paper-mode execution posture given active risk limits.'
  );
  const [running, setRunning] = useState(false);

  const loadAnalyses = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ analyses: AIAnalysisRecord[] }>(
        user,
        '/api/ai/analyses'
      );
      setAnalyses(res.analyses);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AI analyses');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadAnalyses();
  }, [loadAnalyses]);

  const handleAnalyze = async (e: FormEvent) => {
    e.preventDefault();
    setRunning(true);
    setError(null);
    try {
      const res = await apiFetch<{ analysis: AIAnalysisRecord }>(
        user,
        '/api/ai/analyze',
        {
          method: 'POST',
          body: JSON.stringify({
            promptType,
            symbol,
            preferredProvider,
            operatorPrompt,
          }),
        }
      );
      setAnalyses((prev) => [res.analysis, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI intelligence request failed');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <Panel>
        <SectionHeader
          title="Institutional AI Market Intelligence"
          subtitle="Server-side Gemini & Claude provider routing · Context strictly excludes credentials and private keys"
          action={
            <div className="flex items-center gap-4 text-xs">
              <StatusText
                tone={aiProviderStatus.geminiConfigured ? 'emerald' : 'amber'}
                label={`Gemini: ${aiProviderStatus.geminiConfigured ? 'Ready' : 'Key Missing'}`}
              />
              <StatusText
                tone={aiProviderStatus.claudeConfigured ? 'emerald' : 'neutral'}
                label={`Claude: ${aiProviderStatus.claudeConfigured ? 'Ready' : 'Key Missing'}`}
              />
            </div>
          }
        />

        <form onSubmit={handleAnalyze} className="space-y-4 border-t border-[#1D192E] pt-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                Brief Type
              </label>
              <select
                value={promptType}
                onChange={(e) =>
                  setPromptType(e.target.value as AIAnalysisRecord['promptType'])
                }
                className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm text-[#F3F1FA] focus:outline-none focus:border-violet-500"
              >
                <option value="MARKET_BRIEF">Market Structure Brief</option>
                <option value="ARB_REVIEW">Arbitrage Spread Review</option>
                <option value="RISK_STRESS">Risk & Drawdown Stress Test</option>
                <option value="TRADE_EVALUATION">Trade Proposal Evaluation</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                Target Pair
              </label>
              <input
                type="text"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm font-mono text-[#F3F1FA] focus:outline-none focus:border-violet-500"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                Provider Selection
              </label>
              <select
                value={preferredProvider}
                onChange={(e) =>
                  setPreferredProvider(e.target.value as AIProviderName)
                }
                className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm text-[#F3F1FA] focus:outline-none focus:border-violet-500"
              >
                <option value="gemini">Gemini (Google GenAI)</option>
                <option value="claude">Claude (Anthropic)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
              Analytical Mandate
            </label>
            <textarea
              rows={3}
              value={operatorPrompt}
              onChange={(e) => setOperatorPrompt(e.target.value)}
              className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm text-[#F3F1FA] focus:outline-none focus:border-violet-500"
              required
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={running}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-violet-600 hover:bg-violet-500 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <BrainCircuit className="w-4 h-4" />
              {running ? 'Synthesizing Brief...' : 'Generate Structured Brief'}
            </button>
          </div>
        </form>
      </Panel>

      {error && <ErrorBanner message={error} onRetry={loadAnalyses} />}

      <Panel>
        <SectionHeader
          title="Analysis Archive"
          subtitle="Persisted AI intelligence reports stored in PostgreSQL"
        />

        {loading ? (
          <SkeletonRows rows={3} />
        ) : analyses.length === 0 ? (
          <div className="py-10 text-center border-t border-[#1D192E]">
            <p className="text-sm text-[#9892B0]">
              No intelligence briefs generated yet. Submit a prompt above to generate your first server-side brief.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#1D192E]">
            {analyses.map((a) => (
              <div key={a.id} className="py-5 first:pt-2 last:pb-2 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-[#9892B0]">
                    <span className="font-semibold text-[#F3F1FA]">{a.symbol}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{a.promptType}</span>
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono text-violet-300">
                      {a.provider}/{a.model}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono tabular-nums">{a.latencyMs} ms</span>
                  </div>
                  <div className="flex items-center gap-4">
                    <StatusText
                      tone={
                        a.structured.bias === 'BULLISH'
                          ? 'emerald'
                          : a.structured.bias === 'BEARISH' ||
                              a.structured.bias === 'DEFENSIVE'
                            ? 'amber'
                            : 'neutral'
                      }
                      label={`${a.structured.bias} · ${a.structured.confidenceLabel}`}
                    />
                    <span className="font-mono tabular-nums text-xs text-[#736D8C]">
                      {formatUtc(a.createdAt)}
                    </span>
                  </div>
                </div>

                <p className="text-sm text-[#EAE6F7] leading-relaxed">{a.summary}</p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div>
                    <div className="font-medium text-[#9892B0] mb-1">
                      Observations ({a.structured.regime})
                    </div>
                    <ul className="space-y-1 text-[#D6D1E8] list-disc list-inside">
                      {a.structured.keyObservations.map((o, idx) => (
                        <li key={idx}>{o}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <div className="font-medium text-[#9892B0] mb-1">Risk Factors</div>
                    <ul className="space-y-1 text-rose-200/90 list-disc list-inside">
                      {a.structured.riskFactors.map((r, idx) => (
                        <li key={idx}>{r}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="text-xs text-violet-200/90 pt-1">
                  Suggested Posture: {a.structured.suggestedAction}
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
