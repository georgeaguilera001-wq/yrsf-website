const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const { createClient } = require('@supabase/supabase-js');
const receiptHandler = require('../lib/receipt-handler.js');
const { parseConfirmationBreakdown } = require('../lib/confirmation-pdf.js');

module.exports = async (req, res) => {
  if (req.query && req.query.__receipt === '1') {
    return receiptHandler(req, res);
  }
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const supabaseUrl = process.env.SUPABASE_URL || 'https://udacadmmeyvykiiptsvb.supabase.co';
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVkYWNhZG1tZXl2eWtpaXB0c3ZiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI3MzY1MzAsImV4cCI6MjA5ODMxMjUzMH0.8cPpGjkEZ7WgChuwwovbK9rhjHRClnIElyygYABycR8';

  if (!supabaseUrl || !supabaseServiceKey) {
    return res.status(500).json({ error: 'Server configuration error' });
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  // Helpers for validating distinct boat representatives in a group charter
  function normName(s) {
    return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }
  function normPhone(s) {
    let digits = String(s || '').replace(/\D/g, '');
    if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
    return digits;
  }
  function normEmail(s) {
    return String(s || '').trim().toLowerCase();
  }
  function extractGroupId(specialRequests) {
    const m = String(specialRequests || '').match(/\[GroupCharter:([^\]|]+)/i);
    return m ? m[1].trim() : null;
  }
  function validateDistinctRepresentatives(repList) {
    const names = new Map();
    const phones = new Map();
    const emails = new Map();
    for (let i = 0; i < repList.length; i++) {
      const r = repList[i];
      const label = r.boat_name ? `Boat ${i + 1} (${r.boat_name})` : `Boat ${i + 1}`;
      const n = normName(r.customer_name);
      const p = normPhone(r.customer_phone);
      const e = normEmail(r.customer_email);
      if (!n || n === 'tbd' || n === 'guest') {
        return `Please enter the full name of the representative for ${label}.`;
      }
      if (p.length < 7) {
        return `Please enter a valid phone number for ${label}.`;
      }
      if (!e || !e.includes('@')) {
        return `Please enter a valid email address for ${label}.`;
      }
      if (names.has(n)) {
        return `Each yacht must have a different representative: ${label} cannot use the same full name as ${names.get(n)}.`;
      }
      if (phones.has(p)) {
        return `Each yacht must have a different phone number: ${label} cannot use the same phone number as ${phones.get(p)}.`;
      }
      if (emails.has(e)) {
        return `Each yacht must have a different email address: ${label} cannot use the same email address as ${emails.get(e)}.`;
      }
      names.set(n, label);
      phones.set(p, label);
      emails.set(e, label);
    }
    return null;
  }

  async function attachBoatImage(booking) {
    if (!booking) return booking;
    const boatCols =
      'id, name, location, captain_hourly_rate, boat_hourly_rate, minimum_charter_duration, price_2hr, price_3hr, price_4hr, price_6hr, price_8hr, price_half_day, price_full_day, boat_prices(*)';
    let boatObj = null;

    if (booking.boat_id) {
      const [imgRes, boatRes] = await Promise.all([
        supabase.from('boat_images').select('url').eq('boat_id', booking.boat_id).eq('is_primary', true).maybeSingle(),
        supabase.from('boats').select(boatCols).eq('id', booking.boat_id).maybeSingle()
      ]);
      if (imgRes && imgRes.data) {
        booking.boat_image = imgRes.data.url;
      } else {
        const { data: fallbackImg } = await supabase.from('boat_images').select('url').eq('boat_id', booking.boat_id).limit(1).maybeSingle();
        if (fallbackImg) booking.boat_image = fallbackImg.url;
      }
      if (boatRes && boatRes.data) {
        boatObj = boatRes.data;
        if (boatObj.location) booking.boat_location = String(boatObj.location).trim();
      }
    } else if (booking.boat_name && String(booking.boat_name).trim()) {
      const { data: byName } = await supabase
        .from('boats')
        .select(boatCols)
        .ilike('name', String(booking.boat_name).trim())
        .limit(1)
        .maybeSingle();
      if (byName) {
        boatObj = byName;
        if (boatObj.location) booking.boat_location = String(boatObj.location).trim();
      }
    }

    try {
      const bd = parseConfirmationBreakdown(booking, boatObj?.captain_hourly_rate || 0, boatObj);
      booking.has_discount = Boolean(bd.hasDiscount);
      booking.original_total_price = bd.originalTotalPrice;
      booking.discount_savings = bd.totalDiscountSavings;
      booking.pre_tax_discount = bd.effectiveDiscount;
    } catch {}

    return booking;
  }

  // --- GET CHECKOUT DETAILS ---
  if (req.method === 'GET') {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    try {
      const { id, ids } = req.query;
      const selectCols = 'id, boat_id, boat_name, booking_date, start_time, duration_hours, total_price, deposit_amount, status, guest_count, customer_name, customer_email, customer_phone, special_requests';

      // Multi-boat group portal (?ids=uuid1,uuid2)
      if (ids) {
        const idList = String(ids).split(',').map(s => s.trim()).filter(Boolean);
        if (idList.length === 0) return res.status(400).json({ error: 'ids is required' });

        const { data: rows, error } = await supabase
          .from('bookings')
          .select(selectCols)
          .in('id', idList);

        if (error || !rows || rows.length === 0) return res.status(404).json({ error: 'Group bookings not found' });

        // Preserve requested order
        const ordered = idList.map(reqId => rows.find(r => r.id === reqId)).filter(Boolean);
        await Promise.all(ordered.map(b => attachBoatImage(b)));

        const { data: addons } = await supabase.from('addons').select('*').eq('status', 'active').order('sort_order', { ascending: true });
        return res.status(200).json({
          bookings: ordered,
          booking: ordered[0],
          available_addons: addons || []
        });
      }

      if (!id) return res.status(400).json({ error: 'id is required' });

      const { data: booking, error } = await supabase
        .from('bookings')
        .select(selectCols)
        .eq('id', id)
        .single();

      if (error || !booking) return res.status(404).json({ error: 'Booking not found' });

      await attachBoatImage(booking);

      // If this single booking belongs to a group charter, include sibling contact summaries
      // so the client & server can ensure this boat's representative isn't duplicating another boat's rep.
      const groupId = extractGroupId(booking.special_requests);
      if (groupId) {
        const { data: siblings } = await supabase
          .from('bookings')
          .select('id, boat_name, customer_name, customer_phone, customer_email, status')
          .eq('booking_date', booking.booking_date)
          .neq('id', booking.id)
          .neq('status', 'cancelled')
          .ilike('special_requests', `%[GroupCharter:${groupId}%`);
        booking.group_id = groupId;
        booking.group_siblings = (siblings || []).filter(s => {
          const n = normName(s.customer_name);
          return n && n !== 'tbd' && n !== 'guest';
        });
      }

      const { data: addons } = await supabase.from('addons').select('*').eq('status', 'active').order('sort_order', { ascending: true });
      booking.available_addons = addons || [];

      return res.status(200).json({ booking });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  // --- CREATE CHECKOUT SESSION ---
  if (req.method === 'POST') {
    try {
      // Combined Multi-Boat Group Deposit Checkout
      if (Array.isArray(req.body.group_bookings) && req.body.group_bookings.length >= 2) {
        const { group_bookings, customer_addons } = req.body;
        const idList = group_bookings.map(g => g.booking_id).filter(Boolean);
        if (idList.length !== group_bookings.length) {
          return res.status(400).json({ error: 'Each boat in group_bookings requires a booking_id.' });
        }

        const { data: dbBookings, error: dbErr } = await supabase
          .from('bookings')
          .select('*')
          .in('id', idList);

        if (dbErr || !dbBookings || dbBookings.length !== idList.length) {
          return res.status(404).json({ error: 'One or more bookings in this group could not be found.' });
        }

        const orderedBookings = idList.map(reqId => dbBookings.find(b => b.id === reqId));

        // Validate that every boat has a distinct representative (name, phone, email)
        const repCheckList = group_bookings.map((g, idx) => ({
          boat_name: orderedBookings[idx]?.boat_name,
          customer_name: g.customer_name,
          customer_phone: g.customer_phone,
          customer_email: g.customer_email
        }));
        const dupError = validateDistinctRepresentatives(repCheckList);
        if (dupError) {
          return res.status(400).json({ error: dupError });
        }

        // Compute optional add-ons (attached to Boat 1)
        let additionalAddonCost = 0;
        let addonStrings = [];
        if (customer_addons && Array.isArray(customer_addons) && customer_addons.length > 0) {
          const addonIds = customer_addons.map(a => a.id).filter(Boolean);
          if (addonIds.length > 0) {
            const { data: realAddons } = await supabase.from('addons').select('id, name, price_value').in('id', addonIds);
            if (realAddons && realAddons.length > 0) {
              customer_addons.forEach(ca => {
                const real = realAddons.find(r => r.id === ca.id);
                if (real) {
                  const price = parseFloat(real.price_value) || 0;
                  const qty = parseInt(ca.qty, 10) || 1;
                  additionalAddonCost += (price * qty);
                  const priceStr = price > 0 ? ` ($${(price * qty).toFixed(2)})` : '';
                  addonStrings.push(`[Addon: ${qty}x ${real.name}${priceStr}]`);
                }
              });
            }
          }
        }

        // Update each booking's representative details (and Boat 1 add-ons if any)
        const lineItems = [];
        let combinedDeposit = 0;

        for (let i = 0; i < orderedBookings.length; i++) {
          const b = orderedBookings[i];
          const input = group_bookings[i];
          const upd = {
            customer_name: String(input.customer_name).trim(),
            customer_email: String(input.customer_email).trim(),
            customer_phone: String(input.customer_phone).trim(),
            guest_count: parseInt(input.guest_count, 10) || b.guest_count || 1
          };

          let boatTotal = parseFloat(b.total_price) || 0;
          let boatDeposit = parseFloat(b.deposit_amount) || 0;

          if (i === 0 && additionalAddonCost > 0) {
            boatTotal += additionalAddonCost;
            boatDeposit += (additionalAddonCost / 2);
            const existingReqs = b.special_requests || '';
            upd.special_requests = addonStrings.join('\n') + (existingReqs ? '\n\n' + existingReqs : '');
            upd.total_price = boatTotal;
            upd.deposit_amount = boatDeposit;
            upd.remaining_balance = Math.max(0, boatTotal - boatDeposit);
          }

          await supabase.from('bookings').update(upd).eq('id', b.id);
          b.customer_name = upd.customer_name;
          b.customer_email = upd.customer_email;
          b.customer_phone = upd.customer_phone;
          b.guest_count = upd.guest_count;
          b.total_price = boatTotal;
          b.deposit_amount = boatDeposit;

          if (boatDeposit > 0) {
            combinedDeposit += boatDeposit;
            lineItems.push({
              price_data: {
                currency: 'usd',
                product_data: {
                  name: `Boat ${i + 1} Deposit — ${b.boat_name || 'Yacht Charter'}`,
                  description: `Rep: ${b.customer_name} | Date: ${b.booking_date || 'TBD'} @ ${b.start_time || 'TBD'} (${b.duration_hours || 4} hrs)`
                },
                unit_amount: Math.round(boatDeposit * 100)
              },
              quantity: 1
            });
          }
        }

        if (combinedDeposit <= 0 || lineItems.length === 0) {
          return res.status(400).json({ error: 'Combined deposit amount must be greater than 0.' });
        }

        const groupReceiptEmail = orderedBookings[0].customer_email || undefined;
        const origin = req.headers.origin || req.headers.referer?.slice(0, -1) || 'https://www.sfyachtrentals.com';
        const session = await stripe.checkout.sessions.create({
          payment_method_types: ['card'],
          line_items: lineItems,
          mode: 'payment',
          customer_email: groupReceiptEmail,
          ...(groupReceiptEmail
            ? {
                payment_intent_data: {
                  receipt_email: groupReceiptEmail,
                  description: `Yacht Rentals of South Florida — Group Charter Deposit (${orderedBookings.length} Yachts)`
                }
              }
            : {}),
          success_url: `${origin}/?payment_success=true&session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${origin}/`,
          metadata: {
            booking_id: orderedBookings[0].id,
            booking_ids: orderedBookings.map(b => b.id).join(','),
            payment_type: 'deposit'
          }
        });

        const crypto = require('crypto');
        const expiresAt = new Date(Date.now() + 5 * 60000);
        let primaryShortToken = '';

        for (let i = 0; i < orderedBookings.length; i++) {
          const b = orderedBookings[i];
          const shortToken = crypto.randomBytes(3).toString('hex');
          if (i === 0) primaryShortToken = shortToken;
          await supabase.from('booking_holds').insert({
            id: crypto.randomUUID(),
            short_token: shortToken,
            boat_id: b.boat_id || null,
            booking_date: b.booking_date,
            start_time: b.start_time || 'TBD',
            duration_hours: b.duration_hours || 4,
            customer_name: b.customer_name,
            customer_phone: b.customer_phone,
            customer_email: b.customer_email,
            total_price: parseFloat(b.total_price || 0),
            deposit_amount: parseFloat(b.deposit_amount || 0),
            stripe_session_id: session.id,
            stripe_session_url: session.url,
            status: 'pending_payment',
            expires_at: expiresAt.toISOString()
          });
        }

        await supabase.from('bookings').update({ stripe_session_id: session.id }).in('id', orderedBookings.map(b => b.id));

        return res.status(200).json({
          url: session.url,
          short_url: `${origin}/pay/${primaryShortToken}`,
          short_token: primaryShortToken,
          amount: combinedDeposit
        });
      }

      const { booking_id, payment_type } = req.body;
      if (!booking_id) return res.status(400).json({ error: 'booking_id is required' });

      const { data: booking, error: bookingError } = await supabase
        .from('bookings')
        .select('*')
        .eq('id', booking_id)
        .single();

      if (bookingError || !booking) return res.status(404).json({ error: 'Booking not found' });

      // If this single booking is part of a group charter and guest info is being submitted,
      // verify its representative doesn't duplicate another boat in the same group.
      const singleGroupId = extractGroupId(booking.special_requests);
      if (singleGroupId && (req.body.customer_name || req.body.customer_phone || req.body.customer_email)) {
        const { data: siblings } = await supabase
          .from('bookings')
          .select('id, boat_name, customer_name, customer_phone, customer_email, status')
          .eq('booking_date', booking.booking_date)
          .neq('id', booking.id)
          .neq('status', 'cancelled')
          .ilike('special_requests', `%[GroupCharter:${singleGroupId}%`);
        const activeSiblings = (siblings || []).filter(s => {
          const n = normName(s.customer_name);
          return n && n !== 'tbd' && n !== 'guest';
        });
        if (activeSiblings.length > 0) {
          const candidate = {
            boat_name: booking.boat_name,
            customer_name: req.body.customer_name || booking.customer_name,
            customer_phone: req.body.customer_phone || booking.customer_phone,
            customer_email: req.body.customer_email || booking.customer_email
          };
          for (const sib of activeSiblings) {
            if (normName(candidate.customer_name) && normName(candidate.customer_name) === normName(sib.customer_name)) {
              return res.status(400).json({ error: `Each yacht in a group charter must have a different representative. "${candidate.customer_name}" is already listed on ${sib.boat_name || 'the other boat'}.` });
            }
            if (normPhone(candidate.customer_phone) && normPhone(candidate.customer_phone) === normPhone(sib.customer_phone)) {
              return res.status(400).json({ error: `Each yacht in a group charter must have a different phone number than ${sib.boat_name || 'the other boat'}.` });
            }
            if (normEmail(candidate.customer_email) && normEmail(candidate.customer_email) === normEmail(sib.customer_email)) {
              return res.status(400).json({ error: `Each yacht in a group charter must have a different email address than ${sib.boat_name || 'the other boat'}.` });
            }
          }
        }
      }

      let amountToCharge = 0;
      let descriptionText = `Date: ${booking.booking_date || 'TBD'}${booking.start_time ? ` @ ${booking.start_time}` : ''}${booking.duration_hours ? ` (${booking.duration_hours} hrs)` : ''}`;

      // Optionally update customer info if provided in request
      const { customer_name, customer_email, customer_phone, guest_count, customer_addons } = req.body;
      let updateData = {};
      if (customer_name) { updateData.customer_name = customer_name; booking.customer_name = customer_name; }
      if (customer_email) { updateData.customer_email = customer_email; booking.customer_email = customer_email; }
      if (customer_phone) { updateData.customer_phone = customer_phone; booking.customer_phone = customer_phone; }
      if (guest_count) { updateData.guest_count = guest_count; booking.guest_count = guest_count; }

      let additionalAddonCost = 0;
      let addonStrings = [];
      if (customer_addons && Array.isArray(customer_addons) && customer_addons.length > 0) {
        // Fetch prices securely
        const addonIds = customer_addons.map(a => a.id).filter(id => id);
        if (addonIds.length > 0) {
          const { data: realAddons } = await supabase.from('addons').select('id, name, price_value').in('id', addonIds);
          if (realAddons && realAddons.length > 0) {
            customer_addons.forEach(ca => {
              const real = realAddons.find(r => r.id === ca.id);
              if (real) {
                const price = parseFloat(real.price_value) || 0;
                const qty = parseInt(ca.qty) || 1;
                additionalAddonCost += (price * qty);
                const priceStr = price > 0 ? ` ($${(price * qty).toFixed(2)})` : '';
                addonStrings.push(`[Addon: ${qty}x ${real.name}${priceStr}]`);
              }
            });
          }
        }
      }
      
      if (additionalAddonCost > 0) {
        booking.total_price = (parseFloat(booking.total_price) || 0) + additionalAddonCost;
        booking.deposit_amount = (parseFloat(booking.deposit_amount) || 0) + (additionalAddonCost / 2); // 50% for deposit
        
        let existingReqs = booking.special_requests || '';
        const newAddonsStr = addonStrings.join('\n');
        booking.special_requests = newAddonsStr + (existingReqs ? '\n\n' + existingReqs : '');
        
        updateData.total_price = booking.total_price;
        updateData.deposit_amount = booking.deposit_amount;
        updateData.special_requests = booking.special_requests;
      }

      if (Object.keys(updateData).length > 0) {
        await supabase.from('bookings').update(updateData).eq('id', booking_id);
      }

      if (req.body.amount && parseFloat(req.body.amount) > 0) {
        amountToCharge = parseFloat(req.body.amount);
        descriptionText += ` | ${payment_type === 'balance' ? 'Remaining Balance' : 'Payment'}`;
      } else if (payment_type === 'deposit') {
        amountToCharge = parseFloat(booking.deposit_amount || 0);
        descriptionText += ` | Deposit Payment`;
      } else if (payment_type === 'balance') {
        const tot = parseFloat(booking.total_price || 0);
        const dep = parseFloat(booking.deposit_amount || 0);
        const ref = parseFloat(booking.refunded_amount || 0);
        amountToCharge = booking.remaining_balance !== undefined && booking.remaining_balance !== null
          ? parseFloat(booking.remaining_balance)
          : Math.max(0, tot - (dep - ref));
        descriptionText += ` | Remaining Balance`;
      } else {
        amountToCharge = parseFloat(booking.total_price || 0);
        descriptionText += ` | Full Payment`;
      }

      if (amountToCharge <= 0) return res.status(400).json({ error: 'Amount to charge must be greater than 0' });

      const amountInCents = Math.round(amountToCharge * 100);
      const origin = req.headers.origin || req.headers.referer?.slice(0, -1) || 'https://www.sfyachtrentals.com';
      const singleCustEmail = String(booking.customer_email || '').trim();
      const validSingleEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(singleCustEmail) ? singleCustEmail : undefined;

      const session = await stripe.checkout.sessions.create({
        payment_method_types: ['card'],
        line_items: [{
          price_data: {
            currency: 'usd',
            product_data: { name: `Yacht Charter - ${booking.boat_name || 'Custom'}`, description: descriptionText },
            unit_amount: amountInCents,
          },
          quantity: 1,
        }],
        mode: 'payment',
        ...(validSingleEmail
          ? {
              customer_email: validSingleEmail,
              payment_intent_data: {
                receipt_email: validSingleEmail,
                description: `Yacht Rentals of South Florida — ${booking.boat_name || 'Yacht Charter'} (${descriptionText})`
              }
            }
          : {}),
        success_url: `${origin}/?payment_success=true&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/`,
        metadata: { booking_id: booking.id, payment_type: payment_type || 'full' }
      });

      const crypto = require('crypto');
      let shortToken = crypto.randomBytes(3).toString('hex');
      const expiresAt = new Date(Date.now() + 5 * 60000); // 5 minutes
      const holdId = crypto.randomUUID();

      await supabase.from('booking_holds').insert({
        id: holdId,
        short_token: shortToken,
        boat_id: booking.boat_id || null,
        booking_date: booking.booking_date,
        start_time: booking.start_time || 'TBD',
        duration_hours: booking.duration_hours || 4,
        customer_name: booking.customer_name,
        customer_phone: booking.customer_phone,
        customer_email: booking.customer_email,
        total_price: parseFloat(booking.total_price || 0),
        deposit_amount: amountToCharge,
        stripe_session_id: session.id,
        stripe_session_url: session.url,
        status: 'pending_payment',
        expires_at: expiresAt.toISOString()
      });

      await supabase.from('bookings').update({ stripe_session_id: session.id }).eq('id', booking.id);

      return res.status(200).json({
        url: session.url,
        short_url: `${origin}/pay/${shortToken}`,
        short_token: shortToken,
        amount: amountToCharge
      });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  return res.status(405).json({ error: 'Method Not Allowed' });
};
