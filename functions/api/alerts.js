import { createSupabase } from '../_shared/supabase.js';

export async function onRequestPost(context) {
    const { request, env } = context;
    const auth = request.headers.get('X-Admin-Password');
    if (auth !== env.ADMIN_PASSWORD) {
        return jsonResponse({ status: 'error', message: 'Unauthorized' }, 401);
    }

    const { type, message, timestamp } = await request.json();
    const sb = createSupabase(env);

    const stateRows = await sb.from('alert_state').select('*', `type=eq.${encodeURIComponent(type)}`);
    const lastAlert = stateRows?.[0]?.last_ts;
    if (lastAlert && (timestamp - lastAlert) < 600000) {
        return jsonResponse({ status: 'ok', message: 'Suppressed (dedup)' });
    }

    // upsert alert_state
    await fetch(`${(env.SUPABASE_URL || '').replace(/\/$/, '')}/rest/v1/alert_state`, {
        method: 'POST',
        headers: {
            'apikey': env.SUPABASE_SERVICE_KEY,
            'Authorization': `Bearer ${env.SUPABASE_SERVICE_KEY}`,
            'Content-Type': 'application/json',
            'Prefer': 'resolution=merge-duplicates',
        },
        body: JSON.stringify({ type, last_ts: timestamp }),
    });

    await sb.from('alerts').insert({ type, message, ts: timestamp, sent: true });

    return jsonResponse({ status: 'ok', message: 'Alert recorded' });
}

export async function onRequestGet(context) {
    const { request, env } = context;
    const auth = request.headers.get('X-Admin-Password');
    if (auth !== env.ADMIN_PASSWORD) {
        return jsonResponse({ status: 'error', message: 'Unauthorized' }, 401);
    }

    const sb = createSupabase(env);
    const alerts = await sb.from('alerts').select('*', 'order=ts.desc&limit=50');
    return jsonResponse({ status: 'ok', alerts: alerts || [] });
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
