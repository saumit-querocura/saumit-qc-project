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

test('a private Windows notification opens or replies to the right team without in-app cards', async ({ browser, page, request }) => {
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
    for (const p of [page,otherPage]) await p.addInitScript(origin => {
      localStorage.setItem('qc.server',origin);
      const results = window.__chatToast = { alerts:[],done:[],session:null,activate:null };
      window.qcDesktop = {
        platform:'win32',
        chatNotificationSession: scope => { results.session=scope; },
        chatNotification: data => results.alerts.push(data),
        finishChatNotification: data => results.done.push(data),
        onChatNotificationAction: fn => { results.activate=fn; return ()=>{results.activate=null;}; },
      };
    },base);
    await installFixtureSession(page,{token:recipient.token,teamId:watching,userId:rec.id});
    await installFixtureSession(otherPage,{token:observer.token,teamId:watching,userId:obs.id});
    await Promise.all([page.goto(base+'/app'),otherPage.goto(base+'/app')]);
    await expect.poll(()=>sockets.length).toBe(2);

    const outgoing=await request.post(base+path,{headers:headers(sender,source),data:{body:'Can you check the sketch?'}});
    expect(outgoing.status()).toBe(201);
    const original=await outgoing.json();
    await expect.poll(()=>page.evaluate(()=>window.__chatToast.alerts.length)).toBe(1);
    expect(await page.evaluate(()=>window.__chatToast.alerts[0])).toMatchObject({team_name:'Design Office',preview:'Can you check the sketch?',message_id:original.id});
    expect(seen).toEqual([{label:'recipient',alert:expect.objectContaining({team_id:source,message_id:original.id,conversation_id:thread})}]);
    expect(await otherPage.evaluate(()=>window.__chatToast.alerts)).toEqual([]);
    await expect(page.getByRole('region',{name:'Messages from other teams'})).toHaveCount(0);
    const attempts=[];
    await page.route('**'+path,async route=>{
      if(route.request().method()!=='POST') return route.continue();
      const upstream=await route.fetch();
      attempts.push({key:route.request().postDataJSON().client_key,team:route.request().headers()['x-team'],status:upstream.status()});
      if(attempts.length===1) return route.fulfill({status:503,json:{error:'Lost acknowledgement'}});
      return route.fulfill({response:upstream});
    });
    const replyId=randomUUID();
    await page.evaluate(({replyId,source,thread,message}) => {
      const w=window.__chatToast;
      const actions={ kind:'reply', team_id:source, conversation_id:thread, message_id:message, id:replyId, body:'I’m on it.' };
      w.activate({...actions,scope:'old-user'}); // a notification from another sign-in never sends
      w.activate({...actions,scope:w.session});
      w.activate({...actions,scope:w.session}); // duplicate activation while pending produces no second POST
    },{replyId,source,thread,message:original.id});
    await expect.poll(()=>page.evaluate(()=>window.__chatToast.done.map(x=>({id:x.id,ok:x.ok})))).toEqual([{id:replyId,ok:true}]);
    expect(attempts).toEqual([{key:expect.any(String),team:String(source),status:201},{key:attempts[0].key,team:String(source),status:200}]);
    expect(await page.evaluate(()=>localStorage.getItem('qc.team'))).toBe(String(watching));
    const history=await request.get(base+path,{headers:headers(sender,source)});
    const rows=await history.json();
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({body:'I’m on it.',user_id:rec.id,reply_to_id:original.id});
    await page.evaluate(({source,thread})=>{
      const w=window.__chatToast;
      w.activate({kind:'open',scope:w.session,team_id:source,conversation_id:thread});
    },{source,thread});
    await expect.poll(()=>page.evaluate(()=>localStorage.getItem('qc.team'))).toBe(String(source));
    await expect(page.locator('.chat-thread').getByText(/I’m on it\./)).toBeVisible();

  } finally { await other.close(); }
});

test('finds a group by member, lands on unread history and keeps replies when switching chats', async ({page, request}) => {
  await page.setViewportSize({width:1200, height:680});
  const reg = async name => {
    const res = await request.post(base+'/api/auth/register',{data:{name,email:randomUUID()+'@test.invalid',password:'silver willow orange'}});
    expect(res.status()).toBe(201);
    return res.json();
  };
  const owner = await reg('Inbox tester');
  const other = await reg('Riya Joshi');
  const third = await reg('Jules Park');
  const auth = token => ({Authorization:'Bearer '+token});
  const team = (await (await request.post(base+'/api/teams',{headers:auth(owner.token),data:{name:'Inbox Studio'}})).json()).team;
  const headers = token => ({...auth(token),'X-Team':String(team.id)});
  const {team:{invite_code:code}} = await (await request.get(base+'/api/bootstrap',{headers:headers(owner.token)})).json();
  for (const person of [other,third]) {
    expect((await request.post(base+'/api/teams/join',{headers:auth(person.token),data:{code}})).ok()).toBeTruthy();
  }
  const create = await request.post(base+'/api/conversations',{headers:headers(owner.token),data:{name:'Release crew',user_ids:[other.user.id,third.user.id]}});
  expect(create.ok()).toBeTruthy();
  const group = await create.json();
  const target = base+'/api/conversations/'+group.id+'/messages';
  const post = async (body, reply_to_id) => {
    const res=await request.post(target,{headers:headers(other.token),data:{body,reply_to_id}});
    expect(res.status()).toBe(201);
    return res.json();
  };
  const earlier = await post('Already caught up');
  const seen = await request.post(base+'/api/conversations/'+group.id+'/read',{headers:headers(owner.token),data:{last_id:earlier.id}});
  expect(seen.ok()).toBeTruthy();
  const original = await post('First unread note');
  for(let n=0;n<20;n++) await post('Release follow-up '+n);
  const final = await post('Final reply',original.id);
  await installFixtureSession(page,{token:owner.token,teamId:team.id,userId:owner.user.id});
  await page.goto(base+'/app');
  await page.locator('[data-tour="nav-messages"]').click();
  const chats=page.getByRole('complementary',{name:'Conversations'});
  const search=chats.getByRole('textbox',{name:'Search chats'});
  await chats.getByRole('button',{name:/^Unread/}).click();
  await expect(chats.getByRole('button',{name:/Release crew/})).toBeVisible();
  await expect(chats.getByRole('button',{name:/Everyone/})).toHaveCount(0);
  await search.fill('joshi release');
  await search.press('Enter');
  const thread=page.locator('.chat-thread');
  await expect(thread.getByText('Unread when you opened this chat')).toBeInViewport();
  await expect(thread.getByText('First unread note',{exact:true})).toBeInViewport();
  await thread.getByRole('button',{name:'Jump to latest'}).click();
  await expect(thread.locator('[data-chat-message="'+final.id+'"]')).toBeInViewport();
  await thread.getByRole('button',{name:'Jump to original message'}).click();
  await expect(thread.locator('[data-chat-message="'+original.id+'"]')).toBeFocused();
  await thread.getByRole('button',{name:'Back to reply'}).click();
  await expect(thread.locator('[data-chat-message="'+final.id+'"]').getByRole('button',{name:'Jump to original message'})).toBeFocused();
  await expect(thread.getByText('First unread note',{exact:true})).not.toBeInViewport();
  await thread.getByRole('button',{name:'Jump to original message'}).click();

  const composer = thread.getByRole('textbox',{name:'Message Release crew'});
  await thread.locator('[data-chat-message="'+original.id+'"]').getByRole('button',{name:'Reply to message'}).click();
  await composer.fill('A draft for Release crew only');
  await chats.getByRole('button',{name:'Clear chat search'}).click();
  await chats.getByRole('group',{name:'Filter conversations'}).getByRole('button',{name:'All',exact:true}).click();
  await chats.getByRole('button',{name:/Everyone/}).click();
  await expect(thread.getByRole('textbox',{name:'Message Everyone'})).toHaveValue('');
  await expect(chats.getByText('Draft:',{exact:true})).toBeVisible();
  await page.locator('[data-tour="nav-my"]').click();
  await page.locator('[data-tour="nav-messages"]').click();
  await chats.getByRole('button',{name:/Release crew/}).click();
  await expect(composer).toHaveValue('A draft for Release crew only');
  await expect(thread.locator('.ct-replying')).toContainText('First unread note');
  const sent = page.waitForResponse(r=>r.url()===target && r.request().method()==='POST');
  await composer.press('Enter');
  const message=await (await sent).json();
  expect(message.reply_to_id).toBe(original.id);
  await expect(composer).toHaveValue('');
  await expect(thread.locator('[data-chat-message="'+message.id+'"]')).toContainText('A draft for Release crew only');

  // Keep the real reply payload, but simulate its original being older than
  // the loaded page. This must not fetch, scroll or lose the current reply.
  await page.route(target, async route => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    await route.fulfill({ response, json:(await response.json()).filter(m => m.id !== original.id) });
  });
  await page.setViewportSize({width:320,height:680});
  await thread.getByRole('button',{name:'Back to chats'}).click();
  await chats.getByRole('button',{name:/Release crew/}).click();
  const preview = thread.locator('[data-chat-message="'+message.id+'"]').getByRole('button',{name:'Preview earlier message'});
  await expect(preview).toBeVisible();
  await expect(thread.locator('[data-chat-message="'+original.id+'"]')).toHaveCount(0);
  // Let messages finish sliding in first: clicking a moving button makes the test runner scroll the chat itself
  await thread.evaluate(el => Promise.all(el.getAnimations({ subtree:true }).filter(a => a.effect?.getComputedTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}))));
  const scrollTop = await thread.locator('.ct-body').evaluate(el => el.scrollTop);
  await preview.click();
  const quote = page.getByRole('dialog',{name:'Earlier message'});
  await expect(quote.getByText('First unread note',{exact:true})).toBeVisible();
  await expect(quote.getByRole('button',{name:'Close',exact:true})).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(quote).toHaveCount(0);
  await expect(preview).toBeFocused();
  expect(await thread.locator('.ct-body').evaluate(el=>el.scrollTop)).toBe(scrollTop);

});

test('searches older chat history on a narrow phone and preserves the conversation position', async ({page, request}) => {
  await page.setViewportSize({width:320, height:680});
  const account = await request.post(base+'/api/auth/register',{data:{name:'Search owner',email:randomUUID()+'@test.invalid',password:'silver willow orange'}});
  const {token,user} = await account.json();
  const auth = {Authorization:'Bearer '+token};
  const {team} = await (await request.post(base+'/api/teams',{headers:auth,data:{name:'Search Studio'}})).json();
  const headers = {...auth,'X-Team':String(team.id)};
  const chat = (await (await request.get(base+'/api/conversations',{headers})).json()).find(c=>c.kind==='team');
  const route = base+'/api/conversations/'+chat.id;
  const send = async body => {
    const res = await request.post(route+'/messages',{headers,data:{body}});
    expect(res.status()).toBe(201);
    return res.json();
  };
  await send('First agenda note');
  const old = await send('Approval was set at 25%_draft');
  await send('Next agenda note');
  await send('Wildcard decoy: 250Xdraft');
  for(let i=0;i<51;i++) await send('Update item '+i);
  const latest = await send('A date was set for the next release');
  expect((await request.post(route+'/files',{headers:{...headers,'Content-Type':'application/octet-stream','X-File-Name':'release-notes.txt','X-File-Type':'text/plain'},data:Buffer.from('notes')})).status()).toBe(201);
  const fileHits = await (await request.get(route+'/search?q=release-notes',{headers})).json();
  expect(fileHits.messages.map(m=>m.kind)).toEqual(['file']);
  const today = latest.created_at.slice(0,10);
  const filtered = await (await request.get(route+'/search?kind=file&sender='+latest.user_id+'&from='+today+'&through='+today,{headers})).json();
  expect(filtered.messages.map(m=>m.body)).toEqual(['release-notes.txt']);
  expect((await request.get(route+'/search?kind=file&through=2025-02-29',{headers})).status()).toBe(400);
  expect((await request.get(route+'/search?kind=file&from=2025-02-02&through=2025-02-01',{headers})).status()).toBe(400);
  const search = async path => (await request.get(route+path,{headers})).json();
  const first = await search('/search?q=Update+item');
  expect(first.messages).toHaveLength(20);
  const second = await search('/search?q=Update+item&before='+first.next);
  expect(second.messages).toHaveLength(20);
  expect(first.messages.some(m=>second.messages.some(n=>n.id===m.id))).toBe(false);
  await installFixtureSession(page,{token,teamId:team.id,userId:user.id});
  await page.goto(base+'/app');
  await page.getByRole("button",{name:"Messages",exact:true}).click();
  await page.getByRole('button',{name:/Everyone/}).click();
  const thread = page.locator('.chat-thread');
  await expect(thread.locator('[data-chat-message="'+latest.id+'"]')).toBeInViewport();
  await expect(thread.locator('[data-chat-message="'+old.id+'"]')).toHaveCount(0);
  const position = await thread.locator('.ct-body').evaluate(el=>el.scrollTop);
  const launcher = thread.getByRole('button',{name:'Search this chat'});
  await launcher.click();
  const dialog = page.getByRole('dialog',{name:'Search this chat'});
  const input = dialog.getByRole('textbox',{name:'Words or file name'});
  await expect(input).toBeFocused();
  await dialog.getByRole('button',{name:'Filters',exact:true}).click();
  await dialog.getByLabel('From person').selectOption({label:'Search owner'});
  await dialog.getByLabel('Contains').selectOption('file');
  await dialog.getByLabel('Start date (UTC)').fill(today);
  await dialog.getByLabel('End date (UTC)').fill(today);
  await dialog.getByRole('button',{name:'Search',exact:true}).click();
  await expect(dialog.getByRole('status')).toHaveText('1 match loaded');
  await expect(dialog.getByRole('button',{name:/release-notes.txt/})).toBeVisible();
  await expect(dialog.getByRole('button',{name:/A date was set/})).toHaveCount(0);
  await dialog.getByRole('button',{name:'Clear filters'}).click();
  await expect(input).toBeFocused();
  await input.fill('25%_draft');
  await input.press('Enter');
  await expect(dialog.getByRole('status')).toHaveText('1 match loaded');
  await dialog.getByRole('button',{name:/Approval was set/}).click();
  for (const line of ['First agenda note','Approval was set at 25%_draft','Next agenda note']) {
    await expect(dialog.getByText(line,{exact:true})).toBeVisible();
  }
  await expect(dialog.getByRole('button',{name:'Jump to message'})).toHaveCount(0);
  await dialog.getByRole('button',{name:'Back to results'}).click();
  await expect(dialog.getByRole('button',{name:/Approval was set/})).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(launcher).toBeFocused();
  expect(await thread.locator('.ct-body').evaluate(el=>el.scrollTop)).toBe(position);
  await launcher.click();
  await input.fill('next release');
  await input.press('Enter');
  await dialog.getByRole('button',{name:/A date was set/}).click();
  await dialog.getByRole('button',{name:'Jump to message'}).click();
  await expect(thread.locator('[data-chat-message="'+latest.id+'"]')).toBeFocused();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
});

test('chat search and context stay inside the selected chat and its membership', async ({ request }) => {
  const reg = async name => (await (await request.post(base+'/api/auth/register',{data:{name,email:randomUUID()+'@test.invalid',password:'silver willow orange'}})).json());
  const [owner, member, outsider] = await Promise.all([reg('Owner'),reg('Participant'),reg('Elsewhere')]);
  const auth = person => ({Authorization:'Bearer '+person.token});
  const {team} = await (await request.post(base+'/api/teams',{headers:auth(owner),data:{name:'Search privacy'}})).json();
  const headers = person => ({...auth(person),'X-Team':String(team.id)});
  const bootstrap = await (await request.get(base+'/api/bootstrap',{headers:headers(owner)})).json();
  for(const person of [member,outsider]){
    expect((await request.post(base+'/api/teams/join',{headers:auth(person),data:{code:bootstrap.team.invite_code}})).ok()).toBeTruthy();
  }
  const everyone = (await (await request.get(base+'/api/conversations',{headers:headers(owner)})).json()).find(c=>c.kind==='team');
  const direct = await (await request.post(base+'/api/conversations',{headers:headers(owner),data:{user_ids:[member.user.id]}})).json();
  const path = base+'/api/conversations/'+direct.id;
  const message = await (await request.post(path+'/messages',{headers:headers(owner),data:{body:'Project Holdback'}})).json();
  for(const pathPart of ['/search?q=Holdback','/messages/'+message.id+'/context']){
    const allowed = await request.get(path+pathPart,{headers:headers(member)});
    expect(allowed.status()).toBe(200);
    expect(allowed.headers()['cache-control']).toContain('no-store');
    expect((await allowed.json()).messages[0].body).toBe('Project Holdback');
    expect((await request.get(path+pathPart,{headers:headers(outsider)})).status()).toBe(404);
  }
  expect((await request.get(path+'/search?sender='+message.user_id,{headers:headers(outsider)})).status()).toBe(404);
  const otherPath = base+'/api/conversations/'+everyone.id;
  expect((await (await request.get(otherPath+'/search?q=Holdback',{headers:headers(owner)})).json()).messages).toEqual([]);
  expect((await request.get(otherPath+'/messages/'+message.id+'/context',{headers:headers(owner)})).status()).toBe(404);
  expect((await request.get(path+'/search?q=Holdback&before=-1',{headers:headers(owner)})).status()).toBe(400);
});

test('a side reply reaches a teammate live without entering the main chat', async ({browser, page, request}) => {
  const register = async name => {
    const r = await request.post(base+'/api/auth/register',{data:{name,email:randomUUID()+'@test.invalid',password:'silver willow orange'}});
    expect(r.status()).toBe(201);
    return r.json();
  };
  const [a,b,c] = await Promise.all(['Thread Writer','Thread Reader','Other Teammate'].map(register));
  const auth = person => ({Authorization:'Bearer '+person.token});
  const {team} = await (await request.post(base+'/api/teams',{headers:auth(a),data:{name:'Thread Studio'}})).json();
  const headers = person => ({...auth(person), 'X-Team':String(team.id)});
  const boot = await (await request.get(base+'/api/bootstrap',{headers:headers(a)})).json();
  for (const person of [b,c]) expect((await request.post(base+'/api/teams/join',{headers:auth(person),data:{code:boot.team.invite_code}})).ok()).toBeTruthy();
  const dm = await (await request.post(base+'/api/conversations',{headers:headers(a),data:{user_ids:[b.user.id]}})).json();
  const chat = base+'/api/conversations/'+dm.id;
  const original = await (await request.post(chat+'/messages',{headers:headers(a),data:{body:'Launch decision'}})).json();
  const thread = chat+'/threads/'+original.id;
  const res = await request.get(thread,{headers:headers(c)});
  expect(res.status()).toBe(404);
  expect(res.headers()['cache-control']).toContain('no-store');
  expect((await request.post(thread,{headers:headers(c),data:{body:'Not allowed',client_key:randomUUID()}})).status()).toBe(404);
  const everyone = (await (await request.get(base+'/api/conversations',{headers:headers(a)})).json()).find(x=>x.kind==='team');
  expect((await request.get(base+'/api/conversations/'+everyone.id+'/threads/'+original.id,{headers:headers(a)})).status()).toBe(404);

  const other = await browser.newContext({viewport:{width:1180,height:760},serviceWorkers:'block'});
  try {
    const reader = await other.newPage();
    for (const [tab,user] of [[page,a],[reader,b]]) {
      await tab.setViewportSize(user===a ? {width:320,height:680} : {width:1180,height:760});
      await installFixtureSession(tab,{token:user.token,teamId:team.id,userId:user.user.id});
      await tab.goto(base+'/app');
      if (user === a) await tab.getByRole('button',{name:'Messages',exact:true}).click();
      else await tab.locator('[data-tour="nav-messages"]').click();
      await tab.getByRole('button',{name:user===a ? /Thread Reader/ : /Thread Writer/}).click();
      const row = tab.locator('[data-chat-message="'+original.id+'"]');
      await expect(row).toContainText('Launch decision');
      if (user === a) await row.getByRole('button',{name:'Message actions'}).click();
      else await row.hover();
      await row.getByRole('button',{name:'Reply in thread'}).click();
      await expect(tab.getByRole('dialog',{name:'Thread'}).getByText('Launch decision',{exact:true})).toBeVisible();
    }
    const panel = page.getByRole('dialog',{name:'Thread'});
    const readerPanel = reader.getByRole('dialog',{name:'Thread'});
    await panel.getByRole('textbox',{name:'Reply in thread'}).fill('A private side discussion');
    await page.keyboard.press('Escape');
    const mainRow = page.locator('[data-chat-message="'+original.id+'"]');
    await expect(mainRow).toBeFocused();
    await mainRow.getByRole('button',{name:'Message actions'}).click();
    await mainRow.getByRole('button',{name:'Reply in thread'}).click();
    await expect(panel.getByRole('textbox',{name:'Reply in thread'})).toHaveValue('A private side discussion');
    const submitted = page.waitForResponse(r=>r.url()===thread&&r.request().method()==='POST');
    await panel.getByRole('button',{name:'Send reply'}).click();
    const acknowledgement = await submitted;
    expect(acknowledgement.status()).toBe(201);
    const body = acknowledgement.request().postDataJSON();
    const reply = await acknowledgement.json();
    await expect(readerPanel.getByText('A private side discussion',{exact:true})).toBeVisible();
    const retry = await request.post(thread,{headers:headers(a),data:body});
    expect(retry.status()).toBe(200);
    expect((await retry.json()).id).toBe(reply.id);
    const rows = await (await request.get(chat+'/messages',{headers:headers(b)})).json();
    expect(rows.map(m=>m.body)).toEqual(['Launch decision']);
    expect(rows[0].thread_count).toBe(1);
    expect((await request.patch(thread+'/'+reply.id,{headers:headers(b),data:{body:'Not allowed'}})).status()).toBe(403);
    await panel.getByRole('button',{name:'Edit',exact:true}).click();
    await panel.getByRole('textbox',{name:'Edit thread reply'}).fill('Edited side discussion');
    await panel.getByRole('button',{name:'Save edit'}).click();
    await expect(readerPanel.getByText('Edited side discussion',{exact:true})).toBeVisible();
    await expect(panel.getByRole('textbox',{name:'Reply in thread'})).toBeVisible();
    await panel.getByRole('button',{name:'Close',exact:true}).click();
    await expect(mainRow.getByRole('button',{name:'1 thread reply'})).toBeFocused();
    await expect(page.locator('.ct-body').getByText('Edited side discussion',{exact:true})).toHaveCount(0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
    expect((await request.delete(base+'/api/messages/'+original.id,{headers:headers(a)})).status()).toBe(200);
    await expect(readerPanel.getByText('This thread is no longer available.')).toBeVisible();
    expect((await request.get(thread,{headers:headers(a)})).status()).toBe(404);
  } finally { await other.close(); }
});

test('unread side replies can be found even when the original is older than loaded chat history', async ({page,request}) => {
  const register = async name => {
    const r = await request.post(base+'/api/auth/register',{data:{name,email:randomUUID()+'@test.invalid',password:'silver willow orange'}});
    expect(r.status()).toBe(201);
    return r.json();
  };
  const [a,b,c,d] = await Promise.all(['Proposal owner','Thread partner','Chat observer','Outside chat'].map(register));
  const auth = person => ({Authorization:'Bearer '+person.token});
  const {team} = await (await request.post(base+'/api/teams',{headers:auth(a),data:{name:'Unread Studio'}})).json();
  const headers = person => ({...auth(person), 'X-Team':String(team.id)});
  const boot = await (await request.get(base+'/api/bootstrap',{headers:headers(a)})).json();
  for(const person of [b,c,d]) expect((await request.post(base+'/api/teams/join',{headers:auth(person),data:{code:boot.team.invite_code}})).ok()).toBeTruthy();
  const group = await (await request.post(base+'/api/conversations',{headers:headers(a),data:{name:'Proposal crew',user_ids:[b.user.id,c.user.id]}})).json();
  const chat = base+'/api/conversations/'+group.id;
  const send = async body => (await (await request.post(chat+'/messages',{headers:headers(a),data:{body}})).json());
  const root = await send('Old proposal decision');
  const otherRoot = await send('Unrelated root');
  for(let i=0;i<52;i++) await send('Later main chat note '+i);
  const postReply = async (person, rootId, body) => {
    const r = await request.post(chat+'/threads/'+rootId,{headers:headers(person),data:{body,client_key:randomUUID()}});
    expect(r.status()).toBe(201);
    return r.json();
  };
  const scope = chat+'/unread-replies';
  const unread = async person => (await (await request.get(scope,{headers:headers(person)})).json()).threads;
  await postReply(a,root.id,'My own note is not unread');
  expect(await unread(a)).toEqual([]);
  const first = await postReply(b,root.id,'Partner’s first decision');
  expect((await unread(a)).map(r=>[r.root_id,r.unread])).toEqual([[root.id,1]]);
  expect(await unread(b)).toEqual([]);
  expect(await unread(c)).toEqual([]);
  expect((await request.get(scope,{headers:headers(d)})).status()).toBe(404);
  const unrelated = await postReply(a,otherRoot.id,'Separate discussion');
  const mark = (person, through) => request.post(chat+'/threads/'+root.id+'/read',{headers:headers(person),data:{through}});
  expect((await mark(a,unrelated.id)).status()).toBe(404);
  expect((await mark(d,first.id)).status()).toBe(404);
  await postReply(a,root.id,'Owner responds');
  expect((await unread(b)).map(r=>[r.root_id,r.unread])).toEqual([[root.id,1]]);
  const later = await postReply(b,root.id,'Partner’s follow-up decision');
  expect((await mark(a,first.id)).status()).toBe(200);
  expect((await unread(a)).map(r=>[r.unread,r.latest_id])).toEqual([[1,later.id]]);
  {
    const result = await mark(a,first.id);
    expect(result.status()).toBe(200);
    expect((await unread(a))[0].latest_id).toBe(later.id);
  }

  await page.setViewportSize({width:320,height:680});
  await installFixtureSession(page,{token:a.token,teamId:team.id,userId:a.user.id});
  const open = async () => {
    await page.getByRole('button',{name:'Messages',exact:true}).click();
    await page.getByRole('button',{name:/Proposal crew/}).click();
  };
  await page.goto(base+'/app');
  await open();
  const opener = page.getByRole('button',{name:'1 thread has unread replies'});
  await expect(opener).toBeVisible();
  await expect(page.locator('[data-chat-message="'+root.id+'"]')).toHaveCount(0);
  await opener.click();
  await page.getByRole('button',{name:/Old proposal decision/}).click();
  const dialog = page.getByRole('dialog',{name:'Thread'});
  await expect(dialog.getByText('Partner’s follow-up decision',{exact:true})).toBeVisible();
  await expect(opener).toHaveCount(1);
  await dialog.getByRole('button',{name:'Mark replies read'}).click();
  await expect(dialog.getByText('Marked through the latest reply you loaded.')).toBeVisible();
  await expect(opener).toHaveCount(0);
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  expect(await unread(a)).toEqual([]);
  await page.reload();
  // Confirm the unread state comes from the server after reloading (it stays in this chat), not just this tab.
  await expect(page.getByRole('button',{name:'Search this chat'})).toBeVisible();
  await expect(opener).toHaveCount(0);
  expect((await mark(a,first.id)).status()).toBe(200);
  expect(await unread(a)).toEqual([]);
  await postReply(b,root.id,'A new unread reply after reload');
  await expect(opener).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
});

test('the phone Inbox filters real updates, accepts a task, and opens the invited event', async ({page,request}) => {
  const register = async name => {
    const r = await request.post(base+'/api/auth/register',{data:{name,email:randomUUID()+'@test.invalid',password:'silver willow orange'}});
    expect(r.status()).toBe(201);
    return r.json();
  };
  const [a,b] = await Promise.all(['Design lead','Inbox reader'].map(register));
  const auth = person => ({Authorization:'Bearer '+person.token});
  const workspace = await request.post(base+'/api/teams',{headers:auth(a),data:{name:'Notice Studio',timezone:'UTC'}});
  expect(workspace.status()).toBe(201);
  const {team} = await workspace.json();
  const headers = person => ({...auth(person),'X-Team':String(team.id)});
  const boot = await (await request.get(base+'/api/bootstrap',{headers:headers(a)})).json();
  expect((await request.post(base+'/api/teams/join',{headers:auth(b),data:{code:boot.team.invite_code}})).ok()).toBeTruthy();
  const made = await request.post(base+'/api/tasks',{headers:headers(a),data:{title:'Review the product design',assignee_ids:[b.user.id]}});
  expect(made.status()).toBe(201);
  const task = await made.json();
  const date = new Date(Date.now()+86400000).toISOString().slice(0,10);
  const event = await request.post(base+'/api/events',{headers:headers(a),data:{title:'Upcoming design review',starts_at:date+'T11:00',ends_at:date+'T11:30',attendee_ids:[b.user.id]}});
  expect(event.status()).toBe(201);
  const ev = await event.json();
  const inbox = () => request.get(base+'/api/notifications',{headers:headers(b)}).then(r=>r.json());
  expect((await inbox()).map(n=>n.type).sort()).toEqual(['assigned','event']);

  await page.setViewportSize({width:320,height:680});
  await installFixtureSession(page,{token:b.token,teamId:team.id,userId:b.user.id});
  await page.goto(base+'/app');
  await page.getByRole('button',{name:/^More(?:\s|$)/}).click();
  await page.getByRole('dialog',{name:'Explore workspace'}).getByRole('button',{name:/^Inbox(?:\s|$)/}).click();
  const view=page.locator('.inbox-polished');
  await expect(view.getByText('2 unread updates',{exact:true})).toBeVisible();
  await expect(view.getByRole('heading', { name: /^(Today|Yesterday)$/ }).first()).toBeVisible();
  expect((await view.getByRole('button', { name: 'Mark all read' }).boundingBox()).height).toBeGreaterThanOrEqual(44);
  if (process.env.AGRAM_INBOX_SCREENSHOT) {
    await page.setViewportSize({width:390,height:980});
    await view.screenshot({path:process.env.AGRAM_INBOX_SCREENSHOT,animations:'disabled'});
    await page.setViewportSize({width:320,height:680});
  }
  const tabs=view.getByRole('group',{name:'Filter notifications'});
  await tabs.getByRole('button',{name:'Tasks',exact:true}).click();
  const assignment=view.getByRole('listitem').filter({hasText:'Review the product design'});
  await expect(assignment).toBeVisible();
  await expect(view.getByText(/Upcoming design review/)).toHaveCount(0);
  await assignment.getByRole('button',{name:'Accept task'}).click();
  await expect(assignment.getByRole('button',{name:'Accept task'})).toHaveCount(0);
  await expect.poll(async()=> (await inbox()).find(n=>n.task_id===task.id)?.read).toBe(1);
  await tabs.getByRole('button',{name:'Events & reminders',exact:true}).click();
  const invite=view.getByRole('listitem').filter({hasText:'Upcoming design review'});
  await expect(invite.getByText('Event invitation',{exact:true})).toBeVisible();
  await expect(view.getByText(/Review the product design/)).toHaveCount(0);
  await invite.getByRole('button',{name:'Mark as read'}).focus();
  await page.keyboard.press('Enter');
  await expect(invite.getByText('Unread',{exact:true})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
  await page.setViewportSize({width:1200,height:800});
  const lookup=page.waitForResponse(r=>r.url().endsWith('/api/events/'+ev.id) && r.request().method()==='GET');
  await invite.getByRole('button',{name:'Open event'}).click();
  expect((await lookup).ok()).toBeTruthy();
  await expect(page.getByRole("dialog").getByRole("textbox").first()).toHaveValue("Upcoming design review");
});

test('workspace search ignores stale results, wraps on phones and returns keyboard focus', async ({page,request}) => {
  const reg = await request.post(base+'/api/auth/register',{data:{name:'Search Tester',email:randomUUID()+'@test.invalid',password:'silver willow orange'}});
  const {token,user} = await reg.json();
  const auth = {Authorization:'Bearer '+token};
  const {team} = await (await request.post(base+'/api/teams',{headers:auth,data:{name:'Palette Studio'}})).json();
  await installFixtureSession(page,{token,teamId:team.id,userId:user.id});
  await page.setViewportSize({width:320,height:650});
  let releaseFirst;
  const blocked = new Promise(resolve=>{ releaseFirst=resolve; });
  let firstArrived;
  const first = new Promise(resolve=>{ firstArrived=resolve; });
  const long = 'Current matched note ' + 'wideword'.repeat(30);
  const json = title => ({tasks:[],pages:[{id:4,notebook_id:2,title,nb_title:'Notebook',nb_icon:'📓',icon:'📄'}],messages:[],files:[]});
  await page.route('**/api/search?*',async route=>{
    const q=new URL(route.request().url()).searchParams.get('q');
    if(q==='stale term'){ firstArrived(); await blocked; await route.fulfill({json:json('Old result must not appear')}); }
    else if(q==='fail term') await route.fulfill({status:503,json:{error:'Unavailable'}});
    else await route.fulfill({json:json(long)});
  });
  try {
    await page.goto(base+'/app');
    const launcher=page.getByRole('button',{name:'Search workspace'});
    await launcher.click();
    const dialog=page.getByRole('dialog',{name:'Command palette'});
    const input=dialog.getByRole('searchbox',{name:'Search the workspace'});
    await expect(input).toBeFocused();
    await input.fill('stale term');
    await first;
    await input.fill('current term');
    await expect(dialog.getByRole('button',{name:/Current matched note/})).toBeVisible();
    const staleReturned=page.waitForResponse(res=>new URL(res.url()).searchParams.get('q')==='stale term');
    releaseFirst(); await staleReturned;
    await expect(dialog.getByText('Old result must not appear')).toHaveCount(0);
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
    await input.fill('fail term');
    await expect(dialog.getByRole('status')).toContainText('Couldn’t search the server');
    await expect(dialog.getByText(/Current matched note/)).toHaveCount(0);
    await dialog.getByRole('button',{name:'Clear workspace search'}).click();
    await expect(input).toHaveValue('');
    await expect(input).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(launcher).toBeFocused();

    await page.setViewportSize({width:1240,height:800});
    const desktop=page.getByRole('button',{name:'Search anything'});
    await desktop.focus();
    await page.keyboard.press('Control+k');
    await expect(input).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(dialog.locator('[data-current]')).toContainText('Toggle light / dark theme');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(desktop).toBeFocused();
  } finally { releaseFirst(); }
});

test('Escape dismisses only the top confirmation and shortcuts stay out of modal forms', async ({page,request}) => {
  const reg = await request.post(base+'/api/auth/register',{data:{name:'Keyboard Tester',email:randomUUID()+'@test.invalid',password:'silver willow orange'}});
  const {token,user} = await reg.json();
  const auth = {Authorization:'Bearer '+token};
  const {team} = await (await request.post(base+'/api/teams',{headers:auth,data:{name:'Keyboard Studio'}})).json();
  const headers = {...auth,'X-Team':String(team.id)};
  expect((await request.post(base+'/api/projects',{headers,data:{name:'Design Controls'}})).ok()).toBeTruthy();
  await installFixtureSession(page,{token,teamId:team.id,userId:user.id});
  await page.setViewportSize({width:1280,height:820});
  await page.goto(base+'/app');
  await page.getByRole('button',{name:'Design Controls',exact:true}).click();
  await page.getByRole('button',{name:'Edit project',exact:true}).click();
  const editor=page.getByRole('dialog',{name:'Edit project'});
  const description=editor.getByRole('textbox',{name:'Description'});
  await description.fill('Keep my unsaved edit');
  await editor.getByRole('button',{name:'Delete',exact:true}).click();
  const confirmation=page.getByRole('dialog',{name:'Delete this project permanently?'});
  await expect(confirmation).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('dialog',{name:'Command palette'})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(confirmation).toHaveCount(0);
  await expect(editor).toBeVisible();
  await expect(description).toHaveValue('Keep my unsaved edit');
  await page.keyboard.press('Escape');
  await expect(editor).toHaveCount(0);
});

test('custom composer marks keep file picking and reversible voice typing accessible on phone and desktop', async ({ page, request }) => {
  const account = await request.post(base + '/api/auth/register', {
    data: { name: 'Mira Shah', email: 'composer-' + randomUUID() + '@test.invalid', password: 'silver kite orange' },
  });
  expect(account.status()).toBe(201);
  const { token } = await account.json();
  const auth = { Authorization: 'Bearer ' + token };
  const created = await request.post(base + '/api/teams', { headers: auth, data: { name: 'Agram Design', timezone: 'UTC' } });
  expect(created.ok()).toBeTruthy();
  const { team } = await created.json();
  const boot = await request.get(base + '/api/bootstrap', { headers: { ...auth, 'X-Team': String(team.id) } });
  const { me } = await boot.json();
  await installFixtureSession(page, { token, teamId: team.id, userId: me.id });
  await page.addInitScript(() => {
    window.SpeechRecognition = class {
      start() { /* Test double; no audio goes to an external service. */ }
      stop() {
        this.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'review the sketches' }], { isFinal: true })] });
        this.onend();
      }
      abort() {}
    };
  });
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(base + '/app');
  await page.locator('.tabbar').getByRole('button', { name: 'Messages', exact: true }).click();
  await page.getByRole('button', { name: /Everyone/ }).click();
  const composer = page.locator('.ct-compose');
  const attach = composer.getByRole('button', { name: 'Attach files' });
  const voice = composer.getByRole('button', { name: 'Say your message' });
  const draft = composer.getByRole('textbox');
  for (const button of [attach, voice]) {
    await expect(button.locator('svg[aria-hidden="true"]')).toBeVisible();
    expect((await button.boundingBox()).width).toBeGreaterThanOrEqual(44);
  }
  const chooserReady = page.waitForEvent('filechooser');
  await attach.focus();
  await attach.press('Enter');
  const chooser = await chooserReady;
  await chooser.setFiles({ name: 'Design brief.txt', mimeType: 'text/plain', buffer: Buffer.from('Orbit sketches') });
  await expect(page.locator('.msg:not(.pending)').getByText('Design brief.txt')).toBeVisible();
  await voice.click();
  const stop = composer.getByRole('button', { name: 'Stop listening' });
  await expect(stop).toHaveAttribute('aria-pressed', 'true');
  await expect(stop.locator('svg rect[fill="currentColor"]')).toBeVisible();
  await expect(composer.getByRole('status')).toHaveText('Listening…');
  await stop.click();
  await expect(draft).toHaveValue('review the sketches');
  await expect(draft).toBeFocused();
  await expect(voice).toHaveAttribute('aria-pressed', 'false');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(attach).toBeInViewport();
  await expect(voice).toBeInViewport();
  const shot = process.env.AGRAM_COMPOSER_SCREENSHOT;
  if (shot) await composer.screenshot({ path: shot, animations: 'disabled' });
});

test('a private Decision trail tracks work and can reopen a thread source without leaking it', async ({page,request})=>{
  const register=async name=>{
    const r=await request.post(base+'/api/auth/register',{data:{name,email:randomUUID()+'@test.invalid',password:'silver willow orange'}});
    expect(r.status()).toBe(201);return r.json();
  };
  const [owner,teammate,outsider]=await Promise.all(['Mira','Asha','Nila'].map(register));
  const auth=p=>({Authorization:'Bearer '+p.token});
  const made=await request.post(base+'/api/teams',{headers:auth(owner),data:{name:'Decision Studio',timezone:'UTC'}});
  expect(made.status()).toBe(201);
  const {team}=await made.json();
  const headers=p=>({...auth(p),'X-Team':String(team.id)});
  const bootstrap=await (await request.get(base+'/api/bootstrap',{headers:headers(owner)})).json();
  for(const user of [teammate,outsider]) expect((await request.post(base+'/api/teams/join',{headers:auth(user),data:{code:bootstrap.team.invite_code}})).ok()).toBeTruthy();
  const dm=await request.post(base+'/api/conversations',{headers:headers(owner),data:{user_ids:[teammate.user.id]}});
  expect(dm.status()).toBe(201);
  const {id:chat}=await dm.json();
  const root=await request.post(base+'/api/conversations/'+chat+'/messages',{headers:headers(teammate),data:{body:'The original private discussion'}});
  expect(root.status()).toBe(201);
  const {id:message}=await root.json();
  const thread=base+'/api/conversations/'+chat+'/threads/'+message;
  const reply=await request.post(thread,{headers:headers(teammate),data:{body:'Private draft: use just one onboarding step',client_key:randomUUID()}});
  expect(reply.status()).toBe(201);
  const {id:replyId}=await reply.json();
  expect((await request.post(base+'/api/decisions',{headers:headers(outsider),data:{message_id:message,reply_id:replyId,title:'Not my chat'}})).status()).toBe(404);
  const newTask=await request.post(base+'/api/tasks',{headers:headers(owner),data:{title:'Prepare onboarding rollout'}});
  expect(newTask.status()).toBe(201);
  const {id:task}=await newTask.json();

  await installFixtureSession(page,{token:owner.token,teamId:team.id,userId:owner.user.id});
  await page.setViewportSize({width:390,height:820});
  await page.goto(base+'/app');
  await page.locator('.tabbar').getByRole('button',{name:/^Messages/}).click();
  await page.getByRole('button',{name:/^Asha/}).click();
  await page.getByRole('button',{name:'1 thread reply',exact:true}).click();
  await page.getByRole('dialog',{name:'Thread',exact:true}).getByRole('button',{name:'Track decision'}).click();
  const save=page.getByRole('dialog',{name:'Track a decision'});
  await expect(save.getByLabel('What did you decide?')).toHaveValue('');
  await save.getByLabel('What did you decide?').fill('Agree on a one-step onboarding');
  await save.getByRole('button',{name:'Save decision'}).click();
  const panel=page.locator('.decision-trail');
  const decision=panel.getByRole('listitem').filter({hasText:'Agree on a one-step onboarding'});
  await expect(decision).toBeVisible();
  await expect(decision.getByText('Needs follow-up')).toBeVisible();
  const stored=await (await request.get(base+'/api/decisions',{headers:headers(owner)})).json();
  expect(stored).toHaveLength(1);
  expect(stored[0]).not.toHaveProperty('body');
  const id=stored[0].id;
  const duplicate=await request.post(base+'/api/decisions',{headers:headers(owner),data:{message_id:message,reply_id:replyId,title:'Double tap'}});
  expect(duplicate.status()).toBe(200);
  expect((await duplicate.json()).id).toBe(id);
  expect(await (await request.get(base+'/api/decisions',{headers:headers(teammate)})).json()).toEqual([]);
  const secret=base+'/api/decisions/'+id;
  for (const [method,suffix,data] of [['get','/source'],['patch','',{resolved:true}],['delete','']]) {
    expect((await request[method](secret+suffix,{headers:headers(teammate),...(data?{data}:{})})).status()).toBe(404);
  }

  await decision.getByRole('button',{name:'Link task',exact:true}).click();
  const link=page.getByRole('dialog',{name:'Link a follow-up task'});
  await link.getByLabel('Follow-up task').selectOption(String(task));
  await link.getByRole('button',{name:'Save link'}).click();
  await expect(decision.getByText('Task linked',{exact:true})).toBeVisible();
  const shared=await (await request.get(base+'/api/tasks/'+task,{headers:headers(teammate)})).json();
  expect(JSON.stringify(shared)).not.toContain('Private draft');
  expect(JSON.stringify(shared)).not.toContain('Agree on a one-step onboarding');

  await decision.getByRole('button',{name:'Original message'}).click();
  const source=page.getByRole('dialog',{name:'Source message',exact:true});
  await expect(source.getByText('Private draft: use just one onboarding step')).toBeVisible();
  await source.getByRole('button',{name:'Close',exact:true}).click();
  if (process.env.AGRAM_DECISION_SCREENSHOT) await panel.screenshot({path:process.env.AGRAM_DECISION_SCREENSHOT,animations:'disabled'});
  expect((await request.patch(base+'/api/tasks/'+task,{headers:headers(owner),data:{status:'done'}})).ok()).toBeTruthy();
  await panel.getByRole('button',{name:'Done',exact:true}).click();
  await expect(decision.getByText('Follow-up complete',{exact:true})).toBeVisible();

  expect((await request.delete(thread+'/'+replyId,{headers:headers(teammate)})).ok()).toBeTruthy();
  await decision.getByRole('button',{name:'Original message'}).click();
  await expect(source.getByText('The original message is no longer available. Your decision is still saved.')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  const exported=await (await request.get(base+'/api/me/export',{headers:auth(owner)})).json();
  expect(exported.teams[0].decision_trail[0].title).toBe('Agree on a one-step onboarding');
  expect(exported.teams[0].decision_trail[0]).not.toHaveProperty('body');
  await source.getByRole('button',{name:'Close',exact:true}).click();
  await panel.getByRole('button',{name:'Inbox',exact:true}).click();
  await expect(page.getByRole('button',{name:'Decision trail',exact:true})).toBeVisible();
});


test('convert a chat message into an assigned task or an event with invitations', async ({ page, request }) => {
  const suffix = randomUUID();
  const register = async name => {
    const res = await request.post(base + '/api/auth/register', {
      data: { name, email: `${name.replaceAll(' ', '-')}-${suffix}@test.invalid`, password: 'silver kite orange' },
    });
    expect(res.status()).toBe(201);
    return { Authorization: 'Bearer ' + (await res.json()).token };
  };
  const owner = await register('Draft Owner');
  const first = await register('Morgan Lee');
  const second = await register('Ari Singh');
  const res = await request.post(base + '/api/teams', { headers: owner, data: { name: 'Draft team', timezone: 'UTC' } });
  expect(res.status()).toBe(201);
  const { team } = await res.json();
  const scoped = auth => ({ ...auth, 'X-Team': String(team.id) });
  const bootstrap = async auth => {
    const r = await request.get(base + '/api/bootstrap', { headers: scoped(auth) });
    expect(r.ok()).toBeTruthy();
    return r.json();
  };
  const boot = await bootstrap(owner);
  for (const headers of [first, second]) {
    expect((await request.post(base + '/api/teams/join', { headers, data: { code: boot.team.invite_code } })).ok()).toBeTruthy();
  }
  const morgan = (await bootstrap(first)).me;
  const ari = (await bootstrap(second)).me;
  const chats = (await (await request.get(base + '/api/conversations', { headers: scoped(owner) })).json());
  const teamChat = chats.find(c => c.kind === 'team');
  const post = async (chat, body) => {
    const r = await request.post(base + `/api/conversations/${chat.id}/messages`, { headers: scoped(owner), data: { body } });
    expect(r.status()).toBe(201);
    return r.json();
  };
  const taskMessage = await post(teamChat, 'Review @Morgan #copy\nPlease bring the draft.');
  const eventMessage = await post(teamChat, 'Design review tomorrow from 3pm to 4pm');
  const openAction = async (message, name) => {
    const row = page.locator(`[data-chat-message="${message.id}"]`);
    await expect(row).toBeVisible();
    if (await row.getByRole('button', { name: 'Message actions' }).isVisible()) {
      await row.getByRole('button', { name: 'Message actions' }).click();
    } else await row.hover();
    await row.getByRole('button', { name }).click();
  };
  const observeSave = path => page.waitForResponse(r => r.url() === base + path && r.request().method() === 'POST');
  await installFixtureSession(page, { token: owner.Authorization.slice(7), teamId: team.id, userId: boot.me.id });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + '/app');
  await page.getByRole("button", { name: "Messages", exact: true }).click();
  await page.getByRole('button', { name: /Everyone/ }).click();
  await openAction(taskMessage, 'Make this a task');
  let dialog = page.getByRole('dialog', { name: 'New task from message' });
  // The message is read: "@Morgan" becomes the owner and "#copy" a label, so the title is just the action.
  await expect(dialog.getByRole('textbox', { name: 'Task title' })).toHaveValue('Review');
  await expect(dialog.getByText('Read from the message: title, owner and labels')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Create task', exact: true })).toBeFocused();
  await expect(dialog.getByRole('textbox', { name: 'Task details' })).toHaveValue(/Please bring the draft\./);
  // Merely opening and cancelling the draft does not create anything.
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  const tasksBefore = await request.get(base + '/api/tasks', { headers: scoped(owner) });
  expect(await tasksBefore.text()).not.toContain('Please bring the draft');
  await openAction(taskMessage, 'Make this a task');
  await dialog.getByRole('button', { name: 'Assigned (1)', exact: true }).click();
  await dialog.getByRole('button', { name: /Ari Singh/ }).click();
  await expect(dialog.getByRole('button', { name: 'Assigned (2)' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Assigned (2)' }).click();
  const taskSave = observeSave('/api/tasks');
  await dialog.getByRole('button', { name: 'Create task', exact: true }).click();
  const taskRes = await taskSave;
  expect(taskRes.status()).toBe(201);
  const task = await taskRes.json();
  expect([...task.assignee_ids].sort()).toEqual([morgan.id, ari.id].sort());
  expect(task.title).toBe('Review');

  // Open the chat afresh on desktop to exercise the same shared UI through its hover actions.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(base + '/app');
  await page.locator('[data-tour="nav-messages"]:visible').click();
  await page.getByRole('button', { name: /Everyone/ }).click();
  await openAction(eventMessage, 'Make this an event');
  dialog = page.getByRole('dialog', { name: 'Schedule event from message' });
  await expect(dialog.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('Design review');
  await expect(dialog.getByLabel('Starts', { exact: true })).toHaveValue(/T15:00$/);
  await expect(dialog.getByLabel('Ends', { exact: true })).toHaveValue(/T16:00$/);
  await dialog.getByRole('checkbox', { name: 'Morgan Lee' }).check();
  const eventSave = observeSave('/api/events');
  await dialog.getByRole('button', { name: 'Save event' }).click();
  const eventRes = await eventSave;
  expect(eventRes.status()).toBe(201);
  const event = await eventRes.json();
  expect(event.attendee_ids).toEqual([morgan.id]);
  expect(event.description).toContain('Design review tomorrow');

  const notifications = async person => (await request.get(base + '/api/notifications', { headers: scoped(person) })).json();
  expect(await notifications(first)).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'assigned', task_id: task.id }), expect.objectContaining({ type: 'event', link: `event:${event.id}` })]));
  expect(await notifications(second)).not.toEqual(expect.arrayContaining([expect.objectContaining({ type: 'event', link: `event:${event.id}` })]));

  const threadReply = await request.post(base + `/api/conversations/${teamChat.id}/threads/${taskMessage.id}`, {
    headers: scoped(first), data: { body: 'Review the revised outline', client_key: randomUUID() },
  });
  expect(threadReply.status()).toBe(201);
  await page.locator('[data-tour="nav-messages"]:visible').click();
  await page.getByRole('button', { name: /Everyone/ }).click();
  await page.locator(`[data-chat-message="${taskMessage.id}"]`).getByRole('button', { name: /1 thread reply/ }).click();
  await page.getByRole('dialog', { name: 'Thread', exact: true }).getByRole('button', { name: 'Make this a task' }).click();
  dialog = page.getByRole('dialog', { name: 'New task from message' });
  await expect(dialog.getByRole('textbox', { name: 'Task title' })).toHaveValue('Review the revised outline');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();

  const direct = await (await request.post(base + '/api/conversations', { headers: scoped(owner), data: { user_ids: [morgan.id] } })).json();
  const privateMessage = await post(direct, 'A private note\nDo not share automatically.');
  await page.goto(base + '/app');
  await page.locator('[data-tour="nav-messages"]:visible').click();
  await page.getByRole('button', { name: /Morgan Lee/ }).click();
  await openAction(privateMessage, 'Make this a task');
  dialog = page.getByRole('dialog', { name: 'New task from message' });
  // A private chat fills in only the short title; the full message is copied only on request.
  await expect(dialog.getByRole('textbox', { name: 'Task title' })).toHaveValue('A private note');
  await expect(dialog.getByRole('textbox', { name: 'Task details' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Copy the full message into details' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Task details' })).toHaveValue(/Do not share automatically\./);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await openAction(privateMessage, 'Make this an event');
  dialog = page.getByRole('dialog', { name: 'Schedule event from message' });
  await expect(dialog.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('A private note');
  await expect(dialog.getByLabel('Starts', { exact: true })).toHaveValue('');
});
