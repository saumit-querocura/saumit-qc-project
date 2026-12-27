import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { getWindowsStatsPreference, isOfficialWindows, setWindowsStatsPreference, STATS_ORIGIN } from '../product-stats.js';
import { Icon } from './ui.jsx';
import './product-stats.css';

const number = new Intl.NumberFormat();
const fmt = n => n == null ? '—' : number.format(n);
const dayFormat = new Intl.DateTimeFormat(undefined,{month:'short', day:'numeric', timeZone:'UTC'});
const dayLabel = d => d ? dayFormat.format(new Date(d)) : '—';
const names = {home:'Landing page', privacy:'Privacy', terms:'Terms', search:'Search',social:'Social',external:'Other sites',direct_or_unknown:'Direct or unknown'};
export const INSTALL_STATS_LABEL = 'Share anonymous Windows installation statistics';

function Breakdown({title,rows}) {
  return <section className="ps-breakdown"><h4>{title}</h4>{rows.length ? <ul>{rows.map(r=><li key={r.label}><span>{names[r.label] || r.label}</span><b>{fmt(r.views)}</b></li>)}</ul> : <p className="hint">No data for this range yet.</p>}</section>;
}

const METRICS = [
  { id:'signups', label:'Account signups', explanation:'New accounts with a retained signup record.' },
  { id:'visitors', label:'Estimated daily visitors', explanation:'Approximate distinct visitors on each UTC day; not unique across the whole period.' },
  { id:'views', label:'Pageviews', explanation:'Measured public-page requests, including returning visitors.' },
  { id:'windows_first_seen', label:'Windows first seen', explanation:'Opted-in app copies reporting for the first time, not all installs.' },
];

function TrendExplorer({series,today,startedAt}) {
  const [metric,setMetric] = useState('signups');
  // The series includes today, but yesterday is the latest complete UTC day.
  const latestComplete = series.findLastIndex(record => record.day < today);
  const [active,setActive] = useState(latestComplete >= 0 ? latestComplete : series.length - 1);
  const selected = series[active] || series.at(-1);
  const partial = selected.day === today || (metric !== 'signups' && selected.day === startedAt.slice(0,10) && !startedAt.endsWith('T00:00:00.000Z'));
  const found = METRICS.find(m => m.id === metric);
  const max = Math.max(1,...series.map(d=>d[metric] ?? 0));
  return <div className="ps-explorer">
    <div className="ps-metric-switch" role="group" aria-label="Trend metric">
      {METRICS.map(item=><button type="button" className="btn sm ghost" key={item.id} aria-pressed={metric===item.id} onClick={()=>setMetric(item.id)}>{item.label}</button>)}
    </div>
    <p className="hint">{found.explanation}</p>
    <div className="ps-spark-bars" style={{'--days':series.length}} aria-hidden="true" onPointerMove={event=>{
      if (event.pointerType !== 'mouse') return;
      const box = event.currentTarget.getBoundingClientRect();
      const index = Math.floor((event.clientX - box.left) / box.width * series.length);
      setActive(Math.max(0,Math.min(index,series.length - 1)));
    }}>
      {series.map((d,i)=><span key={d.day} data-active={i===active} data-missing={d[metric]==null} data-zero={d[metric]===0}
        style={{'--bar':`${Math.max(2,(d[metric] || 0)/max*100)}%`}} />)}
    </div>
    <div className="ps-axis" aria-hidden="true"><span>{dayLabel(series[0].day)}</span><span>{dayLabel(series.at(-1).day)}</span></div>
    {latestComplete >= 0 && <button type="button" className="btn sm" onClick={()=>setActive(latestComplete)}>Yesterday (UTC)</button>}
    <label className="ps-day-scrubber">
      <span>Inspect a day</span>
      <input type="range" min="0" max={series.length - 1} value={active} onChange={e=>setActive(Number(e.target.value))}
        aria-label="Inspect a day" aria-valuetext={selected.day} />
    </label>
    <output className="ps-day-readout"><b>{selected.day}</b><span>{selected[metric] == null ? 'Not tracked' : `${fmt(selected[metric])} · ${found.label}`}</span>{partial && selected[metric] != null && <small className="ps-partial">Partial day</small>}</output>
  </div>;
}

const periodDate = (endBefore) => dayLabel(new Date(Date.parse(endBefore) - 864e5));
function Comparison({comparison,days}) {
  if (!comparison) return null;
  const {current,previous} = comparison;
  return <section className="ps-section" aria-labelledby="ps-compare">
    <h3 id="ps-compare" tabIndex={-1}>What changed?</h3>
    <p className="hint">Last {days} complete UTC days compared with the previous {days}. Today’s partial totals aren’t included.</p>
    <div className="ps-table-wrap"><table>
      <thead><tr><th scope="col">Metric</th><th scope="col">Current <small>{dayLabel(current.start)} – {periodDate(current.end_before)}</small></th>
        <th scope="col">Previous <small>{dayLabel(previous.start)} – {periodDate(previous.end_before)}</small></th><th scope="col">Change</th></tr></thead>
      <tbody>{METRICS.map(m=>{
        const now = current.counts[m.id], before = previous.counts[m.id];
        const delta = now != null && before != null ? now-before : null;
        // A percentage increase from zero has no denominator.
        const change = delta == null ? 'Not comparable' : delta===0 ? 'No change' :
          before===0 ? `+${fmt(delta)} from zero` : `${delta>0?'+':'−'}${fmt(Math.abs(delta))} (${delta>0?'+':'−'}${fmt(Math.round(Math.abs(delta/before)*1000)/10)}%)`;
        return <tr key={m.id}><th scope="row">{m.id==='visitors' ? 'Visitor-days' : m.label}</th>
          <td>{fmt(now)}</td><td>{fmt(before)}</td><td data-comparable={delta!=null}>{change}</td></tr>;
      })}</tbody>
    </table></div>
    {(previous.counts.views == null || current.counts.views == null) && <p className="hint">Website and Windows comparisons need two fully tracked periods. Earlier gaps aren’t zeroes.</p>}
  </section>;
}

function StatsSheet({onClose,children,footer}) {
  const dialog = useRef(null);
  useEffect(()=>{
    const current = dialog.current;
    if (!current.open) current.showModal();
    return ()=>{ if (current.open) current.close(); };
  },[]);
  const close = () => { dialog.current?.close(); onClose(); };
  return <dialog ref={dialog} className="ps-sheet" aria-labelledby="ps-sheet-title"
    onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===e.currentTarget) close();}}>
    <div className="ps-sheet-inner">
      <header className="ps-sheet-header"><h2 id="ps-sheet-title">Product stats</h2>
        <button type="button" className="icon-btn" onClick={close} aria-label="Close product stats" autoFocus><Icon name="close" size={17}/></button>
      </header>
      <div className="ps-sheet-scroll">{children}</div>
      <footer className="ps-sheet-footer">{footer}<button type="button" className="btn primary" onClick={close}>Done</button></footer>
    </div>
  </dialog>;
}

function DownloadHistory() {
  const [value,setValue] = useState(null);
  const [retry,setRetry] = useState(0);
  useEffect(()=>{
    let current = true;
    setValue(null);
    api('/product-stats/downloads',{retries:0}).then(data=>{if(current) setValue(data);}).catch(()=>{if(current) setValue({available:false});});
    return ()=>{current=false;};
  },[retry]);
  return <section className="ps-section">
    <div className="ps-section-heading"><h3 id="ps-downloads" tabIndex={-1}>GitHub release downloads</h3><a href="https://github.com/saumit-querocura/saumit-qc-project/releases" target="_blank" rel="noopener noreferrer">Release history ↗</a></div>
    <p className="hint">Download counts for currently listed Windows installers, not installations or unique people. Includes repeat downloads and updates, not Microsoft Store.</p>
    {!value ? <p role="status">Checking GitHub…</p> : !value.available ?
      <button type="button" className="btn sm" onClick={()=>setRetry(n=>n+1)}>Retry GitHub history</button> : <>
        <p className="ps-release-total"><strong>{fmt(value.total)}</strong> downloads <small className="hint">· Checked {dayLabel(value.checked_at)} UTC{value.stale ? ' · Cached result' : ''}</small></p>
        <details><summary>Downloads by release</summary>
          <div className="ps-table-wrap"><table><thead><tr><th>Release</th><th>Published</th><th>Downloads to date</th></tr></thead>
            <tbody>{value.releases.map(r=><tr key={r.tag}><td>{r.tag}</td><td>{dayLabel(r.published_at)}</td><td>{fmt(r.downloads)}</td></tr>)}</tbody></table></div>
        </details>
    </>}
  </section>;
}

function ProductStats({onClose}) {
  const [days,setDays] = useState(30);
  const [data,setData] = useState(null);
  const [refresh,setRefresh] = useState(0);
  const [error,setError] = useState(false);
  useEffect(()=>{
    let current = true;
    setData(null); setError(false);
    api(`/product-stats?days=${days}`,{retries:0}).then(d=>{if(current) setData(d);}).catch(()=>{if(current) setError(true);});
    return ()=>{current=false;};
  },[days,refresh]);
  const jumpTo = id => {
    const heading = document.getElementById(id);
    heading?.focus({preventScroll:true});
    heading?.scrollIntoView({block:'start'});
  };
  const exportCsv = () => {
    const blob = new Blob(['date_utc,signups_from_retained_accounts,site_pageviews,estimated_daily_visitors,windows_first_seen\n',
      data.series.map(d=>[d.day,d.signups,d.views,d.visitors,d.windows_first_seen].join(',')).join('\n')],{type:'text/csv'});
    const url = URL.createObjectURL(blob);
    const download = document.createElement('a');
    download.href=url; download.download=`agram-product-stats-${days}d.csv`; download.click();
    setTimeout(()=>URL.revokeObjectURL(url),1500);
  };
  return <StatsSheet onClose={onClose} footer={data && <button type="button" className="btn" onClick={exportCsv}><Icon name="download" size={15}/> Export daily CSV</button>}>
    <div className="product-stats">
      <div className="ps-intro">
        <span className="ps-private"><Icon name="lock" size={13} /> Private to your account</span>
        <h3>Agram by the numbers</h3>
        <p>Website reach, account growth and Windows activity in one place.</p>
      </div>
      <div className="ps-controls"><div className="ps-ranges" role="group" aria-label="Statistics date range">
        {[7,30,90,365].map(n=><button type="button" className="btn sm ghost" aria-pressed={days===n} onClick={()=>setDays(n)} key={n}>{n} days</button>)}
      </div>{data && <span className="ps-range-label">{dayLabel(data.series[0].day)} – {dayLabel(data.today)} · UTC</span>}</div>
      {!data ? <p role="status">{error ? 'Product stats are unavailable right now.' : 'Loading product stats…'} {error && <button type="button" className="btn sm" onClick={()=>setRefresh(n=>n+1)}>Retry</button>}</p> :
        <>
          <nav className="ps-jumps" aria-label="Jump to analytics section">
            {[['ps-people','People'],['ps-trends','Daily trends'],['ps-compare','Compare periods'],['ps-activity','Activity'],['ps-downloads','Downloads']].map(([id,label])=>
              <button type="button" className="btn sm ghost" onClick={()=>jumpTo(id)} key={id}>{label}</button>)}
          </nav>
          <div className="ps-cards">
            <article><span>Registered accounts</span><strong>{fmt(data.accounts.total)}</strong><small>{fmt(data.accounts.signups_in_range)} created in range</small></article>
            <article><span>Website pageviews</span><strong>{fmt(data.website.pageviews)}</strong><small>{fmt(data.website.visitor_days)} estimated visitor-days</small></article>
            <article><span>Windows copies seen</span><strong>{fmt(data.windows.total)}</strong><small>{fmt(data.windows.first_seen_in_range)} first seen in range</small></article>
          </div>
          <div className="ps-coverage">
            <b>Data coverage</b><p>Account history uses records still on this server, starting {dayLabel(data.accounts.earliest)}. Website and opted-in Windows tracking began {dayLabel(data.started_at)}. Earlier days show as “Not tracked”; today’s totals are partial.</p>
          </div>
          <PeopleList />
          <Comparison comparison={data.comparison} days={days} />
          <section className="ps-section">
            <h3 id="ps-activity" tabIndex={-1}>Activity snapshot</h3>
            <dl className="ps-facts">
              <div><dt>Active accounts · 1 day</dt><dd>{fmt(data.accounts.active_1d)}</dd></div>
              <div><dt>Active accounts · 7 days</dt><dd>{fmt(data.accounts.active_7d)}</dd></div>
              <div><dt>Active accounts · 30 days</dt><dd>{fmt(data.accounts.active_30d)}</dd></div>
              <div><dt>Workspaces</dt><dd>{fmt(data.accounts.workspaces)}</dd></div>
              <div><dt>Accounts outside workspaces</dt><dd>{fmt(data.accounts.without_workspace)}</dd></div>
              <div><dt>Windows seen · 30 days</dt><dd>{fmt(data.windows.active_30d)}</dd></div>
            </dl>
            <p className="hint">Visitor-days can count the same browser on different days. Activity means a recent sign-in or recorded session use. Windows counts only opted-in app copies that connected to Agram, not total downloads or physical devices.</p>
          </section>
          {data.accounts.joined_within_7d && <section className="ps-section ps-activation">
            <h3>Signup to workspace</h3>
            <p className="ps-activation-total"><strong>{data.accounts.joined_within_7d.percent == null ? '—' : `${fmt(data.accounts.joined_within_7d.percent)}%`}</strong> joined within 7 days</p>
            <p className="hint">{data.accounts.joined_within_7d.eligible
              ? `${fmt(data.accounts.joined_within_7d.joined)} of ${fmt(data.accounts.joined_within_7d.eligible)} retained accounts in this range had a workspace membership within a week of signup.`
              : 'No retained signups in this range have had a full week yet.'} Recent signups and memberships no longer on record aren’t counted.</p>
          </section>}
          <section className="ps-section">
            <h3 id="ps-trends" tabIndex={-1}>Explore daily trends</h3>
            <TrendExplorer key={days} series={data.series} today={data.today} startedAt={data.started_at} />
            <details><summary>Daily figures</summary><div className="ps-table-wrap">
              <table><thead><tr><th>Date UTC</th><th>Signups</th><th>Pageviews</th><th>Est. visitors</th><th>Windows</th></tr></thead>
                <tbody>{[...data.series].reverse().map(d=><tr key={d.day}><td>{d.day}</td><td>{fmt(d.signups)}</td><td>{fmt(d.views)}</td><td>{fmt(d.visitors)}</td><td>{fmt(d.windows_first_seen)}</td></tr>)}</tbody>
              </table></div></details>
          </section>
          <div className="ps-trends">
            <Breakdown title="Public pages" rows={data.website.pages} />
            <Breakdown title="Arrival channels" rows={data.website.sources} />
            <Breakdown title="Sign-ups by page and button" rows={(data.website.signup_sources || []).map(r=>({label:r.label,views:r.signups}))} />
            <section className="ps-breakdown"><h4>Pages that turn visits into sign-ups</h4>{data.website.conversion?.length
              ? <ul>{data.website.conversion.map(r=><li key={r.label}><span>{names[r.label] || r.label}</span><b>{fmt(r.signups)}{r.rate != null ? ` · ${r.rate}%` : ''}</b></li>)}</ul>
              : <p className="hint">No sign-ups from the website yet in this period.</p>}</section>
            <Breakdown title="Windows app versions" rows={data.windows.versions.map(r=>({label:r.version,views:r.n}))} />
          </div>
        </>}
      <DownloadHistory />
    </div>
  </StatsSheet>;
}

/** Everyone who has an Agram account: email, name, joined, last signed in and last active. */
function PeopleList() {
  const [q,setQ] = useState('');
  const [data,setData] = useState(null);
  const [error,setError] = useState(false);
  useEffect(()=>{
    let current = true;
    const t = setTimeout(()=>{
      api(`/product-stats/people?q=${encodeURIComponent(q)}&limit=2000`,{retries:0}).then(d=>{if(current){setData(d);setError(false);}}).catch(()=>{if(current) setError(true);});
    }, q ? 250 : 0);
    return ()=>{current=false;clearTimeout(t);};
  },[q]);
  const when = (iso) => iso ? new Date(iso).toLocaleString(undefined,{day:'numeric',month:'short',year:'numeric',hour: 'numeric',minute:'2-digit'}) : '—';
  const exportCsv = () => {
    const cell = (v) => `"${String(v ?? '').replace(/"/g,'""')}"`;
    const rows = data.people.map(p=>[p.email,p.name,p.created_at,p.last_sign_in,p.last_seen,p.email_verified ? 'yes' : 'no',p.workspaces,p.devices].map(cell).join(','));
    const blob = new Blob(['email,name,joined_utc,last_sign_in_utc,last_active_utc,email_verified,workspaces,signed_in_devices\n',rows.join('\n')],{type:'text/csv'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href=url; a.download='agram-accounts.csv'; a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1500);
  };
  return <section className="ps-section ps-people">
    <div className="ps-section-heading"><h3 id="ps-people" tabIndex={-1}>People</h3>
      {data && <button type="button" className="btn sm" onClick={exportCsv}><Icon name="download" size={14}/> Download CSV</button>}</div>
    <p className="hint">Every account on this server, most recently active first. Private: only the people allowed to see product stats can see this list.</p>
    <input className="input" type="search" placeholder="Search by email or name" aria-label="Search people" value={q} onChange={(e)=>setQ(e.target.value)} />
    {error && <p role="status">The list is unavailable right now.</p>}
    {data && <>
      <p className="ps-people-count">{q ? `${fmt(data.people.length)} matching` : `${fmt(data.total)} accounts`}</p>
      <div className="ps-table-wrap"><table>
        <thead><tr><th>Email</th><th>Name</th><th>Joined</th><th>Last signed in</th><th>Last active</th><th>Workspaces</th></tr></thead>
        <tbody>{data.people.map(p=><tr key={p.id}>
          <td><a href={`mailto:${p.email}`}>{p.email}</a>{!p.email_verified && <span className="ps-unverified" title="Email not verified"> · unverified</span>}</td>
          <td>{p.name}</td><td>{when(p.created_at)}</td><td>{when(p.last_sign_in)}</td><td>{when(p.last_seen)}</td><td>{fmt(p.workspaces)}</td>
        </tr>)}</tbody>
      </table></div>
    </>}
  </section>;
}

function useStatsAccess() {
  const [caps,setCaps] = useState(null);
  useEffect(()=>{
    let current = true, inFlight = false;
    const check = () => {
      if (inFlight) return;
      inFlight = true;
      api('/product-stats/access',{retries:1}).then(r=>{if(current) setCaps(r);}).catch(()=>{}).finally(()=>{inFlight=false;});
    };
    check();
    window.addEventListener('online',check);
    return ()=>{current=false;window.removeEventListener('online',check);};
  },[]);
  return caps;
}

export function ProductStatsShortcut() {
  const caps = useStatsAccess();
  const [opened,setOpened] = useState(false);
  const launcher = useRef(null);
  if (!caps?.allowed) return null;
  return <>
    <button ref={launcher} type="button" className="btn sm ps-topbar" title="Open product analytics" aria-label="Open product analytics"
      aria-haspopup="dialog" onClick={()=>setOpened(true)}><Icon name="activity" size={16} /><span>Analytics</span></button>
    {opened && <ProductStats onClose={()=>{setOpened(false); requestAnimationFrame(()=>launcher.current?.focus());}} />}
  </>;
}

export default function ProductStatsSettings() {
  const caps = useStatsAccess();
  const [opened,setOpened] = useState(false);
  const [optedIn,setOptedIn] = useState(getWindowsStatsPreference);
  const [prefError,setPrefError] = useState(false);
  const canShare = caps?.windows_origin === STATS_ORIGIN && isOfficialWindows();
  if (!caps?.allowed && !canShare) return null;
  return <>
    <section className="panel">
      <div className="panel-h"><h2 className="h3">{caps?.allowed ? 'Product stats' : 'Windows usage statistics'}</h2></div>
      <div className="panel-b ps-settings">
        {caps?.allowed && <><p className="hint">Private overview of Agram’s website, accounts and Windows app activity.</p>
          <button type="button" className="btn" onClick={()=>setOpened(true)}><Icon name="flag" size={14} /> Open product stats</button></>}
        {canShare && <><label className="toggle-row"><input type="checkbox" checked={optedIn} onChange={e=>{
          const ok = setWindowsStatsPreference(e.target.checked);
          setPrefError(!ok); if(ok) setOptedIn(e.target.checked);
        }} /> {INSTALL_STATS_LABEL}</label><small className="hint">Sends a random installation ID and the app version. No hardware identifiers or names are stored in product stats. You can turn it off at any time.</small>
        {prefError && <small role="status">This device couldn’t save that preference.</small>}</>}
      </div>
    </section>
    {opened && caps?.allowed && <ProductStats onClose={()=>setOpened(false)} />}
  </>;
}
