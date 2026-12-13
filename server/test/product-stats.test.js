import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { canSeeStats, createProductStats, githubDownloads, statsConfig } from '../src/product-stats.js';

const env = { QC_STATS_OWNER_ACCOUNT_ID:'7', QC_STATS_OWNER_EMAIL:'operator@example.test', QC_STATS_KEY:'test-secret-with-a-sufficient-length-123', QC_STATS_ORIGIN:'https://agram.example.test' };
const cfg = statsConfig(env);
const owner = { id:7, email:'operator@example.test', email_verified:1, session_id:'active' };

test('analytics fails closed and never treats a workspace admin as the product owner', () => {
  assert.equal(statsConfig({}).enabled,false);
  assert.equal(statsConfig({...env,QC_STATS_KEY:'short'}).enabled,false);
  assert.equal(statsConfig({...env,QC_STATS_ORIGIN:'http://public.example.test'}).enabled,false);
  assert.equal(canSeeStats(cfg, owner),true);
  for (const account of [{...owner,id:8,role:'admin'},{...owner,email:'another@example.test'}, {...owner,email_verified:0},{...owner,session_id:null}]) {
    assert.equal(canSeeStats(cfg,account),false);
  }
});

test('statistics separate retained account history, estimated daily visitors and first-seen app copies', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE users(id, email_verified, last_seen, created_at);
    CREATE TABLE teams(id);
    CREATE TABLE memberships(user_id,joined_at);
    CREATE TABLE sessions(user_id,last_seen_at);
    INSERT INTO users VALUES(7,1,'2026-11-30T09:00:00.000Z','2026-11-20T10:00:00.000Z'),(8,0,NULL,'2026-12-02T10:00:00.000Z');
    INSERT INTO teams VALUES(1);
    INSERT INTO memberships VALUES(7,'2026-11-21T10:00:00.000Z');
    INSERT INTO sessions VALUES(8,'2026-12-05T09:00:00.000Z');
  `);
  let time = Date.parse('2026-12-04T12:00:00Z');
  const service = createProductStats(db,cfg,()=>time);
  const record = { page:'home', method:'GET', hostname:'agram.example.test', status:200, ip:'203.0.113.12', headers:{'user-agent':'Chromium on desktop', referer:'https://google.com/path?q=do-not-record'} };
  assert.equal(service.recordPage({...record,hostname:'elsewhere.example.test'}),false);
  assert.equal(service.recordPage({...record,headers:{...record.headers,'sec-gpc':'1'}}),false);
  assert.equal(service.recordPage({...record,headers:{...record.headers,purpose:'prefetch'}}),false);
  assert.equal(service.recordPage({...record,headers:{...record.headers,'user-agent':'ExampleBot'}}),false);
  assert.equal(service.recordPage({...record,status:404}),false);
  assert.equal(service.recordPage(record),true);
  assert.equal(service.recordPage({...record,page:'privacy',status:304}),true);
  const install = {account:owner,id:'example-random-installation-id-123',version:'2.17.0',headers:{'user-agent':'Windows 10 Electron/37.1.0'}};
  assert.equal(service.recordWindows({...install,account:null}),false);
  assert.equal(service.recordWindows({...install,headers:{'user-agent':'Chrome on Windows'}}),false);
  assert.equal(service.recordWindows(install),true);
  time = Date.parse('2026-12-05T12:00:00Z');
  assert.equal(service.recordWindows({...install,version:'2.18.0'}),true);
  assert.equal(service.recordPage(record),true);
  const s = service.snapshot(30);
  assert.deepEqual([s.accounts.total,s.accounts.signups_in_range,s.accounts.active_1d,s.accounts.active_7d,s.accounts.workspaces],[2,2,1,2,1]);
  assert.equal(s.series.find(d=>d.day==='2026-11-20').signups,1);
  assert.deepEqual(s.accounts.joined_within_7d,{eligible:1,joined:1,percent:100});
  assert.equal(s.comparison.previous.counts.views,null);
  assert.equal(s.comparison.current.counts.visitors,null);
  assert.equal(s.series.find(d=>d.day==='2026-12-03').views,null);
  assert.equal(s.series.find(d=>d.day==='2026-12-03').windows_first_seen,null);
  assert.equal(s.series.find(d=>d.day==='2026-12-04').visitors,1);
  assert.equal(s.series.find(d=>d.day==='2026-12-05').visitors,1);
  assert.deepEqual(s.website.sources.map(x=>({...x})),[{label:'search',views:3}]);
  assert.equal(s.website.visitor_days,2);
  assert.equal(s.windows.total,1);
  assert.deepEqual(s.windows.versions.map(x=>({...x})),[{version:'2.18.0',n:1}]);
  const stored = JSON.stringify({keys:db.prepare('SELECT * FROM product_stats_visit_keys').all(),windows:db.prepare('SELECT * FROM product_stats_windows').all()});
  for (const secret of [record.ip,record.headers['user-agent'],'do-not-record',install.id,owner.email]) assert.ok(!stored.includes(secret));
  assert.notEqual(db.prepare('SELECT * FROM product_stats_visit_keys').all()[0].visitor, db.prepare('SELECT * FROM product_stats_visit_keys').all()[1].visitor);
  // The keyed values from past dates are deleted when the service restarts; totals are not.
  time = Date.parse('2026-12-08T12:00:00Z');
  const restarted = createProductStats(db,cfg,()=>time);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM product_stats_visit_keys').get().n,0);
  assert.equal(restarted.snapshot(30).website.pageviews,3);
  db.close();
});

test('GitHub history counts only public installer assets and caches failures safely', async () => {
  let now = Date.parse('2026-12-04T00:00:00Z'), calls = 0, failing = false;
  const read = githubDownloads(async url=>{
    calls++;
    assert.match(url,/api\.github\.com\/repos\/saumit-querocura\/saumit-qc-project\/releases/);
    if (failing) return {ok:false};
    return {ok:true, json:async()=>[
      {tag_name:'v2.17.0',published_at:'2026-12-03',assets:[{name:'Agram-Setup.exe',download_count:4},{name:'latest.yml',download_count:99},{name:'Agram.appx',download_count:2}]},
      {tag_name:'draft',draft:true,published_at:'2026-12-03',assets:[{name:'Draft.exe',download_count:999}]},
    ]};
  },()=>now);
  const data = await read();
  assert.equal(data.total,6);
  assert.equal(data.releases.length,1);
  assert.equal((await read()).total,6);
  assert.equal(calls,1);
  now += 16*60e3; failing = true;
  assert.equal((await read()).stale,true);
  assert.equal((await githubDownloads(async()=>({ok:false}))()).available,false);
});

test('period comparisons use equally sized finished UTC windows, not today or the partial activation day', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE users(id,email_verified,last_seen,created_at);
    CREATE TABLE memberships(user_id,joined_at);
    CREATE TABLE sessions(user_id,last_seen_at);
    CREATE TABLE teams(id);
    INSERT INTO users VALUES(7,1,NULL,'2026-12-01T10:00:00Z'), (8,1,NULL,'2026-12-10T10:00:00Z'), (9,1,NULL,'2026-12-11T10:00:00Z');
    INSERT INTO memberships VALUES(7,'2026-12-02T10:00:00Z');`);
  let at = Date.parse('2026-11-20T09:00:00Z');
  const stats = createProductStats(db,cfg,()=>at);
  db.exec(`INSERT INTO product_stats_site_days(day,pageviews,visitors) VALUES
    ('2026-12-01',5,3),('2026-12-04',9,4),('2026-12-05',8,5),('2026-12-11',90,70);`);
  at = Date.parse('2026-12-11T13:30:00Z');
  const {comparison,series,accounts} = stats.snapshot(7);
  assert.deepEqual([comparison.current.start,comparison.current.end_before,comparison.previous.start,comparison.previous.end_before],['2026-12-04','2026-12-11','2026-11-27','2026-12-04']);
  assert.deepEqual(comparison.current.counts,{signups:1,views:17,visitors:9,windows_first_seen:0});
  assert.deepEqual(comparison.previous.counts,{signups:1,views:5,visitors:3,windows_first_seen:0});
  assert.equal(series.at(-1).views,90);
  assert.equal(accounts.joined_within_7d.percent,null,'recent users have not had a full week');
  db.prepare("UPDATE product_stats_meta SET value=? WHERE key='started_at'").run('2026-11-27T13:00:00.000Z');
  const restarted = createProductStats(db,cfg,()=>at);
  assert.equal(restarted.snapshot(7).comparison.previous.counts.views,null);
  db.close();
});

test('several people can see product stats by email, and the key can come from the data key', () => {
  const multi = statsConfig({ QC_STATS_OWNERS: 'Founder@Example.test, ceo@example.test', QC_DATA_KEY: 'd'.repeat(48), QC_PUBLIC_URL: 'https://agram.example.test' });
  assert.equal(multi.enabled, true);
  assert.equal(multi.key.length, 64);
  const acct = (email, extra = {}) => ({ id: 3, email, email_verified: true, session_id: 's', ...extra });
  assert.equal(canSeeStats(multi, acct('founder@example.test')), true);
  assert.equal(canSeeStats(multi, acct('CEO@example.test')), true);
  assert.equal(canSeeStats(multi, acct('ceo@example.test', { email_verified: false })), false, 'an unverified email is not enough');
  assert.equal(canSeeStats(multi, acct('someone@example.test')), false);
  assert.equal(canSeeStats(multi, acct('ceo@example.test', { session_id: null })), false);
  assert.equal(statsConfig({ QC_STATS_OWNERS: 'not-an-email', QC_DATA_KEY: 'd'.repeat(48), QC_PUBLIC_URL: 'https://a.example' }).enabled, false);
});

test('sign-ups are counted against the page and button they came from, next to that page’s views', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE users(id, email_verified, last_seen, created_at);
    CREATE TABLE teams(id);
    CREATE TABLE memberships(user_id,joined_at);
    CREATE TABLE sessions(user_id,last_seen_at);
  `);
  const time = Date.parse('2026-12-04T12:00:00Z');
  const service = createProductStats(db,cfg,()=>time);
  const view = (page, ip) => service.recordPage({ page, method:'GET', hostname:'agram.example.test', status:200, ip, headers:{'user-agent':'Chromium on desktop'} });
  assert.equal(view('solutions/team-chat-app','203.0.113.1'),true);
  assert.equal(view('solutions/team-chat-app','203.0.113.2'),true);
  assert.equal(view('lang-es','203.0.113.3'),true);
  assert.equal(view('../etc/passwd','203.0.113.4'),false);
  assert.equal(service.recordSignup('solutions/team-chat-app:main'),'solutions/team-chat-app:main');
  assert.equal(service.recordSignup('<script>'),'direct');
  assert.equal(service.recordSignup(undefined),'direct');
  const site = service.snapshot(30).website;
  assert.deepEqual(site.signup_sources.map(r=>[r.label,r.signups]).sort(),[['direct',2],['solutions/team-chat-app:main',1]]);
  const chat = site.conversion.find(r=>r.label==='solutions/team-chat-app');
  assert.deepEqual([chat.signups, chat.views, chat.rate],[1,2,50]);
});
