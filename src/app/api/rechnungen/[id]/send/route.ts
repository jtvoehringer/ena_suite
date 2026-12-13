// POST /api/rechnungen/[id]/send
// Erzeugt die Rechnung als PDF und verschickt sie per E-Mail (Resend) an den Kunden.
// Aktualisiert invoices.sent_at / invoices.sent_to bei Erfolg.
// Die eigentliche Arbeit macht rechnungVersenden() in src/lib/rechnung/versand.ts.

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rechnungVersenden } from '@/lib/rechnung/versand';

export const runtime = 'nodejs';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  // Auth-Check
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });

  const admin = createAdminClient();

  // Membership-Check (welcher Client gehört zum eingeloggten User)
  const { data: membership } = await admin
    .from('client_memberships')
    .select('client_id')
    .eq('user_id', user.id)
    .order('created_at')
    .limit(1)
    .maybeSingle();

  if (!membership?.client_id) {
    return NextResponse.json({ error: 'Kein Zugriff' }, { status: 403 });
  }

  let body: { to?: string; message?: string } = {};
  try {
    body = await req.json();
  } catch {
    // kein Body mitgeschickt – ok, wir nutzen die Kunden-E-Mail
  }

  const r = await rechnungVersenden(admin, {
    clientId: membership.client_id,
    userId: user.id,
    invoiceId: id,
    to: body.to,
    message: body.message,
  });

  if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true, sentAt: r.sentAt, sentTo: r.sentTo });
}
