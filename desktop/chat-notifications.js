const { randomUUID } = require('node:crypto');

const validId = n => Number.isSafeInteger(n) && n > 0;
const validScope = key => typeof key === 'string' && /^[a-zA-Z0-9-]{16,80}$/.test(key);
function short(str, max) {
  return typeof str === 'string' ? str.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0,max) : '';
}

/** Live native toasts belong to one renderer sign-in. No message text or credentials are written to disk. */
function createChatNotifications({ Notification, icon, deliver, focus, clock = Date.now }) {
  let session = null;
  const toasts = new Map(), pending = new Map();
  const maxAge = 2 * 60 * 60 * 1000;
  function remove(key, entry) {
    if (toasts.get(key) === entry) toasts.delete(key);
    try { entry.notification.close(); } catch { /* already dismissed */ }
  }
  function reset(scope) {
    if (scope !== null && !validScope(scope)) return;
    if (session === scope) return;
    session = scope;
    for (const [key,entry] of toasts) remove(key,entry);
    pending.clear();
  }
  function prune() {
    for (const [key,entry] of toasts) if (clock() - entry.created > maxAge) remove(key,entry);
    for (const [key,entry] of pending) if (clock() - entry.created > maxAge) pending.delete(key);
    while (toasts.size >= 64) { const [key,entry] = toasts.entries().next().value; remove(key,entry); }
    while (pending.size >= 64) pending.delete(pending.keys().next().value);
  }
  function open(entry) {
    if (session !== entry.scope) return;
    if (deliver({ kind:'open', scope:entry.scope, team_id:entry.team_id, conversation_id:entry.conversation_id })) focus();
  }
  function show(alert) {
    if (!session || alert?.scope !== session || ![alert.team_id,alert.conversation_id,alert.message_id].every(validId) || !Notification.isSupported()) return false;
    prune();
    const key = `${alert.team_id}:${alert.conversation_id}`;
    const previous = toasts.get(key);
    if (previous?.message_id === alert.message_id) return true;
    if (previous) remove(key,previous);
    const team = short(alert.team_name,80), sender = short(alert.sender,75) || 'New message';
    const chat = short(alert.conversation,64);
    const preview = short(alert.preview,200) || 'New chat message';
    const n = new Notification({
      title: team ? `${sender} · ${team}` : sender,
      body: chat ? `${preview}\nIn ${chat}` : preview,
      icon, hasReply:true, replyPlaceholder:'Write a reply…',
      actions:[{ type:'button', text:'Open chat' }],
      groupId:'agram-chat',
    });
    const entry = { scope:session, team_id:alert.team_id, conversation_id:alert.conversation_id, message_id:alert.message_id, notification:n, created:clock() };
    toasts.set(key,entry);
    const eligible = () => toasts.get(key) === entry && session === entry.scope && clock()-entry.created <= maxAge;
    const openFromToast = () => { if (!eligible()) return; remove(key,entry); open(entry); };
    n.on('click', openFromToast);
    n.on('action', (event, deprecated) => {
      if ((event?.actionIndex ?? deprecated) === 0) openFromToast();
    });
    n.on('reply', (event, deprecated) => {
      const reply = event?.reply ?? deprecated;
      if (!eligible() || typeof reply !== 'string' || !reply.trim() || reply.trim().length > 8000) return;
      remove(key,entry);
      const id = randomUUID();
      pending.set(id,entry);
      if (!deliver({kind:'reply',scope:entry.scope,team_id:entry.team_id,conversation_id:entry.conversation_id,message_id:entry.message_id,id,body:reply.trim()})) {
        finish({ scope:entry.scope,id,ok:false });
      }
    });
    n.on('failed', () => remove(key,entry));
    n.show();
    return true;
  }
  function finish(result) {
    if (!session || result?.scope !== session) return;
    const entry = pending.get(result.id);
    if (!entry) return;
    pending.delete(result.id);
    if (result.ok === true) return;
    // A failed reply is not silently swallowed. Opening is always an explicit action.
    if (!Notification.isSupported()) return;
    const n = new Notification({ title:'Agram couldn’t confirm your reply',
      body:'Open the chat to check whether it was sent before trying again.', icon,
      actions:[{type:'button',text:'Open chat'}] });
    n.on('click', () => open(entry));
    n.on('action', (event, deprecated) => { if ((event?.actionIndex ?? deprecated) === 0) open(entry); });
    n.show();
  }
  return {reset,show,finish};
}
module.exports = { createChatNotifications };
