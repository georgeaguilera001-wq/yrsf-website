const { createClient } = require('@supabase/supabase-js');
const { runPostCharterReminderCheck } = require('../lib/post-charter-reminders.js');

const supabaseUrl = process.env.SUPABASE_URL || 'https://udacadmmeyvykiiptsvb.supabase.co';
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVkYWNhZG1tZXl2eWtpaXB0c3ZiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI3MzY1MzAsImV4cCI6MjA5ODMxMjUzMH0.8cPpGjkEZ7WgChuwwovbK9rhjHRClnIElyygYABycR8';
const supabase = createClient(supabaseUrl, supabaseKey);

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // Consolidated route for `/api/post-charter-reminders` (authenticated admin check)
  if (req.query?.action === 'check_reminders') {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (req.method !== 'GET' && req.method !== 'POST') {
      return res.status(405).json({ error: 'Method Not Allowed' });
    }
    const authHeader = req.headers.authorization || req.headers.Authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Missing Authorization token' });
    }
    const token = authHeader.slice(7).trim();
    try {
      const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: supabaseKey
        }
      });
      if (!userRes.ok) {
        return res.status(401).json({ error: 'Invalid session token' });
      }
      const result = await runPostCharterReminderCheck({ supabase });
      return res.status(200).json(result);
    } catch (err) {
      console.error('[push-subscribe:check_reminders] Error:', err);
      return res.status(500).json({ error: err.message || 'Internal Server Error' });
    }
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

  try {
    const { subscription } = req.body || {};
    if (!subscription || !subscription.endpoint) {
      return res.status(400).json({ error: 'Invalid subscription object' });
    }

    const { data: currentSettings } = await supabase
      .from('site_settings')
      .select('value')
      .eq('key', 'push_subscriptions')
      .maybeSingle();
    let subs = Array.isArray(currentSettings?.value) ? currentSettings.value : [];

    if (!subs.some(s => s.endpoint === subscription.endpoint)) {
      subs.push(subscription);
      await supabase.from('site_settings').upsert({
        key: 'push_subscriptions',
        value: subs,
        updated_at: new Date().toISOString()
      });
    }

    return res.status(200).json({ success: true, message: 'Subscription saved.' });
  } catch (error) {
    console.error('Subscription error:', error);
    return res.status(500).json({ error: error.message });
  }
};
