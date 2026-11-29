import { createSupabase } from '../_shared/supabase.js';

export async function onRequestPost(context) {
    const { request, env } = context;
    const auth = request.headers.get('X-Admin-Password');
    if (auth !== env.ADMIN_PASSWORD) {
        return jsonResponse({ status: 'error', message: 'Unauthorized' }, 401);
    }

    const { action } = await request.json();
    const sb = createSupabase(env);

    if (action === 'disconnect') {
        await sb.from('connection_state').update({
            connected: false,
            last_action: 'disconnect',
            ts: Date.now(),
            updated_at: new Date().toISOString(),
        }, 'id=eq.1');
        return jsonResponse({ status: 'ok', message: 'Соединение разорвано' });
    }

    if (action === 'connect') {
        await sb.from('connection_state').update({
            connected: true,
            last_action: 'connect',
            ts: Date.now(),
            updated_at: new Date().toISOString(),
        }, 'id=eq.1');
        return jsonResponse({ status: 'ok', message: 'Соединение установлено' });
    }

    if (action === 'restart') {
        await sb.from('connection_state').update({
            connected: true,
            last_action: 'restart',
            ts: Date.now(),
            updated_at: new Date().toISOString(),
        }, 'id=eq.1');
        return jsonResponse({ status: 'ok', message: 'Перезапуск выполнен' });
    }

    return jsonResponse({ status: 'error', message: 'Unknown action' }, 400);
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
