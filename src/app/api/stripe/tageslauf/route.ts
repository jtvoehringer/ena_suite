// GET /api/stripe/tageslauf
// Vercel-Cron (vercel.json), täglich nach dem Dauerauftragslauf der
// Datenbank: versendet neue Rechnungen von Kunden mit SEPA-Einzug und
// zieht sie über Stripe ein.
// Anmeldung: "Authorization: Bearer <CRON_SECRET>" (setzt Vercel selbst).

import { createHash, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { stripeClient, tageslauf } from '@/lib/stripe/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function gleich(a: string, b: string) {
  return timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
}

export async function GET(req: NextRequest) {
  const erwartet = process.env.CRON_SECRET?.trim();
  if (!erwartet || erwartet.length < 16) {
    return NextResponse.json({ error: 'CRON_SECRET fehlt.' }, { status: 503 });
  }
  const auth = req.headers.get('authorization') ?? '';
  if (!auth.startsWith('Bearer ') || !gleich(auth.slice(7).trim(), erwartet)) {
    return NextResponse.json({ error: 'Nicht berechtigt' }, { status: 401 });
  }
  if (!process.env.STRIPE_SECRET_KEY || !process.env.STRIPE_MANDANT_ID) {
    return NextResponse.json({ ok: true, hinweis: 'Stripe nicht eingerichtet – nichts zu tun.' });
  }

  try {
    const ergebnis = await tageslauf(createAdminClient(), stripeClient());
    if (ergebnis.fehler.length) console.error('[Stripe-Tageslauf]', ergebnis.fehler);
    return NextResponse.json({ ok: true, ...ergebnis });
  } catch (e) {
    console.error('[Stripe-Tageslauf]', e);
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Fehler' }, { status: 500 });
  }
}
