export const config = {
  runtime: 'edge',
};

const SUPER_ADMIN_EMAILS = [
  'georgeaguilera001@gmail.com',
  'pay@sfyachtrentals.com',
  'admin@sfyachtrentals.com'
];

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8' };

async function verifyAdminRequest(request, supabaseUrl, supabaseKey) {
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return { ok: false, status: 401, error: 'Unauthorized: missing session token' };
  const token = authHeader.slice(7).trim();
  if (!token) return { ok: false, status: 401, error: 'Unauthorized: empty session token' };

  const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: supabaseKey }
  });
  if (!userRes.ok) return { ok: false, status: 401, error: 'Unauthorized: invalid or expired session' };
  const user = await userRes.json();

  const emailLower = String(user?.email || '').trim().toLowerCase();
  if (
    SUPER_ADMIN_EMAILS.includes(emailLower) ||
    user?.role === 'admin' ||
    user?.user_metadata?.role === 'admin' ||
    user?.app_metadata?.role === 'admin'
  ) {
    return { ok: true, user };
  }

  const staffRes = await fetch(`${supabaseUrl}/rest/v1/staff_users?id=eq.${encodeURIComponent(user.id)}&select=role,permissions`, {
    headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` }
  });
  const rows = staffRes.ok ? await staffRes.json() : [];
  const staff = rows?.[0];
  const roleLower = String(staff?.role || '').trim().toLowerCase();
  const canEditStaff = ['admin', 'owner', 'superadmin', 'super admin'].includes(roleLower) ||
                       Boolean(staff?.permissions?.staff?.create_edit);

  if (!canEditStaff) {
    return { ok: false, status: 403, error: 'Forbidden: admin permission required' };
  }
  return { ok: true, user };
}

export default async function handler(request) {
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: JSON_HEADERS });
  }

  try {
    const supabaseUrl = process.env.SUPABASE_URL || 'https://udacadmmeyvykiiptsvb.supabase.co';
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseKey) {
      return new Response(JSON.stringify({ error: 'Server configuration error: missing service role key' }), { status: 500, headers: JSON_HEADERS });
    }

    const authCheck = await verifyAdminRequest(request, supabaseUrl, supabaseKey);
    if (!authCheck.ok) {
      return new Response(JSON.stringify({ error: authCheck.error }), { status: authCheck.status, headers: JSON_HEADERS });
    }

    const { id, password } = await request.json();

    if (!id || !password) {
      return new Response(JSON.stringify({ error: 'User ID and Password are required' }), { status: 400, headers: JSON_HEADERS });
    }

    // 1. Try to update Auth User password using Supabase Admin API
    const authPayload = { password: password };
    const authRes = await fetch(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: {
        'apikey': supabaseKey,
        'Authorization': `Bearer ${supabaseKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(authPayload)
    });

    const authData = await authRes.json();

    if (authRes.ok) {
      return new Response(JSON.stringify({ success: true, action: 'updated' }), { status: 200, headers: JSON_HEADERS });
    }

    // 2. If it fails because the user doesn't exist (404), create them
    if (authRes.status === 404 || authData?.msg?.includes('not found') || authData?.message?.includes('not found') || authData?.error_code === 'user_not_found') {
      const dbRes = await fetch(`${supabaseUrl}/rest/v1/staff_users?id=eq.${encodeURIComponent(id)}&select=email,name`, {
        method: 'GET',
        headers: {
          'apikey': supabaseKey,
          'Authorization': `Bearer ${supabaseKey}`,
          'Content-Type': 'application/json'
        }
      });
      const dbData = await dbRes.json();

      if (!dbRes.ok || !dbData || dbData.length === 0) {
        return new Response(JSON.stringify({ error: 'Failed to find staff record to create auth user', details: dbData }), { status: 404, headers: JSON_HEADERS });
      }

      const staffUser = dbData[0];
      const createPayload = {
        id: id,
        email: staffUser.email,
        password: password,
        email_confirm: true,
        user_metadata: {
          name: staffUser.name,
          needs_password_change: false
        }
      };

      const createRes = await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
        method: 'POST',
        headers: {
          'apikey': supabaseKey,
          'Authorization': `Bearer ${supabaseKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(createPayload)
      });

      const createData = await createRes.json();

      if (!createRes.ok) {
        return new Response(JSON.stringify({ error: 'Failed to create missing auth user', details: createData }), { status: createRes.status, headers: JSON_HEADERS });
      }

      if (createData.id && createData.id !== id) {
        await fetch(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(createData.id)}`, {
          method: 'DELETE',
          headers: {
            'apikey': supabaseKey,
            'Authorization': `Bearer ${supabaseKey}`
          }
        });
        return new Response(JSON.stringify({ error: 'Cannot create auth user: GoTrue ignored specific UUID. Please contact support.' }), { status: 500, headers: JSON_HEADERS });
      }

      return new Response(JSON.stringify({ success: true, action: 'created', new_id: createData.id }), { status: 200, headers: JSON_HEADERS });
    }

    if (authData?.msg?.includes('password') || authData?.message?.includes('password')) {
      return new Response(JSON.stringify({ error: authData.msg || authData.message, details: authData }), { status: authRes.status, headers: JSON_HEADERS });
    }

    return new Response(JSON.stringify({ error: 'Failed to update user password', details: authData }), { status: authRes.status, headers: JSON_HEADERS });

  } catch (err) {
    console.error('Error updating user password:', err);
    return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: JSON_HEADERS });
  }
}
