import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { AIAnalysisRequest, AIAnalysisResult, AIProvider } from './provider.ts';

function resolveThinkingLevel(level: AIAnalysisRequest['thinkingLevel']): ThinkingLevel {
  switch (level) {
    case 'LOW':
      return ThinkingLevel.LOW;
    case 'HIGH':
      return ThinkingLevel.HIGH;
    case 'MEDIUM':
    default:
      return ThinkingLevel.MEDIUM;
  }
}

const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

export class GeminiAIProvider implements AIProvider {
  readonly name = 'gemini' as const;

  isConfigured(): boolean {
    return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
  }

  async analyze(request: AIAnalysisRequest): Promise<AIAnalysisResult> {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new Error(
        'GEMINI_API_KEY is not configured in server secrets. Configure it in Settings > Secrets.'
      );
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const model = request.model || DEFAULT_GEMINI_MODEL;
    const start = Date.now();

    const promptBody = [
      `Analysis Type: ${request.promptType}`,
      `Target Symbol: ${request.symbol}`,
      `Execution Mode: ${request.tradingMode}`,
      `Live Python Service Connected: ${request.marketContext.pythonConnected}`,
      `Market Context JSON: ${JSON.stringify(request.marketContext)}`,
      `Operator Question / Mandate: ${request.operatorPrompt}`,
      `Strict Rule: Never fabricate market prices, profits, order fills, or exchange connectivity. If live market data is unavailable or disconnected, state clearly that live feed context is absent and base the structural risk brief only on provided parameters.`,
    ].join('\n\n');

    const response = await ai.models.generateContent({
      model,
      contents: promptBody,
      config: {
        systemInstruction: request.systemPolicy,
        responseMimeType: 'application/json',
        thinkingConfig: {
          thinkingLevel: resolveThinkingLevel(request.thinkingLevel),
        },
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: {
              type: Type.STRING,
              description: 'Concise 2-3 sentence institutional executive summary.',
            },
            bias: {
              type: Type.STRING,
              description: 'Exactly one of: BULLISH, BEARISH, NEUTRAL, DEFENSIVE.',
            },
            confidenceLabel: {
              type: Type.STRING,
              description: 'Qualitative confidence descriptor such as High, Moderate, or Low (Insufficient Feed).',
            },
            regime: {
              type: Type.STRING,
              description: 'Observed market structure or operational state.',
            },
            keyObservations: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '3 to 5 concrete analytical observations grounded in the provided context.',
            },
            riskFactors: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '2 to 4 explicit downside, slippage, liquidity, or operational risks.',
            },
            suggestedAction: {
              type: Type.STRING,
              description: 'Advisory-only next step respecting risk limits and Paper/Live mode.',
            },
            disclaimer: {
              type: Type.STRING,
              description: 'Clear advisory-only non-execution notice.',
            },
          },
          required: [
            'summary',
            'bias',
            'confidenceLabel',
            'regime',
            'keyObservations',
            'riskFactors',
            'suggestedAction',
            'disclaimer',
          ],
        },
      },
    });

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      throw new Error('Gemini returned an empty response payload.');
    }

    const parsed = JSON.parse(rawText) as {
      summary: string;
      bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'DEFENSIVE';
      confidenceLabel: string;
      regime: string;
      keyObservations: string[];
      riskFactors: string[];
      suggestedAction: string;
      disclaimer: string;
    };

    const allowedBias = ['BULLISH', 'BEARISH', 'NEUTRAL', 'DEFENSIVE'] as const;
    const normalizedBias = allowedBias.includes(parsed.bias) ? parsed.bias : 'NEUTRAL';

    return {
      provider: 'gemini',
      model,
      summary: parsed.summary,
      structured: {
        bias: normalizedBias,
        confidenceLabel: parsed.confidenceLabel,
        regime: parsed.regime,
        keyObservations: Array.isArray(parsed.keyObservations) ? parsed.keyObservations : [],
        riskFactors: Array.isArray(parsed.riskFactors) ? parsed.riskFactors : [],
        suggestedAction: parsed.suggestedAction,
        disclaimer:
          parsed.disclaimer ||
          'Advisory analysis only. Execution remains gated by deterministic risk rules.',
      },
      latencyMs: Date.now() - start,
    };
  }
}
