import { createSupabase } from '../_shared/supabase.js';

export async function onRequestPost(context) {
    const { request, env } = context;
    const auth = request.headers.get('X-Admin-Password');
    if (auth !== env.ADMIN_PASSWORD) {
        return jsonResponse({ status: 'error', message: 'Unauthorized' }, 401);
    }

    const body = await request.json();
    const { action, ban } = body;
    const sb = createSupabase(env);

    try {
        if (action === 'add') {
            const exists = await sb.findBan({ id: ban.id, username: ban.username });
            if (exists) {
                return jsonResponse({ status: 'error', message: 'Уже в бане' }, 400);
            }
            await sb.addBan(ban);
            const bans = await sb.getBans();
            return jsonResponse({ status: 'ok', total: bans.length });
        }

        if (action === 'remove') {
            await sb.removeBan({ id: ban.id, username: ban.username });
            const bans = await sb.getBans();
            return jsonResponse({ status: 'ok', total: bans.length });
        }

        if (action === 'list') {
            const bans = await sb.getBans();
            const mapped = bans.map(b => ({
                id: b.user_id,
                username: b.username,
                time: b.time_str,
                reason: b.reason,
                banned_at: b.banned_at,
            }));
            return jsonResponse({ status: 'ok', bans: mapped });
        }

        if (action === 'check') {
            const found = await sb.findBan({ id: ban?.id, username: ban?.username });
            const mapped = found ? {
                id: found.user_id,
                username: found.username,
                time: found.time_str,
                reason: found.reason,
                banned_at: found.banned_at,
            } : null;
            return jsonResponse({ status: 'ok', banned: !!found, ban: mapped });
        }

        return jsonResponse({ status: 'error', message: 'Unknown action' }, 400);
    } catch (err) {
        return jsonResponse({ status: 'error', error: err.message }, 500);
    }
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
