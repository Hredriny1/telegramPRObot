import { createSupabase } from '../_shared/supabase.js';

export async function onRequestGet(context) {
    const { env, request } = context;
    const auth = request.headers.get('X-Admin-Password');
    if (auth !== env.ADMIN_PASSWORD) {
        return jsonResponse({ status: 'error', message: 'Unauthorized' }, 401);
    }

    try {
        const sb = createSupabase(env);
        const rows = await sb.from('pending_commands').select('*', 'order=created_at.asc&limit=1');
        if (!rows || rows.length === 0) {
            return jsonResponse({ status: 'ok', command: null });
        }
        const pending = rows[0];
        await sb.from('pending_commands').delete(`id=eq.${pending.id}`);
        return jsonResponse({ status: 'ok', command: pending.command });
    } catch (err) {
        return jsonResponse({ status: 'error', error: err.message }, 500);
    }
}

export async function onRequestPost(context) {
    const { request, env } = context;
    const auth = request.headers.get('X-Admin-Password');
    if (auth !== env.ADMIN_PASSWORD) {
        return jsonResponse({ status: 'error', message: 'Unauthorized' }, 401);
    }

    try {
        const { result, status } = await request.json();
        const sb = createSupabase(env);
        await sb.from('command_results').insert({
            result,
            status: status || 'ok',
            ts: Date.now(),
        });
        return jsonResponse({ status: 'ok' });
    } catch (err) {
        return jsonResponse({ status: 'error', error: err.message }, 500);
    }
}

function jsonResponse(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    });
}

export async function onRequestOptions() {
    return new Response(null, {
        headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Password',
        },
    });
}
