import asyncio
import logging
import os
import sys
import time
import re
import uuid
import json
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from collections import OrderedDict

import aiohttp
from aiohttp import web as aiohttp_web
from supabase import create_client, Client
from aiogram import Bot, Dispatcher
from aiogram.types import Message, BusinessConnection, BusinessMessagesDeleted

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

GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"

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

AI_SYSTEM_PROMPT = "Ты — AI-ассистент внутри Telegram-бота TelegramPRO. Помнишь предыдущие сообщения этой беседы и учитывай их. Отвечай кратко и по делу на русском."

supabase: Client | None = None
if SUPABASE_URL and SUPABASE_KEY:
    try:
        supabase = create_client(SUPABASE_URL, SUPABASE_KEY)
        logger.info("Supabase client initialized")
    except Exception as e:
        logger.error("Supabase init failed: %s", e)
        supabase = None

try:
    OWNER_ID = int(OWNER_ID_RAW)
except Exception:
    OWNER_ID = 0

# ============================================================
# ХРАНИЛИЩА
# ============================================================
MESSAGE_STORAGE = OrderedDict()
MAX_STORAGE_SIZE = 2000
MUTE_STORAGE = {}
NOMUTE_STORAGE = {}
PENDING_SEND = {}
ANTIMAT_STORAGE = {}
LAST_BUSINESS_CONNECTION_ID = None
USER_DATABASE = {}
BAN_CACHE = {}
TRACE_BUFFER = {}
BOT_PAUSED = False
MAINTENANCE = False
MAINTENANCE_MESSAGE = "🔧 Бот на технических работах."
MAINTENANCE_UNTIL = 0

BAD_WORDS = ["бля", "блядь", "сука", "хуй", "пизда", "ебал", "мудак", "пидор", "шлюха"]

def store_message(chat_id, message_id, text, sender_id):
    key = (chat_id, message_id)
    MESSAGE_STORAGE[key] = {"text": text, "sender_id": sender_id}
    while len(MESSAGE_STORAGE) > MAX_STORAGE_SIZE:
        MESSAGE_STORAGE.popitem(last=False)

def get_stored_message(chat_id, message_id):
    return MESSAGE_STORAGE.get((chat_id, message_id))

def is_muted(chat_id):
    if chat_id not in MUTE_STORAGE:
        return False
    mi = MUTE_STORAGE[chat_id]
    if mi["until"] is None:
        return True
    if time.time() < mi["until"]:
        return True
    del MUTE_STORAGE[chat_id]
    return False

def set_mute(chat_id, minutes):
    if minutes is None:
        MUTE_STORAGE[chat_id] = {"until": None}
    else:
        MUTE_STORAGE[chat_id] = {"until": time.time() + minutes * 60}

def clear_mute(chat_id):
    MUTE_STORAGE.pop(chat_id, None)

def is_antimat(chat_id):
    return ANTIMAT_STORAGE.get(chat_id, False)

def set_antimat(chat_id, enabled):
    ANTIMAT_STORAGE[chat_id] = enabled

def contains_bad_words(text):
    if not text:
        return False
    words = re.findall(r'[а-яё]+', text.lower())
    return any(bad in word for word in words for bad in BAD_WORDS)

def parse_command(text):
    text = text.strip()
    to_dm = False
    if text.endswith(" -s"):
        to_dm = True
        text = text[:-3].strip()
    parts = text.split(maxsplit=1)
    cmd = parts[0] if parts else ""
    arg = parts[1].strip() if len(parts) > 1 else ""
    return cmd, arg, to_dm

def is_maintenance():
    global MAINTENANCE, MAINTENANCE_UNTIL
    if not MAINTENANCE:
        return False
    if MAINTENANCE_UNTIL and time.time() > MAINTENANCE_UNTIL:
        MAINTENANCE = False
        MAINTENANCE_UNTIL = 0
        return False
    return True

def set_maintenance(enabled, duration_seconds=0, message=None):
    global MAINTENANCE, MAINTENANCE_UNTIL, MAINTENANCE_MESSAGE
    MAINTENANCE = enabled
    if message:
        MAINTENANCE_MESSAGE = message
    if enabled and duration_seconds > 0:
        MAINTENANCE_UNTIL = int(time.time()) + duration_seconds
    else:
        MAINTENANCE_UNTIL = 0

def maintenance_remaining():
    if not MAINTENANCE or not MAINTENANCE_UNTIL:
        return 0
    return max(0, MAINTENANCE_UNTIL - int(time.time()))

def parse_duration(s):
    if not s:
        return 0
    s = s.strip().lower()
    pattern = r'(\d+)\s*([hms])'
    matches = re.findall(pattern, s)
    if not matches:
        if s.isdigit():
            return int(s) * 60
        return 0
    total = 0
    for value, unit in matches:
        v = int(value)
        if unit == "h":
            total += v * 3600
        elif unit == "m":
            total += v * 60
        elif unit == "s":
            total += v
    return total

def format_duration(seconds):
    if seconds <= 0:
        return "0s"
    h, rem = divmod(seconds, 3600)
    m, s = divmod(rem, 60)
    parts = []
    if h: parts.append(f"{h}h")
    if m: parts.append(f"{m}m")
    if s and not h: parts.append(f"{s}s")
    return " ".join(parts) if parts else "0s"

# ============================================================
# SUPABASE HELPERS
# ============================================================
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

async def add_ban_supabase(user_id, username, time_str, reason):
    now = datetime.now(ZoneInfo("Europe/Moscow"))
    expires = "forever"
    try:
        if time_str.endswith("m"):
            expires = (now + timedelta(minutes=int(time_str[:-1]))).strftime("%Y-%m-%d %H:%M:%S")
        elif time_str.endswith("h"):
            expires = (now + timedelta(hours=int(time_str[:-1]))).strftime("%Y-%m-%d %H:%M:%S")
        elif time_str.endswith("d"):
            expires = (now + timedelta(days=int(time_str[:-1]))).strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        pass
    return await insert_supabase("bans", {
        "tg_id": user_id,
        "username": username or "",
        "reason": reason,
        "expires_at": expires,
        "banned_at": now.strftime("%Y-%m-%d %H:%M:%S")
    })

async def remove_ban_supabase(user_id):
    if not supabase:
        return False
    try:
        supabase.table("bans").delete().eq("tg_id", user_id).execute()
        return True
    except Exception as e:
        logger.error("Remove ban: %s", e)
        return False

async def get_active_ban(user_id):
    if not supabase:
        return None
    try:
        res = supabase.table("bans").select("*").eq("tg_id", user_id).order("id", desc=True).limit(1).execute()
        if not res.data:
            return None
        ban = res.data[0]
        exp = ban.get("expires_at")
        if exp and exp != "forever":
            try:
                exp_dt = datetime.fromisoformat(str(exp).replace("Z", ""))
                if exp_dt <= datetime.now(ZoneInfo("Europe/Moscow")).replace(tzinfo=None):
                    return None
            except Exception:
                pass
        return ban
    except Exception as e:
        logger.error("get_active_ban: %s", e)
        return None

# ============================================================
# AI
# ============================================================
async def ai_chat(messages, max_tokens=400):
    if not GROQ_API_KEY:
        return None
    try:
        async with aiohttp.ClientSession() as session:
            async with session.post(GROQ_URL,
                headers={"Authorization": f"Bearer {GROQ_API_KEY}", "Content-Type": "application/json"},
                json={"model": GROQ_MODEL, "messages": messages, "max_tokens": max_tokens},
                timeout=aiohttp.ClientTimeout(total=30)) as resp:
                if resp.status != 200:
                    return None
                data = await resp.json()
                return data["choices"][0]["message"]["content"]
    except Exception as e:
        logger.error("AI error: %s", e)
        return None

# ============================================================
# HTTP API
# ============================================================
async def handle_health(request):
    return aiohttp_web.json_response({"status": "online"})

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
        return aiohttp_web.json_response({"result": f"Команда принята: {cmd}"})
    except Exception as e:
        return aiohttp_web.json_response({"error": str(e)}, status=500)

async def handle_devai(request):
    token = request.headers.get("X-App-Token", "")
    if APP_TOKEN and token != APP_TOKEN:
        return aiohttp_web.json_response({"error": "Unauthorized"}, status=401)
    try:
        data = await request.json()
        msg = data.get("message", "").strip()
        if not msg:
            return aiohttp_web.json_response({"error": "Пустое сообщение"}, status=400)
        messages = [
            {"role": "system", "content": DEV_SYSTEM_PROMPT},
            {"role": "user", "content": msg},
        ]
        reply = await ai_chat(messages, max_tokens=600)
        if not reply:
            return aiohttp_web.json_response({"error": "Dev AI недоступен"}, status=502)
        return aiohttp_web.json_response({"result": reply, "text": reply, "status": "ok"})
    except Exception as e:
        return aiohttp_web.json_response({"error": str(e)}, status=500)

async def start_http():
    app = aiohttp_web.Application()
    app.router.add_get("/health", handle_health)
    app.router.add_get("/", handle_health)
    app.router.add_post("/api/ping", handle_ping)
    app.router.add_post("/api/users", handle_users)
    app.router.add_post("/api/command", handle_command)
    app.router.add_post("/api/devai", handle_devai)
    runner = aiohttp_web.AppRunner(app)
    await runner.setup()
    site = aiohttp_web.TCPSite(runner, "0.0.0.0", 8080)
    await site.start()
    logger.info("HTTP API on port 8080")

# ============================================================
# BUSINESS COMMANDS
# ============================================================
async def send_reply(bot, chat_id, text, bc_id, to_dm, parse_mode="HTML"):
    try:
        kw = {"chat_id": chat_id, "text": text, "parse_mode": parse_mode}
        if not to_dm and bc_id:
            kw["business_connection_id"] = bc_id
        await bot.send_message(**kw)
    except Exception as e:
        logger.error("send_reply: %s", e)

async def cmd_me(message, bot, bc_id, reply_chat_id, to_dm):
    u = message.from_user
    txt = (f"<b>Me</b>\n<blockquote>"
           f"ID: {u.id}\nUsername: @{u.username or '—'}\nName: {u.first_name or ''} {u.last_name or ''}"
           f"</blockquote>")
    await send_reply(bot, reply_chat_id, txt, bc_id, to_dm)

async def cmd_ping(message, bot, bc_id, reply_chat_id, to_dm):
    api_ping = -1
    try:
        start = time.time()
        await bot.get_me()
        api_ping = int((time.time() - start) * 1000)
    except Exception:
        pass
    status = "online" if api_ping >= 0 else "offline"
    txt = f"<b>🏓 Ping</b>\n<blockquote>API: {api_ping}ms\nStatus: {status}</blockquote>"
    await send_reply(bot, reply_chat_id, txt, bc_id, to_dm)

async def cmd_id(message, bot, bc_id, reply_chat_id, to_dm):
    await send_reply(bot, reply_chat_id,
        f"<b>ID</b>\n<blockquote>User: {message.from_user.id}\nChat: {message.chat.id}</blockquote>",
        bc_id, to_dm)

async def cmd_data(message, bot, bc_id, reply_chat_id, to_dm):
    now = datetime.now(ZoneInfo("Europe/Moscow"))
    await send_reply(bot, reply_chat_id, f"<b>📅 Дата</b>\n<blockquote>{now.strftime('%d.%m.%Y %H:%M')} MSK</blockquote>", bc_id, to_dm)

async def cmd_mute(message, bot, bc_id, reply_chat_id, to_dm, arg):
    m = None
    if arg:
        try: m = int(arg)
        except: m = None
    set_mute(message.chat.id, m)
    txt = f"🔇 <b>Мут</b>\n<blockquote>На {m} мин.</blockquote>" if m else "🔇 <b>Мут бессрочно</b>"
    await send_reply(bot, reply_chat_id, txt, bc_id, to_dm)

async def cmd_unmute(message, bot, bc_id, reply_chat_id, to_dm):
    clear_mute(message.chat.id)
    await send_reply(bot, reply_chat_id, "🔊 <b>Мут выключен</b>", bc_id, to_dm)

async def cmd_antimat(message, bot, bc_id, reply_chat_id, to_dm, arg):
    a = arg.lower().strip()
    if a == "on":
        set_antimat(message.chat.id, True)
        await send_reply(bot, reply_chat_id, "🛡 <b>Антимат вкл</b>", bc_id, to_dm)
    elif a == "off":
        set_antimat(message.chat.id, False)
        await send_reply(bot, reply_chat_id, "🛡 <b>Антимат выкл</b>", bc_id, to_dm)

async def cmd_ban(message, bot, bc_id, reply_chat_id, to_dm, arg):
    p = arg.split(maxsplit=2)
    if not p or not p[0]:
        await send_reply(bot, reply_chat_id, "❌ .ban (ID) (time) (reason)", bc_id, to_dm)
        return
    target = p[0]
    ts = p[1] if len(p) > 1 else "forever"
    reason = p[2] if len(p) > 2 else "не указана"
    try:
        tid = int(target)
    except ValueError:
        await send_reply(bot, reply_chat_id, f"❌ Не найден {target}", bc_id, to_dm)
        return
    ok = await add_ban_supabase(tid, target.lstrip("@"), ts, reason)
    txt = f"🚫 <b>Забанен</b>\n<blockquote>ID: {tid}\nTime: {ts}\nReason: {reason}</blockquote>" if ok else "❌ Ошибка"
    await send_reply(bot, reply_chat_id, txt, bc_id, to_dm)

async def cmd_unban(message, bot, bc_id, reply_chat_id, to_dm, arg):
    target = arg.strip().lstrip("@")
    if not target:
        await send_reply(bot, reply_chat_id, "❌ .unban (ID)", bc_id, to_dm)
        return
    try:
        tid = int(target)
    except ValueError:
        await send_reply(bot, reply_chat_id, "❌ Неверный ID", bc_id, to_dm)
        return
    ok = await remove_ban_supabase(tid)
    txt = f"✅ <b>Разбанен</b>\n<blockquote>ID: {tid}</blockquote>" if ok else "❌ Ошибка"
    await send_reply(bot, reply_chat_id, txt, bc_id, to_dm)

async def cmd_checkban(message, bot, bc_id, reply_chat_id, to_dm, arg):
    if not arg:
        await send_reply(bot, reply_chat_id, "❌ .checkban (ID)", bc_id, to_dm)
        return
    try:
        tid = int(arg.strip())
    except ValueError:
        await send_reply(bot, reply_chat_id, "❌ Неверный ID", bc_id, to_dm)
        return
    ban = await get_active_ban(tid)
    if ban:
        txt = f"🔰 <b>В бане</b>\n<blockquote>ID: {ban.get('tg_id')}\nReason: {ban.get('reason')}\nДо: {ban.get('expires_at')}</blockquote>"
    else:
        txt = f"🔰 <b>Не в бане</b>\n<blockquote>ID: {tid}</blockquote>"
    await send_reply(bot, reply_chat_id, txt, bc_id, to_dm)

async def cmd_banlist(message, bot, bc_id, reply_chat_id, to_dm, arg):
    bans = await query_supabase("bans", limit=20)
    if not bans:
        await send_reply(bot, reply_chat_id, "📋 Бан-лист пуст", bc_id, to_dm)
        return
    lines = [f"{i+1}. ID: {b.get('tg_id')}, @{b.get('username', 'нет')} ({b.get('expires_at', 'forever')})" for i, b in enumerate(bans)]
    await send_reply(bot, reply_chat_id, "📋 <b>Бан-лист</b>\n<blockquote>" + "\n".join(lines) + "</blockquote>", bc_id, to_dm)

async def cmd_idlist(message, bot, bc_id, reply_chat_id, to_dm, arg):
    if not USER_DATABASE:
        await send_reply(bot, reply_chat_id, "📋 Список пуст", bc_id, to_dm)
        return
    lines = [f"{i+1}. ID: {uid}, @{info['username'] or 'нет'}" for i, (uid, info) in enumerate(list(USER_DATABASE.items())[:20])]
    await send_reply(bot, reply_chat_id, "🔢 <b>Пользователи</b>\n<blockquote>" + "\n".join(lines) + "</blockquote>", bc_id, to_dm)

async def cmd_whois(message, bot, bc_id, reply_chat_id, to_dm, arg):
    result = await lookup_ip_info(arg)
    await send_reply(bot, reply_chat_id, result, bc_id, to_dm)

async def lookup_ip_info(target):
    target = (target or "").strip()
    if not target:
        return "❌ whois <IP или домен>"
    try:
        import ipaddress
        ipaddress.ip_address(target)
        ip = target
    except ValueError:
        try:
            infos = await asyncio.get_running_loop().getaddrinfo(target, None)
            ip = infos[0][4][0]
        except Exception:
            return f"❌ Домен не найден: {target}"
    try:
        async with aiohttp.ClientSession() as session:
            url = f"http://ip-api.com/json/{ip}?fields=status,message,country,countryCode,city,lat,lon,isp,mobile,proxy,hosting"
            async with session.get(url, timeout=aiohttp.ClientTimeout(total=10)) as resp:
                data = await resp.json(content_type=None)
    except Exception as e:
        return f"❌ Ошибка: {e}"
    if data.get("status") != "success":
        return f"❌ {data.get('message', 'IP не найден')}"
    yn = lambda v: "True" if v else "False"
    return (
        f"<b>WHOIS: {target}</b>\n"
        f"<blockquote>IP: {ip}</blockquote>\n"
        f"<blockquote>Страна: {data.get('country', '?')} ({data.get('countryCode', '?')})</blockquote>\n"
        f"<blockquote>Город: {data.get('city', '?')}</blockquote>\n"
        f"<blockquote>Координаты: {data.get('lat', 0)}, {data.get('lon', 0)}</blockquote>\n"
        f"<blockquote>Провайдер: {data.get('isp', '?')}</blockquote>\n"
        f"<blockquote>Мобильная: {yn(data.get('mobile'))}</blockquote>\n"
        f"<blockquote>Прокси/VPN: {yn(data.get('proxy'))}</blockquote>\n"
        f"<blockquote>Хостинг: {yn(data.get('hosting'))}</blockquote>"
    )

async def cmd_ai(message, bot, bc_id, reply_chat_id, to_dm, arg):
    if not arg:
        await send_reply(bot, reply_chat_id, "❌ .ai <вопрос>", bc_id, to_dm)
        return
    messages = [{"role": "system", "content": AI_SYSTEM_PROMPT}, {"role": "user", "content": arg}]
    reply = await ai_chat(messages)
    await send_reply(bot, reply_chat_id, reply or "AI недоступен", bc_id, to_dm)

async def cmd_maintenance(message, bot, bc_id, reply_chat_id, to_dm, arg):
    parts = arg.split(maxsplit=2)
    if not parts or not parts[0]:
        if is_maintenance():
            rem = maintenance_remaining()
            rem_str = format_duration(rem) if rem else "бессрочно"
            await send_reply(bot, reply_chat_id, f"🔧 <b>Тех. работы ВКЛ</b>\n<blockquote>Осталось: {rem_str}</blockquote>", bc_id, to_dm)
        else:
            await send_reply(bot, reply_chat_id, "✅ <b>Тех. работы ВЫКЛ</b>", bc_id, to_dm)
        return
    action = parts[0].lower()
    if action == "on":
        duration = parse_duration(parts[1]) if len(parts) > 1 else 0
        msg = parts[2] if len(parts) > 2 else None
        set_maintenance(True, duration, msg)
        dur_str = format_duration(duration) if duration else "бессрочно"
        await send_reply(bot, reply_chat_id, f"🔧 <b>Тех. работы включены</b>\n<blockquote>Длительность: {dur_str}</blockquote>", bc_id, to_dm)
    elif action == "off":
        set_maintenance(False)
        await send_reply(bot, reply_chat_id, "✅ <b>Тех. работы выключены</b>", bc_id, to_dm)

async def handle_business_message(message, bot):
    if message.from_user is None:
        return
    if is_maintenance() and message.from_user.id != OWNER_ID:
        try:
            await bot.delete_business_messages(business_connection_id=message.business_connection_id, message_ids=[message.message_id])
        except Exception:
            pass
        return

    chat_id = message.chat.id
    message_id = message.message_id
    sender_id = message.from_user.id
    text = message.text or ""
    bc_id = message.business_connection_id

    USER_DATABASE[sender_id] = {"username": message.from_user.username or "", "last_seen": time.time()}

    ban = await get_active_ban(sender_id)
    if ban and sender_id != OWNER_ID:
        return

    if text:
        store_message(chat_id, message_id, text, sender_id)

    if is_antimat(chat_id) and sender_id != OWNER_ID and text and contains_bad_words(text):
        try:
            await bot.delete_business_messages(business_connection_id=bc_id, message_ids=[message_id])
        except Exception:
            pass
        return

    if is_muted(chat_id) and sender_id != OWNER_ID:
        try:
            await bot.delete_business_messages(business_connection_id=bc_id, message_ids=[message_id])
        except Exception:
            pass
        return

    if sender_id != OWNER_ID or not bc_id:
        return

    if not text.startswith("."):
        return

    cmd, arg, to_dm = parse_command(text)
    try:
        await bot.delete_business_messages(business_connection_id=bc_id, message_ids=[message_id])
    except Exception:
        pass

    reply_chat_id = OWNER_ID if to_dm else chat_id

    if cmd == ".me":
        await cmd_me(message, bot, bc_id, reply_chat_id, to_dm)
    elif cmd == ".ping":
        await cmd_ping(message, bot, bc_id, reply_chat_id, to_dm)
    elif cmd == ".id":
        await cmd_id(message, bot, bc_id, reply_chat_id, to_dm)
    elif cmd == ".data":
        await cmd_data(message, bot, bc_id, reply_chat_id, to_dm)
    elif cmd == ".mute":
        await cmd_mute(message, bot, bc_id, reply_chat_id, to_dm, arg)
    elif cmd == ".unmute":
        await cmd_unmute(message, bot, bc_id, reply_chat_id, to_dm)
    elif cmd == ".antimat":
        await cmd_antimat(message, bot, bc_id, reply_chat_id, to_dm, arg)
    elif cmd == ".ban":
        await cmd_ban(message, bot, bc_id, reply_chat_id, to_dm, arg)
    elif cmd == ".unban":
        await cmd_unban(message, bot, bc_id, reply_chat_id, to_dm, arg)
    elif cmd == ".checkban":
        await cmd_checkban(message, bot, bc_id, reply_chat_id, to_dm, arg)
    elif cmd == ".banlist":
        await cmd_banlist(message, bot, bc_id, reply_chat_id, to_dm, arg)
    elif cmd == ".idlist":
        await cmd_idlist(message, bot, bc_id, reply_chat_id, to_dm, arg)
    elif cmd == ".whois":
        await cmd_whois(message, bot, bc_id, reply_chat_id, to_dm, arg)
    elif cmd == ".ai":
        await cmd_ai(message, bot, bc_id, reply_chat_id, to_dm, arg)
    elif cmd in (".tex", ".maintenance"):
        await cmd_maintenance(message, bot, bc_id, reply_chat_id, to_dm, arg)
    else:
        await send_reply(bot, reply_chat_id, f"Команда: {cmd} {arg}", bc_id, to_dm)

# ============================================================
# DISPATCHER
# ============================================================
dp = Dispatcher()

@dp.business_connection()
async def on_bc(conn: BusinessConnection):
    global LAST_BUSINESS_CONNECTION_ID
    LAST_BUSINESS_CONNECTION_ID = conn.id
    logger.info("BC: %s", conn.id)

@dp.business_message()
async def on_bm(msg: Message):
    await handle_business_message(msg, bot)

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

bot = None

async def main():
    global bot
    asyncio.create_task(start_http())
    bot = Bot(token=BOT_TOKEN)
    logger.info("🚀 Запуск polling...")
    await dp.start_polling(bot, allowed_updates=["business_message", "business_connection", "message"])

if __name__ == "__main__":
    asyncio.run(main())
