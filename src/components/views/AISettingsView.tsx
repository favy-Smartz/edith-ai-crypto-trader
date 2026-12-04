import { useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { Save, Shield } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import type {
  AIProviderName,
  AIProviderStatus,
  AISettingsRecord,
  ThinkingDepth,
} from '../../shared/types.ts';
import {
  ErrorBanner,
  Panel,
  SectionHeader,
  StatusText,
  formatUtc,
} from '../ui/Primitives.tsx';

export function AISettingsView({
  user,
  aiSettings,
  aiProviderStatus,
  onUpdated,
}: {
  user: User;
  aiSettings: AISettingsRecord;
  aiProviderStatus: AIProviderStatus;
  onUpdated: () => void;
}) {
  const [primaryProvider, setPrimaryProvider] = useState<AIProviderName>(
    aiSettings.primaryProvider
  );
  const [fallbackProvider, setFallbackProvider] = useState<AIProviderName | 'none'>(
    aiSettings.fallbackProvider
  );
  const [geminiModel, setGeminiModel] = useState(aiSettings.geminiModel);
  const [claudeModel, setClaudeModel] = useState(aiSettings.claudeModel);
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingDepth>(
    aiSettings.thinkingLevel
  );
  const [advisoryOnly, setAdvisoryOnly] = useState(aiSettings.advisoryOnly);
  const [maxContextOrders, setMaxContextOrders] = useState(
    String(aiSettings.maxContextOrders)
  );
  const [systemPolicy, setSystemPolicy] = useState(aiSettings.systemPolicy);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(user, '/api/ai/settings', {
        method: 'PUT',
        body: JSON.stringify({
          primaryProvider,
          fallbackProvider,
          geminiModel,
          claudeModel,
          thinkingLevel,
          advisoryOnly,
          maxContextOrders: Number(maxContextOrders),
          systemPolicy,
        }),
      });
      setNotice('AI provider routing and policy configuration saved to PostgreSQL.');
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save AI settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {error && <ErrorBanner message={error} />}
      {notice && (
        <div className="bg-emerald-950/30 border border-emerald-500/30 rounded-xl p-4 text-sm text-emerald-200">
          {notice}
        </div>
      )}

      <Panel>
        <SectionHeader
          title="Server-Side AI Secret Readiness"
          subtitle="API keys live exclusively in server-side runtime secrets and are never exposed to the browser or AI context"
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border-t border-[#1D192E] pt-4">
          <div className="flex items-center justify-between py-2">
            <div>
              <div className="text-sm font-medium text-[#F3F1FA]">
                Google Gemini Provider
              </div>
              <div className="text-xs text-[#8D86A8] font-mono mt-0.5">
                GEMINI_API_KEY (Server-side @google/genai)
              </div>
            </div>
            <StatusText
              tone={aiProviderStatus.geminiConfigured ? 'emerald' : 'amber'}
              label={aiProviderStatus.geminiConfigured ? 'Configured' : 'Not Set'}
            />
          </div>
          <div className="flex items-center justify-between py-2">
            <div>
              <div className="text-sm font-medium text-[#F3F1FA]">
                Anthropic Claude Provider
              </div>
              <div className="text-xs text-[#8D86A8] font-mono mt-0.5">
                ANTHROPIC_API_KEY (Server-side abstraction)
              </div>
            </div>
            <StatusText
              tone={aiProviderStatus.claudeConfigured ? 'emerald' : 'neutral'}
              label={aiProviderStatus.claudeConfigured ? 'Configured' : 'Not Set'}
            />
          </div>
        </div>
      </Panel>

      <Panel>
        <SectionHeader
          title="Provider Routing & Guardrail Policy"
          subtitle="Configure primary/fallback LLM routing, reasoning depth, and advisory constraints"
        />

        <form onSubmit={handleSave} className="space-y-5 border-t border-[#1D192E] pt-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                Primary AI Provider
              </label>
              <select
                value={primaryProvider}
                onChange={(e) => setPrimaryProvider(e.target.value as AIProviderName)}
                className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm text-[#F3F1FA] focus:outline-none focus:border-violet-500"
              >
                <option value="gemini">Gemini (Google GenAI)</option>
                <option value="claude">Claude (Anthropic)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                Fallback AI Provider
              </label>
              <select
                value={fallbackProvider}
                onChange={(e) =>
                  setFallbackProvider(e.target.value as AIProviderName | 'none')
                }
                className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm text-[#F3F1FA] focus:outline-none focus:border-violet-500"
              >
                <option value="claude">Claude (Anthropic)</option>
                <option value="gemini">Gemini (Google GenAI)</option>
                <option value="none">None (Fail Fast)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                Gemini Model Identifier
              </label>
              <select
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value)}
                className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm font-mono text-[#F3F1FA] focus:outline-none focus:border-violet-500"
              >
                <option value="gemini-4-hydrogen">gemini-4-hydrogen</option>
                <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                Claude Model Identifier
              </label>
              <input
                type="text"
                value={claudeModel}
                onChange={(e) => setClaudeModel(e.target.value)}
                className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm font-mono text-[#F3F1FA] focus:outline-none focus:border-violet-500"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                Gemini Reasoning Depth
              </label>
              <select
                value={thinkingLevel}
                onChange={(e) => setThinkingLevel(e.target.value as ThinkingDepth)}
                className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm text-[#F3F1FA] focus:outline-none focus:border-violet-500"
              >
                <option value="LOW">LOW (Fastest latency)</option>
                <option value="MEDIUM">MEDIUM (Balanced)</option>
                <option value="HIGH">HIGH (Deep analysis)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
                Max Context Orders
              </label>
              <input
                type="number"
                min="5"
                max="100"
                value={maxContextOrders}
                onChange={(e) => setMaxContextOrders(e.target.value)}
                className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm font-mono tabular-nums text-[#F3F1FA] focus:outline-none focus:border-violet-500"
                required
              />
            </div>
          </div>

          <label className="flex items-center gap-3 text-sm text-[#D6D1E8] cursor-pointer">
            <input
              type="checkbox"
              checked={advisoryOnly}
              onChange={(e) => setAdvisoryOnly(e.target.checked)}
              className="rounded border-[#2B2542] bg-[#13111E] text-violet-600 focus:ring-violet-500"
            />
            <span className="inline-flex items-center gap-1.5">
              <Shield className="w-4 h-4 text-violet-300" />
              Enforce Advisory-Only AI Policy (AI never executes orders directly)
            </span>
          </label>

          <div>
            <label className="block text-xs font-medium text-[#9892B0] mb-1.5">
              System Instruction Policy
            </label>
            <textarea
              rows={3}
              value={systemPolicy}
              onChange={(e) => setSystemPolicy(e.target.value)}
              className="w-full bg-[#13111E] border border-[#2B2542] rounded-lg px-3 py-2 text-sm text-[#F3F1FA] focus:outline-none focus:border-violet-500"
              required
            />
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[#1D192E]">
            <span className="text-xs text-[#736D8C]">
              Updated {formatUtc(aiSettings.updatedAt)}
            </span>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-violet-600 hover:bg-violet-500 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save AI Configuration'}
            </button>
          </div>
        </form>
      </Panel>
    </div>
  );
}
