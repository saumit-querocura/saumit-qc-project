import OrbitBuddy from '../components/OrbitBuddy.jsx';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useStore } from '../store.jsx';
import { Icon } from '../components/ui.jsx';
import { PLANS, PLAN_COMPARISON } from '../plan-catalog.js';
import { EarlyAccessControls } from './EarlyAccessPlans.jsx';
import './plans.css';

const label = (id) => PLANS.find((plan) => plan.id === id)?.name;
const rupees = new Intl.NumberFormat('en-IN', { style:'currency', currency:'INR', maximumFractionDigits:0 });
const terms = { month: 'Monthly', year: 'Annual' };

export function usePlanScope(teamId, accountId) {
  const key = `${accountId}:${teamId || ''}`;
  const [result, setResult] = useState(null);
  const [retryId, setRetryId] = useState(0);
  const latest = useRef(0);
  useEffect(() => {
    let active = true;
    const load = async () => {
      const request = ++latest.current;
      try {
        const data = await api('/plans/me', { teamId, retries: 0, teamEvents: false });
        if (active && request === latest.current) setResult({ key, data });
      } catch { if (active && request === latest.current) setResult(previous => previous?.key === key && previous.data ? previous : { key, data: null }); }
    };
    const onVisible = () => { if (!document.hidden) void load(); };
    void load();
    const timer = setInterval(onVisible, 30000);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('qc:student-verification-changed', onVisible);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('qc:student-verification-changed', onVisible);
    };
  }, [key, teamId, retryId]);
  const accept = (snapshot, kind) => {
    latest.current++;
    setResult(previous => {
      if (previous?.key !== key || !previous.data) return { key, data: snapshot };
      const data = previous.data;
      return { key, data: kind === 'personal' ? {
        ...data, personal: snapshot.personal,
        selection: { ...data.selection, required: snapshot.selection?.required },
      } : {
        ...data, workspace: snapshot.workspace,
        selection: { ...data.selection, may_change_workspace: snapshot.selection?.may_change_workspace === true },
      } };
    });
  };
  const retry = () => { setResult(null); setRetryId(attempt => attempt + 1); };
  return [result?.key === key ? result.data : undefined, accept, retry];
}

function Price({ plan, term, selectable }) {
  const annual = term === 'year';
  const amount = annual ? plan.annual : plan.monthly;
  if (amount === null) return <div className="pl-price"><strong>Custom quote</strong><span>When billing launches</span></div>;
  if (amount === 0) return <div className="pl-price"><strong>{rupees.format(0)}</strong><span>{plan.id === 'student' ? (selectable ? 'During early access' : 'After verification') : 'Free forever'}</span></div>;
  const unit = plan.group === 'workspace' ? 'seat' : 'person';
  return <div className="pl-price"><strong>{rupees.format(amount)}</strong><span>per {unit} / {annual ? 'year' : 'month'}</span></div>;
}

function StudentStatus({ verification }) {
  if (verification?.enabled || ['approved', 'pending'].includes(verification?.status)) return <button className="btn pl-verify" onClick={() => window.dispatchEvent(new Event('qc:verify-student'))}>
    <Icon name="file" size={16} /> {verification.status === 'pending' ? 'View verification status' : verification.status === 'approved' ? 'Manage verified Student access' : 'Verify student enrollment'}
  </button>;
  return <p className="pl-student-note"><Icon name="lock" size={15} /> Student verification isn’t available on this server yet.</p>;
}

function PlanCard({ plan, term, scope, verification, selectable }) {
  const active = plan.group === 'workspace' ? scope?.workspace?.plan === plan.id : scope?.personal?.plan === plan.id;
  return <article className="pl-card" data-plan={plan.id} data-tone={plan.tone} aria-labelledby={`pl-${plan.id}`}>
    <div className="pl-card-top">
      <span className="pl-icon" aria-hidden="true"><Icon name={plan.icon} size={18} /></span>
      {active && <span className="pl-status pl-current">Current plan</span>}
      {!active && plan.id === 'free' && <span className="pl-status">Always free</span>}
      {!active && plan.id === 'student' && <span className="pl-status">{selectable ? 'For students' : 'Verified students'}</span>}
      {!active && plan.monthly !== 0 && <span className="pl-status pl-offer-badge">Temporarily free</span>}
    </div>
    <h3 id={`pl-${plan.id}`}>{plan.name}</h3>
    <p className="pl-description">{plan.intro}</p>
    <Price plan={plan} term={term} selectable={selectable} />
    {plan.monthly !== 0 && <p className="pl-rate-note">{plan.monthly === null ? '₹0 on features available in early access' : `${term === 'year' ? 'Proposed annual rate' : 'Standard monthly rate'} · ₹0 during early access`}</p>}
    <div className="pl-card-line" />
    <h4>What’s included</h4>
    <ul className="pl-features">{plan.features.map(item => <li key={item}><Icon name="check" size={15} /><span>{selectable && plan.id === 'student' && item === 'Personal Premium features at no charge after verification' ? 'Personal Premium features at no charge during early access' : item}</span></li>)}</ul>
    {plan.roadmap.length > 0 && <details className="pl-roadmap">
      <summary><Icon name="clock" size={15} /> Planned or pending details <Icon name="down" size={14} /></summary>
      <ul>{plan.roadmap.filter(item => !selectable || item !== 'Enrollment verification and renewal').map(item => <li key={item}>{item}</li>)}</ul>
    </details>}
    {plan.id === 'student' && (selectable ? <p className="pl-student-note">No student ID or photo required during early access.</p> : <StudentStatus verification={verification} />)}
  </article>;
}

function PlanHeader({ compact=false, earlyAccess, children }) {
  const Heading = compact ? 'h3' : 'h2';
  return <section className={`pl-hero agram-plan-header${compact ? ' agram-plan-header-compact' : ''}`} aria-labelledby={compact ? 'pl-settings-heading' : 'pl-heading'}>
    <div className="pl-hero-content">
      <span className="pl-eyebrow">{earlyAccess ? 'AGRAM EARLY ACCESS' : 'THE AGRAM PLAN COLLECTION'}</span>
      <Heading id={compact ? 'pl-settings-heading' : 'pl-heading'}>{compact ? 'Make Agram yours.' : 'A plan for the way you work.'}</Heading>
      <p>{compact ? (earlyAccess ? 'Pick the tools you need. Switch anytime during early access.' : 'See what’s available for you and your workspace.') :
        'From your own day to a whole organization. All plans are temporarily free where their features are available.'}</p>
      {children}
    </div>
    {!compact && <OrbitBuddy kind="done" still pose="delighted" className="folling-cameo" />}
    {earlyAccess && <div className="pl-offer-panel"><span>INTRODUCTORY OFFER</span><strong>₹0 today</strong><p>{compact ? 'No card required' : 'Limited-time early access'}</p></div>}
  </section>;
}

export function SettingsPlans() {
  const { me, team, teamId, isAdmin, setRoute, syncPlanSnapshot } = useStore();
  const [scope, accept, retry] = usePlanScope(teamId, me.id);
  const workspace = scope?.workspace;
  const personalSpace = team?.kind === 'personal' || workspace?.kind === 'personal';
  const workspaceName = personalSpace ? 'Private workspace' : label(workspace?.plan) || (workspace ? 'Existing workspace' : 'Not confirmed');
  return <div className="pa-settings">
    <PlanHeader compact earlyAccess={scope?.selection?.enabled} />
    {scope === undefined && <p className="pa-settings-note" role="status">Checking your current plans…</p>}
    {scope === null && <div className="pa-settings-note"><span role="status">Couldn’t load your plans. Your saved choices haven’t changed.</span><button className="btn" type="button" onClick={retry}>Try again</button></div>}
    {scope && <>
      <dl className="pa-settings-scopes">
        <div><dt><Icon name="user" size={16} /> Personal plan</dt><dd>{label(scope.personal?.plan) || 'Not confirmed'}</dd></div>
        <div><dt><Icon name="team" size={16} /> {team?.name || 'Current workspace'}</dt><dd>{workspaceName}</dd></div>
      </dl>
      {scope.selection?.enabled && <EarlyAccessControls key={me.id} scope={scope} team={team} teamId={teamId} isAdmin={isAdmin} onSaved={(snapshot, kind) => {
        accept(snapshot, kind);
        syncPlanSnapshot(snapshot);
      }} />}
      {!scope.selection?.enabled && <p className="pa-settings-note">You can’t switch plans in Agram yet. Everything on your current plan keeps working.</p>}
    </>}
    <div className="pa-settings-footer">
      <button className="btn" type="button" onClick={() => setRoute({ view:'plans' })}>Compare Agram plans <Icon name="chevron" size={16} /></button>
      {scope?.selection?.enabled && <span>No subscription or automatic charges.</span>}
    </div>
  </div>;
}

export default function Plans() {
  const { me, team, teamId, setRoute, workspacePlan, isAdmin, syncPlanSnapshot } = useStore();
  const [scope, acceptScope] = usePlanScope(teamId, me.id);
  const selectable = scope?.selection?.enabled === true;
  const apply = (snapshot, kind) => {
    acceptScope(snapshot, kind);
    syncPlanSnapshot(snapshot);
  };
  const [term, setTerm] = useState('month');
  const [verification, setVerification] = useState(null);
  const comparison = useRef(null);
  useEffect(() => {
    if (scope === undefined || selectable) return;
    let active = true;
    const load = () => api('/student/verification', { teamId: null, retries: 0, teamEvents: false })
      .then(data => { if (active) setVerification(data); }).catch(() => { if (active) setVerification(null); });
    void load();
    window.addEventListener('qc:student-verification-changed', load);
    const onVisible = () => { if (!document.hidden) void load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      window.removeEventListener('qc:student-verification-changed', load);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [me.id, scope === undefined, selectable]);
  const compare = () => {
    if (!comparison.current) return;
    comparison.current.open = true;
    comparison.current.querySelector('summary')?.focus({ preventScroll: true });
    // Scroll only the Plans area so the mobile app header and navigation stay put.
    const scrollArea = comparison.current.closest('.pl-page');
    if (scrollArea) scrollArea.scrollTop += comparison.current.getBoundingClientRect().top - scrollArea.getBoundingClientRect().top - 12;
  };
  const personal = label(scope?.personal?.plan);
  const currentWorkspace = workspacePlan?.id === teamId ? workspacePlan : scope?.workspace;
  const workspace = currentWorkspace?.kind === 'personal' ? 'Private workspace' : label(currentWorkspace?.plan) || (currentWorkspace ? 'Existing workspace' : null);
  const cardScope = { ...scope, workspace: currentWorkspace };
  return <div className="content pl-page">
    <PlanHeader earlyAccess>
      <div className="pl-hero-actions">
        <button className="btn" onClick={compare}>Compare plans <Icon name="down" size={15} /></button>
        <span><Icon name="lock" size={15} /> No card. No automatic charges.</span>
      </div>
    </PlanHeader>

    <section className="pl-scope" aria-label="Your current access">
      <div><span><Icon name="user" /> Your personal plan</span><strong>{personal || (scope === undefined ? 'Checking access…' : 'Not confirmed')}</strong></div>
      <div><span><Icon name="team" /> {team?.name || 'Current workspace'}</span><strong>{workspace || (scope === undefined ? 'Checking access…' : 'Not confirmed')}</strong></div>
      <button className="btn sm pl-settings-back" onClick={() => setRoute({ view:'settings', tab:'plans' })}><Icon name="settings" size={14} /> Settings</button>
    </section>

    <EarlyAccessControls scope={scope} team={team} teamId={teamId} isAdmin={isAdmin} onSaved={apply} />
    <section className="pl-listing" aria-labelledby="pl-list-title">
      <div className="pl-section-heading">
        <div><span className="pl-section-kicker">THE PLAN COLLECTION</span><h2 id="pl-list-title">Choose what fits.</h2></div>
        <div className="pl-billing" role="group" aria-label="Displayed price term">
          {Object.entries(terms).map(([value, name]) => <button key={value} type="button" aria-pressed={term === value}
            onClick={() => setTerm(value)}>{name}{value === 'year' && <small>Proposed</small>}</button>)}
        </div>
      </div>
      <p className="pl-terms">Prices are shown in INR after the offer. Annual rates are proposed; billing terms, taxes and final usage allowances aren’t set. {selectable ? 'Choosing a plan doesn’t start a subscription.' : 'This page doesn’t switch your plan or start a subscription.'}</p>
      {[['personal','Personal plans'], ['workspace','Workspace plans']].map(([group, title]) => <section key={group} className="pl-family" aria-labelledby={`pl-family-${group}`}>
        <div className="pl-family-head"><Icon name={group === 'personal' ? 'user' : 'team'} size={17} />
          <h3 id={`pl-family-${group}`}>{title}</h3><span>{group === 'personal' ? 'For yourself or your studies' : 'For teams and organizations'}</span>
        </div>
        <div className={`pl-grid pl-grid-${group}`}>{PLANS.filter(plan => plan.group === group).map(plan =>
          <PlanCard key={plan.id} plan={plan} term={term} scope={cardScope} verification={verification} selectable={selectable} />)}</div>
      </section>)}
    </section>
    <details ref={comparison} className="pl-comparison">
      <summary>Compare plan coverage <Icon name="down" size={18} /></summary>
      <p>Compare what each plan is designed to include. Items marked as planned or pending aren’t available yet. On phones, swipe the table to see more plans.</p>
      <div className="pl-table-scroll" tabIndex={0} role="region" aria-label="Scrollable comparison of all seven plans">
        <table><caption className="pl-sr">All seven Agram plans and their feature coverage</caption>
          <thead><tr><th scope="col">Feature</th>{PLANS.map(plan => <th scope="col" key={plan.id}>{plan.name}</th>)}</tr></thead>
          <tbody>{PLAN_COMPARISON.map(([feature, cells, note]) => <tr key={feature}><th scope="row">{feature}{note && <small>{note}</small>}</th>
            {cells.map((value, i) => <td key={i} className={value === 'Not included' ? 'pl-not-included' : value === 'Planned' ? 'pl-planned' : ''}>{value === 'Not included' ? <><span aria-hidden="true">—</span><span className="pl-sr">{value}</span></> : value}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
    <div className="pl-assurances">
      <section><Icon name="lock" size={19} /><div><h3>Safety isn’t an upgrade</h3><p>Encryption, account protection, accessibility, personal export, account deletion and team permissions stay core.</p></div></section>
      <section><Icon name="star" size={19} /><div><h3>Different ways to track progress</h3><p>XP and levels belong in Free Personal, Student, Personal Premium and Teams. Teams Pro, Business and Enterprise use delivery and collaboration metrics instead.</p></div></section>
      <section><Icon name="team" size={19} /><div><h3>Team permissions still apply</h3><p>Task delegation stays inside the selected team. Both people must be active members, and admin or lead roles in that team do not receive delegated tasks.</p></div></section>
      <section><Icon name="plus" size={19} /><div><h3>Extra capacity is optional</h3><p>Storage and meeting capacity packs, and future AI usage, are being explored. Limits and prices are not set.</p></div></section>
    </div>
  </div>;
}
