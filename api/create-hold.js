const Stripe = require('stripe');
const { createClient } = require('@supabase/supabase-js');
const crypto = require('crypto');
const { handleInstantBookingHttp } = require('../lib/instant-booking-handler.js');

// Helper to convert "1:30 PM" to minutes since midnight
function timeToMins(timeStr) {
  if (!timeStr) return 0;
  const match = timeStr.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!match) return 0;
  let h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  const ap = match[3].toUpperCase();
  if (ap === 'PM' && h !== 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  return (h * 60) + m;
}

module.exports = async (req, res) => {
  // CORS headers
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version');

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  const action = req.query?.action || req.body?.action || '';
  if (
    action === 'availability' ||
    action === 'confirm_session' ||
    action === 'instant_book' ||
    action === 'reconcile_paid_holds'
  ) {
    return handleInstantBookingHttp(req, res);
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const stripe = Stripe(process.env.STRIPE_SECRET_KEY);

  try {
    const payload = req.body;

    // Multi-boat combined hold support (payload.boats = [{ boat_id, boat_name, booking_date, start_time, duration_hours, customer_name, customer_phone, customer_email, total_price, deposit_amount }, ...])
    if (Array.isArray(payload.boats) && payload.boats.length >= 2) {
      const supabaseUrl = process.env.SUPABASE_URL;
      const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (!supabaseUrl || !supabaseServiceKey) {
        return res.status(500).json({ error: 'Server configuration error' });
      }
      const supabase = createClient(supabaseUrl, supabaseServiceKey);

      for (let i = 0; i < payload.boats.length; i++) {
        const b = payload.boats[i];
        if (!b.boat_id || !b.booking_date || !b.start_time || !b.duration_hours || b.deposit_amount === undefined || b.total_price === undefined) {
          return res.status(400).json({ error: `Missing required booking information for Boat ${i + 1}.` });
        }
      }

      const allowDoubleBooking = payload.allow_double_booking || payload.ignore_overlap || false;
      if (!allowDoubleBooking) {
        for (const b of payload.boats) {
          const newStartMins = timeToMins(b.start_time);
          const newEndMins = newStartMins + (parseInt(b.duration_hours, 10) * 60);
          const { data: boatRec } = await supabase.from('boats').select('quantity, allow_double_booking').eq('id', b.boat_id).single();
          const maxAllowed = boatRec ? (parseInt(boatRec.quantity, 10) || (boatRec.allow_double_booking ? 99 : 1)) : 1;
          if (maxAllowed <= 1) {
            const { data: bookings, error: bookingsErr } = await supabase
              .from('bookings')
              .select('start_time, duration_hours, status')
              .eq('boat_id', b.boat_id)
              .eq('booking_date', b.booking_date)
              .neq('status', 'cancelled');
            if (bookingsErr) throw bookingsErr;
            for (const ex of bookings || []) {
              const bStart = timeToMins(ex.start_time);
              const bEnd = bStart + ((parseInt(ex.duration_hours, 10) || 4) * 60);
              if (newStartMins < bEnd && newEndMins > bStart) {
                return res.status(409).json({ error: `${b.boat_name || 'Selected boat'} overlaps with an existing confirmed booking.` });
              }
            }
          }
        }
      }

      const holdIds = payload.boats.map(() => crypto.randomUUID());
      const shortTokens = [];
      for (let idx = 0; idx < payload.boats.length; idx++) {
        let tok = '';
        let ok = false;
        for (let attempt = 0; attempt < 5; attempt++) {
          tok = crypto.randomBytes(3).toString('hex');
          if (shortTokens.includes(tok)) continue;
          const { count } = await supabase.from('booking_holds').select('id', { count: 'exact', head: true }).eq('short_token', tok);
          if (count === 0) { ok = true; break; }
        }
        if (!ok) throw new Error('Failed to generate unique short token.');
        shortTokens.push(tok);
      }

      const lineItems = [];
      let totalDeposit = 0;
      payload.boats.forEach((b, idx) => {
        const dep = parseFloat(b.deposit_amount) || 0;
        if (dep > 0) {
          totalDeposit += dep;
          lineItems.push({
            price_data: {
              currency: 'usd',
              product_data: {
                name: `Boat ${idx + 1} Charter Deposit — ${b.boat_name || 'Custom'}`,
                description: `Date: ${b.booking_date} | Time: ${b.start_time} | Duration: ${b.duration_hours} hrs${b.customer_name ? ` | Guest: ${b.customer_name}` : ''}`
              },
              unit_amount: Math.round(dep * 100)
            },
            quantity: 1
          });
        }
      });

      if (totalDeposit <= 0 || lineItems.length === 0) {
        return res.status(400).json({ error: 'Combined deposit amount must be greater than 0' });
      }

      const primaryEmail = String(payload.boats[0]?.customer_email || '').trim();
      const validPrimaryEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(primaryEmail) ? primaryEmail : undefined;
      const origin = req.headers.origin || req.headers.referer?.slice(0, -1) || 'https://www.sfyachtrentals.com';
      const session = await stripe.checkout.sessions.create({
        payment_method_types: ['card'],
        line_items: lineItems,
        mode: 'payment',
        ...(validPrimaryEmail
          ? {
              customer_email: validPrimaryEmail,
              payment_intent_data: {
                receipt_email: validPrimaryEmail,
                description: `Yacht Rentals of South Florida — Group Charter Deposit (${payload.boats.length} Yachts)`
              }
            }
          : {}),
        success_url: `${origin}/?payment_success=true&session_id={CHECKOUT_SESSION_ID}&hold_id=${holdIds[0]}`,
        cancel_url: `${origin}/`,
        metadata: {
          hold_id: holdIds[0],
          hold_ids: holdIds.join(','),
          payment_type: 'deposit'
        }
      });

      const expiresAt = new Date(Date.now() + 5 * 60000);
      const rowsToInsert = payload.boats.map((b, idx) => ({
        id: holdIds[idx],
        short_token: shortTokens[idx],
        boat_id: b.boat_id,
        booking_date: b.booking_date,
        start_time: b.start_time,
        duration_hours: b.duration_hours,
        customer_name: b.customer_name || null,
        customer_phone: b.customer_phone || null,
        customer_email: b.customer_email || null,
        total_price: parseFloat(b.total_price) || 0,
        deposit_amount: parseFloat(b.deposit_amount) || 0,
        stripe_session_id: session.id,
        stripe_session_url: session.url,
        status: 'pending_payment',
        expires_at: expiresAt.toISOString()
      }));

      const { error: insertErr } = await supabase.from('booking_holds').insert(rowsToInsert);
      if (insertErr) throw insertErr;

      return res.status(200).json({
        hold_id: holdIds[0],
        hold_ids: holdIds,
        short_token: shortTokens[0],
        short_url: `${origin}/pay/${shortTokens[0]}`,
        expires_at: expiresAt.toISOString()
      });
    }
    
    // Validate essential payload fields
    if (!payload.boat_id || !payload.booking_date || !payload.start_time || !payload.duration_hours || payload.deposit_amount === undefined || payload.total_price === undefined) {
      return res.status(400).json({ error: 'Missing required booking information for hold.' });
    }

    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseServiceKey) {
      return res.status(500).json({ error: 'Server configuration error' });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // 1. Availability & Multi-Unit Check
    const allowDoubleBooking = payload.allow_double_booking || payload.ignore_overlap || false;

    if (!allowDoubleBooking) {
      const newStartMins = timeToMins(payload.start_time);
      const newEndMins = newStartMins + (parseInt(payload.duration_hours, 10) * 60);

      // Check boat record to see if multi-unit quantity or double-booking is enabled
      const { data: boatRec } = await supabase.from('boats').select('quantity, allow_double_booking').eq('id', payload.boat_id).single();
      const maxAllowed = boatRec ? (parseInt(boatRec.quantity, 10) || (boatRec.allow_double_booking ? 99 : 1)) : 1;

      if (maxAllowed <= 1) {
        // Fetch existing bookings for this boat and date
        const { data: bookings, error: bookingsErr } = await supabase
          .from('bookings')
          .select('start_time, duration_hours, status')
          .eq('boat_id', payload.boat_id)
          .eq('booking_date', payload.booking_date)
          .neq('status', 'cancelled');

        if (bookingsErr) throw bookingsErr;

        for (const b of bookings || []) {
          const bStart = timeToMins(b.start_time);
          const bEnd = bStart + ((parseInt(b.duration_hours, 10) || 4) * 60);
          if (newStartMins < bEnd && newEndMins > bStart) {
            return res.status(409).json({ error: 'Slot overlaps with an existing confirmed booking.' });
          }
        }

        // Fetch active holds
        const { data: holds, error: holdsErr } = await supabase
          .from('booking_holds')
          .select('start_time, duration_hours, expires_at, status')
          .eq('boat_id', payload.boat_id)
          .eq('booking_date', payload.booking_date)
          .in('status', ['pending_payment', 'paid', 'finalized']);

        if (holdsErr) throw holdsErr;

        const now = new Date();
        for (const h of holds || []) {
          const expiresAt = new Date(h.expires_at);
          if (h.status === 'pending_payment' && expiresAt <= now) {
            continue;
          }
          const hStart = timeToMins(h.start_time);
          const hEnd = hStart + ((parseInt(h.duration_hours, 10) || 4) * 60);
          if (newStartMins < hEnd && newEndMins > hStart) {
            return res.status(409).json({ error: 'Slot is currently temporarily held by another pending transaction.' });
          }
        }
      }
    }

    // 2. Generate short token
    let shortToken = '';
    let isUnique = false;
    for (let i = 0; i < 5; i++) {
      shortToken = crypto.randomBytes(3).toString('hex'); // 6 chars
      const { count } = await supabase.from('booking_holds').select('id', { count: 'exact', head: true }).eq('short_token', shortToken);
      if (count === 0) {
        isUnique = true;
        break;
      }
    }
    
    if (!isUnique) throw new Error('Failed to generate unique short token.');

    // 3. Create Stripe Checkout Session
    const amountToCharge = parseFloat(payload.deposit_amount);
    if (amountToCharge <= 0) {
      return res.status(400).json({ error: 'Deposit amount must be greater than 0' });
    }
    const amountInCents = Math.round(amountToCharge * 100);
    const origin = req.headers.origin || req.headers.referer?.slice(0, -1) || 'https://www.sfyachtrentals.com';

    // Hold id generated manually so we can use it in metadata
    const holdId = crypto.randomUUID();
    const holdCustEmail = String(payload.customer_email || '').trim();
    const validHoldEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(holdCustEmail) ? holdCustEmail : undefined;

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: [{
        price_data: {
          currency: 'usd',
          product_data: {
            name: `Yacht Charter Deposit - ${payload.boat_name || 'Custom'}`,
            description: `Date: ${payload.booking_date} | Time: ${payload.start_time} | Duration: ${payload.duration_hours} hrs`,
          },
          unit_amount: amountInCents,
        },
        quantity: 1,
      }],
      mode: 'payment',
      ...(validHoldEmail
        ? {
            customer_email: validHoldEmail,
            payment_intent_data: {
              receipt_email: validHoldEmail,
              description: `Yacht Rentals of South Florida — ${payload.boat_name || 'Yacht Charter'} Deposit (${payload.booking_date} @ ${payload.start_time})`
            }
          }
        : {}),
      success_url: `${origin}/?payment_success=true&session_id={CHECKOUT_SESSION_ID}&hold_id=${holdId}`,
      cancel_url: `${origin}/`,
      metadata: {
        hold_id: holdId,
        payment_type: 'deposit'
      }
    });

    // 4. Insert into booking_holds
    const expiresAt = new Date(Date.now() + 5 * 60000); // 5 minutes

    const { error: insertErr } = await supabase
      .from('booking_holds')
      .insert({
        id: holdId,
        short_token: shortToken,
        boat_id: payload.boat_id,
        booking_date: payload.booking_date,
        start_time: payload.start_time,
        duration_hours: payload.duration_hours,
        customer_name: payload.customer_name || null,
        customer_phone: payload.customer_phone || null,
        customer_email: payload.customer_email || null,
        total_price: parseFloat(payload.total_price),
        deposit_amount: amountToCharge,
        stripe_session_id: session.id,
        stripe_session_url: session.url,
        status: 'pending_payment',
        expires_at: expiresAt.toISOString()
      });

    if (insertErr) throw insertErr;

    // Return the hold details
    return res.status(200).json({
      hold_id: holdId,
      short_token: shortToken,
      short_url: `${origin}/pay/${shortToken}`,
      expires_at: expiresAt.toISOString()
    });

  } catch (error) {
    console.error('Error creating hold:', error);
    return res.status(500).json({ error: error.message });
  }
};
