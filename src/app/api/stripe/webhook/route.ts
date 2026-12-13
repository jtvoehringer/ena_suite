// POST /api/stripe/webhook
// Empfängt Ereignisse von Stripe. Signatur wird mit STRIPE_WEBHOOK_SECRET
// geprüft. Im Stripe-Dashboard diese Ereignisse abonnieren:
//   checkout.session.completed, mandate.updated,
//   payment_intent.processing, payment_intent.succeeded,
//   payment_intent.payment_failed, charge.dispute.created, payout.paid

import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { stripeClient, webhookVerarbeiten } from '@/lib/stripe/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: 'Webhook nicht eingerichtet.' }, { status: 503 });

  const signatur = req.headers.get('stripe-signature');
  if (!signatur) return NextResponse.json({ error: 'Signatur fehlt.' }, { status: 400 });

  const stripe = stripeClient();
  const roh = await req.text();
  let event;
  try {
    event = stripe.webhooks.constructEvent(roh, signatur, secret);
  } catch {
    return NextResponse.json({ error: 'Signatur ungültig.' }, { status: 400 });
  }

  try {
    const ergebnis = await webhookVerarbeiten(createAdminClient(), stripe, event);
    return NextResponse.json({ ok: true, ergebnis });
  } catch (e) {
    console.error('[Stripe-Webhook]', event.type, event.id, e);
    return NextResponse.json({ error: 'Verarbeitung fehlgeschlagen.' }, { status: 500 });
  }
}
