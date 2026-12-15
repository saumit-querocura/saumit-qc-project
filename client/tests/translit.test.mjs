import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTransliterator, brahmicFromRoman, brahmicToRoman, looseKey, telex, greekFromRoman, tibetanFromWylie } from '../src/translit/engine.js';
import { afterInput, finishText, undoAfterBackspace, undoIfJoined, wordAt } from '../src/translit/compose.js';
import { keyPress, keyboardFor } from '../src/translit/keyboards.js';
import { TYPING_LANGUAGES, convertsLetters, hasScriptKeyboard } from '../src/translit/languages.js';
import { LANGUAGE_LIST } from '../src/i18n.js';

// Everyday chat typed in English letters, and what each word should become when space is pressed.
const PHRASES = {
  hi: ["aap kaise ho main theek hoon kal milte hain kya kar rahe ho accha bahut badhiya dhanyavaad namaste meeting kab hai mujhe nahi pata thoda ruko", "आप कैसे हो मैं ठीक हूँ कल मिलते हैं क्या कर रहे हो अच्छा बहुत बढ़िया धन्यवाद नमस्ते मीटिंग कब है मुझे नहीं पता थोड़ा रुको"],
  mr: ["tumhi kase aahat mi thik aahe kay chalu aahe udya bhetu dhanyavad", "तुम्ही कसे आहात मी ठीक आहे काय चालू आहे उद्या भेटू धन्यवाद"],
  bn: ["tumi kemon acho ami bhalo achi ki korcho kal dekha hobe dhonnobad onek", "তুমি কেমন আছো আমি ভালো আছি কি করছো কাল দেখা হবে ধন্যবাদ অনেক"],
  gu: ["tame kem cho hu majama chu shu karo cho aavjo aabhar", "તમે કેમ છો હું મજામાં છું શું કરો છો આવજો આભાર"],
  ta: ["neenga eppadi irukeenga naan nalla irukken enna panreenga nandri vanakkam", "நீங்க எப்படி இருக்கீங்க நான் நல்ல இருக்கேன் என்ன பண்றீங்க நன்றி வணக்கம்"],
  te: ["meeru ela unnaru nenu bagunnanu emi chestunnaru dhanyavadalu repu kaluddam", "మీరు ఎలా ఉన్నారు నేను బాగున్నాను ఏమి చేస్తున్నారు ధన్యవాదాలు రేపు కలుద్దాం"],
  kn: ["neevu hegiddira naanu chennagiddini enu maadtiddira dhanyavaadagalu naale sigona", "ನೀವು ಹೇಗಿದ್ದೀರಾ ನಾನು ಚೆನ್ನಾಗಿದ್ದೀನಿ ಏನು ಮಾಡ್ತಿದ್ದೀರಾ ಧನ್ಯವಾದಗಳು ನಾಳೆ ಸಿಗೋಣ"],
  ml: ["sukhamano njan nannayi irikkunnu enthu cheyyunnu nanni naale kaanam", "സുഖമാണോ ഞാൻ നന്നായി ഇരിക്കുന്നു എന്തു ചെയ്യുന്നു നന്ദി നാളെ കാണാം"],
  el: ["kalimera ti kaneis eimai kala efxaristo poli avrio tha se do", "καλημέρα τι κάνεις είμαι καλά ευχαριστώ πολύ αύριο θα σε δω"],
  vi: ["xin chaof tooi laf nguwowif vieejt nam cams own banj", "xin chào tôi là người việt nam cám ơn bạn"],
  es: ["manana nos vemos que tal esta muy bien gracias anos nino", "mañana nos vemos que tal esta muy bien gracias años niño"],
  fr: ["ca va tres bien merci a demain etre deja", "ça va très bien merci a demain être déjà"],
  de: ["schoene gruesse fuer dich uebermorgen strasse", "schöne grüße für dich übermorgen straße"],
  it: ["perche e cosi citta gia piu", "perché e così città già più"],
  pt: ["nao e voce obrigado amanha tambem entao", "não e você obrigado amanhã também então"],
  as: ["apuni kene ase moi bhal", "আপুনি কেনে আছে মই ভাল"],
  or: ["apana kemiti achanti mu bhala achi", "ଆପଣ କେମିତି ଅଛନ୍ତି ମୁଁ ଭଲ ଅଛି"],
  sip: ["bkra shis bde legs", "བཀྲ ཤིས བདེ ལེགས"],
};

const cache = new Map();
async function transliterator(code) {
  if (!cache.has(code)) {
    let text = '';
    try { text = (await import(`../src/translit/wordlists/${code}.js`)).default; } catch { /* rules only */ }
    cache.set(code, createTransliterator(code, text));
  }
  return cache.get(code);
}
const convertWith = (t) => (word) => { const r = t.suggest(word, { limit: 6 }); return r.auto && r.list.length ? { text: r.list[0], list: r.list } : null; };
// Type text one key at a time the way the message box sees it
function typeInto(t, text, start = '') {
  let value = start, conversion = null;
  const convert = convertWith(t);
  for (const ch of text) {
    const next = value + ch;
    const joined = undoIfJoined(value, next, next.length, conversion);
    if (joined) { value = joined.value; conversion = null; continue; }
    const out = afterInput(value, next, next.length, convert);
    if (out) { value = out.value; conversion = out.conversion; } else { value = next; conversion = null; }
  }
  return { value, conversion };
}

for (const [code, [typed, want]] of Object.entries(PHRASES)) {
  test(`everyday ${code} chat turns into its own script word by word`, async () => {
    const t = await transliterator(code);
    const got = typed.split(' ').map((w) => { const r = t.suggest(w); return r.auto ? r.list[0] : w; }).join(' ');
    assert.equal(got, want);
  });
}

test('every typing language is one of Agram\'s interface languages', () => {
  const codes = new Set(LANGUAGE_LIST.map((l) => l.code));
  for (const code of Object.keys(TYPING_LANGUAGES)) assert.ok(codes.has(code), code);
  for (const code of ['hi', 'ta', 'bn', 'el', 'vi', 'es']) assert.ok(convertsLetters(code), code);
  for (const code of ['hi', 'ml', 'sip', 'el']) assert.ok(hasScriptKeyboard(code), code);
  assert.equal(convertsLetters('id'), false);
});

test('rules alone handle common spellings, and the reverse spelling round-trips', () => {
  assert.equal(brahmicFromRoman('namaste', 'hi'), 'नमस्ते');
  assert.equal(brahmicFromRoman('kyaa', 'hi'), 'क्या');
  assert.equal(brahmicToRoman('नमस्ते'), 'namaste');
  assert.equal(looseKey('accha', 'hi'), looseKey('acha', 'hi'));
  assert.equal(telex('vieejt'), 'việt');
  assert.equal(telex('dduwowcj'), 'được');
  assert.equal(greekFromRoman('kalimera'), 'καλιμερα');
  assert.equal(tibetanFromWylie('bkra'), 'བཀྲ');
});

test('suggestions list other spellings and finish words being typed, without choosing a completion by themselves', async () => {
  const t = await transliterator('hi');
  const kal = t.suggest('kal', { limit: 5 });
  assert.equal(kal.list[0], 'कल');
  assert.ok(kal.list.includes('काल'));
  const partial = t.suggest('dhanyav', { limit: 6, complete: true });
  assert.ok(partial.list.includes('धन्यवाद'), partial.list.join(' '));
});

test('picks and "keep in English" are learned', () => {
  const t = createTransliterator('hi', '', {});
  t.learn('kal', 'काल');
  assert.equal(t.suggest('kal').list[0], 'काल');
  t.learn('meeting', '');
  const kept = t.suggest('meeting');
  assert.equal(kept.auto, false);
});

test('the box converts the word before a space, and Backspace puts the English back', async () => {
  const t = await transliterator('hi');
  const { value, conversion } = typeInto(t, 'aap kaise ho ');
  assert.equal(value, 'आप कैसे हो ');
  const undo = undoAfterBackspace(value, value.slice(0, -1), value.length - 1, conversion);
  assert.deepEqual(undo, { value: 'आप कैसे ho', caret: 'आप कैसे ho'.length });
  assert.equal(finishText('आप कैसे ho', convertWith(t)), 'आप कैसे हो');
});

test('links, emails, mentions, commands, capitals and code stay as typed', async () => {
  const t = await transliterator('hi');
  const { value } = typeInto(t, 'dekho https://example.test aur ravi.k@example.test PDF @ravi /task `kal` ');
  assert.equal(value, 'देखो https://example.test और ravi.k@example.test PDF @ravi /task `kal` ');
  assert.equal(wordAt('#kal', 4), null);
  assert.equal(wordAt('room42', 6), null);
});

test('Tibetan gets a tsheg for a space', () => {
  const t = createTransliterator('sip', '');
  const convert = convertWith(t);
  const out = afterInput('bkra', 'bkra ', 5, convert, { sepFor: (s) => ({ ' ': '་', '.': '།' })[s] ?? s });
  assert.equal(out.value, 'བཀྲ་');
});

test('Agram keyboards put vowel signs after consonants and tones on the right vowel', () => {
  const hi = keyboardFor('hi');
  assert.ok(hi.consonants.includes('क') && hi.consonants.includes('क्ष'));
  const i = hi.vowels.find((v) => v.letter === 'इ');
  assert.deepEqual(keyPress(hi, { kind: 'vowel', ...i }, 'क'), { remove: 0, insert: 'ि' });
  assert.deepEqual(keyPress(hi, { kind: 'vowel', ...i }, ''), { remove: 0, insert: 'इ' });
  const ta = keyboardFor('ta');
  assert.ok(!ta.marks.includes('ं'));
  assert.ok(keyboardFor('bn').consonants.includes('য়'));
  assert.ok(keyboardFor('as').consonants.includes('ৰ'));
  assert.ok(keyboardFor('ml').marks.includes('ൻ'));
  assert.deepEqual(keyPress(keyboardFor('el'), { kind: 'greek-accent', mark: '΄' }, 'καλα'), { remove: 1, insert: 'ά' });
  assert.deepEqual(keyPress(keyboardFor('vi'), { kind: 'tone', mark: '\u0301' }, 'Viêt'), { remove: 2, insert: 'ết' });
  assert.deepEqual(keyboardFor('es').accents.slice(0, 2), ['á', 'é']);
});

test('lookups stay fast enough to run on every key', async () => {
  const t = await transliterator('ta');
  const start = performance.now();
  for (let n = 0; n < 500; n++) t.suggest(['vanakkam', 'nandri', 'eppadi', 'irukeenga'][n % 4], { complete: true });
  assert.ok(performance.now() - start < 1500);
});
