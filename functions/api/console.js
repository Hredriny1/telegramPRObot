import { createSupabase } from '../_shared/supabase.js';

const ALLOWED_COMMANDS = [
    '.ping', '.me', '.id', '.business', '.data',
    '.ban', '.unban', '.idlist', '.banlist', '.checkban',
    '.ai', '.mute', '.unmute', '.antimat',
    '.nomute', '.unnomute', '.connect', '.unconnect'
];

export async function onRequestPost(context) {
    const { request, env } = context;

    const origin = request.headers.get('Origin');
    if (origin && !origin.includes('pages.dev') && !origin.includes('botsave')) {
        return jsonResponse({ status: 'error', message: 'Forbidden' }, 403);
    }

    const auth = request.headers.get('X-Admin-Password');
    if (auth !== env.ADMIN_PASSWORD) {
        return jsonResponse({ status: 'error', message: 'Unauthorized' }, 401);
    }

    const { command } = await request.json();

    if (!command || typeof command !== 'string') {
        return jsonResponse({ status: 'error', message: 'Пустая команда' }, 400);
    }

    const cmdName = command.trim().split(' ')[0];
    if (!ALLOWED_COMMANDS.includes(cmdName)) {
        return jsonResponse({
            status: 'error',
            message: `Команда ${cmdName} не разрешена`
        }, 400);
    }

    const sb = createSupabase(env);

    if (command === '.unconnect') {
        await sb.from('connection_state').update({
            connected: false,
            last_action: 'unconnect',
            ts: Date.now(),
            updated_at: new Date().toISOString(),
        }, 'id=eq.1');
        return jsonResponse({ status: 'ok', message: '✅ Соединение разорвано.' });
    }
    if (command === '.connect') {
        await sb.from('connection_state').update({
            connected: true,
            last_action: 'connect',
            ts: Date.now(),
            updated_at: new Date().toISOString(),
        }, 'id=eq.1');
        return jsonResponse({ status: 'ok', message: '✅ Соединение восстановлено.' });
    }

    await sb.from('pending_commands').insert({
        command,
        ts: Date.now(),
    });

    return jsonResponse({
        status: 'ok',
        message: `⏳ Команда "${command}" отправлена боту.`
    });
}

export async function onRequestOptions() {
    return new Response(null, {
        headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Password',
        },
    });
}

function jsonResponse(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    });
}
