TelegramPRO Desktop

1. Установите Node.js LTS.
2. Windows: запустите start.bat, впишите ключи в .env, сохраните.
   Другие системы: cp .env.example .env && npm install && npm start
3. Сборка exe: npm run build:win (.env положите рядом с exe).

Ключи (GitHub Secrets или .env):
- GROQ_API_KEY          — обычный чат
- GROQ_API_KEY_DEV      — Dev AI
- SUPABASE_URL
- SUPABASE_SERVICE_KEY
- SUPABASE_ANON_KEY
- APP_TOKEN

Внимание: SUPABASE_SERVICE_KEY даёт полный доступ к базе. Не передавайте .env другим людям.
