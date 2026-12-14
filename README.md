# TelegramPRO Bot

Telegram-бот с веб-панелью управления (Electron).

## Лицензия

AGPL-3.0 — см. [LICENSE](LICENSE)

## Переменные окружения

| Переменная | Назначение | Обязательно | Пример |
|------------|------------|-------------|--------|
| `BOT_TOKEN` | Токен бота от @BotFather | Да | `123456:ABC...` |
| `OWNER_ID` | Telegram ID владельца | Да | `8308522569` |
| `APP_TOKEN` | Токен для API приложения | Да | `871410danil` |
| `TIDB_HOST` | Хост TiDB Cloud | Да | `gateway01....tidbcloud.com` |
| `TIDB_PORT` | Порт TiDB | Нет | `4000` |
| `TIDB_USER` | Пользователь TiDB | Да | `xxx.root` |
| `TIDB_PASSWORD` | Пароль TiDB | Да | `***` |
| `TIDB_DB` | Имя базы | Нет | `telegrampro` |
| `GROQ_API_KEY` | Ключ Groq для .ai | Нет | `gsk_...` |
| `GROQ_API_KEY2` | Ключ Groq для Dev AI | Нет | `gsk_...` |
| `PORT` | Порт HTTP API | Нет | `8080` |

## Деплой

- **Бот**: Railway (автодеплой из main)
- **Приложение**: GitHub Actions собирает `.exe`

## Структура

- `main.py` — бот + HTTP API
- `desktop/` — Electron-приложение

## Chatbox Desktop

Для оценки UI используется [Chatbox](https://github.com/chatboxai/chatbox).

Сборка запускается через Actions → Build Chatbox → Run workflow.
