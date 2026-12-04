import type { AIAnalysisRequest, AIAnalysisResult, AIProvider } from './provider.ts';

const DEFAULT_CLAUDE_MODEL = 'claude-sonnet-4-20250514';
const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';

export class ClaudeAIProvider implements AIProvider {
  readonly name = 'claude' as const;

  isConfigured(): boolean {
    return Boolean(
      process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_API_KEY.trim().length > 0
    );
  }

  async analyze(request: AIAnalysisRequest): Promise<AIAnalysisResult> {
    const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
    if (!apiKey) {
      throw new Error(
        'ANTHROPIC_API_KEY is not configured in server secrets. Add it to server environment secrets to enable Claude.'
      );
    }

    const model = request.model || DEFAULT_CLAUDE_MODEL;
    const start = Date.now();

    const userPrompt = [
      `Respond ONLY with valid JSON matching this exact schema (no markdown fences):`,
      `{"summary": string, "bias": "BULLISH"|"BEARISH"|"NEUTRAL"|"DEFENSIVE", "confidenceLabel": string, "regime": string, "keyObservations": string[], "riskFactors": string[], "suggestedAction": string, "disclaimer": string}`,
      `Analysis Type: ${request.promptType}`,
      `Target Symbol: ${request.symbol}`,
      `Execution Mode: ${request.tradingMode}`,
      `Live Python Service Connected: ${request.marketContext.pythonConnected}`,
      `Market Context JSON: ${JSON.stringify(request.marketContext)}`,
      `Operator Mandate: ${request.operatorPrompt}`,
      `Strict Rule: Never fabricate market prices, profits, order fills, or exchange connections.`,
    ].join('\n\n');

    const res = await fetch(ANTHROPIC_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 1200,
        system: request.systemPolicy,
        messages: [{ role: 'user', content: userPrompt }],
      }),
      signal: AbortSignal.timeout(25000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(
        `Anthropic API error (${res.status}): ${errBody || res.statusText}`
      );
    }

    const data = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
    };

    const textBlock = data.content?.find((c) => c.type === 'text')?.text?.trim();
    if (!textBlock) {
      throw new Error('Claude returned an empty response payload.');
    }

    const cleanedJson = textBlock
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    const parsed = JSON.parse(cleanedJson) as {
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
      provider: 'claude',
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
