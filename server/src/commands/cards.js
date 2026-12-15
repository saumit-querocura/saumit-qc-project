// Interactive cards: the small, structured messages that slash commands and apps post (a task with "Mark done",
// a poll, an event with RSVP buttons, an app's reply with its own buttons). Everything an app sends is cleaned
// here, so a card can never carry markup, scripts, private links or more than a phone screen can show.
// Apps can answer in Agram's own card format or in Slack's format (text, blocks, attachments), so a tool that
// already speaks Slack slash commands works in Agram without changes.

const clip = (v, n) => (v == null ? '' : String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n));
const STYLES = ['primary', 'danger', 'default'];
const safeUrl = (u) => { try { const x = new URL(String(u)); return x.protocol === 'https:' && !x.username && !x.password ? x.toString().slice(0, 500) : null; } catch { return null; } };
// Slack's link syntax <https://x|label> and *bold* stay readable as plain text
const slackText = (t) => clip(t, 3000).replace(/<(https?:\/\/[^|>]+)\|([^>]+)>/g, '$2 ($1)').replace(/<(https?:\/\/[^>]+)>/g, '$1').replace(/<[@#!][^>]*>/g, '');

/** One button. Built-in cards may use `link` (task:12, page:4, event:9); apps may use an https `url`. */
export function cleanAction(a, { trusted = false } = {}) {
  if (!a || typeof a !== 'object') return null;
  const id = clip(a.id ?? a.action_id, 64).replace(/[^\w.:-]/g, '');
  const label = clip(a.label ?? a.text?.text ?? a.text, 40);
  if (!id || !label) return null;
  const style = STYLES.includes(a.style) ? a.style : 'default';
  const out = { id, label, style };
  if (a.value != null) out.value = clip(typeof a.value === 'string' ? a.value : JSON.stringify(a.value), 500);
  const url = a.url && safeUrl(a.url);
  if (url) out.url = url;
  if (trusted && typeof a.link === 'string' && /^(task|page|event|chat):\d+$/.test(a.link)) out.link = a.link;
  const confirm = a.confirm;
  if (confirm && typeof confirm === 'object') out.confirm = { title: clip(confirm.title?.text ?? confirm.title, 80) || 'Are you sure?', text: clip(confirm.text?.text ?? confirm.text, 300) };
  if (trusted && a.disabled) out.disabled = true;
  // Built-in "Choose" buttons put a finished command back in the message box
  if (trusted && typeof a.fill === 'string' && a.fill.startsWith('/')) out.fill = clip(a.fill, 300);
  return out;
}

/** Cleans a card from an app (or from Agram itself when trusted). Returns null when there is nothing to show. */
export function cleanCard(card, { trusted = false } = {}) {
  if (!card || typeof card !== 'object') return null;
  const out = {
    kind: trusted && typeof card.kind === 'string' ? card.kind : 'app',
    title: clip(card.title, 150),
    text: clip(card.text, 3000),
    fields: (Array.isArray(card.fields) ? card.fields : []).slice(0, 10).map((f) => ({ label: clip(f?.label ?? f?.title, 40), value: clip(f?.value, 300) })).filter((f) => f.label || f.value),
    actions: (Array.isArray(card.actions) ? card.actions : []).map((a) => cleanAction(a, { trusted })).filter(Boolean).slice(0, 5),
  };
  if (card.footer) out.footer = clip(card.footer, 200);
  if (card.color && /^#[0-9a-f]{6}$/i.test(card.color)) out.color = card.color;
  if (trusted) {
    for (const k of ['ref', 'poll', 'items', 'status', 'state', 'source']) if (card[k] !== undefined) out[k] = card[k];
  } else if (Array.isArray(card.items)) {
    out.items = card.items.slice(0, 10).map((i) => ({ title: clip(i?.title, 150), meta: clip(i?.meta, 150) })).filter((i) => i.title);
  }
  return out.title || out.text || out.fields.length || out.actions.length || out.items?.length ? out : null;
}

/** Slack's blocks/attachments → an Agram card. */
export function fromSlack(body) {
  const card = { title: '', text: '', fields: [], actions: [] };
  const texts = [];
  for (const b of Array.isArray(body.blocks) ? body.blocks : []) {
    if (b?.type === 'header' && !card.title) card.title = slackText(b.text?.text);
    else if (b?.type === 'section') {
      if (b.text?.text) texts.push(slackText(b.text.text));
      for (const f of Array.isArray(b.fields) ? b.fields : []) {
        const t = slackText(f?.text);
        const m = /^\*([^*]+)\*\s*\n?([\s\S]*)$/.exec(t);
        card.fields.push(m ? { label: m[1], value: m[2] } : { label: '', value: t });
      }
      if (b.accessory?.type === 'button') card.actions.push(slackButton(b.accessory));
    } else if (b?.type === 'actions') for (const e of Array.isArray(b.elements) ? b.elements : []) { if (e?.type === 'button') card.actions.push(slackButton(e)); }
    else if (b?.type === 'context') card.footer = (b.elements || []).map((e) => slackText(e?.text)).filter(Boolean).join(' · ');
  }
  for (const a of Array.isArray(body.attachments) ? body.attachments : []) {
    if (a?.title && !card.title) card.title = slackText(a.title);
    if (a?.pretext) texts.push(slackText(a.pretext));
    if (a?.text) texts.push(slackText(a.text));
    for (const f of Array.isArray(a?.fields) ? a.fields : []) card.fields.push({ label: slackText(f?.title), value: slackText(f?.value) });
    for (const e of Array.isArray(a?.actions) ? a.actions : []) if (e?.type === 'button') card.actions.push({ id: e.name || e.value || e.text, label: e.text, value: e.value, url: e.url, style: e.style === 'danger' ? 'danger' : e.style === 'primary' ? 'primary' : 'default' });
    if (a?.color && /^#?[0-9a-f]{6}$/i.test(a.color)) card.color = a.color.startsWith('#') ? a.color : `#${a.color}`;
  }
  card.text = texts.filter(Boolean).join('\n\n');
  return card;
}
const slackButton = (e) => ({ id: e.action_id || e.value || e.text?.text, label: e.text?.text, value: e.value, url: e.url, style: e.style, confirm: e.confirm });

/**
 * An app's answer → { visibility, text, card, replace, remove }. Accepts Agram's format
 * ({ visibility|response_type, text, card }) and Slack's ({ response_type, text, blocks, attachments,
 * replace_original, delete_original }). A plain string is a private reply.
 */
export function normaliseAppResponse(body) {
  if (body == null || body === '') return null;
  if (typeof body === 'string') return { visibility: 'ephemeral', text: clip(body, 3000), card: null, replace: false, remove: false };
  if (typeof body !== 'object') return null;
  const vis = body.visibility || body.response_type;
  const visibility = vis === 'in_channel' || vis === 'channel' || vis === 'everyone' ? 'in_channel' : 'ephemeral';
  const raw = body.card || (body.blocks || body.attachments ? fromSlack(body) : null);
  const card = cleanCard(raw);
  const text = slackText(body.text || '');
  return { visibility, text: text || card?.title || card?.text?.slice(0, 200) || '', card, replace: !!(body.replace_original || body.replace), remove: !!(body.delete_original || body.delete) };
}

/** The plain words of a card, for chat previews, notifications and search. */
export function cardText(card, fallback = '') {
  if (!card) return fallback;
  return [card.title, card.text, ...(card.fields || []).map((f) => (f.label ? `${f.label}: ${f.value}` : f.value)), ...(card.poll?.options || []).map((o) => `• ${o.label}`)]
    .filter(Boolean).join('\n').slice(0, 8000) || fallback;
}
