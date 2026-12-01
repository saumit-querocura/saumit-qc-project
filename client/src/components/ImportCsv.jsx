import { useState } from 'react';
import { useStore } from '../store.jsx';
import { Icon } from './ui.jsx';

/** Minimal RFC 4180 CSV parser (quotes, escaped quotes, commas/semicolons, CRLF). */
export function parseCsv(text) {
  const firstLine = text.split(/\r?\n/)[0] || '';
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

const FIELDS = [
  ['title', 'Title', /^(title|task|name|tarefa|t[ií]tulo|nome|summary)$/i],
  ['description', 'Description', /^(description|notes?|details|descri[cç][aã]o|notas)$/i],
  ['assignee', 'Assignee', /^(assignee|assigned to|owner|responsible|respons[aá]vel|person|who)$/i],
  ['due', 'Due date', /^(due|due date|deadline|prazo|data|date|vencimento)$/i],
  ['start', 'Start date', /^(start|start date|in[ií]cio)$/i],
  ['priority', 'Priority', /^(priority|prioridade)$/i],
  ['status', 'Status', /^(status|state|estado|situa[cç][aã]o)$/i],
  ['project', 'Project', /^(project|projeto|list|category|categoria)$/i],
  ['labels', 'Labels', /^(labels?|tags?|etiquetas?)$/i],
  ['estimate', 'Estimate (h)', /^(estimate|hours|horas|estimativa)$/i],
];

export default function ImportCsv() {
  const { api: callApi, toast } = useStore();
  const [rows, setRows] = useState(null);
  const [map, setMap] = useState({});
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = async (file) => {
    setResult(null);
    const text = (await file.text()).replace(/^﻿/, '');
    const all = parseCsv(text);
    if (all.length < 2) return toast('That file has no rows to import', 'error');
    const [head, ...body] = all;
    const m = {};
    head.forEach((h, i) => { const f = FIELDS.find(([, , re]) => re.test(h.trim())); if (f && m[f[0]] === undefined) m[f[0]] = i; });
    if (m.title === undefined) m.title = 0;
    setMap(m);
    setRows({ head, body });
  };
  const records = rows ? rows.body.map((r) => Object.fromEntries(FIELDS.filter(([k]) => map[k] !== undefined).map(([k]) => [k, r[map[k]] ?? '']))) : [];
  const run = async () => {
    setBusy(true);
    try {
      const r = await callApi('/import', { method: 'POST', body: { rows: records } });
      setResult(r);
      setRows(null);
      toast(`Imported ${r.created} task${r.created === 1 ? '' : 's'}`, 'success');
    } catch { /* toast shown */ } finally { setBusy(false); }
  };

  return (
    <section className="panel">
      <div className="panel-h"><h2 className="h3">Import tasks from a spreadsheet</h2></div>
      <div className="panel-b" style={{ display: 'grid', gap: 12 }}>
        <span className="hint">Export your sheet as <b>CSV</b> (Excel or Google Sheets: File → Download → CSV). Columns are matched automatically: Title, Description, Assignee (name or email), Due date (DD/MM/YYYY or YYYY-MM-DD), Priority, Status, Project, Labels. New projects and labels are created as needed.</span>
        <div><label className="btn sm"><Icon name="download" size={13} /> Choose CSV file<input type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) load(f); }} /></label></div>
        {rows && (
          <>
            <div className="map-grid">
              {FIELDS.map(([k, label]) => (
                <label key={k} className="field">{label}
                  <select className="select sm" value={map[k] ?? ''} onChange={(e) => setMap({ ...map, [k]: e.target.value === '' ? undefined : Number(e.target.value) })}>
                    <option value="">Not imported</option>
                    {rows.head.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <div className="import-preview">
              <table className="table">
                <thead><tr>{FIELDS.filter(([k]) => map[k] !== undefined).map(([k, l]) => <th key={k}>{l}</th>)}</tr></thead>
                <tbody>{records.slice(0, 5).map((r, i) => <tr key={i}>{FIELDS.filter(([k]) => map[k] !== undefined).map(([k]) => <td key={k}>{r[k]}</td>)}</tr>)}</tbody>
              </table>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button className="btn primary sm" disabled={busy || map.title === undefined} onClick={run}>{busy ? 'Importing…' : `Import ${records.length} task${records.length === 1 ? '' : 's'}`}</button>
              <button className="btn sm" onClick={() => setRows(null)}>Cancel</button>
              <span className="hint">Showing the first {Math.min(5, records.length)} rows.</span>
            </div>
          </>
        )}
        {result && (
          <div className="hint">
            ✓ Imported <b>{result.created}</b> tasks.
            {result.skipped.length > 0 && <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{result.skipped.slice(0, 8).map((s) => <li key={s.row}>Row {s.row}: {s.reason}</li>)}</ul>}
          </div>
        )}
      </div>
    </section>
  );
}
