import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { getWindowsStatsPreference, isOfficialWindows, setWindowsStatsPreference, STATS_ORIGIN } from '../product-stats.js';
import { Icon, Modal } from './ui.jsx';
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

function Spark({series,keyName,label}) {
  // Null means there was no measurement before tracking began, not a point at zero.
  const max = Math.max(1,...series.map(d=>d[keyName] ?? 0));
  const measured = series.filter(d=>d[keyName] != null).length;
  return <section className="ps-spark">
    <h4>{label}</h4>
    {measured ? <>
      <div className="ps-spark-bars" aria-hidden="true">{series.map(d=><span key={d.day} data-missing={d[keyName] == null} title={`${d.day}: ${fmt(d[keyName])}`} style={{'--bar':`${Math.max(3,(d[keyName] || 0)/max*100)}%`}} />)}</div>
      <p className="hint">{dayLabel(series[0].day)} to {dayLabel(series.at(-1).day)} · Peak {fmt(Math.max(...series.map(d=>d[keyName] ?? 0)))}</p>
    </> : <p className="hint">No tracking data for these dates.</p>}
  </section>;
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
    <div className="ps-section-heading"><h3>GitHub release downloads</h3><a href="https://github.com/saumit-querocura/saumit-qc-project/releases" target="_blank" rel="noopener noreferrer">Release history ↗</a></div>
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
  const exportCsv = () => {
    const blob = new Blob(['date_utc,signups_from_retained_accounts,site_pageviews,estimated_daily_visitors,windows_first_seen\n',
      data.series.map(d=>[d.day,d.signups,d.views,d.visitors,d.windows_first_seen].join(',')).join('\n')],{type:'text/csv'});
    const url = URL.createObjectURL(blob);
    const download = document.createElement('a');
    download.href=url; download.download=`agram-product-stats-${days}d.csv`; download.click();
    setTimeout(()=>URL.revokeObjectURL(url),1500);
  };
  return <Modal title="Product stats" onClose={onClose} wide footer={<>
    {data && <button type="button" className="btn" onClick={exportCsv}>Export daily CSV</button>}
    <button type="button" className="btn primary" onClick={onClose}>Done</button>
  </>}>
    <div className="product-stats">
      <div className="ps-intro"><span>Owner only · Aggregate data · UTC</span><h3>Agram by the numbers</h3></div>
      <div className="ps-ranges" role="group" aria-label="Statistics date range">
        {[30,90,365].map(n=><button type="button" className="btn sm ghost" aria-pressed={days===n} onClick={()=>setDays(n)} key={n}>{n} days</button>)}
      </div>
      {!data ? <p role="status">{error ? 'Product stats are unavailable right now.' : 'Loading product stats…'} {error && <button type="button" className="btn sm" onClick={()=>setRefresh(n=>n+1)}>Retry</button>}</p> :
        <>
          <div className="ps-cards">
            <article><span>Registered accounts</span><strong>{fmt(data.accounts.total)}</strong><small>{fmt(data.accounts.signups_in_range)} created in range</small></article>
            <article><span>Website pageviews</span><strong>{fmt(data.website.pageviews)}</strong><small>{fmt(data.website.visitor_days)} estimated visitor-days</small></article>
            <article><span>Windows first launches seen</span><strong>{fmt(data.windows.total)}</strong><small>{fmt(data.windows.first_seen_in_range)} first seen in range</small></article>
          </div>
          <p className="hint">Account history comes from records still on this server, starting {dayLabel(data.accounts.earliest)}. Website and Windows tracking began {dayLabel(data.started_at)}; older blanks aren’t zero.</p>
          <section className="ps-section">
            <h3>Activity snapshot</h3>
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
          <section className="ps-section">
            <h3>Trends</h3>
            <div className="ps-trends">
              <Spark series={data.series} keyName="signups" label="Account signups" />
              <Spark series={data.series} keyName="visitors" label="Estimated daily visitors" />
              <Spark series={data.series} keyName="windows_first_seen" label="Windows first seen" />
            </div>
            <details><summary>Daily figures</summary><div className="ps-table-wrap">
              <table><thead><tr><th>Date UTC</th><th>Signups</th><th>Pageviews</th><th>Est. visitors</th><th>Windows</th></tr></thead>
                <tbody>{[...data.series].reverse().map(d=><tr key={d.day}><td>{d.day}</td><td>{fmt(d.signups)}</td><td>{fmt(d.views)}</td><td>{fmt(d.visitors)}</td><td>{fmt(d.windows_first_seen)}</td></tr>)}</tbody>
              </table></div></details>
          </section>
          <div className="ps-trends">
            <Breakdown title="Public pages" rows={data.website.pages} />
            <Breakdown title="Arrival channels" rows={data.website.sources} />
            <Breakdown title="Windows app versions" rows={data.windows.versions.map(r=>({label:r.version,views:r.n}))} />
          </div>
        </>}
      <DownloadHistory />
    </div>
  </Modal>;
}

export default function ProductStatsSettings() {
  const [caps,setCaps] = useState(null);
  const [opened,setOpened] = useState(false);
  const [optedIn,setOptedIn] = useState(getWindowsStatsPreference);
  const [prefError,setPrefError] = useState(false);
  useEffect(()=>{
    let current = true;
    api('/product-stats/access',{retries:0}).then(r=>{if(current) setCaps(r);}).catch(()=>{});
    return ()=>{current=false;};
  },[]);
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
