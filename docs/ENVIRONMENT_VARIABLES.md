# EDITH AI Crypto Trader — Environment Variables & Service Contract

All secrets are strictly server-side (`process.env`). Never prefix private keys with `VITE_` and never send exchange credentials, wallet private keys, or AI API keys to the browser or AI model prompts.

## 1. AI Provider Secrets (Server-Side Only)

| Variable | Required | Description |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | Yes (for Gemini) | Google AI Studio server-side API key used by `src/services/ai/geminiProvider.ts` via `@google/genai`. |
| `ANTHROPIC_API_KEY` | Optional | Anthropic API key used by `src/services/ai/claudeProvider.ts` for the Claude provider abstraction. |

## 2. Cloud SQL PostgreSQL Runtime Variables

Provisioned automatically in AI Studio Cloud SQL environments and accessed via the Object Method in `src/db/index.ts` and `src/db/drizzle.config.ts`:

| Variable | Used By | Description |
| :--- | :--- | :--- |
| `SQL_HOST` | Gateway & Drizzle Kit | Cloud SQL Auth Proxy Unix socket directory or host. |
| `SQL_DB_NAME` | Gateway & Drizzle Kit | PostgreSQL database name. |
| `SQL_USER` | Gateway runtime pool | Least-privilege application database user. |
| `SQL_PASSWORD` | Gateway runtime pool | Password for `SQL_USER`. |
| `SQL_ADMIN_USER` | Drizzle Kit migrations | Schema management admin user. |
| `SQL_ADMIN_PASSWORD` | Drizzle Kit migrations | Password for `SQL_ADMIN_USER`. |

## 3. Python FastAPI Trading Service Bridge

| Variable | Required | Description |
| :--- | :--- | :--- |
| `PYTHON_TRADING_SERVICE_URL` | When Python engine deployed | Base HTTPS/HTTP URL of the independently deployed Python FastAPI service (e.g. `https://edith-engine.run.app`). |
| `PYTHON_TRADING_WS_URL` | Optional | WebSocket stream URL (`wss://...`) for live ticker, arbitrage, and fill push events. |
| `PYTHON_TRADING_API_KEY` | Recommended | Bearer / `X-Service-Token` credential authenticating the Node.js gateway to FastAPI. |
| `PYTHON_TRADING_HMAC_SECRET` | Recommended | Shared HMAC-SHA256 secret signing `<unix_timestamp>.<json_body>` in `X-Edith-Signature`. |

## 4. Redis Caching & Job Queue

| Variable | Required | Description |
| :--- | :--- | :--- |
| `REDIS_URL` | Optional | Redis connection URI (`redis://...` or `rediss://...`) for ticker caching and order intent queues (`edith:order_intents`). |

## 5. Python FastAPI Service Contract

The Node.js gateway expects the Python service to implement:

- `GET /health` -> `{ "version": "1.0.0", "mode": "PAPER" | "LIVE" }`
- `GET /api/v1/market/tickers` -> `{ "tickers": MarketTicker[] }`
- `GET /api/v1/arbitrage/opportunities` -> `{ "opportunities": ArbitrageOpportunity[] }`
- `GET /api/v1/portfolio?mode=PAPER|LIVE` -> `PortfolioSnapshot`
- `POST /api/v1/orders` -> `{ "order_id": string, "status": string, "executed_price"?: number, "pnl_usdt"?: number }`
- `POST /api/v1/risk/config` -> Syncs `RiskConfigRecord`
- `POST /api/v1/system/mode` -> Syncs `{ mode, killSwitchEngaged, activeApprovalId }`
- `WS PYTHON_TRADING_WS_URL` -> JSON frames `{ "type": "tickers" | "arbitrage" | "order_update", "data": ... }`
