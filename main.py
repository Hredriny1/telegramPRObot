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

# Supabase
SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip()
SUPABASE_KEY = os.getenv("SUPABASE_SERVICE_KEY", "").strip()
supabase: Client | None = None
if SUPABASE_URL and SUPABASE_KEY:
    try:
        supabase = create_client(SUPABASE_URL, SUPABASE_KEY)
        logger.info("Supabase client initialized")
    except Exception as e:
        logger.error("Supabase init failed: %s", e)

APP_TOKEN = os.getenv("APP_TOKEN", "").strip()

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

logger.info("● Telegram Bot")
logger.info("  Owner: %s", OWNER_ID)
logger.info("  DB: Supabase")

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

# ============================================================
# RATE LIMITING
# ============================================================
RATE_LIMIT = {}  # user_id -> [timestamps]
RATE_LIMIT_MAX = 10  # max requests
RATE_LIMIT_WINDOW = 60  # seconds

def check_rate_limit(user_id: int) -> bool:
    """Returns True if allowed, False if rate limited."""
    now = time.time()
    if user_id not in RATE_LIMIT:
        RATE_LIMIT[user_id] = []
    # Clean old entries
    RATE_LIMIT[user_id] = [t for t in RATE_LIMIT[user_id] if now - t < RATE_LIMIT_WINDOW]
    if len(RATE_LIMIT[user_id]) >= RATE_LIMIT_MAX:
        return False
    RATE_LIMIT[user_id].append(now)
    return True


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
    """Парсит '1h30m' / '30s' / '5m' / '2h' → секунды."""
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
    """Секунды → '1h 30m' / '5m' / '30s'."""
    if seconds <= 0:
        return "0s"
    h, rem = divmod(seconds, 3600)
    m, s = divmod(rem, 60)
    parts = []
    if h:
        parts.append(f"{h}h")
    if m:
        parts.append(f"{m}m")
    if s and not h:
        parts.append(f"{s}s")
    return " ".join(parts) if parts else "0s"


def is_maintenance():
    global MAINTENANCE, MAINTENANCE_UNTIL
    if not MAINTENANCE:
        return False
    if MAINTENANCE_UNTIL and time.time() > MAINTENANCE_UNTIL:
        MAINTENANCE = False
        MAINTENANCE_UNTIL = 0
        logger.info("✅ Тех. работы завершены (по таймеру)")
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
    if enabled:
        until_str = datetime.fromtimestamp(MAINTENANCE_UNTIL).strftime("%H:%M:%S") if MAINTENANCE_UNTIL else "бессрочно"
        logger.info("🔧 Тех. работы ВКЛючены (до %s)", until_str)
    else:
        logger.info("✅ Тех. работы ВЫКЛючены")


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
    except Exception as e:
        logger.error("❌ check_ban: %s", e)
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
    except Exception as e:
        logger.error("❌ add_ban: %s", e)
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
    except Exception as e:
        logger.error("❌ remove_ban: %s", e)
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
    except Exception as e:
        logger.error("❌ list_bans: %s", e)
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
    except Exception as e:
        logger.warning("⚠️ heartbeat error: %s", e)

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
    last_alert_time = 0
    consecutive_failures = 0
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
            if healthcheck_ok:
                consecutive_failures = 0
            else:
                consecutive_failures += 1
            await api_send_heartbeat(ping=api_ping, healthcheck_ok=healthcheck_ok, api_ping=api_ping, site_ping=site_ping)
        except Exception as e:
            logger.warning("⚠️ heartbeat: %s", e)
        await asyncio.sleep(30)

# ============================================================
# POLL КОМАНД
# ============================================================

async def command_poll_task(bot):
    while True:
        try:
            cmd = await api_get_pending_command()
            if cmd:
                logger.info("📥 Команда из консоли: %s", cmd)
                result = await execute_site_command(cmd, bot)
                await api_set_command_result(result, status="ok")
        except Exception as e:
            logger.error("❌ command_poll: %s", e)
        await asyncio.sleep(30)


IP_API_FIELDS = "status,message,country,countryCode,city,lat,lon,isp,mobile,proxy,hosting"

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
            url = f"http://ip-api.com/json/{ip}?fields={IP_API_FIELDS}"
            async with session.get(url, timeout=aiohttp.ClientTimeout(total=10)) as resp:
                if resp.status != 200:
                    return f"❌ HTTP {resp.status}"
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
            tcp_ping = -1
            try:
                start = time.time()
                reader, writer = await asyncio.open_connection("api.telegram.org", 443)
                tcp_ping = int((time.time() - start) * 1000)
                writer.close()
                await writer.wait_closed()
            except Exception:
                tcp_ping = -1
            try:
                bot_info = await bot.get_me()
                bot_username = f"@{bot_info.username}"
            except Exception:
                bot_username = "неизвестно"
            status = "online" if api_ping >= 0 else "offline"
            return f"API: {api_ping}ms\nTCP: {tcp_ping}ms\nStatus: {status}\nUser: {bot_username}"


        elif command == "whois":
            return await lookup_ip_info(arg)
        elif command == "ban":
            p = arg.split(maxsplit=2)
            if len(p) < 1 or not p[0]:
                return "❌ ban (ID) (время) (причина)"
            target = p[0]
            ts = p[1] if len(p) > 1 else "forever"
            reason = p[2] if len(p) > 2 else "не указана"
            tid = None
            try:
                tid = int(target)
            except ValueError:
                for uid, info in USER_DATABASE.items():
                    if info["username"] == target.lstrip("@"):
                        tid = uid
                        break
            if not tid:
                return "❌ ID не найден"
            existing = await get_active_ban(tid)
            if existing:
                return f"⚠️ {tid} уже в бане\nПричина: {existing.get('reason', '—')}\nДо: {existing.get('expires_at', '—')}"
            ok = await add_ban_supabase(tid, target.lstrip("@"), ts, reason)
            return f"✅ Забанен {tid} до {ts}\nПричина: {reason}" if ok else "❌ Ошибка бана"

        elif command == "unban":
            target = arg.strip().lstrip("@")
            if not target:
                return "❌ unban (ID)"
            tid = 0
            try:
                tid = int(target)
            except ValueError:
                for uid, info in USER_DATABASE.items():
                    if info["username"] == target:
                        tid = uid
                        break
            if not await get_active_ban(tid):
                return f"ℹ️ {tid} не находится в бане"
            ok = await remove_ban_supabase(tid)
            return f"✅ Разбанен {tid}" if ok else "❌ Ошибка"

        elif command == "banlist":
            bans = await query_supabase('bans', limit=20)
            if not bans:
                return "📋 Бан-лист пуст"
            lines = [f"{i+1}. ID: {b.get('id')}, @{b.get('username', 'нет')} ({b.get('time', 'forever')})"
                     for i, b in enumerate(bans[:20])]
            return "📋 Бан-лист:\n" + "\n".join(lines)

        elif command == "idlist":
            if not USER_DATABASE:
                return "📋 Список пуст"
            lines = [f"{i+1}. ID: {uid}, @{info['username'] or 'нет'}"
                     for i, (uid, info) in enumerate(list(USER_DATABASE.items())[:20])]
            return "🔢 Пользователи:\n" + "\n".join(lines)

        elif command == "checkban":
            if not arg:
                return "❌ checkban (ID)"
            t = arg.strip().lstrip("@")
            tid = None
            try:
                tid = int(t)
            except ValueError:
                for uid, info in USER_DATABASE.items():
                    if info["username"] == t:
                        tid = uid
                        break
            ban = await get_active_ban(user_id=tid, username=t)
            if ban:
                return f"🔰 В бане\nID: {ban.get('id')}\nTime: {ban.get('time')}\nReason: {ban.get('reason')}"
            return f"🔰 Не в бане (ID: {tid or t})"

        elif command == "ai":
            if not arg:
                return "❌ ai (вопрос)"
            if not GROQ_API_KEY:
                return "❌ Groq не настроен"
            try:
                async with aiohttp.ClientSession() as session:
                    async with session.post("https://api.groq.com/openai/v1/chat/completions",
                        headers={"Authorization": f"Bearer {GROQ_API_KEY}", "Content-Type": "application/json"},
                        json={"model": GROQ_MODEL, "messages": [
                            {"role": "system", "content": "Отвечай на русском кратко."},
                            {"role": "user", "content": arg}], "max_tokens": 500},
                        timeout=aiohttp.ClientTimeout(total=30)) as resp:
                        if resp.status == 200:
                            data = await resp.json()
                            return data["choices"][0]["message"]["content"]
                        return f"❌ Ошибка API: {resp.status}"
            except Exception as e:
                return f"❌ Ошибка: {e}"

        elif command == "data":
            now = datetime.now(ZoneInfo("Europe/Moscow"))
            return f"📅 {now.strftime('%d.%m.%Y %H:%M')} MSK"

        elif command in ("tex", "maintenance"):
            parts_arg = arg.split(maxsplit=2)
            if not parts_arg or not parts_arg[0]:
                if is_maintenance():
                    rem = maintenance_remaining()
                    rem_str = format_duration(rem) if rem else "бессрочно"
                    return f"🔧 Тех. работы ВКЛ (осталось: {rem_str})"
                return "✅ Тех. работы ВЫКЛ"

            action = parts_arg[0].lower()

            if action == "on":
                duration = 0
                msg = None
                if len(parts_arg) > 1:
                    duration = parse_duration(parts_arg[1])
                if len(parts_arg) > 2:
                    msg = parts_arg[2]
                set_maintenance(True, duration, msg)
                dur_str = format_duration(duration) if duration else "бессрочно"
                try:
                    await bot.send_message(
                        OWNER_ID,
                        f"🔧 <b>Тех. работы включены</b>\n⏱ {dur_str}\n💬 {MAINTENANCE_MESSAGE}",
                        parse_mode="HTML"
                    )
                except Exception:
                    pass
                return f"✅ Тех. работы: {dur_str}"

            elif action == "off":
                set_maintenance(False)
                try:
                    await bot.send_message(OWNER_ID, "✅ <b>Тех. работы выключены</b>", parse_mode="HTML")
                except Exception:
                    pass
                return "✅ Тех. работы выключены"

            return "❌ tex on 1h | tex off | tex"

        elif command == "help":
            return (
                "📖 Команды:\n"
                "  ping          — пинг\n"
                "  ban ID [time] [reason]\n"
                "  unban ID\n"
                "  banlist       — список банов\n"
                "  checkban ID   — проверить бан\n"
                "  idlist        — список пользователей\n"
                "  ai вопрос     — спросить AI\n"
                "  data          — текущее время\n"
                "  tex on 1h     — тех. работы\n"
                "  tex off       — выключить тех. работы\n"
                "  tex           — статус тех. работ\n"
                "  help          — эта справка"
            )

        else:
            return f"❌ Команда '{command}' не поддерживается (help — справка)"
    except Exception as e:
        return f"❌ Ошибка: {e}"

# ============================================================
# ОСНОВНАЯ ЛОГИКА
# ============================================================


async def cmd_whois(message, bot, bc_id, reply_chat_id, to_dm, arg):
    result = await lookup_ip_info(arg)
    await send_reply(bot, reply_chat_id, result, bc_id, to_dm, parse_mode="HTML")

async def handle_business_message(message, bot):
    if message.from_user is None:
        return

    # 🔧 Проверка тех. работ
    if is_maintenance() and message.from_user.id != OWNER_ID:
        try:
            await bot.delete_business_messages(
                business_connection_id=message.business_connection_id,
                message_ids=[message.message_id]
            )
        except Exception:
            pass
        return

    request_id = str(uuid.uuid4())[:8]
    chat_id = message.chat.id
    message_id = message.message_id
    sender_id = message.from_user.id
    text = message.text or ""
    bc_id = message.business_connection_id

    add_trace_step(request_id, f"📥 Сообщение в чате {chat_id}")
    USER_DATABASE[sender_id] = {"username": message.from_user.username or "", "last_seen": time.time()}

    t0 = time.time()
    ban = await get_active_ban(user_id=sender_id)
    add_trace_step(request_id, f"🔍 Проверка бана ({int((time.time()-t0)*1000)}ms)")
    if ban:
        add_trace_step(request_id, "🚫 В бане")
        asyncio.create_task(api_send_trace(request_id, TRACE_BUFFER.get(request_id, [])))
        return

    if text:
        store_message(chat_id, message_id, text, sender_id)

    if is_antimat(chat_id) and sender_id != OWNER_ID and text and contains_bad_words(text):
        try:
            await bot.delete_business_messages(business_connection_id=bc_id, message_ids=[message_id])
            add_trace_step(request_id, "🛡 Антимат: удалено")
        except Exception:
            pass
        asyncio.create_task(api_send_trace(request_id, TRACE_BUFFER.get(request_id, [])))
        return

    if is_muted(chat_id) and sender_id != OWNER_ID:
        try:
            await bot.delete_business_messages(business_connection_id=bc_id, message_ids=[message_id])
            add_trace_step(request_id, "🔇 Мут: удалено")
        except Exception:
            pass
        asyncio.create_task(api_send_trace(request_id, TRACE_BUFFER.get(request_id, [])))
        return

    if sender_id != OWNER_ID or not bc_id:
        add_trace_step(request_id, "✅ Пропущено")
        asyncio.create_task(api_send_trace(request_id, TRACE_BUFFER.get(request_id, [])))
        return

    if not text.startswith("."):
        add_trace_step(request_id, "📝 Сообщение владельца")
        asyncio.create_task(api_send_trace(request_id, TRACE_BUFFER.get(request_id, [])))
        return

    cmd, arg, to_dm = parse_command(text)
    add_trace_step(request_id, f"⌨️ Команда: {cmd}")

    if cmd == ".nomute":
        await cmd_nomute(message, bot, bc_id)
        asyncio.create_task(bot.delete_business_messages(business_connection_id=bc_id, message_ids=[message_id]))
        asyncio.create_task(api_send_trace(request_id, TRACE_BUFFER.get(request_id, [])))
        return
    if cmd == ".unnomute":
        await cmd_unnomute(message, bot, bc_id)
        asyncio.create_task(bot.delete_business_messages(business_connection_id=bc_id, message_ids=[message_id]))
        asyncio.create_task(api_send_trace(request_id, TRACE_BUFFER.get(request_id, [])))
        return

    # Параллельно: удаление команды + отправка ответа
    asyncio.create_task(bot.delete_business_messages(business_connection_id=bc_id, message_ids=[message_id]))
    add_trace_step(request_id, "🗑️ Удалено")

    reply_chat_id = OWNER_ID if to_dm else chat_id

    async def run_cmd():
        if cmd == ".ai":
            await cmd_ai(message, bot, bc_id, reply_chat_id, to_dm, arg)
        elif cmd == ".me":
            await cmd_me(message, bot, bc_id, reply_chat_id, to_dm)
        elif cmd == ".ping":
            await cmd_ping(message, bot, bc_id, reply_chat_id, to_dm)
        elif cmd == ".ban":
            await cmd_ban(message, bot, bc_id, reply_chat_id, to_dm, arg)
        elif cmd == ".unban":
            await cmd_unban(message, bot, bc_id, reply_chat_id, to_dm, arg)
        elif cmd == ".idlist":
            await cmd_idlist(message, bot, bc_id, reply_chat_id, to_dm, arg)
        elif cmd == ".checkban":
            await cmd_checkban(message, bot, bc_id, reply_chat_id, to_dm, arg)
        elif cmd == ".banlist":
            await cmd_banlist(message, bot, bc_id, reply_chat_id, to_dm, arg)
        elif cmd == ".mute":
            await cmd_mute(message, bot, bc_id, reply_chat_id, to_dm, arg)
        elif cmd == ".unmute":
            await cmd_unmute(message, bot, bc_id, reply_chat_id, to_dm)
        elif cmd == ".antimat":
            await cmd_antimat(message, bot, bc_id, reply_chat_id, to_dm, arg)
        elif cmd == ".id":
            await cmd_id(message, bot, bc_id, reply_chat_id, to_dm)
        elif cmd == ".whois":
            await cmd_whois(message, bot, bc_id, reply_chat_id, to_dm, arg)
        elif cmd == ".business":
            await cmd_business(message, bot, bc_id, reply_chat_id, to_dm)
        elif cmd == ".data":
            await cmd_data(message, bot, bc_id, reply_chat_id, to_dm)
        elif cmd in (".tex", ".maintenance"):
            await cmd_maintenance(message, bot, bc_id, reply_chat_id, to_dm, arg)

    asyncio.create_task(run_cmd())
    asyncio.create_task(api_send_trace(request_id, TRACE_BUFFER.get(request_id, [])))

# ============================================================
# КОМАНДЫ
# ============================================================

async def send_reply(bot, chat_id, text, bc_id, to_dm, parse_mode="HTML"):
    try:
        kw = {"chat_id": chat_id, "text": text, "parse_mode": parse_mode}
        if not to_dm and bc_id:
            kw["business_connection_id"] = bc_id
        await bot.send_message(**kw)
    except Exception as e:
        logger.error("send_reply: %s", e)

async def cmd_ai(message, bot, bc_id, reply_chat_id, to_dm, arg):
    if not arg or not GROQ_API_KEY:
        return
    try:
        async with aiohttp.ClientSession() as session:
            async with session.post("https://api.groq.com/openai/v1/chat/completions",
                headers={"Authorization": f"Bearer {GROQ_API_KEY}", "Content-Type": "application/json"},
                json={"model": GROQ_MODEL, "messages": [
                    {"role": "system", "content": "Отвечай только на русском языке. Кратко."},
                    {"role": "user", "content": arg}], "max_tokens": 500},
                timeout=aiohttp.ClientTimeout(total=30)) as resp:
                if resp.status == 200:
                    data = await resp.json()
                    await send_reply(bot, reply_chat_id, data["choices"][0]["message"]["content"], bc_id, to_dm)
    except Exception as e:
        logger.error("ai: %s", e)

async def cmd_me(message, bot, bc_id, reply_chat_id, to_dm):
    u = message.from_user
    await send_reply(bot, reply_chat_id,
        f"<b>Ваш профиль</b>\n<blockquote>ID: {u.id}\nНик: @{u.username or 'нет'}\nРоль: creator</blockquote>",
        bc_id, to_dm)

async def cmd_business(message, bot, bc_id, reply_chat_id, to_dm):
    await send_reply(bot, reply_chat_id,
        f"<b>Business connection</b>\n<blockquote>ID: {bc_id}\nChat ID: {message.chat.id}</blockquote>",
        bc_id, to_dm)

async def cmd_id(message, bot, bc_id, reply_chat_id, to_dm):
    await send_reply(bot, reply_chat_id,
        f"<b>ID</b>\n<blockquote>User: {message.from_user.id}\nChat: {message.chat.id}</blockquote>",
        bc_id, to_dm)

async def cmd_ping(message, bot, bc_id, reply_chat_id, to_dm):
    api_ping = 0
    try:
        start = time.time()
        await bot.get_me()
        api_ping = int((time.time() - start) * 1000)
    except Exception:
        api_ping = -1
    tcp_ping = -1
    try:
        start = time.time()
        reader, writer = await asyncio.open_connection("api.telegram.org", 443)
        tcp_ping = int((time.time() - start) * 1000)
        writer.close()
        await writer.wait_closed()
    except Exception:
        tcp_ping = -1
    try:
        bot_info = await bot.get_me()
        bot_username = f"@{bot_info.username}"
    except Exception:
        bot_username = "неизвестно"
    status = "online" if api_ping >= 0 else "offline"
    txt = (f"<b>🏓 Ping</b>\n<blockquote>API: {api_ping}ms\nTCP: {tcp_ping}ms\nStatus: {status}\nUser: {bot_username}</blockquote>")
    await send_reply(bot, reply_chat_id, txt, bc_id, to_dm)

async def cmd_data(message, bot, bc_id, reply_chat_id, to_dm):
    now = datetime.now(ZoneInfo("Europe/Moscow"))
    await send_reply(bot, reply_chat_id, f"<b>📅 Дата</b>\n<blockquote>{now.strftime('%d.%m.%Y %H:%M')} MSK</blockquote>", bc_id, to_dm)

async def cmd_mute(message, bot, bc_id, reply_chat_id, to_dm, arg):
    m = None
    if arg:
        try:
            m = int(arg)
        except ValueError:
            m = None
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

async def cmd_nomute(message, bot, bc_id):
    global LAST_BUSINESS_CONNECTION_ID
    LAST_BUSINESS_CONNECTION_ID = bc_id
    PENDING_SEND[OWNER_ID] = message.chat.id
    await send_reply(bot, message.chat.id, "🛡 <b>Обход мута вкл</b>", bc_id, False)
    await bot.send_message(OWNER_ID, "🛡 Пишите текст в ЛС бота.")

async def cmd_unnomute(message, bot, bc_id):
    PENDING_SEND.pop(OWNER_ID, None)
    await send_reply(bot, message.chat.id, "🛡 <b>Обход мута выкл</b>", bc_id, False)

async def cmd_ban(message, bot, bc_id, reply_chat_id, to_dm, arg):
    p = arg.split(maxsplit=2)
    if not p or not p[0]:
        await send_reply(bot, reply_chat_id, "❌ .ban (ID/username) (time) (reason)", bc_id, to_dm)
        return
    target = p[0]
    ts = p[1] if len(p) > 1 else "forever"
    reason = p[2] if len(p) > 2 else "не указана"
    tid = None
    try:
        tid = int(target)
    except ValueError:
        for uid, info in USER_DATABASE.items():
            if info["username"] == target.lstrip("@"):
                tid = uid
                break
    if not tid:
        await send_reply(bot, reply_chat_id, f"❌ Не найден {target}", bc_id, to_dm)
        return
    ok = await add_ban_supabase(tid, target.lstrip("@"), ts, reason)
    txt = f"🚫 <b>Забанен</b>\n<blockquote>ID: {tid}\nTime: {ts}\nReason: {reason}</blockquote>" if ok else "❌ Ошибка"
    await send_reply(bot, reply_chat_id, txt, bc_id, to_dm)

async def cmd_unban(message, bot, bc_id, reply_chat_id, to_dm, arg):
    p = arg.split(maxsplit=1)
    if not p or not p[0]:
        await send_reply(bot, reply_chat_id, "❌ .unban (ID/username)", bc_id, to_dm)
        return
    target = p[0].lstrip("@")
    tid = 0
    try:
        tid = int(target)
    except ValueError:
        for uid, info in USER_DATABASE.items():
            if info["username"] == target:
                tid = uid
                break
    ok = await remove_ban_supabase(tid)
    txt = f"✅ <b>Разбанен</b>\n<blockquote>ID: {tid}</blockquote>" if ok else "❌ Ошибка"
    await send_reply(bot, reply_chat_id, txt, bc_id, to_dm)

async def cmd_idlist(message, bot, bc_id, reply_chat_id, to_dm, arg):
    if not USER_DATABASE:
        await send_reply(bot, reply_chat_id, "📋 Список пуст", bc_id, to_dm)
        return
    lines = [f"{i+1}. ID: {uid}, @{info['username'] or 'нет'}"
             for i, (uid, info) in enumerate(list(USER_DATABASE.items())[:20])]
    await send_reply(bot, reply_chat_id, "🔢 <b>Пользователи</b>\n<blockquote>" + "\n".join(lines) + "</blockquote>", bc_id, to_dm)

async def cmd_checkban(message, bot, bc_id, reply_chat_id, to_dm, arg):
    if not arg:
        await send_reply(bot, reply_chat_id, "❌ .checkban (ID)", bc_id, to_dm)
        return
    t = arg.strip().lstrip("@")
    tid = None
    try:
        tid = int(t)
    except ValueError:
        for uid, info in USER_DATABASE.items():
            if info["username"] == t:
                tid = uid
                break
    ban = await get_active_ban(user_id=tid, username=t)
    if ban:
        txt = f"🔰 <b>В бане</b>\n<blockquote>ID: {ban.get('id')}\nTime: {ban.get('time')}\nReason: {ban.get('reason')}</blockquote>"
    else:
        txt = f"🔰 <b>Не в бане</b>\n<blockquote>ID: {tid or t}</blockquote>"
    await send_reply(bot, reply_chat_id, txt, bc_id, to_dm)

async def cmd_banlist(message, bot, bc_id, reply_chat_id, to_dm, arg):
    bans = await query_supabase('bans', limit=20)
    if not bans:
        await send_reply(bot, reply_chat_id, "📋 Бан-лист пуст", bc_id, to_dm)
        return
    lines = [f"{i+1}. ID: {b.get('id')}, @{b.get('username', 'нет')} ({b.get('time', 'forever')})"
             for i, b in enumerate(bans[:20])]
    await send_reply(bot, reply_chat_id, "📋 <b>Бан-лист</b>\n<blockquote>" + "\n".join(lines) + "</blockquote>", bc_id, to_dm)

async def cmd_maintenance(message, bot, bc_id, reply_chat_id, to_dm, arg):
    parts_arg = arg.split(maxsplit=2)
    if not parts_arg or not parts_arg[0]:
        if is_maintenance():
            rem = maintenance_remaining()
            rem_str = format_duration(rem) if rem else "бессрочно"
            await send_reply(bot, reply_chat_id, f"🔧 <b>Тех. работы ВКЛ</b>\n<blockquote>Осталось: {rem_str}</blockquote>", bc_id, to_dm)
        else:
            await send_reply(bot, reply_chat_id, "✅ <b>Тех. работы ВЫКЛ</b>", bc_id, to_dm)
        return

    action = parts_arg[0].lower()
    if action == "on":
        duration = 0
        msg = None
        if len(parts_arg) > 1:
            duration = parse_duration(parts_arg[1])
        if len(parts_arg) > 2:
            msg = parts_arg[2]
        set_maintenance(True, duration, msg)
        dur_str = format_duration(duration) if duration else "бессрочно"
        await send_reply(bot, reply_chat_id, f"🔧 <b>Тех. работы включены</b>\n<blockquote>Длительность: {dur_str}</blockquote>", bc_id, to_dm)
    elif action == "off":
        set_maintenance(False)
        await send_reply(bot, reply_chat_id, "✅ <b>Тех. работы выключены</b>", bc_id, to_dm)
    else:
        await send_reply(bot, reply_chat_id, "❌ .tex on 1h | .tex off | .tex", bc_id, to_dm)

async def handle_deleted_business_messages(deleted, bot):
    cid = deleted.chat.id
    if is_muted(cid) or is_antimat(cid):
        return
    my_d, their_d = [], []
    for mid in deleted.message_ids:
        s = get_stored_message(cid, mid)
        if s:
            (my_d if s["sender_id"] == OWNER_ID else their_d).append((mid, s["text"]))
        else:
            their_d.append((mid, "(не найдено)"))
    if my_d and not their_d:
        return
    if their_d:
        block = "\n\n".join(f"<b>ID {m}:</b>\n{t}" for m, t in their_d)
        txt = f"<b>🗑️ Удалено</b>\n<blockquote>Чат: {cid}\n\n{block}</blockquote>"
    else:
        txt = f"🗑️ Удалено в чате {cid}"
    try:
        await bot.send_message(OWNER_ID, txt, parse_mode="HTML")
    except Exception:
        pass

async def send_to_chat_from_ls(message, bot, target_chat_id, text):
    bc_id = LAST_BUSINESS_CONNECTION_ID
    if not bc_id:
        await bot.send_message(OWNER_ID, "❌ Нет подключения")
        return
    try:
        await bot.send_message(target_chat_id, text, business_connection_id=bc_id)
        await bot.send_message(OWNER_ID, f"✅ Доставлено в {target_chat_id}")
    except Exception as e:
        logger.error("send_ls: %s", e)

# ============================================================
# ПРИВЕТСТВИЕ
# ============================================================

async def startup_greeting(bot):
    try:
        bans = await query_supabase('bans', limit=20)
        api_status = f"✅ ({len(bans)} банов)" if SITE_API_URL else "⚠️ не задан"
    except Exception:
        api_status = "❌"
    ai_status = "✅ Groq" if GROQ_API_KEY else "❌"
    text = (
        "🤖 <b>Бот запущен!</b>\n\n"
        "<b>Статус систем:</b>\n"
        "<blockquote>"
        f"🌐 Site API: {api_status}\n"
        f"🧠 Groq AI: {ai_status}\n"
        f"👥 Пользователей: {len(USER_DATABASE)}\n"
        f"🆔 Owner ID: {OWNER_ID}"
        "</blockquote>"
    )
    try:
        await bot.send_message(chat_id=OWNER_ID, text=text, parse_mode="HTML")
    except Exception as e:
        logger.error("❌ greeting: %s", e)


bot = None





# ============================================================
# SUPABASE HELPERS (замена MySQL)
# ============================================================

async def insert_supabase(table, data):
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

async def query_supabase(table, select="*", limit=50):
    if not supabase:
        return []
    try:
        res = supabase.table(table).select(select).limit(limit).execute()
        return res.data or []
    except Exception as e:
        logger.error("Supabase query error: %s", e)
        return []

async def add_ban_supabase(user_id, username, time_str, reason):
    from datetime import timedelta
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

async def check_ban_supabase(user_id):
    return await get_active_ban(user_id)

# ============================================================
# HTTP API
# ============================================================
async def handle_health(request):
    return aiohttp_web.json_response({"status": "ok", "bot": "running"})

async def handle_ping(request):
    return aiohttp_web.json_response({"pong": True, "time": time.time()})


async def handle_ai(request):
    try:
        data = await request.json()
        message = data.get("message", "")
        if not message:
            return aiohttp_web.json_response({"error": "No message"})
        # Simple echo for now - replace with Groq call
        return aiohttp_web.json_response({"reply": f"Получил: {message}"})
    except Exception as e:
        return aiohttp_web.json_response({"error": str(e)})

# ---- API для приложения TelegramPRO Desktop ----
import hmac as _hmac

DEVAI_SESSIONS = {}
DEVAI_COMMANDS = ("ping", "whois", "ban", "unban", "banlist", "idlist", "checkban", "data", "tex", "maintenance", "help")
DEVAI_ALIASES = {"list bans": "banlist", "status": "ping", "pause": "tex on", "resume": "tex off"}
DEVAI_PROMPT = (
    "Ты Dev AI — помощник владельца Telegram-бота. Отвечай на русском, кратко. "
    "Если владелец просит действие, ответь РОВНО одной строкой вида COMMAND: <команда> и больше ничего. "
    "Команды: ping (статус и пинг), banlist (список банов), idlist (пользователи), "
    "ban <ID> [срок: 10m, 1h, 1d, forever] [причина], unban <ID>, checkban <ID>, whois <IP или домен>, "
    "data (время), tex (статус тех. работ), tex on [срок] [сообщение] (пауза бота), tex off (снять паузу), help. "
    "Если не хватает ID или данных — спроси, не выдумывай."
)

def _app_auth(request):
    """Проверка X-App-Token. Возвращает ответ с ошибкой или None."""
    if not APP_TOKEN:
        return aiohttp_web.json_response({"error": "APP_TOKEN не задан на сервере бота"}, status=503)
    got = request.headers.get("X-App-Token", "")
    if not _hmac.compare_digest(got.encode(), APP_TOKEN.encode()):
        return aiohttp_web.json_response({"error": "Неверный APP_TOKEN"}, status=401)
    return None

async def handle_api_command(request):
    bad = _app_auth(request)
    if bad:
        return bad
    try:
        data = await request.json()
    except Exception:
        return aiohttp_web.json_response({"error": "Нужен JSON"}, status=400)
    cmd = str(data.get("command", "")).strip()
    if not cmd:
        return aiohttp_web.json_response({"error": "Пустая команда"}, status=400)
    b = globals().get("bot")
    if b is None:
        return aiohttp_web.json_response({"error": "Бот ещё запускается, повторите через несколько секунд"}, status=503)
    result = await execute_site_command(cmd, b)
    return aiohttp_web.json_response({"result": result})

async def handle_api_devai(request):
    bad = _app_auth(request)
    if bad:
        return bad
    try:
        data = await request.json()
    except Exception:
        return aiohttp_web.json_response({"error": "Нужен JSON"}, status=400)
    message = str(data.get("message", "")).strip()
    sid = str(data.get("session_id", "default"))[:80]
    if not message:
        return aiohttp_web.json_response({"error": "Пустое сообщение"}, status=400)
    b = globals().get("bot")
    if b is None:
        return aiohttp_web.json_response({"error": "Бот ещё запускается, повторите через несколько секунд"}, status=503)

    low = message.lower().lstrip(".")
    if low == "list user_start":
        rows = await query_supabase("user_start", limit=20)
        if not rows:
            return aiohttp_web.json_response({"result": "📋 Список пуст"})
        lines = [f"{i+1}. ID: {r.get('tg_id')}, @{r.get('username') or 'нет'} — {r.get('started_at', '')}" for i, r in enumerate(rows)]
        return aiohttp_web.json_response({"result": "🔢 Пользователи:\n" + "\n".join(lines)})
    if low in DEVAI_ALIASES:
        return aiohttp_web.json_response({"result": await execute_site_command(DEVAI_ALIASES[low], b)})
    if low.split(maxsplit=1)[0] in DEVAI_COMMANDS:
        return aiohttp_web.json_response({"result": await execute_site_command(message, b)})

    key = GROQ_API_KEY2 or GROQ_API_KEY
    if not key:
        return aiohttp_web.json_response({"error": "Groq не настроен (GROQ_API_KEY2). Пишите команды напрямую: help"})
    history = DEVAI_SESSIONS.setdefault(sid, [])
    history.append({"role": "user", "content": message})
    del history[:-12]
    if len(DEVAI_SESSIONS) > 200:
        DEVAI_SESSIONS.pop(next(iter(DEVAI_SESSIONS)))
    try:
        async with aiohttp.ClientSession() as session:
            async with session.post("https://api.groq.com/openai/v1/chat/completions",
                headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
                json={"model": GROQ_MODEL, "messages": [{"role": "system", "content": DEVAI_PROMPT}] + history, "max_tokens": 500},
                timeout=aiohttp.ClientTimeout(total=30)) as resp:
                if resp.status != 200:
                    return aiohttp_web.json_response({"error": f"Ошибка Groq: {resp.status}"})
                reply = (await resp.json())["choices"][0]["message"]["content"].strip()
    except Exception as e:
        return aiohttp_web.json_response({"error": str(e)})
    result = reply
    for line in reply.splitlines():
        if line.strip().upper().startswith("COMMAND:"):
            cmd = line.split(":", 1)[1].strip().lstrip(".")
            if cmd and cmd.split(maxsplit=1)[0].lower() in DEVAI_COMMANDS:
                result = await execute_site_command(cmd, b)
            else:
                result = f"❌ Команда не поддерживается: {cmd}"
            break
    history.append({"role": "assistant", "content": result})
    return aiohttp_web.json_response({"result": result})

async def start_http_server():
    app = aiohttp_web.Application()
    app.router.add_get("/health", handle_health)
    app.router.add_get("/ping", handle_ping)
    app.router.add_get("/", handle_health)
    app.router.add_post("/ai", handle_ai)
    app.router.add_post("/api/command", handle_api_command)
    app.router.add_post("/api/devai", handle_api_devai)
    runner = aiohttp_web.AppRunner(app)
    await runner.setup()
    # bot-hosting.net выдаёт порт в SERVER_PORT, Railway — в PORT
    port = int(os.getenv("SERVER_PORT") or os.getenv("PORT") or "8080")
    site = aiohttp_web.TCPSite(runner, "0.0.0.0", port)
    await site.start()
    logger.info("HTTP API on port %s", port)

# ============================================================
# ЗАПУСК
# ============================================================

async def maintenance_watchdog(bot_instance):
    was_active = False
    while True:
        try:
            active = is_maintenance()
            if active != was_active:
                was_active = active
                status = "🔧 <b>Тех. работы ВКЛючены</b>" if active else "✅ <b>Тех. работы ВЫКЛючены</b>"
                try:
                    await bot_instance.send_message(OWNER_ID, status, parse_mode="HTML")
                except Exception:
                    pass
        except Exception as e:
            logger.error("maintenance_watchdog: %s", e)
        await asyncio.sleep(30)

async def main():
    global bot
    await start_http_server()
    session = AiohttpSession(api=TelegramAPIServer.from_base(TELEGRAM_PROXY_URL), limit=50)
    bot = Bot(token=BOT_TOKEN, session=session, request_timeout=15)
    dp = Dispatcher()

    @dp.business_connection()
    async def on_bc(conn: BusinessConnection):
        global LAST_BUSINESS_CONNECTION_ID
        LAST_BUSINESS_CONNECTION_ID = conn.id
        logger.info("🔗 BC: %s", conn.id)

    @dp.business_message()
    async def on_bm(msg: Message):
        if msg.from_user and not check_rate_limit(msg.from_user.id):
            return
        await handle_business_message(msg, bot)

    @dp.message()
    async def on_pm(msg: Message):
        if not check_rate_limit(msg.from_user.id):
            return
        # /start from anyone
        if msg.text and msg.text.lower().strip() in ("start", "/start"):
            try:
                await bot.send_message(chat_id=msg.chat.id, text="Работает")
            except Exception as e:
                logger.error("Start reply error: %s", e)
            now = datetime.now(ZoneInfo("Europe/Moscow")).isoformat()
            ok = await insert_supabase("user_start", {
                "tg_id": msg.from_user.id,
                "username": msg.from_user.username or "",
                "first_name": msg.from_user.first_name or "",
                "started_at": now
            })
            if not ok:
                try:
                    await bot.send_message(OWNER_ID, f"❌ Ошибка записи user_start\nID: {msg.from_user.id}")
                except Exception:
                    pass
            return
        # Owner pending
        if msg.chat.id == OWNER_ID and msg.text and OWNER_ID in PENDING_SEND:
            await send_to_chat_from_ls(msg, bot, PENDING_SEND[OWNER_ID], msg.text)

    @dp.deleted_business_messages()
    async def on_dbm(d: BusinessMessagesDeleted):
        await handle_deleted_business_messages(d, bot)

    await startup_greeting(bot)

    asyncio.create_task(heartbeat_task(bot))
    asyncio.create_task(command_poll_task(bot))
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
