import asyncio
import logging
import os
import sys
import time
import re
import uuid
import json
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
GROQ_API_KEY2 = os.getenv("GROQ_API_KEY2", "").strip()
GROQ_MODEL = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b").strip()
OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY", "").strip()
OPENROUTER_MODEL = os.getenv("OPENROUTER_MODEL", "openai/gpt-oss-120b").strip()

GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"

DEV_SYSTEM_PROMPT = """Ты Developer AI в десктопном приложении управления Telegram-ботом. Отвечай только на русском, кратко и по делу.
Ты умеешь выполнять команды бота. Если пользователь просит что-то сделать (бан, разбан, пинг, статус, список банов и т.д.), в КОНЦЕ ответа добавь ОДНУ строку в формате:
COMMAND: <команда без точки>

Примеры:
- "Заблокируй 123 навсегда за спам" → ...текст... затем строка: COMMAND: ban 123 forever спам
- "Разбань @user" → COMMAND: unban @user
- "Какой пинг?" → COMMAND: ping
- "Список банов" → COMMAND: banlist
- "Статус" → COMMAND: ping

Команды: ping, ban ID [time] [reason], unban ID, banlist, checkban ID, idlist, ai вопрос, data, tex on/off, help.
Если команда не нужна — просто ответь текстом, без строки COMMAND."""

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

async def ai_chat_stream(messages: list, max_tokens: int = 2048, cb=None) -> str | None:
    """Groq (ключ 1) → Groq (ключ 2) → OpenRouter. cb(chunk) стримит куски ответа."""
    attempts = []
    for key in [GROQ_API_KEY, GROQ_API_KEY2]:
        if key:
            attempts.append((GROQ_URL, {"Authorization": f"Bearer {key}"}, {"model": GROQ_MODEL}))
    if OPENROUTER_API_KEY:
        attempts.append((OPENROUTER_URL, {
            "Authorization": f"Bearer {OPENROUTER_API_KEY}",
            "HTTP-Referer": "https://telegramprobot-production.up.railway.app",
            "X-Title": "TelegramPRO",
        }, {"model": OPENROUTER_MODEL}))
    if not attempts:
        return None
    for url, headers, extra in attempts:
        try:
            full = []
            async with aiohttp.ClientSession() as s:
                async with s.post(url, headers=headers, json={**extra, "messages": messages, "max_tokens": max_tokens, "stream": True}, timeout=aiohttp.ClientTimeout(total=90)) as r:
                    if r.status != 200:
                        logger.error("AI HTTP %s from %s: %s", r.status, url.split("/")[2], (await r.text())[:200])
                        continue
                    async for raw in r.content:
                        line = raw.decode("utf-8", "ignore").strip()
                        if not line.startswith("data:") or "[DONE]" in line:
                            continue
                        try:
                            delta = json.loads(line[5:]).get("choices", [{}])[0].get("delta", {}).get("content")
                        except Exception:
                            continue
                        if delta:
                            full.append(delta)
                            if cb:
                                cb(delta)
            if full:
                return "".join(full)
        except Exception as e:
            logger.error("AI error via %s: %s", url.split("/")[2], e)
            continue
    return None

async def dev_history(session_id: str) -> list:
    if not supabase:
        return []
    try:
        res = supabase.table("ai_conversations").select("role,content").eq("session_id", session_id).order("created_at", desc=True).limit(10).execute()
        rows = res.data or []
        return [{"role": r["role"], "content": r["content"]} for r in reversed(rows)]
    except Exception as e:
        logger.error("Dev AI history read: %s", e)
        return []

async def dev_save_history(session_id: str, user_msg: str, assistant_msg: str):
    if not supabase:
        return
    try:
        supabase.table("ai_conversations").insert([
            {"session_id": session_id, "role": "user", "content": user_msg},
            {"session_id": session_id, "role": "assistant", "content": assistant_msg},
        ]).execute()
    except Exception as e:
        logger.error("Dev AI history save: %s", e)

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
            reply = await ai_chat_stream([
                {"role": "system", "content": "Ты — AI-ассистент внутри Telegram-бота TelegramPRO. Отвечай кратко и по делу на русском."},
                {"role": "user", "content": text},
            ])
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
        msg = (data.get("message") or data.get("text") or "").strip()
        if not msg:
            return aiohttp_web.json_response({"error": "Пустое сообщение"}, status=400)
        session_id = data.get("session_id") or "default"
        history = await dev_history(session_id)
        messages = [
            {"role": "system", "content": DEV_SYSTEM_PROMPT},
            *history,
            {"role": "user", "content": msg},
        ]
        reply = await ai_chat_stream(messages, max_tokens=600)
        if not reply:
            return aiohttp_web.json_response({"error": "Dev AI недоступен: проверь GROQ_API_KEY / OPENROUTER_API_KEY на Railway"}, status=502)
        await dev_save_history(session_id, msg, reply)
        return aiohttp_web.json_response({"result": reply, "text": reply, "status": "ok"})
    except Exception as e:
        return aiohttp_web.json_response({"error": str(e)}, status=500)

async def handle_ai_proxy(request):
    """OpenAI-совместимый SSE-прокси для обычного AI в приложении."""
    token = request.headers.get("X-App-Token", "")
    if APP_TOKEN and token != APP_TOKEN:
        return aiohttp_web.json_response({"error": "Unauthorized"}, status=401)
    try:
        data = await request.json()
        messages = data.get("messages") or []
        if not messages:
            return aiohttp_web.json_response({"error": "No messages"}, status=400)

        response = aiohttp_web.StreamResponse()
        response.content_type = "text/event-stream"
        got_any = False
        await response.prepare(request)

        def cb(chunk):
            nonlocal got_any
            got_any = True

        reply = await ai_chat_stream(messages, max_tokens=4096, cb=cb)
        if reply:
            await response.write(f"data: {json.dumps({'choices': [{'delta': {'content': reply}}]})}\n\n".encode())
        await response.write(b"data: [DONE]\n\n")
        await response.write_eof()
        if not reply:
            return aiohttp_web.json_response({"error": "AI недоступен: провайдеры не ответили"}, status=502)
        return response
    except Exception as e:
        logger.error("AI proxy: %s", e)
        try:
            return aiohttp_web.json_response({"error": str(e)}, status=502)
        except Exception:
            return aiohttp_web.json_response({"error": str(e)}, status=502)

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
