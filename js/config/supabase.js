/**
 * Supabase Client Configuration (Fast-Path Optimized)
 * ===================================================
 * - Public pages execute PostgREST `.from(...)` queries immediately via native `fetch()`
 *   with ZERO external CDN waterfall (`0 KB` downloaded from `cdn.jsdelivr.net`!).
 * - Admin pages (`/admin/*` or authenticated sessions) and `.auth` / `.storage` /
 *   `.channel` / `.rpc` calls transparently load and delegate to the pinned
 *   `@supabase/supabase-js@2.49.1` SDK.
 */

export const SUPABASE_URL = 'https://udacadmmeyvykiiptsvb.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVkYWNhZG1tZXl2eWtpaXB0c3ZiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI3MzY1MzAsImV4cCI6MjA5ODMxMjUzMH0.8cPpGjkEZ7WgChuwwovbK9rhjHRClnIElyygYABycR8';

const SUPABASE_ESM_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.1/+esm';
const AUTH_STORAGE_KEY = 'sb-udacadmmeyvykiiptsvb-auth-token';

let realClient = null;
let realClientPromise = null;

function isAdminContext() {
  try {
    if (typeof window !== 'undefined') {
      if (window.location?.pathname?.startsWith('/admin')) return true;
      if (typeof localStorage !== 'undefined' && localStorage.getItem(AUTH_STORAGE_KEY)) return true;
    }
  } catch {}
  return false;
}

async function loadRealSupabase() {
  if (realClient) return realClient;
  if (!realClientPromise) {
    realClientPromise = import(SUPABASE_ESM_URL)
      .then(({ createClient }) => {
        realClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
        return realClient;
      })
      .catch((err) => {
        realClientPromise = null;
        throw err;
      });
  }
  return realClientPromise;
}

// On /admin/*, start preloading the full SDK immediately without blocking module evaluation
if (isAdminContext()) {
  loadRealSupabase().catch(() => {});
}

// ─── Zero-Dependency PostgREST Builder for Public Pages ─────────────────────

function cleanSelectColumns(cols) {
  if (!cols) return '*';
  let cleaned = '';
  let quoted = false;
  for (const ch of String(cols)) {
    if (ch === '"') quoted = !quoted;
    if (/\s/.test(ch) && !quoted) continue;
    cleaned += ch;
  }
  return cleaned || '*';
}

function createLiteQueryBuilder(table) {
  const state = {
    method: 'GET',
    selectCols: '*',
    countMode: null,
    headOnly: false,
    filters: [],
    orders: [],
    limitVal: null,
    rangeVals: null,
    singleMode: null, // 'single' | 'maybeSingle'
    bodyPayload: null,
    upsertOpts: null,
    wantReturnRepresentation: false
  };

  const builder = {
    select(cols = '*', opts = {}) {
      if (state.method === 'GET') {
        state.selectCols = cleanSelectColumns(cols);
        if (opts && opts.count) state.countMode = opts.count;
        if (opts && opts.head) state.headOnly = true;
      } else {
        state.selectCols = cleanSelectColumns(cols);
        state.wantReturnRepresentation = true;
      }
      return builder;
    },
    insert(rows) {
      state.method = 'POST';
      state.bodyPayload = rows;
      return builder;
    },
    update(values) {
      state.method = 'PATCH';
      state.bodyPayload = values;
      return builder;
    },
    upsert(values, opts = {}) {
      state.method = 'POST';
      state.bodyPayload = values;
      state.upsertOpts = opts;
      return builder;
    },
    delete() {
      state.method = 'DELETE';
      return builder;
    },
    eq(col, val) { state.filters.push([col, `eq.${val}`]); return builder; },
    neq(col, val) { state.filters.push([col, `neq.${val}`]); return builder; },
    gt(col, val) { state.filters.push([col, `gt.${val}`]); return builder; },
    gte(col, val) { state.filters.push([col, `gte.${val}`]); return builder; },
    lt(col, val) { state.filters.push([col, `lt.${val}`]); return builder; },
    lte(col, val) { state.filters.push([col, `lte.${val}`]); return builder; },
    like(col, val) { state.filters.push([col, `like.${val}`]); return builder; },
    ilike(col, val) { state.filters.push([col, `ilike.${val}`]); return builder; },
    is(col, val) { state.filters.push([col, `is.${val}`]); return builder; },
    not(col, op, val) { state.filters.push([col, `not.${op}.${val}`]); return builder; },
    filter(col, op, val) { state.filters.push([col, `${op}.${val}`]); return builder; },
    match(queryObj = {}) {
      for (const [k, v] of Object.entries(queryObj)) state.filters.push([k, `eq.${v}`]);
      return builder;
    },
    contains(col, val) {
      const formatted = Array.isArray(val) ? `{${val.join(',')}}` : (typeof val === 'object' ? JSON.stringify(val) : String(val));
      state.filters.push([col, `cs.${formatted}`]);
      return builder;
    },
    containedBy(col, val) {
      const formatted = Array.isArray(val) ? `{${val.join(',')}}` : (typeof val === 'object' ? JSON.stringify(val) : String(val));
      state.filters.push([col, `cd.${formatted}`]);
      return builder;
    },
    in(col, vals) {
      const formatted = (vals || []).map(v => {
        const s = String(v);
        return /[,()"\\\s]/.test(s) ? `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"` : s;
      }).join(',');
      state.filters.push([col, `in.(${formatted})`]);
      return builder;
    },
    or(expr) {
      state.filters.push(['or', `(${expr})`]);
      return builder;
    },
    order(col, { ascending = true, nullsFirst } = {}) {
      let dir = ascending ? 'asc' : 'desc';
      if (nullsFirst === true) dir += '.nullsfirst';
      else if (nullsFirst === false) dir += '.nullslast';
      state.orders.push(`${col}.${dir}`);
      return builder;
    },
    limit(n) { state.limitVal = n; return builder; },
    range(from, to) { state.rangeVals = [from, to]; return builder; },
    single() { state.singleMode = 'single'; return builder; },
    maybeSingle() { state.singleMode = 'maybeSingle'; return builder; },

    async _execute() {
      // If admin session became active, delegate to full authenticated SDK
      if (realClient || isAdminContext()) {
        const client = realClient || await loadRealSupabase();
        let q = client.from(table);
        if (state.method === 'GET') {
          const selOpts = {};
          if (state.countMode) selOpts.count = state.countMode;
          if (state.headOnly) selOpts.head = true;
          q = q.select(state.selectCols, Object.keys(selOpts).length ? selOpts : undefined);
        } else if (state.method === 'POST' && state.upsertOpts) {
          q = q.upsert(state.bodyPayload, state.upsertOpts);
          if (state.wantReturnRepresentation) q = q.select(state.selectCols);
        } else if (state.method === 'POST') {
          q = q.insert(state.bodyPayload);
          if (state.wantReturnRepresentation) q = q.select(state.selectCols);
        } else if (state.method === 'PATCH') {
          q = q.update(state.bodyPayload);
          if (state.wantReturnRepresentation) q = q.select(state.selectCols);
        } else if (state.method === 'DELETE') {
          q = q.delete();
          if (state.wantReturnRepresentation) q = q.select(state.selectCols);
        }
        for (const [k, v] of state.filters) {
          if (k === 'or') q = q.or(v.slice(1, -1));
          else if (v.startsWith('not.')) {
            const rest = v.slice(4);
            const dotIdx = rest.indexOf('.');
            q = q.not(k, rest.slice(0, dotIdx), rest.slice(dotIdx + 1));
          } else {
            const dotIdx = v.indexOf('.');
            const op = v.slice(0, dotIdx);
            const rawVal = v.slice(dotIdx + 1);
            q = q.filter(k, op, rawVal);
          }
        }
        for (const ord of state.orders) {
          const parts = ord.split('.');
          q = q.order(parts[0], { ascending: parts[1] !== 'desc' });
        }
        if (state.rangeVals) q = q.range(state.rangeVals[0], state.rangeVals[1]);
        else if (state.limitVal !== null) q = q.limit(state.limitVal);
        if (state.singleMode === 'single') q = q.single();
        else if (state.singleMode === 'maybeSingle') q = q.maybeSingle();
        return await q;
      }

      // Fast direct PostgREST execution via native fetch (0 KB external SDK!)
      const params = new URLSearchParams();
      if (state.method === 'GET' || state.wantReturnRepresentation) {
        params.set('select', state.selectCols || '*');
      }
      if (state.upsertOpts?.onConflict) {
        params.set('on_conflict', state.upsertOpts.onConflict);
      }
      for (const [col, val] of state.filters) {
        params.append(col, val);
      }
      if (state.orders.length > 0) {
        params.set('order', state.orders.join(','));
      }
      if (state.rangeVals) {
        params.set('offset', String(state.rangeVals[0]));
        params.set('limit', String(state.rangeVals[1] - state.rangeVals[0] + 1));
      } else if (state.limitVal !== null) {
        params.set('limit', String(state.limitVal));
      }

      const headers = {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        Accept: state.singleMode === 'single'
          ? 'application/vnd.pgrst.object+json'
          : 'application/json'
      };

      const prefers = [];
      if (state.countMode) prefers.push(`count=${state.countMode}`);
      if (state.upsertOpts) {
        prefers.push(state.upsertOpts.ignoreDuplicates ? 'resolution=ignore-duplicates' : 'resolution=merge-duplicates');
      }
      if (state.method !== 'GET') {
        prefers.push(state.wantReturnRepresentation ? 'return=representation' : 'return=minimal');
      }
      if (prefers.length > 0) {
        headers.Prefer = prefers.join(',');
      }
      if (state.bodyPayload !== null) {
        headers['Content-Type'] = 'application/json';
      }

      const httpMethod = state.headOnly ? 'HEAD' : state.method;
      const url = `${SUPABASE_URL}/rest/v1/${encodeURIComponent(table)}?${params.toString()}`;

      try {
        const res = await fetch(url, {
          method: httpMethod,
          headers,
          body: state.bodyPayload !== null ? JSON.stringify(state.bodyPayload) : undefined
        });

        let count = null;
        const contentRange = res.headers.get('content-range');
        if (contentRange && contentRange.includes('/')) {
          const totalStr = contentRange.split('/')[1];
          if (totalStr && totalStr !== '*') count = parseInt(totalStr, 10);
        }

        if (!res.ok) {
          let errPayload = { message: `HTTP ${res.status}`, code: String(res.status) };
          try {
            const parsedErr = await res.json();
            if (parsedErr) errPayload = parsedErr;
          } catch {}
          if (state.singleMode === 'maybeSingle' && res.status === 406) {
            return { data: null, error: null, count };
          }
          return { data: null, error: errPayload, count };
        }

        if (state.headOnly || res.status === 204 || (state.method !== 'GET' && !state.wantReturnRepresentation)) {
          return { data: null, error: null, count };
        }

        const text = await res.text();
        let data = text ? JSON.parse(text) : null;

        if (state.singleMode === 'maybeSingle' && Array.isArray(data)) {
          if (data.length > 1) {
            return { data: null, error: { message: 'Multiple rows returned for maybeSingle' }, count };
          }
          data = data[0] ?? null;
        }

        return { data, error: null, count };
      } catch (err) {
        return { data: null, error: { message: err.message || String(err) }, count: null };
      }
    },

    then(onFulfilled, onRejected) {
      return builder._execute().then(onFulfilled, onRejected);
    },
    catch(onRejected) {
      return builder._execute().catch(onRejected);
    },
    finally(onFinally) {
      return builder._execute().finally(onFinally);
    }
  };

  return builder;
}

// ─── Lazy Auth / Storage / Realtime / RPC Bridges (Used Only on Admin) ──────

const authProxy = {
  async signInWithPassword(creds) { return (await loadRealSupabase()).auth.signInWithPassword(creds); },
  async signOut(scope) { return (await loadRealSupabase()).auth.signOut(scope); },
  async getSession() { return (await loadRealSupabase()).auth.getSession(); },
  async getUser(jwt) { return (await loadRealSupabase()).auth.getUser(jwt); },
  async updateUser(attrs) { return (await loadRealSupabase()).auth.updateUser(attrs); },
  async resetPasswordForEmail(email, opts) { return (await loadRealSupabase()).auth.resetPasswordForEmail(email, opts); },
  onAuthStateChange(callback) {
    let cancelled = false;
    let innerSub = null;
    loadRealSupabase().then(client => {
      if (cancelled) return;
      const { data } = client.auth.onAuthStateChange(callback);
      innerSub = data?.subscription || null;
    }).catch(() => {});
    return {
      data: {
        subscription: {
          unsubscribe() {
            cancelled = true;
            if (innerSub) innerSub.unsubscribe();
          }
        }
      }
    };
  }
};

const storageProxy = {
  from(bucket) {
    return {
      getPublicUrl(filePath) {
        const clean = String(filePath || '').replace(/^\/+/, '');
        return {
          data: {
            publicUrl: `${SUPABASE_URL}/storage/v1/object/public/${encodeURIComponent(bucket)}/${clean}`
          }
        };
      },
      async upload(filePath, fileBody, opts) {
        const client = await loadRealSupabase();
        return client.storage.from(bucket).upload(filePath, fileBody, opts);
      },
      async remove(paths) {
        const client = await loadRealSupabase();
        return client.storage.from(bucket).remove(paths);
      },
      async list(folder, opts) {
        const client = await loadRealSupabase();
        return client.storage.from(bucket).list(folder, opts);
      }
    };
  }
};

function createChannelProxy(name, opts) {
  if (realClient) return realClient.channel(name, opts);
  const listeners = [];
  let realChan = null;
  let unsubscribed = false;
  const proxy = {
    on(type, filter, callback) {
      listeners.push([type, filter, callback]);
      if (realChan) realChan.on(type, filter, callback);
      return proxy;
    },
    subscribe(statusCb) {
      loadRealSupabase().then(client => {
        if (unsubscribed) return;
        realChan = client.channel(name, opts);
        for (const [t, f, cb] of listeners) realChan.on(t, f, cb);
        realChan.subscribe(statusCb);
      }).catch(() => {});
      return proxy;
    },
    async unsubscribe() {
      unsubscribed = true;
      if (realChan) return realChan.unsubscribe();
      return 'ok';
    }
  };
  return proxy;
}

export const supabase = {
  from(table) {
    if (realClient) return realClient.from(table);
    return createLiteQueryBuilder(table);
  },
  auth: authProxy,
  storage: storageProxy,
  channel(name, opts) {
    return createChannelProxy(name, opts);
  },
  async removeChannel(chan) {
    if (chan && typeof chan.unsubscribe === 'function') await chan.unsubscribe();
    if (realClient && chan) {
      try { return await realClient.removeChannel(chan); } catch {}
    }
    return 'ok';
  },
  async rpc(fnName, params, opts) {
    const client = await loadRealSupabase();
    return client.rpc(fnName, params, opts);
  }
};
