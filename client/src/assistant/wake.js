// "Hey Agram", as a speech model actually writes it: "Hey Agram", "Hey, Agram", "AIGram", "Hey a gram", "Hey Agra"…
// Returns null, or { rest } with whatever was said after the wake words ("Hey Agram, remind me…").
const squash = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z]/g, '');
function close(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return 1 - d[a.length][b.length] / Math.max(a.length, b.length);
}
const TARGETS = ['heyagram', 'hiagram', 'okagram', 'agram', 'aigram', 'heyagramme'];
export function detectWake(transcript) {
  const words = String(transcript || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  // Look for the wake words at the start (allowing one filler word before them).
  for (let start = 0; start <= Math.min(1, words.length - 1); start++) {
    for (let n = 1; n <= 3 && start + n <= words.length; n++) {
      const heard = squash(words.slice(start, start + n).join(''));
      if (heard.length < 4 || heard.length > 12) continue;
      const score = Math.max(...TARGETS.map((t) => close(heard, t)));
      // "agram" alone must be near-exact (it's short); with "hey" in front a looser match is fine.
      const needed = heard.startsWith('hey') || heard.startsWith('hi') || heard.startsWith('ok') ? 0.72 : 0.8;
      const greeted = needed < 0.8;
      if (score >= needed && /gr/.test(heard) && (greeted || /gr[aeiou]*m+e?$/.test(heard))) {
        const rest = words.slice(start + n).join(' ').replace(/^[\s,.!?:;-]+/, '');
        return { rest };
      }
    }
  }
  return null;
}
