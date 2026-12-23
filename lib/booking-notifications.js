const webpush = require('web-push');
const { parseConfirmationBreakdown } = require('./confirmation-pdf.js');

const VAPID_PUBLIC_KEY =
  'BGtkbcjrO12YMoDuq2sCQeHlu47uPx3SHTgFKZFYiBW8Qr0D9vgyZSZPdw6_4ZFEI9Snk1VEAj2qTYI1I1YxBXE';
const VAPID_PRIVATE_KEY =
  process.env.VAPID_PRIVATE_KEY || 'I0_d0vnesxbBSUmlDdOKibGo6vEXRO-Vu88QlSlm5j0';

const NOTIFIED_LEDGER_KEY = 'notified_booking_sessions_v1';
const DEFAULT_ADMIN_EMAIL = 'georgeaguilera001@gmail.com';
const DEFAULT_MARINA_ADDRESS = '201 NW South River Dr, Miami, FL 33128';
const PUBLIC_SITE_ORIGIN = 'https://www.sfyachtrentals.com';

let vapidInitialized = false;
function ensureVapid() {
  if (vapidInitialized) return;
  try {
    webpush.setVapidDetails('mailto:admin@yrsf.com', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    vapidInitialized = true;
  } catch (err) {
    console.warn('[booking-notifications] VAPID init warning:', err.message);
  }
}

function formatUsd(val) {
  const num = Number(val);
  const safe = Number.isFinite(num) ? num : 0;
  return (
    '$' +
    safe.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })
  );
}

function formatReadableDate(dateStr) {
  const clean = String(dateStr || '').split('T')[0].trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean || 'Upcoming';
  try {
    return new Date(`${clean}T12:00:00Z`).toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC'
    });
  } catch {
    return clean;
  }
}

function normalizeE164Phone(raw) {
  if (!raw) return '';
  const stripped = String(raw).trim();
  const digitsOnly = stripped.replace(/\D/g, '');
  if (digitsOnly.length < 10 || digitsOnly.length > 15) return '';
  if (stripped.startsWith('+')) {
    return `+${digitsOnly}`;
  }
  if (digitsOnly.length === 10) {
    return `+1${digitsOnly}`;
  }
  if (digitsOnly.length === 11 && digitsOnly.startsWith('1')) {
    return `+${digitsOnly}`;
  }
  return `+${digitsOnly}`;
}

function extractSettingString(settingVal) {
  if (settingVal === null || settingVal === undefined) return '';
  if (typeof settingVal === 'string') return settingVal.trim();
  if (typeof settingVal === 'object') {
    if (typeof settingVal.value === 'string') return settingVal.value.trim();
    if (typeof settingVal.email === 'string') return settingVal.email.trim();
    if (typeof settingVal.phone === 'string') return settingVal.phone.trim();
    if (typeof settingVal.url === 'string') return settingVal.url.trim();
  }
  return '';
}

function stripSystemTags(specialRequests) {
  return String(specialRequests || '')
    .replace(/\[Online Instant Booking[^\]]*\]/gi, '')
    .replace(/\[GroupCharter:[^\]]*\]/gi, '')
    .replace(/\[PostCharter[^\]]*\]/gi, '')
    .replace(/\[AddonAssignee:[^\]]*\]/gi, '')
    .replace(/\[OwnerPayout:[^\]]*\]/gi, '')
    .replace(/\[AssignedRep:[^\]]*\]/gi, '')
    .replace(/\[Booked By Staff:[^\]]*\]/gi, '')
    .trim();
}

function buildConfirmationPdfUrl(bookingId, origin = PUBLIC_SITE_ORIGIN) {
  const cleanId = String(bookingId || '').trim();
  if (!cleanId) return '';
  const base = String(origin || PUBLIC_SITE_ORIGIN).replace(/\/+$/, '');
  return `${base}/confirmation/${encodeURIComponent(cleanId)}.pdf`;
}

function attachConfirmationPdfToSmsText(messageText, pdfUrl) {
  const cleanMsg = String(messageText || '').trim();
  const cleanPdf = String(pdfUrl || '').trim();
  if (!cleanPdf) return cleanMsg;

  // Upgrade any legacy HTML /api/receipt?id=... link in-place to the real .pdf document URL
  const legacyReceiptRx = /https?:\/\/(?:www\.)?sfyachtrentals\.com\/api\/receipt\?(?:booking_)?id=[^\s)]+/gi;
  if (legacyReceiptRx.test(cleanMsg)) {
    return cleanMsg.replace(legacyReceiptRx, cleanPdf);
  }

  // Avoid duplicating if the confirmation .pdf link is already present
  if (cleanMsg.includes(cleanPdf) || /\/confirmation\/[^\s]+\.pdf/i.test(cleanMsg)) {
    return cleanMsg;
  }

  return cleanMsg
    ? `${cleanMsg}\n\n📄 Confirmation PDF: ${cleanPdf}`
    : `📄 Confirmation PDF: ${cleanPdf}`;
}

function buildCustomerConfirmationSms(booking, settingsMap, marinaAddress, receiptUrl, amountPaid, paymentType, boatObj = null) {
  const customerName = String(booking.customer_name || 'Guest').trim() || 'Guest';
  const firstName = customerName.split(/\s+/)[0] || 'Guest';
  const boatName = String(booking.boat_name || 'Luxury Yacht').trim();
  const readableDate = formatReadableDate(booking.booking_date);
  const exactTime = String(booking.start_time || 'TBD').trim();
  const durNum = parseInt(booking.duration_hours, 10) || 4;
  const durationLabel = `${durNum} hours`;
  const guestsLabel = String(booking.guest_count || 1);

  const totalPrice = Number(booking.total_price || booking.amount || 0);
  const depositTotal = Number(booking.deposit_amount ?? amountPaid ?? 0);
  const remainingBal =
    booking.remaining_balance !== undefined && booking.remaining_balance !== null
      ? Number(booking.remaining_balance)
      : Math.max(0, totalPrice - depositTotal);

  const paidStr = formatUsd(amountPaid !== undefined && amountPaid !== null ? amountPaid : depositTotal);
  const depositStr = formatUsd(depositTotal);
  const balanceStr = formatUsd(remainingBal);
  const totalStr = formatUsd(totalPrice);
  const cleanAddons = stripSystemTags(booking.special_requests) || 'None';

  let discountBreakdown = null;
  try {
    discountBreakdown = parseConfirmationBreakdown(booking, boatObj?.captain_hourly_rate || 0, boatObj);
  } catch {}
  const hasDiscount = Boolean(discountBreakdown && discountBreakdown.hasDiscount);
  const originalTotalStr = hasDiscount ? formatUsd(discountBreakdown.originalTotalPrice) : totalStr;
  const discountSavingsStr = hasDiscount ? formatUsd(discountBreakdown.totalDiscountSavings) : '$0.00';
  const discountLine = hasDiscount
    ? `• Special Discount: -${discountSavingsStr} (Original: ${originalTotalStr})\n`
    : '';

  if (paymentType === 'balance' || (paymentType === 'full' && remainingBal <= 0.01)) {
    return (
      `Yacht Rentals of South Florida — Payment Confirmed!\n\n` +
      `Hi ${firstName}! Your payment of ${paidStr} for ${boatName} on ${readableDate} at ${exactTime} (${durationLabel}) has been received.\n` +
      `• Departure Marina: ${marinaAddress}\n` +
      `• Remaining Balance: ${balanceStr}\n` +
      `• Confirmation PDF: ${receiptUrl}\n\n` +
      `We look forward to welcoming you aboard!`
    );
  }

  const customTemplate = extractSettingString(settingsMap.whatsapp_booking_template);
  if (customTemplate) {
    let rendered = customTemplate
      .replace(/{customer_name}|{full_name}|{name}/gi, customerName)
      .replace(/{boat_name}/gi, boatName)
      .replace(/{date}/gi, readableDate)
      .replace(/{time}|{exact_time}/gi, exactTime)
      .replace(/{duration}|{hours}|{# of hours}/gi, durationLabel)
      .replace(/{customer_phone}|{phone_no}|{phone}/gi, String(booking.customer_phone || ''))
      .replace(/{customer_email}|{email}/gi, String(booking.customer_email || ''))
      .replace(/{guests}|{guest_count}|{no_of_guests}/gi, guestsLabel)
      .replace(/{deposit}|{deposit_collected}/gi, depositStr)
      .replace(/{balance}|{remaining_balance}/gi, balanceStr)
      .replace(/{total}|{price}/gi, totalStr)
      .replace(/{original_total}|{original_price}/gi, originalTotalStr)
      .replace(/{discount}|{discount_savings}/gi, discountSavingsStr)
      .replace(/{addons}|{add_on_activities}/gi, cleanAddons)
      .replace(/{address}/gi, marinaAddress)
      .replace(/{receipt_url}|{invoice_url}|{confirmation_pdf}/gi, receiptUrl);

    if (hasDiscount && !/discount|save/i.test(rendered)) {
      rendered += `\nSpecial Discount Applied: -${discountSavingsStr} (Original: ${originalTotalStr})`;
    }
    return attachConfirmationPdfToSmsText(rendered, receiptUrl);
  }

  return (
    `Yacht Rentals of South Florida — Charter Confirmed!\n\n` +
    `Hi ${firstName}! Your reservation aboard ${boatName} is locked in:\n` +
    `• Date & Time: ${readableDate} @ ${exactTime} (${durationLabel}, ${guestsLabel} guests)\n` +
    `• Departure Marina: ${marinaAddress}\n` +
    discountLine +
    `• Deposit Paid: ${paidStr} (Total: ${totalStr})\n` +
    `• Remaining Dock Balance: ${balanceStr}\n` +
    `• Confirmation PDF: ${receiptUrl}\n\n` +
    `Reply here anytime if you have questions before boarding!`
  );
}

async function sendQuoSmsServer({
  apiKey,
  fromPhone,
  toPhone,
  content,
  pdfUrl = '',
  tryMediaAttachment = true,
  fetchImpl = fetch
}) {
  const cleanKey = String(apiKey || '').trim();
  const cleanFrom = normalizeE164Phone(fromPhone);
  const cleanTo = normalizeE164Phone(toPhone);

  if (!cleanKey || !cleanFrom || !cleanTo) {
    return { sent: false, reason: 'missing_phone_or_key' };
  }
  if (cleanFrom === cleanTo) {
    return { sent: false, reason: 'same_sender_and_recipient' };
  }

  const cleanPdfUrl = String(pdfUrl || '').trim();
  const finalContent = cleanPdfUrl ? attachConfirmationPdfToSmsText(content, cleanPdfUrl) : String(content || '').trim();

  // Attempt native MMS PDF attachment first when a public HTTPS PDF URL is provided;
  // automatically fall back to SMS with the direct .pdf document URL if Quo v1 rejects media fields.
  if (cleanPdfUrl && tryMediaAttachment && /^https:\/\//i.test(cleanPdfUrl)) {
    const mmsRes = await fetchImpl('https://api.openphone.com/v1/messages', {
      method: 'POST',
      headers: {
        Authorization: cleanKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: cleanFrom,
        to: [cleanTo],
        content: finalContent,
        media: [
          {
            url: cleanPdfUrl,
            type: 'application/pdf'
          }
        ]
      })
    });

    if (mmsRes.ok) {
      return {
        sent: true,
        to: cleanTo,
        attachedPdf: true,
        deliveryMode: 'mms_and_pdf_link',
        pdfUrl: cleanPdfUrl
      };
    }

    if (mmsRes.status !== 400 && mmsRes.status !== 422) {
      const errBody = await mmsRes.text().catch(() => '');
      return { sent: false, reason: `http_${mmsRes.status}`, detail: errBody.slice(0, 200) };
    }
  }

  const res = await fetchImpl('https://api.openphone.com/v1/messages', {
    method: 'POST',
    headers: {
      Authorization: cleanKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: cleanFrom,
      to: [cleanTo],
      content: finalContent
    })
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    return { sent: false, reason: `http_${res.status}`, detail: errBody.slice(0, 200) };
  }
  return {
    sent: true,
    to: cleanTo,
    attachedPdf: Boolean(cleanPdfUrl),
    deliveryMode: cleanPdfUrl ? 'pdf_link' : 'sms_only',
    pdfUrl: cleanPdfUrl || undefined
  };
}

async function sendAdminEmailAlertServer({ adminEmail, ccEmails = [], subject, fields, fetchImpl = fetch }) {
  const targetEmail = String(adminEmail || DEFAULT_ADMIN_EMAIL).trim() || DEFAULT_ADMIN_EMAIL;
  const validCcs = (Array.isArray(ccEmails) ? ccEmails : [ccEmails])
    .map(e => String(e || '').trim())
    .filter(e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.toLowerCase() !== targetEmail.toLowerCase());

  const payload = {
    _subject: subject,
    _template: 'table',
    _captcha: 'false',
    _replyto: 'pay@sfyachtrentals.com',
    ...fields
  };
  if (validCcs.length > 0) {
    payload._cc = validCcs.join(',');
  }

  const res = await fetchImpl(`https://formsubmit.co/ajax/${encodeURIComponent(targetEmail)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Origin: PUBLIC_SITE_ORIGIN,
      Referer: `${PUBLIC_SITE_ORIGIN}/`,
      'User-Agent': 'Mozilla/5.0 (compatible; YRSFBookingNotifier/1.0; +https://www.sfyachtrentals.com)'
    },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    return { sent: false, status: res.status, detail: txt.slice(0, 200) };
  }
  return { sent: true, email: targetEmail, cc: validCcs };
}

/**
 * Dispatches idempotent Admin Notifications (In-App Bell, Web Push, Admin Email, Admin SMS, optional Zapier)
 * AND Instant Customer Confirmations (Quo/OpenPhone SMS with Marina Address + Official Receipt URL).
 */
async function dispatchBookingConfirmedNotifications(
  supabase,
  {
    booking = null,
    bookings = null,
    stripeSessionId = '',
    amountPaid = null,
    paymentType = 'deposit',
    sourceFlow = 'instant_online',
    fetchImpl = fetch
  } = {}
) {
  const bookingList = Array.isArray(bookings) && bookings.length > 0
    ? bookings.filter(Boolean)
    : (booking ? [booking] : []);

  if (!supabase || bookingList.length === 0) {
    return { ok: false, reason: 'no_bookings' };
  }

  const primary = bookingList[0];
  const dedupeKey = String(
    stripeSessionId ||
    primary.stripe_session_id ||
    `booking_${bookingList.map(b => b.id).join('_')}_${paymentType}`
  ).trim();

  // 1. Load all relevant site_settings in a single query
  const settingKeys = [
    NOTIFIED_LEDGER_KEY,
    'admin_notifications',
    'push_subscriptions',
    'admin_notification_email',
    'quo_api_key',
    'quo_phone',
    'whatsapp_number',
    'business_phone',
    'business_address',
    'whatsapp_booking_template',
    'zapier_webhook_url'
  ];

  const settingsMap = {};
  try {
    const { data: rows } = await supabase
      .from('site_settings')
      .select('key, value')
      .in('key', settingKeys);
    for (const r of rows || []) {
      if (r && r.key) settingsMap[r.key] = r.value;
    }
  } catch (err) {
    console.warn('[booking-notifications] site_settings read warning:', err.message);
  }

  // 2. Idempotency check & immediate claim so concurrent webhook + browser confirm never double-send
  const existingLedger = settingsMap[NOTIFIED_LEDGER_KEY] && typeof settingsMap[NOTIFIED_LEDGER_KEY] === 'object'
    ? settingsMap[NOTIFIED_LEDGER_KEY]
    : { keys: [] };
  const prevKeys = Array.isArray(existingLedger.keys) ? existingLedger.keys : [];
  if (dedupeKey && prevKeys.includes(dedupeKey)) {
    return { ok: true, skippedDuplicate: true, dedupeKey };
  }

  if (dedupeKey) {
    const nextKeys = [dedupeKey, ...prevKeys.filter(k => k !== dedupeKey)].slice(0, 300);
    try {
      await supabase.from('site_settings').upsert({
        key: NOTIFIED_LEDGER_KEY,
        value: {
          keys: nextKeys,
          last_key: dedupeKey,
          updated_at: new Date().toISOString()
        },
        updated_at: new Date().toISOString()
      });
    } catch (ledgerErr) {
      console.warn('[booking-notifications] ledger write warning:', ledgerErr.message);
    }
  }

  // 3. Resolve marina location(s) for each boat
  const defaultAddress = extractSettingString(settingsMap.business_address) || DEFAULT_MARINA_ADDRESS;
  const boatIdsToLookup = [
    ...new Set(
      bookingList
        .filter(b => b.boat_id)
        .map(b => b.boat_id)
    )
  ];

  const boatLocById = {};
  const boatByIdMap = {};
  if (boatIdsToLookup.length > 0) {
    try {
      const { data: boatRows } = await supabase
        .from('boats')
        .select('id, name, location, captain_hourly_rate, boat_hourly_rate, minimum_charter_duration, price_2hr, price_3hr, price_4hr, price_6hr, price_8hr, price_half_day, price_full_day, boat_prices(*)')
        .in('id', boatIdsToLookup);
      for (const br of boatRows || []) {
        if (br && br.id) {
          boatByIdMap[br.id] = br;
          if (br.location) boatLocById[br.id] = String(br.location).trim();
        }
      }
    } catch (_) {}
  }

  for (const b of bookingList) {
    if (!b.boat_location && b.boat_id && boatLocById[b.boat_id]) {
      b.boat_location = boatLocById[b.boat_id];
    }
  }

  const isGroup = bookingList.length > 1;
  const computedPaid =
    amountPaid !== null && amountPaid !== undefined
      ? Number(amountPaid)
      : bookingList.reduce((sum, b) => sum + (Number(b.deposit_amount) || 0), 0);
  const totalCharterSum = bookingList.reduce(
    (sum, b) => sum + (Number(b.total_price || b.amount) || 0),
    0
  );
  const remainingSum = bookingList.reduce((sum, b) => {
    const tot = Number(b.total_price || b.amount || 0);
    const dep = Number(b.deposit_amount || 0);
    const rem =
      b.remaining_balance !== undefined && b.remaining_balance !== null
        ? Number(b.remaining_balance)
        : Math.max(0, tot - dep);
    return sum + rem;
  }, 0);

  const paidFormatted = formatUsd(computedPaid);
  const totalFormatted = formatUsd(totalCharterSum);
  const remainingFormatted = formatUsd(remainingSum);
  const dateLabel = formatReadableDate(primary.booking_date);
  const primaryMarina = primary.boat_location || defaultAddress;
  const primaryReceiptUrl = buildConfirmationPdfUrl(primary.id);

  const yachtSummary = isGroup
    ? bookingList.map(b => b.boat_name || 'Charter Yacht').join(' & ')
    : (primary.boat_name || 'Luxury Yacht');
  const guestSummary = isGroup
    ? bookingList.map(b => b.customer_name || 'Guest').join(', ')
    : (primary.customer_name || 'Guest');

  const isOnlineInstant = sourceFlow === 'instant_online';
  const notifTitle = isGroup
    ? '🛥️ Group Charter Deposit Paid'
    : isOnlineInstant
      ? '⚡ Online Reservation Confirmed & Paid'
      : paymentType === 'balance'
        ? '💳 Charter Balance Paid Online'
        : '🛥️ Charter Deposit Paid Online';

  const notifMsg = isGroup
    ? `${guestSummary} paid ${paidFormatted} deposit for ${bookingList.length} yachts (${yachtSummary}) on ${dateLabel} @ ${primary.start_time || 'TBD'}.`
    : `${primary.customer_name || 'Guest'} (${primary.customer_phone || 'no phone'}) reserved ${yachtSummary} on ${dateLabel} @ ${primary.start_time || 'TBD'} (${primary.duration_hours || 4} hrs, ${primary.guest_count || 1} guests) — ${paidFormatted} paid!`;

  const report = {
    ok: true,
    dedupeKey,
    adminBell: false,
    webPushSent: 0,
    adminEmail: null,
    adminSms: null,
    customerSms: [],
    zapier: false
  };

  // 4A. Admin In-App Notification Bell
  try {
    let adminNotifications = Array.isArray(settingsMap.admin_notifications)
      ? [...settingsMap.admin_notifications]
      : [];

    adminNotifications.unshift({
      id: `notif_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      title: notifTitle,
      message: notifMsg,
      booking_id: primary.id,
      time: new Date().toISOString(),
      read: false
    });
    if (adminNotifications.length > 50) {
      adminNotifications = adminNotifications.slice(0, 50);
    }

    await supabase.from('site_settings').upsert({
      key: 'admin_notifications',
      value: adminNotifications,
      updated_at: new Date().toISOString()
    });
    report.adminBell = true;
  } catch (bellErr) {
    console.warn('[booking-notifications] admin_notifications warning:', bellErr.message);
  }

  // 4B. Web Push Notifications to Admin Devices
  try {
    const subscriptions = Array.isArray(settingsMap.push_subscriptions)
      ? settingsMap.push_subscriptions
      : [];
    if (subscriptions.length > 0) {
      ensureVapid();
      const pushPayload = JSON.stringify({
        title: notifTitle,
        body: notifMsg,
        url: '/admin/dashboard.html',
        tag: `booking_paid_${primary.id}`,
        renotify: true
      });

      const expiredEndpoints = new Set();
      await Promise.all(
        subscriptions.map(async sub => {
          try {
            await webpush.sendNotification(sub, pushPayload);
            report.webPushSent += 1;
          } catch (pushErr) {
            if (pushErr && (pushErr.statusCode === 404 || pushErr.statusCode === 410) && sub?.endpoint) {
              expiredEndpoints.add(sub.endpoint);
            }
          }
        })
      );

      if (expiredEndpoints.size > 0) {
        const cleanedSubs = subscriptions.filter(s => s?.endpoint && !expiredEndpoints.has(s.endpoint));
        await supabase
          .from('site_settings')
          .upsert({
            key: 'push_subscriptions',
            value: cleanedSubs,
            updated_at: new Date().toISOString()
          })
          .catch(() => {});
      }
    }
  } catch (pushOuterErr) {
    console.warn('[booking-notifications] webpush warning:', pushOuterErr.message);
  }

  // 4C. Parallel External Dispatches: Admin Email + Admin SMS + Customer Instant Confirmation SMS + Optional Zapier
  const adminEmailAddr =
    process.env.ADMIN_NOTIFICATION_EMAIL ||
    extractSettingString(settingsMap.admin_notification_email) ||
    DEFAULT_ADMIN_EMAIL;

  const quoApiKey = process.env.QUO_API_KEY || extractSettingString(settingsMap.quo_api_key);
  const quoFromPhone = process.env.QUO_PHONE || extractSettingString(settingsMap.quo_phone);
  const adminAlertPhone =
    process.env.ADMIN_ALERT_PHONE ||
    extractSettingString(settingsMap.whatsapp_number) ||
    extractSettingString(settingsMap.business_phone) ||
    '+13059902192';
  const zapierUrl = extractSettingString(settingsMap.zapier_webhook_url);

  const tasks = [];

  // Task 1: Admin + Customer Confirmation Email Alert
  const customerCcList = [...new Set(bookingList.map(b => b.customer_email).filter(Boolean))];
  tasks.push(
    sendAdminEmailAlertServer({
      adminEmail: adminEmailAddr,
      ccEmails: customerCcList,
      subject: `🛥️ YRSF Charter Confirmed: ${yachtSummary} — ${dateLabel} @ ${primary.start_time || 'TBD'} (${guestSummary})`,
      fields: {
        Confirmation_Status: isOnlineInstant
          ? 'Confirmed — Online Instant Booking (50% Deposit Paid)'
          : `Confirmed — Online Payment Received (${paymentType})`,
        Yacht: yachtSummary,
        Charter_Date: `${dateLabel} (${primary.booking_date || ''})`,
        Departure_Time: `${primary.start_time || 'TBD'} (${primary.duration_hours || 4} Hours)`,
        Guests: String(primary.guest_count || 1),
        Departure_Marina: primaryMarina,
        Guest_Name: guestSummary,
        Guest_Phone: String(primary.customer_phone || 'N/A'),
        Guest_Email: String(primary.customer_email || 'N/A'),
        Amount_Paid_Now: paidFormatted,
        Total_Charter_Price: totalFormatted,
        Remaining_Dock_Balance: remainingFormatted,
        Official_Receipt: primaryReceiptUrl,
        Concierge_Support: '(305) 990-2192 • sfyachtrentals.com'
      },
      fetchImpl
    })
      .then(res => {
        report.adminEmail = res;
      })
      .catch(err => {
        report.adminEmail = { sent: false, reason: err.message };
      })
  );

  // Task 2: Admin SMS via Quo / OpenPhone (if configured & distinct from sender number)
  if (quoApiKey && quoFromPhone && adminAlertPhone) {
    const adminSmsText =
      `${notifTitle}\n` +
      `• Yacht: ${yachtSummary}\n` +
      `• Date: ${dateLabel} @ ${primary.start_time || 'TBD'} (${primary.duration_hours || 4} hrs, ${primary.guest_count || 1} guests)\n` +
      `• Guest: ${guestSummary} (${primary.customer_phone || 'N/A'})\n` +
      `• Paid: ${paidFormatted} | Balance: ${remainingFormatted}\n` +
      `• Receipt: ${primaryReceiptUrl}`;

    tasks.push(
      sendQuoSmsServer({
        apiKey: quoApiKey,
        fromPhone: quoFromPhone,
        toPhone: adminAlertPhone,
        content: adminSmsText,
        fetchImpl
      })
        .then(res => {
          report.adminSms = res;
        })
        .catch(err => {
          report.adminSms = { sent: false, reason: err.message };
        })
    );
  }

  // Task 3: Instant Customer Confirmation SMS via Quo / OpenPhone (with attached Confirmation PDF)
  if (quoApiKey && quoFromPhone) {
    for (const b of bookingList) {
      if (!b.customer_phone) continue;
      const bMarina = b.boat_location || defaultAddress;
      const bReceipt = buildConfirmationPdfUrl(b.id);
      const perBoatPaid = isGroup ? Number(b.deposit_amount || 0) : computedPaid;
      const smsBody = buildCustomerConfirmationSms(
        b,
        settingsMap,
        bMarina,
        bReceipt,
        perBoatPaid,
        paymentType,
        b.boat_id ? boatByIdMap[b.boat_id] : null
      );

      tasks.push(
        sendQuoSmsServer({
          apiKey: quoApiKey,
          fromPhone: quoFromPhone,
          toPhone: b.customer_phone,
          content: smsBody,
          pdfUrl: bReceipt,
          fetchImpl
        })
          .then(res => {
            report.customerSms.push({ bookingId: b.id, ...res });
          })
          .catch(err => {
            report.customerSms.push({ bookingId: b.id, sent: false, reason: err.message });
          })
      );
    }
  }

  // Task 4: Optional Zapier Webhook
  if (zapierUrl && /^https?:\/\//i.test(zapierUrl)) {
    tasks.push(
      fetchImpl(zapierUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'booking_confirmed',
          source_flow: sourceFlow,
          payment_type: paymentType,
          amount_paid: computedPaid,
          receipt_url: primaryReceiptUrl,
          booking: primary,
          bookings: bookingList,
          timestamp: new Date().toISOString()
        })
      })
        .then(r => {
          report.zapier = Boolean(r && r.ok);
        })
        .catch(() => {})
    );
  }

  await Promise.allSettled(tasks);
  return report;
}

module.exports = {
  dispatchBookingConfirmedNotifications,
  buildCustomerConfirmationSms,
  buildConfirmationPdfUrl,
  attachConfirmationPdfToSmsText,
  sendQuoSmsServer,
  normalizeE164Phone,
  formatReadableDate,
  formatUsd
};
