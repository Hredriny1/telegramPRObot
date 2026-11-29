-- ============================================
-- Telegram PRO Bot — схема Supabase
-- Запусти в SQL Editor: https://supabase.com/dashboard/project/vjrrtedxifwaruqdebom/sql
-- ============================================

-- Баны
CREATE TABLE IF NOT EXISTS bans (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT,
  username TEXT,
  time_str TEXT DEFAULT 'forever',
  reason TEXT DEFAULT 'не указана',
  banned_at BIGINT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bans_user_id ON bans(user_id);
CREATE INDEX IF NOT EXISTS idx_bans_username ON bans(username);

-- Статус бота (одна строка)
CREATE TABLE IF NOT EXISTS bot_status (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  ping INT,
  healthcheck_ok BOOLEAN DEFAULT true,
  api_ping INT,
  site_ping INT,
  last_heartbeat BIGINT,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
INSERT INTO bot_status (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- События (зашифрованные)
CREATE TABLE IF NOT EXISTS events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  encrypted TEXT NOT NULL,
  ts BIGINT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts DESC);

-- Очередь команд с сайта
CREATE TABLE IF NOT EXISTS pending_commands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  command TEXT NOT NULL,
  ts BIGINT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Результаты команд
CREATE TABLE IF NOT EXISTS command_results (
  id BIGSERIAL PRIMARY KEY,
  result TEXT,
  status TEXT DEFAULT 'ok',
  ts BIGINT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Состояние соединения
CREATE TABLE IF NOT EXISTS connection_state (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  connected BOOLEAN DEFAULT true,
  last_action TEXT,
  ts BIGINT,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
INSERT INTO connection_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Алерты
CREATE TABLE IF NOT EXISTS alerts (
  id BIGSERIAL PRIMARY KEY,
  type TEXT,
  message TEXT,
  ts BIGINT,
  sent BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Дедуп алертов
CREATE TABLE IF NOT EXISTS alert_state (
  type TEXT PRIMARY KEY,
  last_ts BIGINT
);

-- Пользователи, которых видел бот
CREATE TABLE IF NOT EXISTS users (
  user_id BIGINT PRIMARY KEY,
  username TEXT,
  first_name TEXT,
  last_seen TIMESTAMPTZ DEFAULT NOW()
);

-- История Developer AI (нейронка)
CREATE TABLE IF NOT EXISTS ai_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_session ON ai_conversations(session_id, created_at);

-- Универсальное KV
CREATE TABLE IF NOT EXISTS kv_store (
  key TEXT PRIMARY KEY,
  value JSONB,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- RLS
ALTER TABLE bans ENABLE ROW LEVEL SECURITY;
ALTER TABLE bot_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE events ENABLE ROW LEVEL SECURITY;
ALTER TABLE pending_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE command_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE connection_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE alert_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE kv_store ENABLE ROW LEVEL SECURITY;

-- Политики (service_role обходит RLS, но для anon тоже открываем через true)
DO $$ BEGIN
  CREATE POLICY "full access bans" ON bans FOR ALL USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "full access bot_status" ON bot_status FOR ALL USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "full access events" ON events FOR ALL USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "full access pending" ON pending_commands FOR ALL USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "full access results" ON command_results FOR ALL USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "full access connection" ON connection_state FOR ALL USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "full access alerts" ON alerts FOR ALL USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "full access alert_state" ON alert_state FOR ALL USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "full access users" ON users FOR ALL USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "full access ai" ON ai_conversations FOR ALL USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "full access kv" ON kv_store FOR ALL USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
