// "Hey Agram", however it's said ("uh-grum", "ah-gram", "ugrum"…) and however a speech model writes it
// ("Hey, Igram", "Hey you groom", "Hey all grown", "Okay, I grim", "Hi, Eggroom", "Hailgram"…).
// We match the sound, not the spelling: an optional greeting, a short vowel-ish lead-in, then G-R-(vowel)-M at
// the end of a word. Words with a hard consonant before the G ("program", "upgrade") or more sounds after
// the M ("grandma", "gremlin") don't count, nor does a bare name like "Graham".
// Returns null, or { rest } with whatever was said after the wake words.
// Indian speakers and speech models also give "He Agram", "Here Agram", "Hai Agram", "Arey Agram", "Oye Agram".
const GREETINGS = ['hello', 'hey', 'hay', 'hei', 'hi', 'hii', 'okay', 'ok', 'hail', 'yo', 'he', 'here', 'hai', 'hae', 'heya', 'arey', 'are', 'oye', 'oi', 'acha', 'achha'];
const letters = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z]/g, '');

// Is this run of letters the "agram" sound? `greeted` relaxes what may come first.
function soundsLikeAgram(run, greeted) {
  const at = run.search(/[gk]+h?r/);                 // where the G-R starts
  if (at < 0) return false;
  const lead = run.slice(0, at), core = run.slice(at);
  // The core: G R, a vowel sound, then M (or N/W-N as in "grown"), possibly a trailing e.
  if (!/^[gk]+h?r[aeiouyw]{1,3}(?:h[aeiou])?(?:m{1,2}|w?n)e?$/.test(core)) return false;
  if (/h[aeiou]m$/.test(core) && !lead) return false;  // "Graham", a name
  if (lead.length > 4 || /[^aeiouylrhg]/.test(lead)) return false; // "pro-gram", "insta-gram", "up-grade"
  if (!greeted) return /^[aeiouy]{1,2}h?$/.test(lead) && /m{1,2}e?$/.test(core); // alone: "Agram", "Ugrum"
  return true;
}

export function detectWake(transcript) {
  const words = String(transcript || '').toLowerCase().replace(/[’']/g, '').split(/[\s,.!?;:-]+/).filter(Boolean);
  for (let start = 0; start <= Math.min(1, words.length - 1); start++) {
    let i = start, greeted = false;
    // "hey", "hello", or a greeting glued to the name ("hailgram").
    if (GREETINGS.includes(words[i])) { greeted = true; i++; }
    for (let n = 1; n <= 3 && i + n <= words.length; n++) {
      let run = letters(words.slice(i, i + n).join(''));
      let glued = greeted;
      if (!greeted && n === 1) {
        const g = GREETINGS.find((x) => run.startsWith(x) && run.length > x.length + 3);
        if (g && soundsLikeAgram(run.slice(g.length), true)) { run = run.slice(g.length); glued = true; }
      }
      if (run.length < 3 || run.length > 11) continue;
      if (soundsLikeAgram(run, glued)) return { rest: words.slice(i + n).join(' ') ? restOf(transcript, i + n) : '' };
    }
    if (greeted) break; // after a greeting, the name has to come next
  }
  return null;
}

// The original words (with their punctuation) after the wake words.
function restOf(transcript, skip) {
  const parts = String(transcript).split(/\s+/);
  let seen = 0, out = [];
  for (const p of parts) {
    const pieces = p.toLowerCase().replace(/[’']/g, '').split(/[,.!?;:-]+/).filter(Boolean).length;
    if (seen >= skip) out.push(p); seen += pieces;
  }
  return out.join(' ').replace(/^[\s,.!?:;-]+/, '');
}
