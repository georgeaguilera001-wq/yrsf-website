export const config = {
  runtime: 'edge'
};

const SUPER_ADMIN_EMAILS = [
  'georgeaguilera001@gmail.com',
  'pay@sfyachtrentals.com',
  'admin@sfyachtrentals.com'
];

export default async function handler(req) {
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return new Response('Unauthorized - Missing Token', { status: 401 });
  }

  const token = authHeader.slice(7).trim();
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://udacadmmeyvykiiptsvb.supabase.co';
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    return new Response('Server configuration error', { status: 500 });
  }

  // 1. Verify User Token
  const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: supabaseAnonKey }
  });
  if (!userRes.ok) return new Response('Unauthorized - Invalid Token', { status: 401 });
  const user = await userRes.json();

  // 2. Verify Super Admin Email or Admin Role in staff_users
  const emailLower = String(user?.email || '').trim().toLowerCase();
  let isAdmin = SUPER_ADMIN_EMAILS.includes(emailLower) ||
                user?.role === 'admin' ||
                user?.user_metadata?.role === 'admin' ||
                user?.app_metadata?.role === 'admin';

  if (!isAdmin) {
    const roleRes = await fetch(`${supabaseUrl}/rest/v1/staff_users?id=eq.${encodeURIComponent(user.id)}&select=role`, {
      headers: { Authorization: `Bearer ${token}`, apikey: supabaseAnonKey }
    });
    const roles = await roleRes.json();
    const staffRole = String(roles?.[0]?.role || '').trim().toLowerCase();
    isAdmin = roleRes.ok && ['admin', 'owner', 'superadmin', 'super admin'].includes(staffRole);
  }

  if (!isAdmin) {
    return new Response('Forbidden - Admin access required', { status: 403 });
  }

  // 3. Trigger Deploy Hook
  const deployHookUrl = process.env.VERCEL_DEPLOY_HOOK;
  if (!deployHookUrl) {
    return new Response('Vercel Deploy Hook not configured in environment variables.', { status: 500 });
  }

  try {
    const response = await fetch(deployHookUrl, { method: 'POST' });
    if (!response.ok) {
      throw new Error(`Deploy hook failed with status: ${response.status}`);
    }
    return new Response('Deploy triggered successfully.', { status: 200 });
  } catch (error) {
    return new Response(error.message, { status: 500 });
  }
}
