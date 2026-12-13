// POST /api/stripe/mandat-link  { customerId }
// Erzeugt einen Stripe-Link, über den der Kunde IBAN und SEPA-Mandat
// erteilt. Den Link schickt der Benutzer selbst an den Kunden.

import { NextRequest, NextResponse } from 'next/server';
import { appBasisUrl } from '@/lib/mail/versand';
import { mandatLinkErzeugen, stripeClient } from '@/lib/stripe/server';
import { stripeBenutzer } from '@/lib/stripe/route-auth';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const auth = await stripeBenutzer();
  if ('antwort' in auth) return auth.antwort;

  let customerId = '';
  try {
    customerId = String((await req.json())?.customerId ?? '');
  } catch { /* leer */ }
  if (!customerId) return NextResponse.json({ error: 'customerId fehlt.' }, { status: 400 });

  try {
    const { url } = await mandatLinkErzeugen(auth.admin, stripeClient(), {
      clientId: auth.clientId,
      customerId,
      basisUrl: appBasisUrl(req.nextUrl.origin),
    });
    return NextResponse.json({ url });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Fehler bei Stripe' }, { status: 500 });
  }
}
