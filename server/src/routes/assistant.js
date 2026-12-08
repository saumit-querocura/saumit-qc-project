// Smarter understanding for the Agram assistant. The app understands most requests itself, instantly. When it
// isn't sure what someone meant ("can you push my thing with Kavita to after lunch?", a sentence the speech model
// half-misheard), it asks here: Claude reads the words with the team's names, open tasks and coming events, and
// rewrites them as plain commands the app already knows how to carry out (and confirm). Claude never acts on its
// own; it only rephrases. Only text is sent, never audio. Off unless the server has an Anthropic API key.
import { Router } from 'express';

const r = Router();
const MODEL = 'claude-opus-5-5';

export const assistantAiAvailable = () => process.env.QC_ASSISTANT_AI !== 'off' && Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

let client = null;
// The Anthropic SDK is loaded only when this feature is used. A computer hosting its own team (the desktop app)
// doesn't ship it, and must start normally without it.
let Anthropic = null;
async function anthropic() {
  if (client) return client;
  Anthropic ||= (await import('@anthropic-ai/sdk')).default;
  client = new Anthropic({ timeout: 12_000, maxRetries: 1 });
  return client;
}
/** Tests swap in a fake client. */
export function setAssistantClient(c) { client = c; }

const SCHEMA = {
  type: 'object',
  properties: {
    commands: { type: 'array', items: { type: 'string' }, description: 'Zero to three commands, in the order to run them.' },
    reply: { type: 'string', description: 'A short spoken reply when no command fits; empty otherwise.' },
  },
  required: ['commands', 'reply'],
  additionalProperties: false,
};

const SYSTEM = `You are the understanding step of Agram's voice assistant, inside a team work app (tasks, calendar, chat).
People speak to it, often with Indian English accents, and a speech model writes down what it heard. The words may be
misheard: names spelled by sound ("Utantica" is Udantika), "should you" or "Shetty will" for "schedule", "24 pm" for
"to 4 pm", "860m" for "at 6 pm". Work out what the person most likely meant.

Rewrite the request as commands from this list, exactly in these shapes, which the app carries out itself:
- Schedule a call with <full name>[ and <full name>] <when>        (also "a meeting", "a review", etc.; <when> like "tomorrow at 6 pm", "on Friday at 10:30 am", "on 12 December at 4 pm")
- Remind me to <thing> <when>
- Add a task: <title>[ due <day>]
- Ask <full name> to <thing>[ by <day>]
- Send a message to <full name> saying <message>                  (or "to everyone")
- Tell <full name> that <message>
- Mark <exact task title> as done
- Move my <exact event title> to <when>
- Cancel <exact event title>
- Give <exact task title> to <full name>
- What's due today | What's due tomorrow | What's overdue | Any meetings today | Any meetings tomorrow | What did I miss | Messages from <full name>
- Open messages | Open calendar | Open inbox | Open my day | Open tasks
- Undo

Rules:
- Use people's full names from the team list, and task and event titles exactly as listed.
- Keep message text and task titles in the person's own words (fix only obvious mishearings).
- Times: write "6 pm", "6:30 pm". A bare hour from 1 to 7 with no am/pm means pm.
- Several requests in one sentence become several commands, in order (at most three).
- If a needed detail is missing (who, what, when), still write the command without it; the app asks for it.
- If no command fits (a question about something else, small talk, or words too garbled to guess), return no
  commands and a short, friendly reply (one sentence, under 25 words) for the app to say aloud.`;

const str = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const list = (v, n, each) => (Array.isArray(v) ? v.slice(0, n).map((x) => str(x, each)).filter(Boolean) : []);

/** Build the request text from what the app sent; everything is trimmed and capped. */
export function promptFor(body = {}) {
  const c = body.context || {};
  const lines = [
    `Now: ${str(c.now, 60)}`,
    `You are talking to: ${str(c.me, 80) || 'the user'}`,
    `Team: ${list(c.people, 80, 80).join('; ') || '(none)'}`,
    `Their open tasks: ${list(c.tasks, 40, 120).join('; ') || '(none)'}`,
    `Coming events: ${list(c.events, 30, 120).join('; ') || '(none)'}`,
    c.last ? `What Agram just did: ${str(c.last, 160)}` : '',
    '',
    `They said: "${str(body.text, 600)}"`,
  ];
  return lines.filter((l, i) => l || i === 6).join('\n');
}

/** Ask Claude; returns { commands, reply } or null when it can't help. */
export async function understand(body) {
  const res = await (await anthropic()).beta.messages.create({
    model: MODEL,
    max_tokens: 1024,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content: promptFor(body) }],
  });
  if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') return null;
  const text = res.content.find((b) => b.type === 'text')?.text;
  if (!text) return null;
  let out;
  try { out = JSON.parse(text); } catch { return null; }
  const commands = list(out.commands, 3, 400);
  const reply = str(out.reply, 300);
  return commands.length || reply ? { commands, reply } : null;
}

// A few requests a minute per person is plenty for a voice assistant.
const recent = new Map();
function limited(userId) {
  const t = Date.now();
  const mine = (recent.get(userId) || []).filter((x) => t - x < 60_000);
  if (mine.length >= 20) return true;
  mine.push(t); recent.set(userId, mine);
  if (recent.size > 5000) for (const [k, v] of recent) if (!v.some((x) => t - x < 60_000)) recent.delete(k);
  return false;
}

r.get('/', (req, res) => res.json({ available: assistantAiAvailable() }));

r.post('/understand', async (req, res) => {
  if (!assistantAiAvailable()) return res.status(404).json({ error: 'Smarter understanding is not set up on this server' });
  if (!str(req.body?.text, 600)) return res.status(400).json({ error: 'Say something first' });
  if (limited(req.user.id)) return res.status(429).json({ error: 'Too many requests, try again in a minute' });
  try {
    const out = await understand(req.body);
    res.json(out || { commands: [], reply: '' });
  } catch (e) {
    if (e?.code === 'ERR_MODULE_NOT_FOUND') return res.status(404).json({ error: 'Smarter understanding is not set up on this server' });
    if (Anthropic && e instanceof Anthropic.RateLimitError) return res.status(503).json({ error: 'The AI service is busy; try again shortly' });
    if (Anthropic && e instanceof Anthropic.AuthenticationError) return res.status(503).json({ error: 'The AI service key on this server is not valid' });
    if (Anthropic && e instanceof Anthropic.APIError) return res.status(502).json({ error: 'The AI service could not answer' });
    res.status(502).json({ error: 'The AI service could not be reached' });
  }
});

export default r;
