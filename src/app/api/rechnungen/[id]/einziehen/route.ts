// POST /api/rechnungen/[id]/einziehen
// Zieht den Rechnungsbetrag per SEPA-Lastschrift (Stripe) ein.
// Erfolg oder Fehlschlag meldet Stripe später über den Webhook.

import { NextRequest, NextResponse } from 'next/server';
import { rechnungEinziehen, stripeClient } from '@/lib/stripe/server';
import { stripeBenutzer } from '@/lib/stripe/route-auth';

export const runtime = 'nodejs';

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await stripeBenutzer();
  if ('antwort' in auth) return auth.antwort;

  try {
    const r = await rechnungEinziehen(auth.admin, stripeClient(), { clientId: auth.clientId, invoiceId: id });
    if ('fehler' in r) return NextResponse.json({ error: r.fehler }, { status: 400 });
    return NextResponse.json({ ok: true, paymentIntentId: r.paymentIntentId });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Fehler bei Stripe' }, { status: 500 });
  }
}
