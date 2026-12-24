import { useState } from 'react';
import { useStore } from '../store.jsx';
import { Icon } from './ui.jsx';
import { parseCsv, detectSource, rowsFromCsv, rowsFromTrelloJson, parseDate, mapStatus, mapPriority, SOURCES } from '../importers.mjs';

export { parseCsv };

const FIELDS = [
  ['title', 'Title', /^(title|task|task name|name|item|tarefa|t[ií]tulo|nome|summary)$/i],
  ['description', 'Description', /^(description|notes?|details|descri[cç][aã]o|notas)$/i],
  ['assignee', 'Assignee', /^(assignee|assignees|assign|assigned to|owner|responsible|respons[aá]vel|person|people|who)$/i],
  ['due', 'Due date', /^(due|due date|deadline|prazo|data|date|vencimento)$/i],
  ['start', 'Start date', /^(start|start date|in[ií]cio)$/i],
  ['priority', 'Priority', /^(priority|prioridade)$/i],
  ['status', 'Status', /^(status|state|estado|situa[cç][aã]o)$/i],
  ['project', 'Project', /^(project|projeto|list|category|categoria)$/i],
  ['labels', 'Labels', /^(labels?|tags?|etiquetas?)$/i],
  ['estimate', 'Estimate (h)', /^(estimate|hours|horas|estimativa)$/i],
];

// Where each tool keeps its export, in a line
const HOW = [
  ['Trello', 'Board menu → Print, export and share → Export as JSON (or CSV)'],
  ['Asana', 'Project name → Export → CSV'],
  ['Jira', 'Filters → your issues → Export → Export CSV (all fields)'],
  ['ClickUp', 'List or Space → ⋯ → Export → CSV'],
  ['Todoist', 'Project → ⋯ → Export as a template → Export as a CSV file'],
  ['Notion', 'Database → ⋯ → Export → Markdown & CSV (open the .csv inside the zip)'],
  ['monday.com', 'Board → ⋯ → Export board to Excel, then save the sheet as CSV'],
  ['Linear', 'Settings → Import / export → Export CSV'],
];

/** Plain spreadsheet rows, with dates, statuses and priorities read the same way as the apps' exports. */
function tidy(r) {
  const out = { ...r };
  for (const k of ['due', 'start']) if (out[k]) out[k] = parseDate(out[k]) || out[k];
  if (out.status) out.status = mapStatus(out.status) || out.status;
  if (out.priority) out.priority = mapPriority(out.priority) || out.priority;
  return out;
}

export default function ImportCsv() {
  const { api: callApi, toast } = useStore();
  const [file, setFile] = useState(null); // { head, body } for a spreadsheet, or { source, rows, skipped } for an app export
  const [manual, setManual] = useState(false);
  const [map, setMap] = useState({});
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = async (f) => {
    setResult(null);
    setManual(false);
    const text = (await f.text()).replace(/^\uFEFF/, '');
    if (/\.json$/i.test(f.name) || /^\s*\{/.test(text)) {
      let board = null;
      try { board = JSON.parse(text); } catch { /* not JSON */ }
      const got = rowsFromTrelloJson(board);
      if (!got) return toast('That file isn’t a Trello board export', 'error');
      if (!got.rows.length) return toast('That board has no open cards to import', 'error');
      return setFile({ source: 'trello', ...got });
    }
    const all = parseCsv(text);
    if (all.length < 2) return toast('That file has no rows to import', 'error');
    const [head, ...body] = all;
    const m = {};
    head.forEach((h, i) => { const fld = FIELDS.find(([, , re]) => re.test(h.trim())); if (fld && m[fld[0]] === undefined) m[fld[0]] = i; });
    if (m.title === undefined) m.title = 0;
    setMap(m);
    const source = detectSource(head);
    setFile({ head, body, source, ...(source ? rowsFromCsv(source, head, body) : {}) });
  };
  const fromApp = file?.source && !manual && file.rows;
  const records = !file ? [] : fromApp ? file.rows
    : (file.body || []).map((r) => tidy(Object.fromEntries(FIELDS.filter(([k]) => map[k] !== undefined).map(([k]) => [k, r[map[k]] ?? '']))));
  const shown = FIELDS.filter(([k]) => records.some((r) => r[k]));
  const run = async () => {
    setBusy(true);
    try {
      const r = await callApi('/import', { method: 'POST', body: { rows: records } });
      setResult(r);
      setFile(null);
      toast(`Imported ${r.created} task${r.created === 1 ? '' : 's'}`, 'success');
    } catch { /* toast shown */ } finally { setBusy(false); }
  };

  return (
    <section className="panel">
      <div className="panel-h"><h2 className="h3">Import tasks from another app or a spreadsheet</h2></div>
      <div className="panel-b" style={{ display: 'grid', gap: 12 }}>
        <span className="hint">Bring your work from <b>Trello, Asana, Jira, ClickUp, Todoist, Notion, monday.com or Linear</b>: export it and choose the file. Agram recognises each app’s columns, statuses, priorities and dates. Any spreadsheet saved as <b>CSV</b> works too. People are matched by name or email, and new projects and labels are created as needed.</span>
        <details className="import-how"><summary>Where to find the export in each app</summary>
          <ul>{HOW.map(([app, where]) => <li key={app}><b>{app}</b>: {where}</li>)}</ul>
        </details>
        <div><label className="btn sm"><Icon name="download" size={13} /> Choose a file<input type="file" accept=".csv,text/csv,.json,application/json" hidden aria-label="Choose an export file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) load(f); }} /></label></div>
        {file && (
          <>
            {fromApp ? (
              <div className="import-found" role="status">
                <Icon name="check" size={14} /> <span>Recognised your <b>{SOURCES[file.source]}</b> export: <b>{records.length}</b> task{records.length === 1 ? '' : 's'} ready{file.skipped ? `, ${file.skipped} archived or empty left out` : ''}.</span>
                {file.head && <button type="button" className="btn sm ghost" onClick={() => setManual(true)}>Match columns myself</button>}
              </div>
            ) : (
              <div className="map-grid">
                {FIELDS.map(([k, label]) => (
                  <label key={k} className="field">{label}
                    <select className="select sm" value={map[k] ?? ''} onChange={(e) => setMap({ ...map, [k]: e.target.value === '' ? undefined : Number(e.target.value) })}>
                      <option value="">Not imported</option>
                      {file.head.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                    </select>
                  </label>
                ))}
              </div>
            )}
            <div className="import-preview">
              <table className="table">
                <thead><tr>{shown.map(([k, l]) => <th key={k}>{l}</th>)}</tr></thead>
                <tbody>{records.slice(0, 5).map((r, i) => <tr key={i}>{shown.map(([k]) => <td key={k}>{String(r[k] ?? '').slice(0, 120)}</td>)}</tr>)}</tbody>
              </table>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <button className="btn primary sm" disabled={busy || !records.length || (!fromApp && map.title === undefined)} onClick={run}>{busy ? 'Importing…' : `Import ${records.length} task${records.length === 1 ? '' : 's'}`}</button>
              <button className="btn sm" onClick={() => setFile(null)}>Cancel</button>
              <span className="hint">Showing the first {Math.min(5, records.length)} rows.</span>
            </div>
          </>
        )}
        {result && (
          <div className="hint">
            ✓ Imported <b>{result.created}</b> task{result.created === 1 ? '' : 's'}.
            {result.skipped.length > 0 && <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{result.skipped.slice(0, 8).map((s, i) => <li key={i}>Row {s.row}: {s.reason}</li>)}</ul>}
          </div>
        )}
      </div>
    </section>
  );
}
