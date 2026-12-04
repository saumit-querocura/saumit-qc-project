import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const base = 'http://127.0.0.1:4174';
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

async function installFixtureSession(page, { token, teamId, userId }) {
  await page.addInitScript(({ token, teamId, userId, version }) => {
    localStorage.setItem('qc.token', token);
    localStorage.setItem('qc.team', String(teamId));
    localStorage.setItem('qc.welcomed.' + userId, '1');
    localStorage.setItem('qc.seenVersion.' + userId, version);
    localStorage.setItem('qc.launchDone.' + teamId, '1');
  }, { token, teamId, userId, version });
}

test('chat recovers failed history and keeps a confirmed send visible exactly once', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const account = await request.post(base + '/api/auth/register', {
    data: { name: 'Message Tester', email: 'chat-' + Date.now() + '@test.invalid', password: 'silver kite orange' },
  });
  expect(account.status()).toBe(201);
  const { token } = await account.json();
  const auth = { Authorization: 'Bearer ' + token };
  const created = await request.post(base + '/api/teams', { headers: auth, data: { name: 'Chat Test', timezone: 'UTC' } });
  expect(created.ok()).toBeTruthy();
  const { team } = await created.json();
  const headers = { ...auth, 'X-Team': String(team.id) };
  const bootstrap = await request.get(base + '/api/bootstrap', { headers });
  expect(bootstrap.ok()).toBeTruthy();
  const { me } = await bootstrap.json();
  const conversations = await request.get(base + '/api/conversations', { headers });
  expect(conversations.ok()).toBeTruthy();
  const chat = (await conversations.json()).find(c => c.kind === 'team');
  const path = '/api/conversations/' + chat.id + '/messages';
  const previous = await request.post(base + path, { headers, data: { body: 'Previous message' } });
  expect(previous.status()).toBe(201);

  await installFixtureSession(page, { token, teamId: team.id, userId: me.id });
  let blocked = true;
  let failSend = false;
  let firstKey;
  let retriedKey;
  await page.route('**' + path, route => {
    if (route.request().method() === 'GET' && blocked) {
      return route.fulfill({ status: 500, json: { error: 'Temporary chat error' } });
    }
    if (route.request().method() === 'POST' && route.request().postDataJSON().body === 'Retry this message') {
      const key = route.request().postDataJSON().client_key;
      if (failSend) {
        firstKey = key;
        return route.fulfill({ status: 500, json: { error: 'Something went wrong on the server' } });
      }
      retriedKey = key;
    }
    return route.continue();
  });
  await page.goto(base + '/app');
  await page.locator('[data-tour="nav-messages"]').click();
  await page.getByRole('button', { name: /Everyone/ }).click();

  const thread = page.locator('.chat-thread');
  const composer = thread.getByRole('textbox', { name: 'Message Everyone' });
  await expect(thread.getByText('Could not load messages')).toBeVisible();
  await composer.fill('Sent while recovering');
  const sent = page.waitForResponse(res => res.url().endsWith(path) && res.request().method() === 'POST');
  await composer.press('Enter');
  expect((await sent).status()).toBe(201);
  const confirmed = thread.locator('.msg:not(.pending)').getByText('Sent while recovering', { exact: true });
  await expect(confirmed).toHaveCount(1);
  blocked = false;
  await thread.getByRole('button', { name: 'Retry loading messages' }).click();
  await expect(thread.getByText('Previous message', { exact: true })).toBeVisible();
  await expect(confirmed).toHaveCount(1);
  await expect(thread.getByText('Could not load messages')).toHaveCount(0);

  failSend = true;
  await composer.fill('Retry this message');
  await composer.press('Enter');
  const pending = thread.locator('.msg.pending');
  await expect(pending).toContainText('The server could not confirm delivery');
  failSend = false;
  await pending.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(thread.locator('.msg:not(.pending)').getByText('Retry this message', { exact: true })).toHaveCount(1);
  await expect(pending).toHaveCount(0);
  expect(firstKey).toBeTruthy();
  expect(retriedKey).toBe(firstKey);
});

test('a direct message reaches a second signed-in account live and remains one message after a lost acknowledgement and retry', async ({ browser, page, request }) => {
  const fixture = randomUUID();
  const register = async (name, suffix) => {
    const response = await request.post(base + '/api/auth/register', {
      data: { name, email: `chat-${suffix}-${fixture}@test.invalid`, password: 'silver kite orange' },
    });
    expect(response.status()).toBe(201);
    return (await response.json()).token;
  };
  const [senderToken, recipientToken] = await Promise.all([register('Chat Sender', 'sender'), register('Chat Recipient', 'recipient')]);
  const senderAuth = { Authorization: `Bearer ${senderToken}` };
  const recipientAuth = { Authorization: `Bearer ${recipientToken}` };
  const workspace = await request.post(base + '/api/teams', { headers: senderAuth, data: { name: 'Direct Chat Test', timezone: 'UTC' } });
  expect(workspace.status()).toBe(201);
  const { team: { id: teamId } } = await workspace.json();
  const senderHeaders = { ...senderAuth, 'X-Team': String(teamId) };
  const recipientHeaders = { ...recipientAuth, 'X-Team': String(teamId) };
  const senderBootstrap = await request.get(base + '/api/bootstrap', { headers: senderHeaders });
  expect(senderBootstrap.ok()).toBeTruthy();
  const { me: sender, team: { invite_code: code } } = await senderBootstrap.json();
  expect(code).toBeTruthy();
  expect((await request.post(base + '/api/teams/join', { headers: recipientAuth, data: { code } })).ok()).toBeTruthy();
  const recipientBootstrap = await request.get(base + '/api/bootstrap', { headers: recipientHeaders });
  expect(recipientBootstrap.ok()).toBeTruthy();
  const { me: recipient } = await recipientBootstrap.json();
  expect(recipient.id).not.toBe(sender.id);

  const opened = await request.post(base + '/api/conversations', { headers: senderHeaders, data: { user_ids: [recipient.id] } });
  expect(opened.status()).toBe(201);
  const chat = await opened.json();
  expect(chat.kind).toBe('direct');
  const chatPath = `/api/conversations/${chat.id}/messages`;
  const body = 'Direct delivery after a lost acknowledgement';
  const recipientContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  try {
    const recipientPage = await recipientContext.newPage();
    const receivedFrames = [];
    let recipientConnected = false;
    recipientPage.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== '/ws') return;
      socket.on('framereceived', ({ payload }) => {
        const frame = JSON.parse(payload.toString());
        if (frame.type === 'presence') recipientConnected = true;
        if (frame.type === 'message:new' && frame.payload?.conversation_id === chat.id) receivedFrames.push(frame.payload);
      });
      socket.on('close', () => { recipientConnected = false; });
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await installFixtureSession(page, { token: senderToken, teamId, userId: sender.id });
    await installFixtureSession(recipientPage, { token: recipientToken, teamId, userId: recipient.id });
    const openThread = async (p, otherName) => {
      await p.locator('[data-tour="nav-messages"]').click();
      await p.locator('.chat-list').getByRole('button', { name: new RegExp(otherName) }).click();
      const thread = p.locator('.chat-thread');
      await expect(thread.getByRole('textbox', { name: `Message ${otherName}` })).toBeVisible();
      return thread;
    };
    await Promise.all([page.goto(base + '/app'), recipientPage.goto(base + '/app')]);
    const [senderThread, recipientThread] = await Promise.all([openThread(page, recipient.name), openThread(recipientPage, sender.name)]);
    await expect(recipientThread.getByText('This is the start of your conversation.')).toBeVisible();
    await expect.poll(() => recipientConnected).toBe(true);

    const sends = [];
    await page.route('**' + chatPath, async route => {
      if (route.request().method() !== 'POST') return route.continue();
      const outgoing = route.request().postDataJSON();
      const upstream = await route.fetch(); // The real server stores the message and notifies the recipient.
      const message = await upstream.json();
      sends.push({ key: outgoing.client_key, id: message.id, status: upstream.status() });
      if (sends.length === 1) return route.fulfill({ status: 500, json: { error: 'Acknowledgement was lost' } });
      return route.fulfill({ response: upstream });
    });
    const composer = senderThread.getByRole('textbox', { name: `Message ${recipient.name}` });
    await composer.fill(body);
    await composer.press('Enter');
    const retry = senderThread.locator('.msg.pending').getByRole('button', { name: 'Retry', exact: true });
    await expect(retry).toBeVisible();
    expect(sends[0].status).toBe(201);
    expect(sends[0].key).toBeTruthy();
    await expect.poll(() => receivedFrames.map(message => message.id)).toEqual([sends[0].id]);
    const matching = thread => thread.locator('.msg:not(.pending)').getByText(body, { exact: true });
    await expect(matching(recipientThread)).toBeVisible();

    await retry.click();
    await expect(senderThread.locator('.msg.pending')).toHaveCount(0);
    await expect(matching(senderThread)).toHaveCount(1);
    expect(sends).toEqual([sends[0], { ...sends[0], status: 200 }]);
    await expect(matching(recipientThread)).toHaveCount(1);

    const history = await request.get(base + chatPath, { headers: recipientHeaders });
    expect(history.ok()).toBeTruthy();
    expect((await history.json()).map(message => message.id)).toEqual([sends[0].id]);
    await recipientPage.reload();
    const reloaded = await openThread(recipientPage, sender.name);
    await expect(matching(reloaded)).toHaveCount(1);
  } finally {
    await recipientContext.close();
  }
});

test('a private cross-team alert can be replied to without leaving the current workspace', async ({ browser, page, request }) => {
  const unique = randomUUID();
  const auth = async name => {
    const r = await request.post(base+'/api/auth/register',{data:{name,email:`${name.toLowerCase()}-${unique}@test.invalid`,password:'silver kite orange'}});
    expect(r.status()).toBe(201);
    const {token}=await r.json();
    return {token,Authorization:'Bearer '+token};
  };
  const [sender, recipient, observer] = await Promise.all(['Sender','Recipient','Observer'].map(auth));
  const headers = (who,team) => ({Authorization:who.Authorization,...team&&{'X-Team':String(team)}});
  const make = async (who,name) => {
    const r=await request.post(base+'/api/teams',{headers:headers(who),data:{name,timezone:'UTC'}});
    expect(r.status()).toBe(201);
    return (await r.json()).team.id;
  };
  const boot = async (who,team) => {
    const r=await request.get(base+'/api/bootstrap',{headers:headers(who,team)});
    expect(r.ok()).toBeTruthy();
    return r.json();
  };
  const source=await make(sender,'Design Office'), watching=await make(recipient,'Current Workspace');
  const {team:{invite_code:fromCode}}=await boot(sender,source);
  const {team:{invite_code:watchCode}}=await boot(recipient,watching);
  const join = async (who,code) => expect((await request.post(base+'/api/teams/join',{headers:headers(who),data:{code}})).ok()).toBeTruthy();
  await join(recipient,fromCode);
  await join(observer,fromCode);
  await join(observer,watchCode);
  const {me:rec}=await boot(recipient,watching),{me:obs}=await boot(observer,watching);
  const newThread=await request.post(base+'/api/conversations',{headers:headers(sender,source),data:{user_ids:[rec.id]}});
  expect(newThread.status()).toBe(201);
  const {id:thread}=await newThread.json();
  const path=`/api/conversations/${thread}/messages`;
  const other=await browser.newContext({ serviceWorkers:'block' });
  try {
    const otherPage=await other.newPage();
    await page.setViewportSize({width:390,height:844});
    const seen=[];
    const sockets=[];
    for(const [label,p] of [['recipient',page],['observer',otherPage]]) {
      p.on('websocket',ws=>ws.on('framereceived',({payload})=>{
        const frame=JSON.parse(payload.toString());
        if(frame.type==='presence'&&!sockets.includes(label)) sockets.push(label);
        if(frame.type==='message:elsewhere') seen.push({label,alert:frame.payload});
      }));
    }
    await installFixtureSession(page,{token:recipient.token,teamId:watching,userId:rec.id});
    await installFixtureSession(otherPage,{token:observer.token,teamId:watching,userId:obs.id});
    await Promise.all([page.goto(base+'/app'),otherPage.goto(base+'/app')]);
    await expect.poll(()=>sockets.length).toBe(2);

    const outgoing=await request.post(base+path,{headers:headers(sender,source),data:{body:'Can you check the sketch?'}});
    expect(outgoing.status()).toBe(201);
    const original=await outgoing.json();
    const region=page.getByRole('region',{name:'Messages from other teams'});
    await expect(region.getByText('Design Office',{exact:true})).toBeVisible();
    await expect(region.getByText('Can you check the sketch?',{exact:true})).toBeVisible();
    expect(await region.evaluate(el=>el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(seen).toEqual([{label:'recipient',alert:expect.objectContaining({team_id:source,message_id:original.id,conversation_id:thread})}]);
    await expect(otherPage.getByRole('region',{name:'Messages from other teams'})).toHaveCount(0);

    await region.getByRole('button',{name:'Reply',exact:true}).click();
    const draft=region.getByRole('textbox',{name:'Reply in Design Office'});
    await expect(draft).toBeFocused();
    await draft.fill('I’m on it.');
    await region.getByRole('button',{name:/Messages from other teams/}).click();
    await region.getByRole('button',{name:/Messages from other teams/}).click();
    await expect(draft).toHaveValue('I’m on it.');
    const attempts=[];
    await page.route('**'+path,async route=>{
      if(route.request().method()!=='POST') return route.continue();
      const upstream=await route.fetch();
      attempts.push({key:route.request().postDataJSON().client_key,team:route.request().headers()['x-team'],status:upstream.status()});
      if(attempts.length===1) return route.fulfill({status:500,json:{error:'Lost acknowledgement'}});
      return route.fulfill({response:upstream});
    });
    await region.getByRole('button',{name:'Send reply',exact:true}).click();
    await expect(region.getByRole('alert')).toContainText('couldn’t confirm');
    await region.getByRole('button',{name:'Retry reply',exact:true}).click();
    await expect(region).toHaveCount(0);
    expect(attempts).toEqual([{key:expect.any(String),team:String(source),status:201},{key:attempts[0].key,team:String(source),status:200}]);
    expect(await page.evaluate(()=>localStorage.getItem('qc.team'))).toBe(String(watching));
    const history=await request.get(base+path,{headers:headers(sender,source)});
    const rows=await history.json();
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({body:'I’m on it.',user_id:rec.id,reply_to_id:original.id});
  } finally { await other.close(); }
});
