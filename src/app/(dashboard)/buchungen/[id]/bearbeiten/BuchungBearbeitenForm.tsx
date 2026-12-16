'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Receipt, Calculator, ArrowUpCircle, ArrowDownCircle, BatteryCharging, Check, X } from 'lucide-react';
import BelegUpload from './BelegUpload';
import KontoAuswahl, { type KontoOption } from '@/components/KontoAuswahl';
import {
  berechneKilometergeld, berechneDiaeten, berechneEAutoVorsteuer,
  vorgeschlagenerSteuersatz, reiseSaetzeFuer,
} from '@/lib/steuer';
import { kennzeichenFuer, kennzeichenInfo, type UstKennzeichen } from '@/lib/steuer/uva-kennzahlen';

type Category = { id: string; name: string; type: string; vat_rate: number };
type Transaction = {
  id: string; type: string; amount_net: number; vat_rate: number;
  vat_amount: number; booking_date: string; description: string | null; category_id: string;
  bewirtung_anlass?: string | null;
  bewirtung_teilnehmer?: string | null;
  reise_typ?: string | null;
  reise_ziel?: string | null;
  reise_zweck?: string | null;
  reise_von?: string | null;
  reise_bis?: string | null;
  reise_km?: number | null;
  reise_stunden?: number | null;
  is_eauto?: boolean | null;
  ust_kennzeichen?: string | null;
  account_id?: string | null;
  is_reconciled?: boolean | null;
};
type Attachment = { id: string; file_name: string; storage_path: string; uploaded_at: string };
const BEWIRTUNG_KATEGORIE_NAME = 'Bewirtungsspesen (Geschäftsessen)';
const REISEKOSTEN_KATEGORIE_NAME = 'Reisekosten';

function eur(val: number) {
  return new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR' }).format(val);
}

export default function BuchungBearbeitenForm({
  transaction, clientId, bookingMode, categories, attachmentsEnabled, attachments, accounts = [],
}: {
  transaction: Transaction;
  clientId: string;
  bookingMode: string;
  categories: Category[];
  attachmentsEnabled: boolean;
  attachments: Attachment[];
  accounts?: KontoOption[];
}) {
  const router = useRouter();
  const supabase = createClient();
  const isBrutto = bookingMode === 'brutto';

  const initAmount = isBrutto
    ? (transaction.amount_net + transaction.vat_amount).toFixed(2)
    : transaction.amount_net.toFixed(2);

  const [type, setType]               = useState<'income' | 'expense'>(transaction.type as 'income' | 'expense');
  const [categoryId, setCategoryId]   = useState(transaction.category_id);
  const [bookingDate, setBookingDate] = useState(transaction.booking_date);
  const [amount, setAmount]           = useState(initAmount);
  const [vatRate, setVatRate]         = useState(transaction.vat_rate);
  const [description, setDescription] = useState(transaction.description ?? '');
  const [accountId, setAccountId]     = useState(transaction.account_id ?? '');
  const kontoGeaendert = accountId !== (transaction.account_id ?? '');
  const [loading, setLoading]         = useState(false);
  const [error, setError]             = useState('');
  const [bewirtungAnlass, setBewirtungAnlass]         = useState(transaction.bewirtung_anlass ?? '');
  const [bewirtungTeilnehmer, setBewirtungTeilnehmer] = useState(transaction.bewirtung_teilnehmer ?? '');
  const [reiseTyp, setReiseTyp] = useState<'' | 'kilometergeld' | 'fahrtkosten' | 'naechtigung' | 'diaeten' | 'konsumation'>(
    (transaction.reise_typ as 'kilometergeld' | 'fahrtkosten' | 'naechtigung' | 'diaeten' | 'konsumation' | null) ?? ''
  );
  const [reiseZiel, setReiseZiel]       = useState(transaction.reise_ziel ?? '');
  const [reiseZweck, setReiseZweck]     = useState(transaction.reise_zweck ?? '');
  const [reiseVon, setReiseVon]         = useState(transaction.reise_von ?? '');
  const [reiseBis, setReiseBis]         = useState(transaction.reise_bis ?? '');
  const [reiseKm, setReiseKm]           = useState(transaction.reise_km != null ? String(transaction.reise_km) : '');
  const [reiseStunden, setReiseStunden] = useState(transaction.reise_stunden != null ? String(transaction.reise_stunden) : '');
  // F-4: Bisher fehlte die E-Auto-Kennzeichnung hier komplett. Beim
  // Speichern wurde vat_amount neu berechnet und die Vorsteuerdeckelung
  // ging verloren – ohne jede Warnung.
  const [isEAuto, setIsEAuto] = useState(!!transaction.is_eauto);
  const [ustKennzeichen, setUstKennzeichen] = useState<UstKennzeichen>(
    (transaction.ust_kennzeichen as UstKennzeichen) ?? 'normal');

  const filteredCategories = categories.filter(c => c.type === type);
  const aktuellesKennzeichen = kennzeichenInfo(ustKennzeichen, type);
  const istReiseKategorie = (id: string) => categories.find(c => c.id === id)?.name === REISEKOSTEN_KATEGORIE_NAME;
  const isBewirtung = categories.find(c => c.id === categoryId)?.name === BEWIRTUNG_KATEGORIE_NAME;
  const isReisekosten = istReiseKategorie(categoryId);
  const saetze = reiseSaetzeFuer(bookingDate);
  const kmBetrag      = reiseTyp === 'kilometergeld' ? berechneKilometergeld(parseFloat(reiseKm), bookingDate) : 0;
  const diaetenBetrag = reiseTyp === 'diaeten'       ? berechneDiaeten(parseFloat(reiseStunden), bookingDate)  : 0;

  // Die Vorbelegungen laufen in den Handlern der Felder, die sie
  // auslösen – nicht in useEffect. Damit bleiben beim Öffnen die
  // gespeicherten Werte stehen (der Effekt hat beim ersten Rendern den
  // Steuersatz still auf den der Kategorie zurückgesetzt).
  function reiseVorbelegen(n: { reisekosten: boolean; typ: typeof reiseTyp; km: string; stunden: string; datum: string }) {
    if (!n.reisekosten || !n.typ) return;
    setVatRate(vorgeschlagenerSteuersatz(n.typ));
    if (n.typ === 'kilometergeld') {
      const b = berechneKilometergeld(parseFloat(n.km), n.datum);
      setAmount(b > 0 ? b.toFixed(2) : '');
    } else if (n.typ === 'diaeten') {
      const b = berechneDiaeten(parseFloat(n.stunden), n.datum);
      setAmount(b > 0 ? b.toFixed(2) : '');
    }
  }
  const reiseJetzt = { reisekosten: isReisekosten, typ: reiseTyp, km: reiseKm, stunden: reiseStunden, datum: bookingDate };

  function kategorieWaehlen(id: string) {
    setCategoryId(id);
    const cat = categories.find(c => c.id === id);
    if (cat) setVatRate(cat.vat_rate);
    reiseVorbelegen({ ...reiseJetzt, reisekosten: istReiseKategorie(id) });
  }

  function typWechseln(t: 'income' | 'expense') {
    setType(t);
    // Kennzeichen der anderen Buchungsart passen nicht mehr – dann auf
    // den Normalfall zurückfallen.
    if (!kennzeichenInfo(ustKennzeichen, t)) setUstKennzeichen('normal');
    if (t === 'income') setIsEAuto(false);
  }

  function datumSetzen(v: string) {
    setBookingDate(v);
    // Nur Kilometergeld und Diäten hängen am Datum (Sätze je Jahr)
    if (reiseTyp === 'kilometergeld' || reiseTyp === 'diaeten') reiseVorbelegen({ ...reiseJetzt, datum: v });
  }
  function reiseTypSetzen(v: typeof reiseTyp) { setReiseTyp(v); reiseVorbelegen({ ...reiseJetzt, typ: v }); }
  function reiseKmSetzen(v: string) { setReiseKm(v); reiseVorbelegen({ ...reiseJetzt, km: v }); }
  function reiseStundenSetzen(v: string) { setReiseStunden(v); reiseVorbelegen({ ...reiseJetzt, stunden: v }); }

  const inputNum = parseFloat(amount) || 0;
  const netNum   = isBrutto ? inputNum / (1 + vatRate / 100) : inputNum;
  const grossNum = isBrutto ? inputNum : inputNum * (1 + vatRate / 100);
  const vatAmt   = grossNum - netNum;

  // Dieselbe Berechnung wie im Neuanlage-Formular – aus @/lib/steuer,
  // damit sie nicht erneut auseinanderlaufen kann.
  const eAuto = berechneEAutoVorsteuer(grossNum, vatRate, bookingDate);
  const vatAmtSaved = isEAuto ? eAuto.vstAbzugsfaehig  : vatAmt;
  const netAmtSaved = isEAuto ? eAuto.aktivierungsNetto : netNum;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!amount || parseFloat(amount) <= 0) {
      setError('Bitte einen gültigen Betrag eingeben.');
      return;
    }
    if (isBewirtung && (!bewirtungAnlass.trim() || !bewirtungTeilnehmer.trim())) {
      setError('Bei Bewirtungsspesen bitte Anlass und Teilnehmer angeben (Voraussetzung für die steuerliche Abzugsfähigkeit).');
      return;
    }
    if (isReisekosten) {
      if (!reiseTyp) { setError('Bitte die Art der Reisekosten auswählen.'); return; }
      if (!reiseZiel.trim() || !reiseZweck.trim() || !reiseVon || !reiseBis) {
        setError('Bei Reisekosten bitte Reiseziel, Zweck sowie Von/Bis-Datum angeben.');
        return;
      }
      if (reiseTyp === 'kilometergeld' && (!reiseKm || parseFloat(reiseKm) <= 0)) {
        setError('Bitte die gefahrenen Kilometer angeben.');
        return;
      }
      if (reiseTyp === 'diaeten' && (!reiseStunden || parseFloat(reiseStunden) <= saetze.taggeldMindestStunden)) {
        setError(`Für Diäten ist eine Reisedauer von mehr als ${saetze.taggeldMindestStunden} Stunden erforderlich.`);
        return;
      }
    }
    setLoading(true);
    setError('');

    const { error: updateError } = await supabase
      .from('transactions')
      .update({
        type,
        category_id:  categoryId,
        amount_net:   Math.round(netAmtSaved * 100) / 100,
        vat_rate:     vatRate as 0 | 10 | 13 | 20,
        vat_amount:   Math.round(vatAmtSaved * 100) / 100,
        booking_date: bookingDate,
        description:  description || null,
        bewirtung_anlass:     isBewirtung ? bewirtungAnlass.trim() : null,
        bewirtung_teilnehmer: isBewirtung ? bewirtungTeilnehmer.trim() : null,
        reise_typ:     isReisekosten && reiseTyp ? reiseTyp : null,
        reise_ziel:    isReisekosten ? reiseZiel.trim() : null,
        reise_zweck:   isReisekosten ? reiseZweck.trim() : null,
        reise_von:     isReisekosten ? reiseVon : null,
        reise_bis:     isReisekosten ? reiseBis : null,
        reise_km:      isReisekosten && reiseTyp === 'kilometergeld' ? parseFloat(reiseKm) : null,
        reise_stunden: isReisekosten && reiseTyp === 'diaeten' ? parseFloat(reiseStunden) : null,
        is_eauto:      isEAuto,
        ust_kennzeichen: ustKennzeichen,
        account_id:    accountId || null,
        // Abgleich gilt für das bisherige Konto – nach einem Kontowechsel
        // muss die Buchung auf dem neuen Konto erneut abgehakt werden.
        ...(kontoGeaendert ? { is_reconciled: false } : {}),
      })
      .eq('id', transaction.id);

    if (updateError) {
      setError(`Fehler: ${updateError.message}`);
      setLoading(false);
    } else {
      router.push('/buchungen');
      router.refresh();
    }
  }

  return (
    <form onSubmit={handleSubmit} className="card p-6 space-y-5">

      <div className={`flex items-center gap-2 text-sm px-3 py-2 rounded-lg font-medium ${isBrutto ? 'bg-amber-50 text-amber-700' : 'bg-blue-50 text-blue-700'}`}>
        {isBrutto ? <Receipt size={16} strokeWidth={2} className="shrink-0" /> : <Calculator size={16} strokeWidth={2} className="shrink-0" />}
        <span>{isBrutto ? 'Brutto-Modus' : 'Netto-Modus'}</span>
        <span className="font-normal opacity-70">· in Einstellungen änderbar</span>
      </div>

      {/* Typ */}
      <div>
        <span id="gruppe-buchungsart" className="block text-sm font-medium text-ink mb-2">Art der Buchung</span>
        <div role="group" aria-labelledby="gruppe-buchungsart" className="flex gap-3">
          {(['income', 'expense'] as const).map(t => (
            <button
              key={t}
              type="button"
              onClick={() => typWechseln(t)}
              aria-pressed={type === t}
              className={`flex items-center justify-center gap-1.5 flex-1 py-2.5 rounded-lg text-sm font-semibold border-2 transition-colors ${
                type === t
                  ? t === 'income' ? 'bg-income text-white border-income' : 'bg-expense text-white border-expense'
                  : t === 'income' ? 'bg-white text-ink-2 border-line-2 hover:border-income' : 'bg-white text-ink-2 border-line-2 hover:border-expense'
              }`}
            >
              {t === 'income' ? <ArrowUpCircle size={16} strokeWidth={2} /> : <ArrowDownCircle size={16} strokeWidth={2} />}
              {t === 'income' ? 'Einnahme' : 'Ausgabe'}
            </button>
          ))}
        </div>
      </div>

      {/* Datum */}
      <div>
        <label htmlFor="buchungBearbeitenForm-0" className="block text-sm font-medium text-ink mb-1">Buchungsdatum</label>
        <input id="buchungBearbeitenForm-0" type="date" required value={bookingDate} onChange={e => datumSetzen(e.target.value)}
          className="w-full border border-line-2 rounded-lg px-4 py-2.5 text-sm focus:outline-hidden focus:border-signal focus:ring-2 focus:ring-signal/30" />
      </div>

      {/* Kategorie */}
      <div>
        <label htmlFor="buchungBearbeitenForm-1" className="block text-sm font-medium text-ink mb-1">Kategorie</label>
        <select id="buchungBearbeitenForm-1" required value={categoryId} onChange={e => kategorieWaehlen(e.target.value)}
          className="w-full border border-line-2 rounded-lg px-4 py-2.5 text-sm focus:outline-hidden focus:border-signal focus:ring-2 focus:ring-signal/30">
          {filteredCategories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>

      {/* Betrag */}
      <div className="grid grid-cols-3 gap-3">
        <div>
          <label htmlFor="buchungBearbeitenForm-2" className="block text-sm font-medium text-ink mb-1">{isBrutto ? 'Brutto (€)' : 'Netto (€)'}</label>
          <input id="buchungBearbeitenForm-2" type="number" required min="0.01" step="0.01" value={amount} onChange={e => setAmount(e.target.value)}
            disabled={isReisekosten && (reiseTyp === 'kilometergeld' || reiseTyp === 'diaeten')}
            className="w-full border border-line-2 rounded-lg px-4 py-2.5 text-sm focus:outline-hidden focus:border-signal focus:ring-2 focus:ring-signal/30 disabled:bg-well disabled:cursor-not-allowed" />
        </div>
        <div>
          <label htmlFor="buchungBearbeitenForm-3" className="block text-sm font-medium text-ink mb-1">USt %</label>
          <select id="buchungBearbeitenForm-3" value={vatRate} onChange={e => setVatRate(Number(e.target.value))}
            disabled={isReisekosten && (reiseTyp === 'kilometergeld' || reiseTyp === 'diaeten')}
            className="w-full border border-line-2 rounded-lg px-4 py-2.5 text-sm focus:outline-hidden focus:border-signal focus:ring-2 focus:ring-signal/30 disabled:bg-well disabled:cursor-not-allowed">
            {[0, 10, 13, 20].map(r => <option key={r} value={r}>{r} %</option>)}
          </select>
        </div>
        <div>
          <p className="block text-sm font-medium text-ink mb-1">{isBrutto ? 'Netto (€)' : 'Brutto (€)'}</p>
          <div className="w-full border border-line-2 bg-row rounded-lg px-4 py-2.5 text-sm text-ink font-medium">
            {inputNum > 0 ? (isBrutto ? netNum.toFixed(2) : grossNum.toFixed(2)) : '—'}
          </div>
        </div>
      </div>

      {/* Umsatzsteuerliche Einordnung. Bestimmt zusammen mit dem
          Steuersatz die Kennzahl in der UVA. Ohne dieses Feld landete
          jeder 0-%-Umsatz pauschal unter Kz 011 (Ausfuhrlieferung). */}
      <div>
        <label htmlFor="ust-kz" className="block text-sm font-medium text-ink mb-1">
          Umsatzsteuerliche Einordnung
        </label>
        <select
          id="ust-kz"
          value={ustKennzeichen}
          onChange={e => setUstKennzeichen(e.target.value as UstKennzeichen)}
          className="w-full border border-line-2 rounded-lg px-4 py-2.5 text-sm focus:outline-hidden focus:border-signal focus:ring-2 focus:ring-signal/30"
        >
          {kennzeichenFuer(type).map(k => (
            <option key={k.wert} value={k.wert}>{k.label}</option>
          ))}
        </select>
        {aktuellesKennzeichen && ustKennzeichen !== 'normal' && (
          <p className="text-xs text-ink-2 mt-1 leading-relaxed">{aktuellesKennzeichen.hilfe}</p>
        )}
      </div>

      {vatAmt > 0 && !isEAuto && (
        <p className="text-xs text-ink-2">USt-Betrag: <span className="font-medium">€ {vatAmt.toFixed(2)}</span></p>
      )}

      {/* E-Auto: Vorsteuerdeckelung. Ohne diesen Block schrieb das
          Formular beim Speichern die volle Vorsteuer zurück und die
          Deckelung aus der Neuanlage ging still verloren. */}
      {type === 'expense' && (
        <label className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3 cursor-pointer">
          <input type="checkbox" checked={isEAuto} onChange={e => setIsEAuto(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-brand" />
          <span className="text-sm">
            <span className="inline-flex items-center gap-1.5 font-medium text-blue-900">
              <BatteryCharging size={15} strokeWidth={2} />
              Anschaffung eines E-Autos
            </span>
            <span className="block text-xs text-blue-700 mt-0.5">
              Begrenzt den Vorsteuerabzug auf die Angemessenheitsgrenze (§ 12 Abs. 2 Z 2 lit. b UStG).
            </span>
          </span>
        </label>
      )}

      {isEAuto && grossNum > 0 && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 space-y-3">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-blue-800 text-sm">Vorsteuerberechnung E-Auto</span>
            <span className="text-blue-400 text-xs">§ 12 Abs. 2 Z 2 lit. b UStG</span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <div className="bg-white rounded-lg px-3 py-2">
              <p className="text-xs text-ink-2">Kaufpreis brutto</p>
              <p className="font-bold text-ink">{eur(eAuto.bruttoAnschaffung)}</p>
            </div>
            <div className={`rounded-lg px-3 py-2 ${eAuto.stufe !== 'voll' ? 'bg-amber-100' : 'bg-white'}`}>
              <p className="text-xs text-ink-2">Angemessenheitsgrenze (brutto)</p>
              <p className="font-bold text-ink">{eur(eAuto.angemessenheitsgrenzeBrutto)}</p>
            </div>
            <div className="bg-white rounded-lg px-3 py-2">
              <p className="text-xs text-ink-2">USt gesamt</p>
              <p className="font-semibold text-ink">{eur(eAuto.vstGesamt)}</p>
            </div>
            <div className="bg-white rounded-lg px-3 py-2">
              <p className="text-xs text-ink-2">Zu aktivieren (AfA-Basis)</p>
              <p className="font-semibold text-ink">{eur(eAuto.aktivierungsNetto)}</p>
            </div>
          </div>
          <div className="border-t border-blue-200 pt-3 space-y-1.5">
            <div className="flex justify-between items-center text-sm">
              <span className="inline-flex items-center gap-1.5 text-green-700 font-medium">
                <Check size={14} strokeWidth={2.5} />
                Abzugsfähige Vorsteuer
              </span>
              <span className="font-bold text-green-700">{eur(eAuto.vstAbzugsfaehig)}</span>
            </div>
            {eAuto.vstNichtAbzugsfaehig > 0 && (
              <div className="flex justify-between items-center text-sm">
                <span className="inline-flex items-center gap-1.5 text-amber-700">
                  <X size={14} strokeWidth={2.5} />
                  Nicht abzugsfähig (erhöht die Anschaffungskosten)
                </span>
                <span className="font-semibold text-amber-700">{eur(eAuto.vstNichtAbzugsfaehig)}</span>
              </div>
            )}
          </div>
          {eAuto.stufe === 'kein_abzug' && (
            <p className="text-xs text-amber-800 bg-amber-100 rounded-lg px-3 py-2 leading-relaxed">
              Über {eur(eAuto.ausschlussgrenzeBrutto)} brutto steht <strong>kein Vorsteuerabzug</strong> zu.
            </p>
          )}
        </div>
      )}

      {/* Bewirtungsspesen: Pflichtangaben für steuerliche Abzugsfähigkeit */}
      {isBewirtung && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-3">
          <p className="text-xs text-amber-800 leading-relaxed">
            Bewirtungsspesen sind einkommensteuerlich idR nur zu <strong>50 % abzugsfähig</strong>
            (§ 20 EStG), die Vorsteuer bleibt idR zur Gänze abzugsfähig. Voraussetzung ist die
            Dokumentation von Anlass und Teilnehmern – beides ist daher hier verpflichtend.
          </p>
          <div>
            <label htmlFor="buchungBearbeitenForm-4" className="block text-xs font-medium text-amber-900 mb-1">Anlass der Bewirtung *</label>
            <input id="buchungBearbeitenForm-4" type="text" required={isBewirtung} placeholder="z.B. Projektbesprechung mit Kunde XY"
              value={bewirtungAnlass} onChange={e => setBewirtungAnlass(e.target.value)}
              className="w-full border border-amber-300 rounded-lg px-4 py-2.5 text-sm focus:outline-hidden focus:ring-2 focus:ring-amber-400 bg-white" />
          </div>
          <div>
            <label htmlFor="buchungBearbeitenForm-5" className="block text-xs font-medium text-amber-900 mb-1">Teilnehmer *</label>
            <input id="buchungBearbeitenForm-5" type="text" required={isBewirtung} placeholder="z.B. Max Mustermann (Kunde XY GmbH), Jörgen Voehringer"
              value={bewirtungTeilnehmer} onChange={e => setBewirtungTeilnehmer(e.target.value)}
              className="w-full border border-amber-300 rounded-lg px-4 py-2.5 text-sm focus:outline-hidden focus:ring-2 focus:ring-amber-400 bg-white" />
          </div>
        </div>
      )}

      {/* Reisekosten: Typ, Pflichtangaben, Rechner für Kilometergeld/Diäten */}
      {isReisekosten && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-3">
          <p className="text-xs text-amber-800 leading-relaxed">
            Reisekosten werden steuerlich unterschiedlich behandelt: Kilometergeld und Diäten sind
            pauschale, vorsteuerfreie Aufwandsentschädigungen (§ 4 Abs. 5 / § 26 Z 4 EStG), Fahrtkosten,
            Nächtigung und Konsumation werden mit dem tatsächlichen Belegbetrag gebucht. Ziel, Zweck und
            Zeitraum der Reise sind für den Nachweis verpflichtend.
          </p>
          <div>
            <label htmlFor="buchungBearbeitenForm-6" className="block text-xs font-medium text-amber-900 mb-1">Art der Reisekosten *</label>
            <select id="buchungBearbeitenForm-6" required value={reiseTyp} onChange={e => reiseTypSetzen(e.target.value as typeof reiseTyp)}
              className="w-full border border-amber-300 rounded-lg px-4 py-2.5 text-sm focus:outline-hidden focus:ring-2 focus:ring-amber-400 bg-white">
              <option value="">Bitte wählen…</option>
              <option value="kilometergeld">Kilometergeld</option>
              <option value="fahrtkosten">Fahrtkosten (Bahn/Flug/Taxi)</option>
              <option value="naechtigung">Nächtigung/Hotel</option>
              <option value="diaeten">Diäten (Verpflegungsmehraufwand)</option>
              <option value="konsumation">Konsumation auf Reisen</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="buchungBearbeitenForm-7" className="block text-xs font-medium text-amber-900 mb-1">Reiseziel *</label>
              <input id="buchungBearbeitenForm-7" type="text" required placeholder="z.B. Wien" value={reiseZiel}
                onChange={e => setReiseZiel(e.target.value)}
                className="w-full border border-amber-300 rounded-lg px-4 py-2.5 text-sm focus:outline-hidden focus:ring-2 focus:ring-amber-400 bg-white" />
            </div>
            <div>
              <label htmlFor="buchungBearbeitenForm-8" className="block text-xs font-medium text-amber-900 mb-1">Zweck der Reise *</label>
              <input id="buchungBearbeitenForm-8" type="text" required placeholder="z.B. Kundentermin XY GmbH" value={reiseZweck}
                onChange={e => setReiseZweck(e.target.value)}
                className="w-full border border-amber-300 rounded-lg px-4 py-2.5 text-sm focus:outline-hidden focus:ring-2 focus:ring-amber-400 bg-white" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="buchungBearbeitenForm-9" className="block text-xs font-medium text-amber-900 mb-1">Von *</label>
              <input id="buchungBearbeitenForm-9" type="date" required value={reiseVon} onChange={e => setReiseVon(e.target.value)}
                className="w-full border border-amber-300 rounded-lg px-4 py-2.5 text-sm focus:outline-hidden focus:ring-2 focus:ring-amber-400 bg-white" />
            </div>
            <div>
              <label htmlFor="buchungBearbeitenForm-10" className="block text-xs font-medium text-amber-900 mb-1">Bis *</label>
              <input id="buchungBearbeitenForm-10" type="date" required value={reiseBis} onChange={e => setReiseBis(e.target.value)}
                className="w-full border border-amber-300 rounded-lg px-4 py-2.5 text-sm focus:outline-hidden focus:ring-2 focus:ring-amber-400 bg-white" />
            </div>
          </div>

          {reiseTyp === 'kilometergeld' && (
            <div className="bg-white rounded-lg border border-amber-300 p-3 space-y-2">
              <label htmlFor="buchungBearbeitenForm-11" className="block text-xs font-medium text-amber-900 mb-1">Gefahrene Kilometer *</label>
              <input id="buchungBearbeitenForm-11" type="number" required min="0.1" step="0.1" placeholder="z.B. 120" value={reiseKm}
                onChange={e => reiseKmSetzen(e.target.value)}
                className="w-full border border-line-2 rounded-lg px-4 py-2.5 text-sm focus:outline-hidden focus:ring-2 focus:ring-amber-400" />
              <p className="text-xs text-ink-2">
                Amtliches Kilometergeld PKW: {eur(saetze.kmSatz)}/km · Betrag: <strong>{eur(kmBetrag)}</strong> · keine Vorsteuer (Pauschale)
              </p>
            </div>
          )}

          {reiseTyp === 'diaeten' && (
            <div className="bg-white rounded-lg border border-amber-300 p-3 space-y-2">
              <label htmlFor="buchungBearbeitenForm-12" className="block text-xs font-medium text-amber-900 mb-1">Reisedauer in Stunden *</label>
              <input id="buchungBearbeitenForm-12" type="number" required min="0.5" step="0.5" placeholder="z.B. 9,5" value={reiseStunden}
                onChange={e => reiseStundenSetzen(e.target.value)}
                className="w-full border border-line-2 rounded-lg px-4 py-2.5 text-sm focus:outline-hidden focus:ring-2 focus:ring-amber-400" />
              <p className="text-xs text-ink-2">
                Bis {saetze.taggeldMindestStunden} Std. kein Taggeld · darüber {eur(saetze.taggeld / 12)} je angefangener Stunde ·
                voller Satz {eur(saetze.taggeld)} ab der 12. angefangenen Stunde · Betrag: <strong>{eur(diaetenBetrag)}</strong> ·
                keine Vorsteuer (Pauschale). Mehrtagesreisen: Gesamtstunden eintragen.
              </p>
            </div>
          )}

          {reiseTyp === 'naechtigung' && (
            <p className="text-xs text-amber-700 bg-white rounded-lg border border-amber-300 p-3">
              Nächtigungspauschale ohne Beleg: {eur(17)}/Nacht (inkl. Frühstück). Liegt eine Hotelrechnung vor,
              bitte den tatsächlichen Rechnungsbetrag inkl. ausgewiesener USt oben eintragen.
            </p>
          )}

          {reiseTyp === 'konsumation' && (
            <p className="text-xs text-amber-700 bg-white rounded-lg border border-amber-300 p-3">
              Hinweis: Verpflegungskosten auf Dienstreisen sind idR bereits durch die Diäten-Pauschale
              abgegolten – zusätzliche Konsumationsbelege sind meist nicht separat abzugsfähig. Bitte im
              Zweifel mit dem Steuerberater abstimmen.
            </p>
          )}
        </div>
      )}


      {/* Beschreibung */}
      <div>
        <label htmlFor="buchungBearbeitenForm-13" className="block text-sm font-medium text-ink mb-1">
          Beschreibung <span className="text-ink-3 font-normal">(optional)</span>
        </label>
        <input id="buchungBearbeitenForm-13" type="text" placeholder="z.B. Rechnung Nr. 2024-001 …" value={description}
          onChange={e => setDescription(e.target.value)}
          className="w-full border border-line-2 rounded-lg px-4 py-2.5 text-sm focus:outline-hidden focus:border-signal focus:ring-2 focus:ring-signal/30" />
      </div>

      {/* Zahlungskonto – Grundlage der Kontoabstimmung */}
      <KontoAuswahl
        id="buchungBearbeitenForm-konto" accounts={accounts} value={accountId} onChange={setAccountId} typ={type}
        hinweis={kontoGeaendert && transaction.is_reconciled
          ? 'Die Buchung war bereits abgeglichen – auf dem neuen Konto muss sie in der Kontoabstimmung erneut abgehakt werden.'
          : undefined}
      />

      {/* Belegverwaltung */}
      {attachmentsEnabled && (
        <div className="border-t border-line pt-5">
          <BelegUpload
            transactionId={transaction.id}
            clientId={clientId}
            initialAttachments={attachments}
          />
        </div>
      )}

      {error && <p className="text-red-600 text-sm bg-red-50 px-3 py-2 rounded-lg">{error}</p>}

      <div className="flex gap-3 pt-2">
        <button type="button" onClick={() => router.push('/buchungen')}
          className="flex-1 py-2.5 rounded-lg text-sm font-medium border border-line-2 text-ink-2 hover:bg-row transition-colors">
          Abbrechen
        </button>
        <button type="submit" disabled={loading}
          className={`flex items-center justify-center gap-1.5 flex-1 py-2.5 rounded-lg text-sm font-semibold text-white transition-colors disabled:opacity-50 ${
            type === 'income' ? 'bg-income hover:bg-income-dark' : 'bg-expense hover:bg-expense-dark'
          }`}>
          {loading ? 'Speichern…' : (
            <>
              {type === 'income' ? <ArrowUpCircle size={16} strokeWidth={2} /> : <ArrowDownCircle size={16} strokeWidth={2} />}
              Änderungen speichern
            </>
          )}
        </button>
      </div>
    </form>
  );
}
