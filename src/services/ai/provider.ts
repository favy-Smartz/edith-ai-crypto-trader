import type {
  AIProviderName,
  AIProviderStatus,
  AISettingsRecord,
  StructuredMarketBrief,
  ThinkingDepth,
  TradingMode,
} from '../../shared/types.ts';
import { ClaudeAIProvider } from './claudeProvider.ts';
import { GeminiAIProvider } from './geminiProvider.ts';

export interface AIAnalysisRequest {
  promptType: 'MARKET_BRIEF' | 'TRADE_EVALUATION' | 'RISK_STRESS' | 'ARB_REVIEW';
  symbol: string;
  tradingMode: TradingMode;
  operatorPrompt: string;
  systemPolicy: string;
  model: string;
  thinkingLevel: ThinkingDepth;
  marketContext: {
    pythonConnected: boolean;
    tickers: unknown[];
    arbitrageCount: number;
    riskLimits: unknown;
  };
}

export interface AIAnalysisResult {
  provider: AIProviderName;
  model: string;
  summary: string;
  structured: StructuredMarketBrief;
  latencyMs: number;
}

export interface AIProvider {
  readonly name: AIProviderName;
  isConfigured(): boolean;
  analyze(request: AIAnalysisRequest): Promise<AIAnalysisResult>;
}

export class AIRouterService {
  private readonly providers: Record<AIProviderName, AIProvider>;

  constructor(providers?: Partial<Record<AIProviderName, AIProvider>>) {
    this.providers = {
      gemini: providers?.gemini ?? new GeminiAIProvider(),
      claude: providers?.claude ?? new ClaudeAIProvider(),
    };
  }

  getStatus(settings: AISettingsRecord): AIProviderStatus {
    return {
      geminiConfigured: this.providers.gemini.isConfigured(),
      claudeConfigured: this.providers.claude.isConfigured(),
      activePrimary: settings.primaryProvider,
      activeFallback: settings.fallbackProvider,
    };
  }

  async runAnalysis(
    settings: AISettingsRecord,
    baseInput: Omit<AIAnalysisRequest, 'model' | 'systemPolicy' | 'thinkingLevel'> & {
      preferredProvider?: AIProviderName;
    }
  ): Promise<AIAnalysisResult> {
    const primary = baseInput.preferredProvider ?? settings.primaryProvider;
    const secondary =
      settings.fallbackProvider !== 'none' && settings.fallbackProvider !== primary
        ? settings.fallbackProvider
        : null;

    const resolveModel = (providerName: AIProviderName): string =>
      providerName === 'gemini' ? settings.geminiModel : settings.claudeModel;

    try {
      const primaryProvider = this.providers[primary];
      return await primaryProvider.analyze({
        ...baseInput,
        model: resolveModel(primary),
        systemPolicy: settings.systemPolicy,
        thinkingLevel: settings.thinkingLevel,
      });
    } catch (primaryErr) {
      if (secondary) {
        const fallbackProvider = this.providers[secondary];
        if (fallbackProvider.isConfigured()) {
          try {
            return await fallbackProvider.analyze({
              ...baseInput,
              model: resolveModel(secondary),
              systemPolicy: settings.systemPolicy,
              thinkingLevel: settings.thinkingLevel,
            });
          } catch (fallbackErr) {
            throw new Error(
              `Primary provider (${primary}) failed: ${
                primaryErr instanceof Error ? primaryErr.message : 'Unknown error'
              }. Fallback (${secondary}) also failed: ${
                fallbackErr instanceof Error ? fallbackErr.message : 'Unknown error'
              }.`
            );
          }
        }
      }
      throw primaryErr;
    }
  }
}

export const aiRouter = new AIRouterService();
