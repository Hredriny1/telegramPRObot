import asyncio
import logging
import os
import sys
import time
import re
import uuid
from datetime import datetime
from zoneinfo import ZoneInfo
from collections import OrderedDict

import aiohttp
from aiohttp import web as aiohttp_web
from supabase import create_client, Client
from aiogram import Bot, Dispatcher
from aiogram.types import Message

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)

BOT_TOKEN = os.getenv("BOT_TOKEN", "").strip()
OWNER_ID_RAW = os.getenv("OWNER_ID", "").strip()
APP_TOKEN = os.getenv("APP_TOKEN", "").strip()

SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip()
SUPABASE_KEY = os.getenv("SUPABASE_SERVICE_KEY", "").strip()

GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
GROQ_MODEL = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b").strip()
OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY", "").strip()
OPENROUTER_MODEL = os.getenv("OPENROUTER_MODEL", "openai/gpt-oss-120b").strip()

supabase: Client | None = None
if SUPABASE_URL and SUPABASE_KEY:
    try:
        supabase = create_client(SUPABASE_URL, SUPABASE_KEY)
        logger.info("Supabase client initialized")
    except Exception as e:
        logger.error("Supabase init failed: %s — bot boots without DB; check SUPABASE_URL / SUPABASE_SERVICE_KEY", e)
        supabase = None
else:
    logger.warning("Supabase credentials not set")

if not BOT_TOKEN:
    logger.error("BOT_TOKEN not set")
    raise SystemExit(1)

try:
    OWNER_ID = int(OWNER_ID_RAW)
except Exception:
    logger.error("OWNER_ID invalid")
    raise SystemExit(1)

logger.info("● Telegram Bot")
logger.info("  Owner: %s", OWNER_ID)
logger.info("  DB: Supabase")

async def ask_ai_stream(messages: list, cb=None) -> str | None:
    """Groq first, OpenRouter fallback. cb(chunk) streams partial text."""
    attempts = []
    if GROQ_API_KEY:
        attempts.append((
            "https://api.groq.com/openai/v1/chat/completions",
            {"Authorization": f"Bearer {GROQ_API_KEY}"},
            {"model": GROQ_MODEL, "messages": messages, "max_tokens": 2048, "stream": True},
        ))
    if OPENROUTER_API_KEY:
        attempts.append((
            "https://openrouter.ai/api/v1/chat/completions",
            {"Authorization": f"Bearer {OPENROUTER_API_KEY}", "HTTP-Referer": "https://telegramprobot-production.up.railway.app", "X-Title": "TelegramPRO"},
            {"model": OPENROUTER_MODEL, "messages": messages, "max_tokens": 2048, "stream": True},
        ))
    if not attempts:
        return None
    last_err = None
    for url, headers, payload in attempts:
        try:
            full = []
            async with aiohttp.ClientSession() as s:
                async with s.post(url, headers=headers, json=payload, timeout=aiohttp.ClientTimeout(total=90)) as r:
                    if r.status != 200:
                        body = (await r.text())[:200]
                        logger.error("AI HTTP %s from %s: %s", r.status, url.split("/")[2], body)
                        last_err = f"HTTP {r.status}"
                        continue
                    async for line in r.content:
                        text = line.decode("utf-8", "ignore").strip()
                        if not text.startswith("data:") or "[DONE]" in text:
                            continue
                        try:
                            delta = json_loads(text[5:]).get("choices", [{}])[0].get("delta", {}).get("content")
                        except Exception:
                            continue
                        if delta:
                            full.append(delta)
                            if cb:
                                cb(delta)
            if full:
                return "".join(full)
            last_err = "пустой ответ"
        except Exception as e:
            logger.error("AI error via %s: %s", url.split("/")[2], e)
            last_err = str(e)
    logger.error("AI all providers failed: %s", last_err)
    return None

def json_loads(s: str):
    import json
    return json.loads(s)

async def ask_groq(text: str, system: str) -> str | None:
    return await ask_ai_stream([
        {"role": "system", "content": system},
        {"role": "user", "content": text},
    ])

async def insert_supabase(table: str, data: dict) -> bool:
    if not supabase:
        logger.error("Supabase not available")
        return False
    try:
        if "tg_id" in data:
            existing = supabase.table(table).select("tg_id").eq("tg_id", data["tg_id"]).execute()
            if existing.data:
                logger.info("Skip duplicate %s for tg_id=%s", table, data["tg_id"])
                return True
        res = supabase.table(table).insert(data).execute()
        return bool(res.data)
    except Exception as e:
        logger.error("Supabase insert error: %s", e)
        return False

async def query_supabase(table: str, select: str = "*", limit: int = 50):
    if not supabase:
        return []
    try:
        res = supabase.table(table).select(select).limit(limit).execute()
        return res.data or []
    except Exception as e:
        logger.error("Supabase query error: %s", e)
        return []

async def handle_ping(request):
    return aiohttp_web.json_response({"status": "online", "api_ping": 0, "paused": False})

async def handle_users(request):
    token = request.headers.get("X-App-Token", "")
    if APP_TOKEN and token != APP_TOKEN:
        return aiohttp_web.json_response({"error": "Unauthorized"}, status=401)
    rows = await query_supabase("user_start")
    return aiohttp_web.json_response({"users": rows})

async def handle_command(request):
    token = request.headers.get("X-App-Token", "")
    if APP_TOKEN and token != APP_TOKEN:
        return aiohttp_web.json_response({"error": "Unauthorized"}, status=401)
    try:
        data = await request.json()
        cmd = data.get("command", "").strip()
        if not cmd:
            return aiohttp_web.json_response({"error": "No command"})

        if cmd.startswith("list "):
            table = cmd.split(" ", 1)[1]
            rows = await query_supabase(table)
            return aiohttp_web.json_response({"text": str(rows), "result": str(rows)})

        if cmd.startswith("ai "):
            text = cmd[3:].strip()
            reply = await ask_groq(text, "Ты — AI-ассистент внутри Telegram-бота TelegramPRO. Отвечай кратко и по делу на русском.")
            if not reply:
                reply = "AI недоступен: проверь GROQ_API_KEY / OPENROUTER_API_KEY в переменных Railway."
            return aiohttp_web.json_response({"text": reply, "result": reply})

        return aiohttp_web.json_response({"text": f"Команда принята: {cmd}", "result": f"Команда принята: {cmd}"})
    except Exception as e:
        return aiohttp_web.json_response({"error": str(e)})

async def handle_devai(request):
    token = request.headers.get("X-App-Token", "")
    if APP_TOKEN and token != APP_TOKEN:
        return aiohttp_web.json_response({"error": "Unauthorized"}, status=401)
    try:
        data = await request.json()
        msg = data.get("message", "").strip()
        if not msg:
            return aiohttp_web.json_response({"error": "No message"})
        reply = await ask_groq(msg, "Ты — Dev AI внутри приложения TelegramPRO. Помогаешь управлять Telegram-ботом: подсказываешь команды (list user_start, list bans и т.п.), диагностируешь ошибки, отвечаешь на вопросы. Пиши кратко и по делу на русском.")
        if not reply:
            reply = "Dev AI недоступен: проверь GROQ_API_KEY / OPENROUTER_API_KEY в переменных Railway."
        return aiohttp_web.json_response({"text": reply, "result": reply})
    except Exception as e:
        return aiohttp_web.json_response({"error": str(e)})

async def handle_ai_proxy(request):
    """Desktop app proxy: OpenAI-compatible passthrough via server (outside RF)."""
    token = request.headers.get("X-App-Token", "")
    if APP_TOKEN and token != APP_TOKEN:
        return aiohttp_web.json_response({"error": "Unauthorized"}, status=401)
    try:
        data = await request.json()
        messages = data.get("messages") or []
        if not messages:
            return aiohttp_web.json_response({"error": "No messages"}, status=400)

        async with aiohttp.ClientSession() as s:
            for url, headers, extra in PROXY_TARGETS:
                payload = {**extra, "messages": messages, "stream": True}
                try:
                    async with s.post(url, headers=headers, json=payload, timeout=aiohttp.ClientTimeout(total=120)) as r:
                        if r.status != 200:
                            logger.error("AI proxy HTTP %s from %s: %s", r.status, url.split("/")[2], (await r.text())[:200])
                            continue
                        response = aiohttp_web.StreamResponse()
                        response.content_type = "text/event-stream"
                        await response.prepare(request)
                        async for line in r.content:
                            await response.write(line)
                        await response.write_eof()
                        return response
                except Exception as e:
                    logger.error("AI proxy error via %s: %s", url.split("/")[2], e)
                    continue
        return aiohttp_web.json_response({"error": "AI недоступен: оба провайдера не ответили (проверь ключи на Railway)"}, status=502)
    except Exception as e:
        return aiohttp_web.json_response({"error": str(e)}, status=500)

PROXY_TARGETS = []
if GROQ_API_KEY:
    PROXY_TARGETS.append((
        "https://api.groq.com/openai/v1/chat/completions",
        {"Authorization": f"Bearer {GROQ_API_KEY}", "Content-Type": "application/json"},
        {"model": GROQ_MODEL, "max_tokens": 4096},
    ))
if OPENROUTER_API_KEY:
    PROXY_TARGETS.append((
        "https://openrouter.ai/api/v1/chat/completions",
        {"Authorization": f"Bearer {OPENROUTER_API_KEY}", "Content-Type": "application/json", "HTTP-Referer": "https://telegramprobot-production.up.railway.app", "X-Title": "TelegramPRO"},
        {"model": OPENROUTER_MODEL, "max_tokens": 4096},
    ))

async def start_http():
    app = aiohttp_web.Application()
    app.router.add_post("/api/ping", handle_ping)
    app.router.add_post("/api/users", handle_users)
    app.router.add_post("/api/command", handle_command)
    app.router.add_post("/api/devai", handle_devai)
    app.router.add_post("/api/ai", handle_ai_proxy)
    runner = aiohttp_web.AppRunner(app)
    await runner.setup()
    site = aiohttp_web.TCPSite(runner, "0.0.0.0", 8080)
    await site.start()
    logger.info("HTTP API on port 8080: /api/ping, /api/users, /api/command, /api/devai, /api/ai")

dp = Dispatcher()

@dp.message()
async def on_message(msg: Message):
    if not msg.text:
        return
    text = msg.text.strip()

    if text.lower() in ("/start", ".start"):
        now = datetime.now(ZoneInfo("Europe/Moscow")).strftime("%Y-%m-%d %H:%M:%S")
        ok = await insert_supabase("user_start", {
            "tg_id": msg.from_user.id,
            "username": msg.from_user.username or "",
            "first_name": msg.from_user.first_name or "",
            "started_at": now
        })
        if ok:
            await msg.answer("Работает")
        return

    if text.startswith("."):
        await msg.answer(f"Команда принята: {text}")

async def main():
    asyncio.create_task(start_http())
    bot = Bot(token=BOT_TOKEN)
    logger.info("🚀 Запуск polling...")
    await dp.start_polling(bot)

if __name__ == "__main__":
    asyncio.run(main())
