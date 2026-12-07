// Gemeinsames Druck-CSS der Health-Check-Kundendokumente (Tageslauf und Monatsbericht).
// ICP-Briefdesign wie die übrigen Kundendokumente (Umsetzungsprotokoll, Projektplan).
// Schriften kommen aus dem Root-Layout (--font-space-grotesk, --font-plex-mono).
export const DRUCK_CSS = `
  :root{ --navy:#14355C; --accent:#47A6CC; --slate:#45566B; --grey:#6C7C90; --line:#D9DFE7; --bg-soft:#F3F6F9; --ok:#2E8B57; }
  html, body{ background:#E9EDF2 !important; }
  html{ -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  .sheet{ font-family:var(--font-space-grotesk),Helvetica,Arial,sans-serif; font-size:9.2pt; line-height:1.42; color:#1F2A37;
    background:#fff; width:210mm; min-height:297mm; margin:0 auto 12mm; padding:18mm 20mm; box-shadow:0 1px 6px rgba(20,53,92,.15); outline:none; }
  .sheet *{ box-sizing:border-box; }
  .letterhead{ display:flex; justify-content:space-between; align-items:flex-start; border-bottom:1px solid var(--line); padding-bottom:4mm; margin-bottom:7mm; }
  .letterhead img{ height:12mm; width:auto; }
  .sender{ text-align:right; font-size:8.3pt; color:var(--slate); line-height:1.45; }
  .sender b{ color:var(--navy); font-weight:600; }
  .eyebrow{ font-family:var(--font-plex-mono),monospace; font-size:8pt; letter-spacing:.25em; text-transform:uppercase; color:var(--accent); margin-bottom:1mm; }
  .sheet h1{ font-size:20pt; line-height:1.15; color:var(--navy); font-weight:600; margin:0 0 4mm; letter-spacing:-.01em; }
  .sheet h2{ font-size:12.5pt; color:var(--navy); font-weight:600; margin:5mm 0 2mm; }
  .sheet h3{ font-size:10pt; color:var(--navy); font-weight:600; margin:0 0 1.2mm; }
  .sheet p{ margin:0 0 2.6mm; }
  .sheet ul{ margin:0; padding-left:5mm; list-style:disc; }
  .sheet li{ margin-bottom:1mm; }
  .ampel{ display:inline-block; font-family:var(--font-plex-mono),monospace; font-size:8pt; letter-spacing:.15em; text-transform:uppercase; color:#fff; padding:1mm 3mm; border-radius:2px; margin-bottom:3mm; }
  .sheet table{ width:100%; border-collapse:collapse; font-size:8.5pt; margin:1.5mm 0 3.5mm; }
  .sheet th{ text-align:left; font-family:var(--font-plex-mono),monospace; font-weight:500; font-size:7.2pt; letter-spacing:.1em; text-transform:uppercase; color:#fff; background:var(--navy); padding:1.5mm 2.5mm; }
  .sheet td{ padding:1.2mm 2.5mm; border-bottom:1px solid var(--line); vertical-align:top; }
  .sheet tr{ break-inside:avoid; }
  .sheet tbody tr:nth-child(even) td{ background:#FAFBFC; }
  td.k{ font-weight:600; color:var(--navy); }
  td.ok{ color:var(--ok); font-weight:600; } td.warn{ color:#B57400; font-weight:600; } td.crit{ color:#C0392B; font-weight:600; } td.grau{ color:var(--grey); }
  .kpi{ display:grid; grid-template-columns:repeat(4,1fr); gap:3mm; margin:2mm 0 2mm; }
  .kpi div{ background:var(--bg-soft); border-top:3px solid var(--accent); padding:2.5mm 3mm; }
  .kpi b{ display:block; font-size:15pt; color:var(--navy); font-weight:600; line-height:1.1; }
  .kpi span{ font-family:var(--font-plex-mono),monospace; font-size:6.8pt; letter-spacing:.06em; text-transform:uppercase; color:var(--grey); }
  .box{ background:var(--bg-soft); border-left:3px solid var(--accent); padding:3mm 4mm; border-radius:0 3px 3px 0; break-inside:avoid; margin:2.5mm 0; }
  .box.warn{ border-left-color:#C0392B; background:#FDF0EE; }
  .sheet .small{ font-size:8pt; color:var(--grey); margin-top:4mm; }
  .leiste{ display:flex; align-items:center; gap:8px; width:210mm; margin:10mm auto 4mm; font-family:var(--font-space-grotesk),sans-serif; }
  .btn-print{ background:#14355C; color:#fff; border:none; padding:8px 18px; border-radius:6px; font-size:13px; font-weight:600; cursor:pointer; }
  .btn-close{ background:#fff; color:#374151; border:1px solid #D9DFE7; padding:8px 18px; border-radius:6px; font-size:13px; font-weight:600; cursor:pointer; }
  .leiste-hinweis{ font-size:12px; color:#6C7C90; margin-left:8px; }
  @page{ size:A4; margin:0; }
  @media print{
    .no-print{ display:none !important; }
    html, body{ background:#fff !important; }
    .sheet{ box-shadow:none; margin:0; min-height:0; }
  }
`;
