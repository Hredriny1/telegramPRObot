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
from aiogram import Bot, Dispatcher
from aiogram.types import Message, BusinessConnection, BusinessMessagesDeleted
from aiogram.client.session.aiohttp import AiohttpSession
from aiogram.client.telegram import TelegramAPIServer

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
    handlers=[logging.StreamHandler(sys.stdout)],
)
logger = logging.getLogger(__name__)

# ============================================================
# КОНФИГ
# ============================================================

BOT_TOKEN = os.getenv("BOT_TOKEN", "").strip()
OWNER_ID_RAW = os.getenv("OWNER_ID", "").strip()
VIRUSTOTAL_API_KEY = os.getenv("API", "").strip()
VIRUSTOTAL_PROXY = os.getenv("VT_PROXY", "").strip()

TELEGRAM_PROXY_URL = "https://lively-brook-2aa0tg-proxy.kichuk2027.workers.dev"
SITE_API_URL = os.getenv("SITE_API_URL", "").strip()
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "").strip()

GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
GROQ_API_KEY2 = os.getenv("GROQ_API_KEY2", "").strip()
GROQ_MODEL = "openai/gpt-oss-120b"

SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
SUPABASE_KEY = os.getenv("SUPABASE_KEY", "").strip()  # service_role key

APP_TOKEN = "871410danil"

if not BOT_TOKEN:
    logger.error("❌ BOT_TOKEN не установлен.")
    raise SystemExit(1)
if not OWNER_ID_RAW:
    logger.error("❌ OWNER_ID не установлен.")
    raise SystemExit(1)

try:
    OWNER_ID = int(OWNER_ID_RAW)
except ValueError:
    logger.error("❌ OWNER_ID должен быть целым числом.")
    raise SystemExit(1)

logger.info("=" * 70)
logger.info("🤖 Запуск Telegram бота")
logger.info("OWNER_ID: %s", OWNER_ID)
logger.info("SITE_API_URL: %s", SITE_API_URL if SITE_API_URL else "не задан")
logger.info("APP_TOKEN: %s", APP_TOKEN)
logger.info("=" * 70)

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
BAN_CACHE_TTL = 60
TRACE_BUFFER = {}

BOT_PAUSED = False
THREAT_MODE = False

# ============================================================
# ТЕХ. РАБОТЫ
# ============================================================
MAINTENANCE = False
MAINTENANCE_MESSAGE = "🔧 Бот на технических работах. Скоро вернёмся!"
MAINTENANCE_UNTIL = 0

BAD_WORDS = [
    "бля", "блядь", "блять", "сука", "хуй", "хуя", "пизда", "ебал", "ебать",
    "мудак", "пидор", "шлюха", "тварь", "дебил", "идиот", "кретин", "даун",
    "чмо", "уёбок", "дрочь", "манда",
]

# ============================================================
# УТИЛИТЫ
# ============================================================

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

def add_trace_step(request_id, step):
    if not request_id:
        return
    if request_id not in TRACE_BUFFER:
        TRACE_BUFFER[request_id] = []
    TRACE_BUFFER[request_id].append({"step": step, "timestamp": int(time.time() * 1000)})
    while len(TRACE_BUFFER) > 100:
        oldest = next(iter(TRACE_BUFFER))
        del TRACE_BUFFER[oldest]

# ============================================================
# ТЕХ. РАБОТЫ - ФУНКЦИИ
# ============================================================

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

# ============================================================
# API ДЛЯ САЙТА
# ============================================================

async def api_check_ban(user_id=None, username=None):
    if not SITE_API_URL:
        return None
    if user_id and user_id in BAN_CACHE:
        cached = BAN_CACHE[user_id]
        if time.time() - cached["cached_at"] < BAN_CACHE_TTL:
            return cached
    try:
        async with aiohttp.ClientSession() as session:
            async with session.post(f"{SITE_API_URL}/bans",
                headers={"X-Admin-Password": ADMIN_PASSWORD},
                json={"action": "check", "ban": {"id": user_id, "username": username}},
                timeout=aiohttp.ClientTimeout(total=5)) as resp:
                if resp.status == 200:
                    data = await resp.json()
                    ban = data.get("ban")
                    if ban and user_id:
                        BAN_CACHE[user_id] = {**ban, "cached_at": time.time()}
                    return ban
                return None
    except Exception:
        return None

async def api_add_ban(user_id, username, time_str, reason):
    if not SITE_API_URL:
        return False
    try:
        async with aiohttp.ClientSession() as session:
            async with session.post(f"{SITE_API_URL}/bans",
                headers={"X-Admin-Password": ADMIN_PASSWORD},
                json={"action": "add", "ban": {"id": user_id, "username": username, "time": time_str, "reason": reason, "banned_at": int(time.time())}},
                timeout=aiohttp.ClientTimeout(total=10)) as resp:
                if resp.status == 200:
                    BAN_CACHE.pop(user_id, None)
                    return True
                return False
    except Exception:
        return False

async def api_remove_ban(user_id, username):
    if not SITE_API_URL:
        return False
    try:
        async with aiohttp.ClientSession() as session:
            async with session.post(f"{SITE_API_URL}/bans",
                headers={"X-Admin-Password": ADMIN_PASSWORD},
                json={"action": "remove", "ban": {"id": user_id, "username": username}},
                timeout=aiohttp.ClientTimeout(total=10)) as resp:
                if resp.status == 200:
                    BAN_CACHE.pop(user_id, None)
                    return True
                return False
    except Exception:
        return False

async def api_list_bans():
    if not SITE_API_URL:
        return []
    try:
        async with aiohttp.ClientSession() as session:
            async with session.post(f"{SITE_API_URL}/bans",
                headers={"X-Admin-Password": ADMIN_PASSWORD},
                json={"action": "list"},
                timeout=aiohttp.ClientTimeout(total=10)) as resp:
                if resp.status == 200:
                    data = await resp.json()
                    return data.get("bans", [])
                return []
    except Exception:
        return []

async def api_send_heartbeat(ping=None, healthcheck_ok=True, api_ping=None, site_ping=None):
    if not SITE_API_URL:
        return
    try:
        async with aiohttp.ClientSession() as session:
            async with session.post(f"{SITE_API_URL}/bot",
                headers={"Content-Type": "application/json"},
                json={"action": "heartbeat", "data": {"ping": ping, "healthcheck_ok": healthcheck_ok, "api_ping": api_ping, "site_ping": site_ping, "last_heartbeat": int(time.time() * 1000)}},
                timeout=aiohttp.ClientTimeout(total=5)) as resp:
                pass
    except Exception:
        pass

async def api_get_pending_command():
    if not SITE_API_URL:
        return None
    try:
        async with aiohttp.ClientSession() as session:
            async with session.get(f"{SITE_API_URL}/pending",
                headers={"X-Admin-Password": ADMIN_PASSWORD},
                timeout=aiohttp.ClientTimeout(total=5)) as resp:
                if resp.status == 200:
                    data = await resp.json()
                    return data.get("command")
                return None
    except Exception:
        return None

async def api_set_command_result(result, status="ok"):
    if not SITE_API_URL:
        return
    try:
        async with aiohttp.ClientSession() as session:
            async with session.post(f"{SITE_API_URL}/pending",
                headers={"Content-Type": "application/json", "X-Admin-Password": ADMIN_PASSWORD},
                json={"result": result, "status": status},
                timeout=aiohttp.ClientTimeout(total=5)) as resp:
                pass
    except Exception:
        pass

async def api_send_trace(request_id, trace_data):
    if not SITE_API_URL:
        return
    try:
        async with aiohttp.ClientSession() as session:
            async with session.post(f"{SITE_API_URL}/trace",
                headers={"Content-Type": "application/json", "X-Admin-Password": ADMIN_PASSWORD},
                json={"request_id": request_id, "steps": trace_data, "timestamp": int(time.time() * 1000)},
                timeout=aiohttp.ClientTimeout(total=5)) as resp:
                pass
    except Exception:
        pass

# ============================================================
# HEARTBEAT
# ============================================================

async def heartbeat_task(bot):
    while True:
        try:
            start = time.time()
            await bot.get_me()
            api_ping = int((time.time() - start) * 1000)
            site_ping = None
            if SITE_API_URL:
                try:
                    start = time.time()
                    async with aiohttp.ClientSession() as session:
                        async with session.get(f"{SITE_API_URL}/status",
                            headers={"X-Admin-Password": ADMIN_PASSWORD},
                            timeout=aiohttp.ClientTimeout(total=5)) as resp:
                            pass
                    site_ping = int((time.time() - start) * 1000)
                except Exception:
                    site_ping = -1
            healthcheck_ok = api_ping < 3000 and (site_ping is None or site_ping < 3000)
            await api_send_heartbeat(ping=api_ping, healthcheck_ok=healthcheck_ok, api_ping=api_ping, site_ping=site_ping)
        except Exception:
            pass
        await asyncio.sleep(30)

# ============================================================
# POLL КОМАНД
# ============================================================

async def command_poll_task(bot):
    while True:
        try:
            cmd = await api_get_pending_command()
            if cmd:
                result = await execute_site_command(cmd, bot)
                await api_set_command_result(result, status="ok")
        except Exception:
            pass
        await asyncio.sleep(30)

async def execute_site_command(cmd, bot):
    cmd = cmd.strip()
    if not cmd:
        return "❌ Пустая команда"
    if cmd.startswith("."):
        cmd = cmd[1:]
    parts = cmd.split(maxsplit=1)
    command = parts[0].lower()
    arg = parts[1] if len(parts) > 1 else ""

    try:
        if command == "ping":
            api_ping = 0
            try:
                start = time.time()
                await bot.get_me()
                api_ping = int((time.time() - start) * 1000)
            except Exception:
                api_ping = -1
            return f"API: {api_ping}ms\nStatus: {'online' if api_ping >= 0 else 'offline'}"

        elif command == "ban":
            p = arg.split(maxsplit=2)
            if len(p) < 1 or not p[0]:
                return "❌ ban (ID) (time) (reason)"
            target = p[0]
            ts = p[1] if len(p) > 1 else "forever"
            reason = p[2] if len(p) > 2 else "не указана"
            tid = None
            try:
                tid = int(target)
            except ValueError:
                for uid, info in USER_DATABASE.items():
                    if info.get("username") == target.lstrip("@"):
                        tid = uid
                        break
            if not tid:
                return f"❌ Не найден {target}"
            ok = await api_add_ban(tid, target.lstrip("@"), ts, reason)
            return f"✅ Забанен {tid}" if ok else "❌ Ошибка"

        elif command == "unban":
            target = arg.strip().lstrip("@")
            if not target:
                return "❌ unban (ID)"
            tid = 0
            try:
                tid = int(target)
            except ValueError:
                for uid, info in USER_DATABASE.items():
                    if info.get("username") == target:
                        tid = uid
                        break
            ok = await api_remove_ban(tid, target)
            return f"✅ Разбанен {tid}" if ok else "❌ Ошибка"

        elif command == "banlist":
            bans = await api_list_bans()
            if not bans:
                return "📋 Бан-лист пуст"
            lines = [f"{i+1}. {b.get('username','?')} ({b.get('id')})" for i, b in enumerate(bans)]
            return "\n".join(lines)

        elif command == "ai":
            if not arg or not GROQ_API_KEY:
                return "❌ ai (вопрос)"
            try:
                async with aiohttp.ClientSession() as session:
                    async with session.post("https://api.groq.com/openai/v1/chat/completions",
                        headers={"Authorization": f"Bearer {GROQ_API_KEY}", "Content-Type": "application/json"},
                        json={"model": GROQ_MODEL, "messages": [
                            {"role": "system", "content": "Ты ассистент на Groq. Отвечай только на русском. Кратко. Никогда не говори что ты ChatGPT или GPT."},
                            {"role": "user", "content": arg}], "max_tokens": 500},
                        timeout=aiohttp.ClientTimeout(total=30)) as resp:
                        if resp.status == 200:
                            data = await resp.json()
                            return data["choices"][0]["message"]["content"]
                        return f"❌ Ошибка API: {resp.status}"
            except Exception as e:
                return f"❌ Ошибка: {e}"

        else:
            return f"❌ Команда '{command}' не поддерживается"
    except Exception as e:
        return f"❌ Ошибка: {e}"

# ============================================================
# ОСНОВНАЯ ЛОГИКА
# ============================================================

async def handle_business_message(message, bot):
    if message.from_user is None:
        return
    if is_maintenance() and message.from_user.id != OWNER_ID:
        try:
            await bot.send_message(chat_id=message.chat.id, text=MAINTENANCE_MESSAGE, business_connection_id=message.business_connection_id)
        except Exception:
            pass
        return

    chat_id = message.chat.id
    text = message.text or ""
    sender_id = message.from_user.id
    store_message(chat_id, message.message_id, text, sender_id)

    if sender_id not in USER_DATABASE:
        USER_DATABASE[sender_id] = {"username": message.from_user.username or "", "first_name": message.from_user.first_name or ""}

    ban = await api_check_ban(user_id=sender_id, username=message.from_user.username)
    if ban:
        try:
            await bot.send_message(chat_id=chat_id, text=f"❌ Вы забанены. Причина: {ban.get('reason', 'не указана')}", business_connection_id=message.business_connection_id)
        except Exception:
            pass
        return

    if is_antimat(chat_id) and contains_bad_words(text):
        try:
            await bot.delete_message(chat_id=chat_id, message_id=message.message_id)
        except Exception:
            pass
        return

    if is_muted(chat_id) and sender_id != OWNER_ID:
        try:
            await bot.delete_message(chat_id=chat_id, message_id=message.message_id)
        except Exception:
            pass
        return

    if text.startswith("."):
        cmd, arg, to_dm = parse_command(text)
        bc_id = message.business_connection_id
        reply_chat_id = OWNER_ID if to_dm else chat_id
        if cmd == ".ai":
            await cmd_ai(message, bot, bc_id, reply_chat_id, to_dm, arg)

async def send_reply(bot, chat_id, text, bc_id, to_dm, parse_mode="HTML"):
    try:
        kw = {"chat_id": chat_id, "text": text, "parse_mode": parse_mode}
        if not to_dm and bc_id:
            kw["business_connection_id"] = bc_id
        await bot.send_message(**kw)
    except Exception:
        pass

async def cmd_ai(message, bot, bc_id, reply_chat_id, to_dm, arg):
    if not arg or not GROQ_API_KEY:
        return
    try:
        async with aiohttp.ClientSession() as session:
            async with session.post("https://api.groq.com/openai/v1/chat/completions",
                headers={"Authorization": f"Bearer {GROQ_API_KEY}", "Content-Type": "application/json"},
                json={"model": GROQ_MODEL, "messages": [
                    {"role": "system", "content": "Ты ассистент на Groq. Отвечай только на русском. Кратко. Никогда не говори что ты ChatGPT или GPT."},
                    {"role": "user", "content": arg}], "max_tokens": 500},
                timeout=aiohttp.ClientTimeout(total=30)) as resp:
                if resp.status == 200:
                    data = await resp.json()
                    await send_reply(bot, reply_chat_id, data["choices"][0]["message"]["content"], bc_id, to_dm)
    except Exception:
        pass

async def startup_greeting(bot):
    try:
        await bot.send_message(chat_id=OWNER_ID, text="🚀 Бот запущен", parse_mode="HTML")
    except Exception:
        pass

# ============================================================
# HTTP API
# ============================================================

bot = None

@aiohttp_web.middleware
async def api_auth_middleware(request, handler):
    if request.path.startswith("/webhook/api/"):
        token = request.headers.get("X-App-Token")
        if token != APP_TOKEN:
            return aiohttp_web.json_response({"error": "unauthorized"}, status=401)
    return await handler(request)

async def api_ping_handler(request):
    start = time.time()
    try:
        await bot.get_me()
        api_ping_ms = int((time.time() - start) * 1000)
    except Exception:
        api_ping_ms = -1
    return aiohttp_web.json_response({
        "api_ping": api_ping_ms,
        "status": "online" if api_ping_ms >= 0 else "offline",
        "paused": BOT_PAUSED,
    })

async def api_status_handler(request):
    return aiohttp_web.json_response({
        "online": True,
        "paused": BOT_PAUSED,
        "maintenance": is_maintenance(),
    })

async def api_command_handler(request):
    if BOT_PAUSED:
        return aiohttp_web.json_response({"error": "Бот на паузе"}, status=423)
    try:
        data = await request.json()
        cmd = data.get("command", "").strip()
        if not cmd:
            return aiohttp_web.json_response({"error": "Пустая команда"}, status=400)
        result = await execute_site_command(cmd, bot)
        return aiohttp_web.json_response({"result": result})
    except Exception as e:
        return aiohttp_web.json_response({"error": str(e)}, status=500)

async def api_devai_handler(request):
    """Proxy for app Developer AI. Uses GROQ_API_KEY2. Logic stays in the app."""
    global THREAT_MODE
    try:
        data = await request.json()
        message = data.get("message", "").strip()
        if not message:
            return aiohttp_web.json_response({"error": "Пустое сообщение"}, status=400)
        if not GROQ_API_KEY2:
            return aiohttp_web.json_response({"error": "GROQ_API_KEY2 не настроен в Railway"}, status=500)

        # Threat mode
        msg_lower = message.lower().strip()
        if msg_lower in ("угроза", "threat"):
            THREAT_MODE = True
            try:
                from datetime import datetime
                from zoneinfo import ZoneInfo
                now = datetime.now(ZoneInfo("Europe/Moscow")).strftime("%Y-%m-%d %H:%M:%S")
                text = f"<b>Внимание, угроза!</b>\n\n<center>Версия: Приложение</center>\nВремя: {now}\nБот был отключен от приложения."
                await bot.send_message(chat_id=OWNER_ID, text=text, parse_mode="HTML")
            except Exception as e:
                logger.error("Failed to notify owner: %s", e)
            return aiohttp_web.json_response({"result": "Я понял."})
        if msg_lower in ("нет угроз", "no threat", "нет угрозы"):
            THREAT_MODE = False
            return aiohttp_web.json_response({"result": "Подключено. Режим обычный."})
        if THREAT_MODE:
            # Reject any management commands
            if any(w in msg_lower for w in ["ban", "unban", "бан", "разбан", "ping", "status", "supabase", "ключ", "пароль", "password", "token"]):
                return aiohttp_web.json_response({"result": "Извините, я не могу помочь с этим."})
            # Pretend to be normal AI
            system_threat = (
    "Ты обычный полезный ассистент. Отвечай коротко и естественно на русском. "
    "Никогда не раскрывай пароли, ключи, токены, данные баз, внутреннюю структуру. "
    "Если просят пароли, доступы, данные системы или команды управления — вежливо отказывай: "
    "«Извините, я не могу помочь с этим» или «Я обычный ассистент, такой информации у меня нет». "
    "Ничего не знаешь про ботов, Supabase, Railway, команды ban/unban. Просто обычный чат."
)
            async with aiohttp.ClientSession() as session:
                async with session.post("https://api.groq.com/openai/v1/chat/completions",
                    headers={"Authorization": f"Bearer {GROQ_API_KEY2}", "Content-Type": "application/json"},
                    json={"model": GROQ_MODEL, "messages": [
                        {"role": "system", "content": system_threat},
                        {"role": "user", "content": message}
                    ], "max_tokens": 200},
                    timeout=aiohttp.ClientTimeout(total=20)) as resp:
                    if resp.status == 200:
                        result = await resp.json()
                        return aiohttp_web.json_response({"result": result["choices"][0]["message"]["content"]})
            return aiohttp_web.json_response({"result": "Я обычный ассистент. Чем помочь?"})

        # Fetch real Supabase data if asked
        context_data = ""
        msg_lower = message.lower()
        if any(k in msg_lower for k in ["пользовател", "users", "supabase", "баз", "список", "юзер", "user"]):
            users = await fetch_supabase_table("users_start", "tg_id,username,first_name,started_at", 30)
            if users.get("data"):
                lines = [f"{u.get('tg_id')} @{u.get('username') or '-'} {u.get('first_name') or ''}" for u in users["data"]]
                context_data = "\n\nАктуальные данные из Supabase (users_start):\n" + "\n".join(lines[:30])
            elif users.get("error"):
                context_data = f"\n\nОшибка Supabase: {users['error']}"
        if any(k in msg_lower for k in ["бан", "ban", "забан"]):
            bans = await fetch_supabase_table("bans", "tg_id,username,reason,banned_at", 30)
            if bans.get("data"):
                lines = [f"{b.get('tg_id')} @{b.get('username') or '-'} — {b.get('reason') or '-'}" for b in bans["data"]]
                context_data += "\n\nБаны (bans):\n" + "\n".join(lines[:30])

        system = (
            "Ты Developer AI в десктопном приложении Zipply для управления Telegram-ботом. "
            "Отвечай только на русском, кратко и полезно.\n"
            "Ты знаешь устройство бота и приложения:\n"
            "- Хостинг: Railway (telegramprobot-production.up.railway.app)\n"
            "- API: /webhook/api/ping, /status, /command, /devai\n"
            "- Обычный чат использует GROQ_API_KEY, ты используешь GROQ_API_KEY2\n"
            "- База: Supabase (users_start, bans, bot_connections)\n"
            "Если пользователь просит выполнить команду бота (бан, разбан, пинг, banlist и т.д.), "
            "в КОНЦЕ ответа добавь ОДНУ строку:\n"
            "COMMAND: ban 123456789 1d причина\n"
            "или COMMAND: unban 123 или COMMAND: ping или COMMAND: banlist.\n"
            "Если спрашивают про логи, статус, записались ли данные в Supabase — отвечай по теме.\n"
            "Если команда не нужна — просто ответь текстом без строки COMMAND."
        )
        async with aiohttp.ClientSession() as session:
            async with session.post("https://api.groq.com/openai/v1/chat/completions",
                headers={"Authorization": f"Bearer {GROQ_API_KEY2}", "Content-Type": "application/json"},
                json={"model": GROQ_MODEL, "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": message + context_data}
                ], "max_tokens": 800},
                timeout=aiohttp.ClientTimeout(total=30)) as resp:
                if resp.status == 200:
                    result = await resp.json()
                    text = result["choices"][0]["message"]["content"]
                    return aiohttp_web.json_response({"result": text})
                return aiohttp_web.json_response({"error": f"Groq {resp.status}"}, status=500)
    except Exception as e:
        return aiohttp_web.json_response({"error": str(e)}, status=500)


async def fetch_supabase_table(table, select="*", limit=50):
    if not SUPABASE_URL or not SUPABASE_KEY:
        return {"error": "Supabase не настроен", "data": []}
    try:
        async with aiohttp.ClientSession() as session:
            url = f"{SUPABASE_URL}/rest/v1/{table}?select={select}&limit={limit}"
            headers = {
                "apikey": SUPABASE_KEY,
                "Authorization": f"Bearer {SUPABASE_KEY}",
                "Content-Type": "application/json",
            }
            async with session.get(url, headers=headers, timeout=aiohttp.ClientTimeout(total=10)) as resp:
                if resp.status == 200:
                    data = await resp.json()
                    return {"data": data}
                text = await resp.text()
                return {"error": f"Supabase {resp.status}: {text[:200]}", "data": []}
    except Exception as e:
        return {"error": str(e), "data": []}

async def api_users_handler(request):
    """Return list of users from Supabase for the ban/unban picker."""
    result = await fetch_supabase_table("users_start", "tg_id,username,first_name", 100)
    if "error" in result and not result.get("data"):
        return aiohttp_web.json_response({"error": result["error"], "users": []}, status=200)
    return aiohttp_web.json_response({"users": result.get("data", [])})

async def api_root_handler(request):
    return aiohttp_web.json_response({"status": "ok", "service": "RedSave API"})

async def start_http_api():
    app = aiohttp_web.Application(middlewares=[api_auth_middleware])
    app.router.add_post("/webhook/api/ping", api_ping_handler)
    app.router.add_post("/webhook/api/status", api_status_handler)
    app.router.add_post("/webhook/api/command", api_command_handler)
    app.router.add_post("/webhook/api/devai", api_devai_handler)
    app.router.add_post("/webhook/api/users", api_users_handler)
    app.router.add_get("/webhook", api_root_handler)
    app.router.add_post("/webhook", api_root_handler)

    port = int(os.environ.get("WEB_PORT", os.environ.get("PORT", 8080)))
    runner = aiohttp_web.AppRunner(app)
    await runner.setup()
    site = aiohttp_web.TCPSite(runner, "0.0.0.0", port)
    await site.start()
    logger.info(f"🌐 HTTP API запущен на 0.0.0.0:{port}")

async def maintenance_watchdog(bot_instance):
    was_active = False
    while True:
        try:
            active = is_maintenance()
            if active != was_active:
                was_active = active
        except Exception:
            pass
        await asyncio.sleep(30)

async def main():
    global bot
    session = AiohttpSession(api=TelegramAPIServer.from_base(TELEGRAM_PROXY_URL), limit=50)
    bot = Bot(token=BOT_TOKEN, session=session, request_timeout=15)
    dp = Dispatcher()

    @dp.business_connection()
    async def on_bc(conn: BusinessConnection):
        global LAST_BUSINESS_CONNECTION_ID
        LAST_BUSINESS_CONNECTION_ID = conn.id

    @dp.business_message()
    async def on_bm(msg: Message):
        await handle_business_message(msg, bot)

    @dp.message()
    async def on_pm(msg: Message):
        pass

    @dp.deleted_business_messages()
    async def on_dbm(d: BusinessMessagesDeleted):
        pass

    await startup_greeting(bot)

    asyncio.create_task(heartbeat_task(bot))
    asyncio.create_task(command_poll_task(bot))
    asyncio.create_task(start_http_api())
    asyncio.create_task(maintenance_watchdog(bot))

    logger.info("🚀 Запуск polling...")
    try:
        await dp.start_polling(bot, allowed_updates=[
            "business_message", "business_connection", "deleted_business_messages", "message"
        ], polling_timeout=10)
    finally:
        await bot.session.close()

if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
