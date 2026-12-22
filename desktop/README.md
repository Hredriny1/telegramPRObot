# TelegramPRO Desktop

Portable Electron app.

## Features
- NVIDIA AI chat (OpenRouter)
- Dev AI chat that talks to bot HTTP API (`/api/command`)
- Supabase table viewer (`user_start`, `bans`)

## Required GitHub Secrets
- `OPENROUTER_API_KEY`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_KEY`
- `APP_TOKEN` (same as bot)

## Bot HTTP API
`POST /api/command`
Header: `X-App-Token: <APP_TOKEN>`
Body: `{ "command": "list user_start" }`
