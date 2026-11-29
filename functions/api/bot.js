import { encrypt } from './crypto.js';
import { createSupabase } from '../_shared/supabase.js';

export async function onRequestPost(context) {
    const { request, env } = context;

    try {
        const body = await request.json();
        const { action, data } = body;
        const sb = createSupabase(env);

        if (action === 'heartbeat') {
            await sb.from('bot_status').update({
                ping: data.ping ?? null,
                healthcheck_ok: data.healthcheck_ok !== false,
                api_ping: data.api_ping ?? null,
                site_ping: data.site_ping ?? null,
                last_heartbeat: data.last_heartbeat || Date.now(),
                updated_at: new Date().toISOString(),
            }, 'id=eq.1');
            return jsonResponse({ status: 'ok', message: 'heartbeat saved' });
        }

        if (action === 'ping') {
            return jsonResponse({ status: 'ok', message: 'API работает', timestamp: Date.now() });
        }

        const encrypted = await encrypt(env.ENCRYPTION_KEY, {
            action: action,
            data: data,
            timestamp: Date.now(),
        });

        await sb.from('events').insert({
            encrypted,
            ts: Date.now(),
        });

        return jsonResponse({ status: 'ok' });
    } catch (err) {
        return jsonResponse({ status: 'error', error: err.message }, 500);
    }
}

export async function onRequestOptions() {
    return new Response(null, {
        headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
        },
    });
}

function jsonResponse(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
        },
    });
}
