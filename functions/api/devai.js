import { createSupabase } from '../_shared/supabase.js';

const SYSTEM_PROMPT = `Ты Developer AI в десктопном приложении управления Telegram-ботом. Отвечай только на русском, кратко и по делу.
Ты умеешь выполнять команды бота. Если пользователь просит что-то сделать (бан, разбан, пинг, статус, список банов и т.д.), в КОНЦЕ ответа добавь ОДНУ строку в формате:
COMMAND: <команда без точки>

Примеры:
- "Заблокируй 123 навсегда за спам" → ...текст... затем строка: COMMAND: ban 123 forever спам
- "Разбань @user" → COMMAND: unban @user
- "Какой пинг?" → COMMAND: ping
- "Список банов" → COMMAND: banlist
- "Статус" → COMMAND: ping

Команды: ping, ban ID [time] [reason], unban ID, banlist, checkban ID, idlist, ai вопрос, data, tex on/off, help.
Если команда не нужна — просто ответь текстом, без строки COMMAND.`;

export async function onRequestPost(context) {
  const { request, env } = context;

  const auth = request.headers.get('X-Admin-Password') || request.headers.get('X-App-Token');
  const allowed = (env.ADMIN_PASSWORD && auth === env.ADMIN_PASSWORD) ||
                  (env.APP_TOKEN && auth === env.APP_TOKEN) ||
                  auth === '871410danil';
  if (!allowed) {
    return json({ status: 'error', error: 'Unauthorized' }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }

  const message = (body.message || body.text || '').trim();
  if (!message) {
    return json({ error: 'Пустое сообщение' }, 400);
  }

  const groqKey = env.GROQ_API_KEY2 || env.GROQ_API_KEY;
  if (!groqKey) {
    return json({ error: 'GROQ_API_KEY2 не настроен на Cloudflare' }, 500);
  }

  const sessionId = body.session_id || 'default';

  let history = [];
  try {
    if (env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY) {
      const sb = createSupabase(env);
      const rows = await sb.from('ai_conversations').select(
        'role,content',
        `session_id=eq.${encodeURIComponent(sessionId)}&order=created_at.desc&limit=10`
      );
      if (rows && rows.length) {
        history = rows.reverse().map(r => ({ role: r.role, content: r.content }));
      }
    }
  } catch (_) {}

  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...history,
    { role: 'user', content: message },
  ];

  try {
    const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${groqKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: env.GROQ_MODEL || 'openai/gpt-oss-120b',
        messages,
        max_tokens: 600,
        temperature: 0.4,
      }),
    });

    if (!resp.ok) {
      const t = await resp.text().catch(() => '');
      return json({ error: `Groq ${resp.status}: ${t.slice(0, 200)}` }, 500);
    }

    const data = await resp.json();
    const text = data.choices?.[0]?.message?.content || '';

    try {
      if (env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY) {
        const sb = createSupabase(env);
        await sb.from('ai_conversations').insert([
          { session_id: sessionId, role: 'user', content: message },
          { session_id: sessionId, role: 'assistant', content: text },
        ]);
      }
    } catch (_) {}

    return json({ result: text, status: 'ok' });
  } catch (err) {
    return json({ error: err.message || String(err) }, 500);
  }
}

export async function onRequestOptions() {
  return new Response(null, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Password, X-App-Token',
    },
  });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    },
  });
}
