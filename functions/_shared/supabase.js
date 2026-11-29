/**
 * Минимальный клиент Supabase REST для Cloudflare Workers
 */
export function createSupabase(env) {
  const url = (env.SUPABASE_URL || '').replace(/\/$/, '');
  const key = env.SUPABASE_SERVICE_KEY || env.SUPABASE_KEY || '';
  if (!url || !key) {
    throw new Error('SUPABASE_URL / SUPABASE_SERVICE_KEY не заданы в env Cloudflare');
  }

  const baseHeaders = {
    'apikey': key,
    'Authorization': `Bearer ${key}`,
    'Content-Type': 'application/json',
  };

  async function request(path, options = {}) {
    const res = await fetch(`${url}/rest/v1${path}`, {
      ...options,
      headers: { ...baseHeaders, ...(options.headers || {}) },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Supabase ${res.status}: ${text.slice(0, 300)}`);
    }
    if (res.status === 204) return null;
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) return res.json();
    return res.text();
  }

  return {
    from(table) {
      return {
        async select(cols = '*', extra = '') {
          const q = extra ? `?select=${cols}&${extra}` : `?select=${cols}`;
          return request(`/${table}${q}`);
        },
        async insert(rows) {
          return request(`/${table}`, {
            method: 'POST',
            headers: { Prefer: 'return=representation' },
            body: JSON.stringify(Array.isArray(rows) ? rows : [rows]),
          });
        },
        async update(patch, filter) {
          return request(`/${table}?${filter}`, {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: JSON.stringify(patch),
          });
        },
        async delete(filter) {
          return request(`/${table}?${filter}`, { method: 'DELETE' });
        },
      };
    },

    async getBans() {
      return request('/bans?select=*&order=created_at.desc');
    },
    async findBan({ id, username }) {
      let q = '/bans?select=*';
      if (id != null && id !== '') q += `&user_id=eq.${id}`;
      else if (username) q += `&username=eq.${encodeURIComponent(username)}`;
      else return null;
      const rows = await request(q);
      return (rows && rows[0]) || null;
    },
    async addBan(ban) {
      return request('/bans', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          user_id: ban.id ?? ban.user_id,
          username: ban.username || null,
          time_str: ban.time || ban.time_str || 'forever',
          reason: ban.reason || 'не указана',
          banned_at: ban.banned_at || Math.floor(Date.now() / 1000),
        }),
      });
    },
    async removeBan({ id, username }) {
      if (id != null && id !== '') {
        await request(`/bans?user_id=eq.${id}`, { method: 'DELETE' });
      }
      if (username) {
        await request(`/bans?username=eq.${encodeURIComponent(username)}`, { method: 'DELETE' });
      }
    },
  };
}
