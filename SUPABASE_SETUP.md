# Настройка Supabase для Telegram PRO Bot

## 1. Создай таблицы

1. Открой [SQL Editor](https://supabase.com/dashboard/project/vjrrtedxifwaruqdebom/sql)
2. Скопируй содержимое `supabase/schema.sql`
3. Нажми **Run**

## 2. Переменные окружения

### Cloudflare Pages (Functions)

В **Settings → Environment variables** добавь:

| Имя | Значение |
|-----|----------|
| `SUPABASE_URL` | `https://vjrrtedxifwaruqdebom.supabase.co` |
| `SUPABASE_SERVICE_KEY` | *service_role secret key* |
| `ADMIN_PASSWORD` | твой пароль админки (как было) |
| `ENCRYPTION_KEY` | ключ шифрования событий (как было) |

### Хостинг бота (Amvera / любой Python)

| Имя | Значение |
|-----|----------|
| `BOT_TOKEN` | токен от @BotFather |
| `OWNER_ID` | твой Telegram ID |
| `SITE_API_URL` | URL сайта (Cloudflare Pages), например `https://xxx.pages.dev` |
| `ADMIN_PASSWORD` | тот же пароль |
| `GROQ_API_KEY` | ключ Groq для `.ai` |
| `GROQ_API_KEY2` | ключ Groq для Developer AI |
| `API` | (опционально) VirusTotal |
| `VT_PROXY` | (опционально) |

> Бот по-прежнему ходит в `SITE_API_URL` (Cloudflare Functions). Functions уже пишут/читают из Supabase.

## 3. Что хранится в Supabase

- **bans** — баны пользователей
- **bot_status** — heartbeat / пинги
- **events** — события (шифрованные)
- **pending_commands** / **command_results** — команды с сайта
- **connection_state** — connect/disconnect
- **alerts** / **alert_state** — алерты
- **users** — кэш пользователей
- **ai_conversations** — история Developer AI (готово к использованию)
- **kv_store** — универсальное хранилище

## 4. Проверка

После деплоя Functions отправь `.ban` / `.banlist` или сделай heartbeat — данные должны появиться в Table Editor Supabase.
