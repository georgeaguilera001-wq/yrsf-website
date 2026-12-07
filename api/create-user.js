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
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: JSON_HEADERS
    });
  }

  try {
    const supabaseUrl = process.env.SUPABASE_URL || 'https://udacadmmeyvykiiptsvb.supabase.co';
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseKey) {
      return new Response(JSON.stringify({ error: 'Server configuration error: missing service role key' }), {
        status: 500,
        headers: JSON_HEADERS
      });
    }

    const authCheck = await verifyAdminRequest(request, supabaseUrl, supabaseKey);
    if (!authCheck.ok) {
      return new Response(JSON.stringify({ error: authCheck.error }), {
        status: authCheck.status,
        headers: JSON_HEADERS
      });
    }

    const { name, email, role, pay_type, hourly_rate, commission_rate, pin_code, permissions } = await request.json();

    if (!email || !name) {
      return new Response(JSON.stringify({ error: 'Email and Name are required' }), {
        status: 400,
        headers: JSON_HEADERS
      });
    }

    // 1. Create Auth User using Supabase Admin API
    const authPayload = {
      email,
      password: '1234password',
      email_confirm: true,
      user_metadata: {
        name: name,
        needs_password_change: true
      }
    };

    const authRes = await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
      method: 'POST',
      headers: {
        'apikey': supabaseKey,
        'Authorization': `Bearer ${supabaseKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(authPayload)
    });

    const authData = await authRes.json();

    if (!authRes.ok) {
      if (authData.msg?.includes('already exists') || authData.message?.includes('already exists')) {
        return new Response(JSON.stringify({ error: 'A user with this email already exists in Authentication.' }), {
          status: 400,
          headers: JSON_HEADERS
        });
      }
      return new Response(JSON.stringify({ error: 'Failed to create auth user', details: authData }), {
        status: authRes.status,
        headers: JSON_HEADERS
      });
    }

    // 2. Insert into staff_users synced with Auth User ID
    const authUserId = authData.id;
    const dbPayload = {
      id: authUserId,
      name,
      email,
      role,
      pay_type,
      hourly_rate,
      commission_rate,
      pin_code,
      permissions
    };

    const dbRes = await fetch(`${supabaseUrl}/rest/v1/staff_users`, {
      method: 'POST',
      headers: {
        'apikey': supabaseKey,
        'Authorization': `Bearer ${supabaseKey}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=representation'
      },
      body: JSON.stringify(dbPayload)
    });

    const dbData = await dbRes.json();

    if (!dbRes.ok) {
      return new Response(JSON.stringify({ error: 'Failed to insert staff user record', details: dbData }), {
        status: dbRes.status,
        headers: JSON_HEADERS
      });
    }

    return new Response(JSON.stringify({ success: true, user: dbData[0] }), {
      status: 200,
      headers: JSON_HEADERS
    });

  } catch (err) {
    console.error('Error creating user:', err);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: JSON_HEADERS
    });
  }
}
