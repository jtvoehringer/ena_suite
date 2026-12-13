// Gemeinsame Prüfung für die Stripe-Routen mit angemeldetem Benutzer.
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { istStripeMandant } from './server';

type Ok = { ok: true; clientId: string; userId: string; admin: ReturnType<typeof createAdminClient> };
type Nein = { ok: false; antwort: NextResponse };

export async function stripeBenutzer(): Promise<Ok | Nein> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, antwort: NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 }) };

  const admin = createAdminClient();
  const { data: membership } = await admin
    .from('client_memberships')
    .select('client_id')
    .eq('user_id', user.id)
    .order('created_at')
    .limit(1)
    .maybeSingle();
  if (!membership?.client_id) {
    return { ok: false, antwort: NextResponse.json({ error: 'Kein Zugriff' }, { status: 403 }) };
  }
  if (!istStripeMandant(membership.client_id)) {
    return { ok: false, antwort: NextResponse.json({ error: 'SEPA-Einzug über Stripe ist für diesen Mandanten nicht eingerichtet.' }, { status: 403 }) };
  }
  return { ok: true, clientId: membership.client_id, userId: user.id, admin };
}
