const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const { createClient } = require('@supabase/supabase-js');
const {
  finalizeAnyPaidStripeSession,
  reconcileOrphanedPaidHolds
} = require('../lib/instant-booking-handler.js');

// Required for Stripe webhook raw body signature verification on Vercel
export const config = {
  api: {
    bodyParser: false,
  },
};

// Helper function to get raw body
async function getRawBody(readable) {
  const chunks = [];
  for await (const chunk of readable) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).send('Method Not Allowed');
  }

  const sig = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  let event;
  let rawBody;

  try {
    rawBody = await getRawBody(req);
    event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret);
  } catch (err) {
    console.error(`Webhook Error: ${err.message}`);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if (
    event.type === 'checkout.session.completed' ||
    event.type === 'checkout.session.async_payment_succeeded'
  ) {
    const session = event.data.object;
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    try {
      const result = await finalizeAnyPaidStripeSession(session, supabase);
      console.log(
        `Stripe webhook processed session ${session.id}: confirmed=${result.confirmed}, created=${Boolean(result.created)}, booking=${result.booking?.id || 'none'}`
      );
      // Opportunistically heal any older orphaned paid holds in the background
      await reconcileOrphanedPaidHolds(supabase, stripe).catch(recErr => {
        console.warn('[stripe-webhook] background reconcile warning:', recErr.message);
      });
    } catch (finalizeErr) {
      console.error('Error finalizing Stripe checkout session:', finalizeErr);
      return res.status(500).send('Error finalizing Stripe checkout session');
    }
  }

  res.json({ received: true });
};
