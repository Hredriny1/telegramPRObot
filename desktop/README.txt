TelegramPRO Desktop

1. Установите Node.js LTS.
2. Windows: запустите start.bat, впишите ключи в .env, сохраните.
   Другие системы: cp .env.example .env && npm install && npm start
3. Сборка exe: npm run build:win (.env положите рядом с exe).

Внимание: SUPABASE_SERVICE_KEY даёт полный доступ к базе. Не передавайте .env другим людям.
