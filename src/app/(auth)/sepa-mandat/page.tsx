// Öffentliche Rückkehrseite nach dem Erteilen des SEPA-Mandats bei Stripe.
// Ohne Anmeldung erreichbar (siehe publicPaths in src/proxy.ts).

export default async function SepaMandatPage({ searchParams }: { searchParams: Promise<{ ergebnis?: string }> }) {
  const { ergebnis } = await searchParams;
  const ok = ergebnis === 'ok';
  return (
    <div className="min-h-screen flex items-center justify-center bg-bg px-4">
      <div className="card p-8 w-full max-w-md text-center space-y-3">
        <h1 className="text-2xl font-semibold text-navy tracking-[-0.01em]">
          {ok ? 'Vielen Dank!' : 'Vorgang abgebrochen'}
        </h1>
        <p className="text-ink-2 text-sm">
          {ok
            ? 'Ihr SEPA-Lastschriftmandat wurde erteilt. Künftige Rechnungen werden von Ihrem Konto eingezogen; Sie erhalten jede Rechnung wie gewohnt per E-Mail.'
            : 'Es wurde kein Mandat erteilt. Sie können den Link jederzeit erneut öffnen, solange er gültig ist.'}
        </p>
        <p className="text-ink-3 text-xs">Sie können dieses Fenster jetzt schließen.</p>
      </div>
    </div>
  );
}
