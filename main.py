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

async def ask_groq(text: str, system: str) -> str | None:
    if not GROQ_API_KEY:
        return None
    try:
        async with aiohttp.ClientSession() as s:
            async with s.post(
                "https://api.groq.com/openai/v1/chat/completions",
                headers={"Authorization": f"Bearer {GROQ_API_KEY}"},
                json={
                    "model": GROQ_MODEL,
                    "messages": [
                        {"role": "system", "content": system},
                        {"role": "user", "content": text},
                    ],
                    "max_tokens": 2048,
                },
                timeout=aiohttp.ClientTimeout(total=45),
            ) as r:
                if r.status != 200:
                    logger.error("Groq HTTP %s: %s", r.status, (await r.text())[:200])
                    return None
                data = await r.json()
                return (data.get("choices") or [{}])[0].get("message", {}).get("content")
    except Exception as e:
        logger.error("Groq error: %s", e)
        return None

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
                reply = "AI недоступен: добавь GROQ_API_KEY в переменные Railway и перезапусти бота."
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
            reply = "Dev AI недоступен: добавь GROQ_API_KEY в переменные Railway и перезапусти бота."
        return aiohttp_web.json_response({"text": reply, "result": reply})
    except Exception as e:
        return aiohttp_web.json_response({"error": str(e)})

async def start_http():
    app = aiohttp_web.Application()
    app.router.add_post("/api/ping", handle_ping)
    app.router.add_post("/api/users", handle_users)
    app.router.add_post("/api/command", handle_command)
    app.router.add_post("/api/devai", handle_devai)
    runner = aiohttp_web.AppRunner(app)
    await runner.setup()
    site = aiohttp_web.TCPSite(runner, "0.0.0.0", 8080)
    await site.start()
    logger.info("HTTP API on port 8080: /api/ping, /api/users, /api/command, /api/devai")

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
