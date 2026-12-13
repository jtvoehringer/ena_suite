export const dynamic = 'force-dynamic';

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { redirect, notFound } from 'next/navigation';
import Link from 'next/link';
import RechnungDetailClient from './RechnungDetailClient';
import { auswaehlbareKategorien } from '@/lib/kategorien';
import SepaEinzugCard from './SepaEinzugCard';
import { istStripeMandant } from '@/lib/stripe/server';
import { einzugVerhindert } from '@/lib/stripe/einzug';

export default async function RechnungDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const admin = createAdminClient();

  const { data: membership } = await admin
    .from('client_memberships')
    .select('client_id')
    .eq('user_id', user.id)
    .order('created_at')
    .limit(1)
    .maybeSingle();

  if (!membership?.client_id) redirect('/dashboard');

  const [{ data: invoice }, { data: branding }, { data: mandant }, { data: incomeCategories }] = await Promise.all([
    admin.from('invoices')
      .select(`*, customers(id,name,contact_person,street,zip,city,country,uid_number,email)`)
      .eq('id', id)
      .eq('client_id', membership.client_id)
      .maybeSingle(),
    admin.from('client_branding').select('*')
      .eq('client_id', membership.client_id).maybeSingle(),
    // Firmenwortlaut und eigene UID für Kopf und Fußzeile
    admin.from('clients').select('company_name, uid_number')
      .eq('id', membership.client_id).maybeSingle(),
    // Bewusst über den RLS-gebundenen Client: "categories" hat keine
    // client_id, sondern tenant_id. Der Admin-Client würde die
    // Kategorien aller Kanzleien liefern.
    supabase.from('categories')
      .select('id, name, type, vat_rate')
      .eq('type', 'income')
      .order('sort_order'),
  ]);

  if (!invoice) notFound();

  const { data: accounts } = await supabase
    .from('accounts')
    .select('id, name, type')
    .eq('client_id', membership.client_id)
    .eq('is_active', true)
    .order('name');

  const { data: attachments } = await admin
    .from('invoice_attachments')
    .select('id, file_name, storage_path, mime_type, file_size, created_at')
    .eq('invoice_id', id)
    .eq('client_id', membership.client_id)
    .order('created_at', { ascending: true });

  // SEPA-Einzug über Stripe – nur für den Mandanten mit Stripe-Konto
  // und nur, wenn der Kunde für den Einzug vorgesehen ist oder schon
  // einmal eingezogen wurde.
  let sepa: React.ReactNode = null;
  if (istStripeMandant(membership.client_id) && invoice.customer_id) {
    const { data: kunde } = await admin.from('customers')
      .select('sepa_einzug, sepa_mandat_status, stripe_customer_id, stripe_payment_method_id, stripe_mandat_id')
      .eq('id', invoice.customer_id).maybeSingle();
    if (kunde && (kunde.sepa_einzug || invoice.einzug_status)) {
      sepa = (
        <div className="mb-5">
          <SepaEinzugCard
            invoiceId={invoice.id}
            einzugStatus={invoice.einzug_status ?? null}
            einzugAm={invoice.einzug_am ?? null}
            einzugFehler={invoice.einzug_fehler ?? null}
            gebuehr={invoice.stripe_gebuehr != null ? Number(invoice.stripe_gebuehr) : null}
            verhindert={einzugVerhindert(invoice, kunde)}
          />
        </div>
      );
    }
  }

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Link href="/rechnungen" className="text-ink-3 hover:text-navy transition-colors text-sm">
          ← Rechnungen
        </Link>
        <span className="text-ink-3">/</span>
        <h1 className="text-2xl font-semibold text-navy tracking-[-0.01em]">
          {invoice.invoice_number || 'Entwurf'}
        </h1>
      </div>
      {sepa}
      <RechnungDetailClient
        attachments={attachments ?? []}
        accounts={accounts ?? []}
        invoice={invoice}
        branding={branding ?? null}
        incomeCategories={await auswaehlbareKategorien(supabase, membership.client_id, incomeCategories)}
        senderCompanyName={mandant?.company_name ?? ''}
        senderUid={mandant?.uid_number ?? null}
      />
    </div>
  );
}
