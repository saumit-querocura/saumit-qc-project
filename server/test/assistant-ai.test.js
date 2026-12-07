import test from 'node:test';
import assert from 'node:assert/strict';
import { promptFor, understand, setAssistantClient, assistantAiAvailable } from '../src/routes/assistant.js';

const reply = (obj, stop = 'end_turn') => ({ stop_reason: stop, content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] });
function fake(res) {
  const calls = [];
  setAssistantClient({ beta: { messages: { create: async (p) => { calls.push(p); return typeof res === 'function' ? res(p) : res; } } } });
  return calls;
}

test('the request carries the team, tasks, events and the words, trimmed', () => {
  const p = promptFor({ text: '  push my thing with Kavita to after lunch  ', context: { now: 'Monday 7 December 2026, 11:00', me: 'Priya Sharma',
    people: ['Kavita Joshi', 'Udantika Dhar'], tasks: ['Send invoice (due 2026-12-08)'], events: ['Call with Kavita, today 4 pm'], last: 'Scheduled a call' } });
  assert.match(p, /Team: Kavita Joshi; Udantika Dhar/);
  assert.match(p, /Coming events: Call with Kavita, today 4 pm/);
  assert.match(p, /They said: "push my thing with Kavita to after lunch"/);
  assert.ok(promptFor({ text: 'x'.repeat(5000) }).length < 1000);
});

test('Claude rewrites what was meant as plain commands, with structured output and a fallback', async () => {
  const calls = fake(reply({ commands: ['Move my Call with Kavita to today at 2 pm'], reply: '' }));
  const out = await understand({ text: 'push my thing with Kavita to after lunch', context: {} });
  assert.deepEqual(out, { commands: ['Move my Call with Kavita to today at 2 pm'], reply: '' });
  assert.equal(calls[0].model, 'claude-opus-5-5');
  assert.equal(calls[0].output_config.format.type, 'json_schema');
  assert.equal(calls[0].fallbacks, 'default');
});

test('refusals, cut-off and broken answers give nothing rather than a guess', async () => {
  fake(reply({ commands: ['x'], reply: '' }, 'refusal'));
  assert.equal(await understand({ text: 'hi' }), null);
  fake(reply('{"commands": ['));
  assert.equal(await understand({ text: 'hi' }), null);
  fake(reply({ commands: ['a', 'b', 'c', 'd', 'e'], reply: '' }));
  assert.equal((await understand({ text: 'hi' })).commands.length, 3);
});

test('off unless the server has a key', () => {
  const k = process.env.ANTHROPIC_API_KEY, t = process.env.ANTHROPIC_AUTH_TOKEN;
  delete process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_AUTH_TOKEN;
  assert.equal(assistantAiAvailable(), false);
  process.env.ANTHROPIC_API_KEY = 'test'; process.env.QC_ASSISTANT_AI = 'off';
  assert.equal(assistantAiAvailable(), false);
  delete process.env.QC_ASSISTANT_AI;
  assert.equal(assistantAiAvailable(), true);
  if (k === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = k;
  if (t !== undefined) process.env.ANTHROPIC_AUTH_TOKEN = t;
});
