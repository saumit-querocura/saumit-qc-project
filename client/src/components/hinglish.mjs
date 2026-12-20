// Agram Live for Hinglish lectures: Hindi speech (Devanagari or Roman), English
// technical words and an English board. Turns what was said into English notes:
//   "Newton ka second law kehta hai ki force mass into acceleration ke barabar hota hai"
//   → "Newton's second law: force = mass × acceleration"
// English loanwords written in Devanagari (फोर्स, एक्सेलरेशन) are recovered by
// sound against the words on the board and an English vocabulary. Hindi grammar
// words become note structure. Anything that can't be understood is left out
// rather than guessed. Rules only; no model and no network.

// ---------------------------------------------------------------- transliteration
const CONS = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n', ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n',
  त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n', प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', व: 'v', श: 'sh',
  ष: 'sh', स: 's', ह: 'h', क़: 'q', ख़: 'kh', ग़: 'g', ज़: 'z', फ़: 'f', ड़: 'd', ढ़: 'dh', ऱ: 'r', ळ: 'l',
}
const NUKTA = { क: 'q', ख: 'kh', ग: 'g', ज: 'z', फ: 'f', ड: 'd', ढ: 'dh' }
const VOWELS = { अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o', ऍ: 'e' }
const MATRAS = { 'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e' }
const DIGITS = { '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9' }

export function translit(word) {
  const chars = [...word]
  const out = []
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]
    if (DIGITS[c]) {
      out.push({ s: DIGITS[c] })
      continue
    }
    if (VOWELS[c]) {
      out.push({ s: VOWELS[c], vowel: true })
      continue
    }
    if (c === 'ं' || c === 'ँ') {
      out.push({ s: 'n', nasal: true })
      continue
    }
    if (c === 'ः') {
      out.push({ s: 'h' })
      continue
    }
    let cons = CONS[c]
    if (cons === undefined) {
      if (!/[\u0900-\u097F]/.test(c)) out.push({ s: c })
      continue
    }
    if (chars[i + 1] === '़') {
      cons = NUKTA[c] || cons
      i++
    }
    const next = chars[i + 1]
    if (next === '्') {
      out.push({ s: cons })
      i++
    } else if (MATRAS[next]) {
      out.push({ s: cons + MATRAS[next] })
      i++
    } else out.push({ s: cons + 'a', schwa: true })
  }
  // Schwa deletion (Hindi says "matlab", "samajhna", but "kamal"): drop the
  // final inherent "a", and a medial one between a vowel and a consonant+vowel,
  // unless the next syllable is the final one that already lost its vowel.
  const voiced = (x) => x && (x.vowel || /[aeiou]$/.test(x.s))
  const lastSyl = out.length - 1 - (out.at(-1)?.nasal ? 1 : 0)
  for (let k = 1; k < out.length; k++) {
    if (!out[k].schwa) continue
    if (k === lastSyl) continue
    const next = out[k + 1]
    const nextHasVowel = next && !next.nasal && /[aeiou]$/.test(next.s) && next.s.length > 1
    const nextIsFinalSchwa = next && k + 1 === lastSyl && next.schwa
    if (voiced(out[k - 1]) && nextHasVowel && !nextIsFinalSchwa) out[k].s = out[k].s.slice(0, -1)
  }
  if (out.length > 1 && out[lastSyl]?.schwa) out[lastSyl].s = out[lastSyl].s.slice(0, -1)
  return out.map((x) => x.s).join('')
}

// A spelling-independent key: "aa"→a, "ee"→i, "w"→v, doubled letters collapse.
export function norm(w) {
  return w
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/aa+/g, 'a')
    .replace(/ee+|ii+/g, 'i')
    .replace(/oo+|uu+/g, 'u')
    .replace(/w/g, 'v')
    .replace(/(.)\1+/g, '$1')
}

// ---------------------------------------------------------------- Hindi lexicon
// Grammar words become roles; content words become English.
const ROLES = `
hai|hain|he|hei|hey|hn|tha|thi|hota|hoti|hote|hoga|hogi|honge|hua|hui|hue|raha|rahi|rahe|ho:COP
rehta|rahta|rehti|rahti|rehte|rahte|rehega|rahega:STAY
ka|ki|ke|kaa:POSS
ko:DAT
se:ABL
mein|mei|men|mai|main|me|par|pe|andar:LOC
aur|evam|tatha:AND
ya|athva:OR
agar|yadi|jab|jaise hi:IF
toh|to|tab|tabhi:THEN
kyunki|kyonki|kyuki|kyoki|chunki:BECAUSE
isliye|isiliye|atah|islie:SO
lekin|magar|parantu|kintu|balki:BUT
nahi|nahin|nai|mat:NOT
matlab|arth|yani|yaani|mtlb|matlb|tatparya:MEANS
kehte|kahte|bolte|kahlata|kehlata|kahlate|kehlate|kaha|kahenge:CALL
kehta|kahta|kehti|kahti|batata|batati|bolta|bolti|bata:SAY
barabar|braabar|barabr|samaan|saman:EQ
badhta|badhti|badhte|badhega|badhegi|badhenge|badh|badhata|badhati|badhne:INC
ghatta|ghatti|ghatte|ghatega|ghategi|ghat|ghatne:DEC
zyada|jyada|adhik|jada:MORE
kam:LESS
sabse|sabka|achha|acha|accha|achchha|dekho|dekhiye|dekhie|samjho|samjhe|samjha|samajhna|samjhna|samjhiye|chalo|chaliye|chalie|theek|thik|bilkul|haan|han|ji|arey|are|bhai|dosto|doston|bachcho|bachchon|students|okay|ok|hmm|accha|suno|suniye|basically:FILL
yeh|ye|woh|wo|vo|iska|uska|iski|uski|iske|uske|isko|usko|ise|ise|unka|unki|unke|inka|inki|inke|hum|ham|aap|tum|mujhe|hume|humein|hamein|apna|apni|apne|mera|meri|mere|tumhara|aapka|aapki|yahan|wahan|yaha|waha|idhar|udhar:PRON
kya|kaise|kyun|kyu|kab|kahan|kaha|kitna|kitni|kitne|kaun|kis|kisko|kise:Q
karta|karti|karte|karna|karenge|karega|karegi|kiya|kiye|kar|kare|karo|karke|kariye|kijiye|karte hai:DO
bhi:ALSO
hi|sirf|keval|bas:ONLY
bahut|bohot|bahot|kaafi|kafi|ekdum|bilkul:VERY
ab|abhi:NOW
aaj|aj:TODAY
padhenge|padhna|padhte|padhoge|padhte hain|seekhenge|sikhenge|seekhna|dekhenge|samjhenge|samjhte|discuss:STUDY
baat|charcha:TALK
baare|bare:ABOUT
agla|agle|agli|next:NEXT
pehla|pehle|pahla|pehli:FIRST
yaad|yad:REMEMBER
dhyan|dhyaan:ATTENTION
zaroori|jaruri|zaruri|mahatvapurn|mahatvapurna|important|imp:IMPORTANT
pariksha|exam|paper|board:EXAM
aata|aati|aate|aayega|aayegi|ayega|aaega|poocha|pucha:COMES
saath|sath:WITH
bina:WITHOUT
liye|lie:FOR
jo|jis|jiska|jiski|jiske|jinka|jisme|jisse:WHICH
aise|waise|aisa|waisa|aisi|waisi:LIKE
chahiye|chaiye:MUST
sakta|sakti|sakte|sakenge:CAN
deta|deti|dete|diya|dena|do:GIVE
leta|leti|lete|liya|lena|lo:TAKE
jaata|jaati|jaate|jata|jati|jate|gaya|gayi|gaye|jayega|jaega:BECOME
milta|milti|milte|milega|mila:GET
lagta|lagti|lagte|lagega|laga:APPLY
into|guna|gunaa|intu:TIMES
ikval|ikvl|ikvel|equal|equals:EQ
tu|too:TO
oph|of:OF
iz|is:IS
end|aind|and:AND2
plus|jod:PLUS
minus|ghata:MINUS
upon|bata|divided:OVER
ek|eka|ik:ART
do:2
teen|tin:3
char|chaar:4
paanch|panch:5
chhe|chhah|che:6
saat|sat:7
aath|ath:8
nau:9
das:10
sau:100
hazaar|hazar|hajaar:1000
`
const CONTENT = `
bal:force
dravyaman|dravyamaan:mass
tvaran|tvarana|tvaran:acceleration
veg|vega:velocity
chaal|chal:speed
doori|duri:distance
samay|samaya:time
urja|oorja|urjaa:energy
karya|kary:work
shakti:power
daab|dab:pressure
taap|tap|tapman|tapmaan|taapmaan:temperature
ushma|ooshma:heat
prakash|prakaash:light
dhvani|dhwani:sound
tarang:wave
aavritti|avritti|aavriti:frequency
gati:motion
gurutvakarshan|gurutvakarshana|gurutva:gravity
gharshan|gharshana:friction
vidyut|bijli:electricity
dhara|dhaara:current
pratirodh:resistance
vibhav:potential
aavesh|avesh:charge
chumbak:magnet
koshika|koshikaa:cell
anu:molecule
parmanu|paramanu:atom
tatva|tattva:element
yaugik:compound
abhikriya|abhikriyaa:reaction
amla|amal:acid
kshar|kshaar:base
lavan:salt
vilayan|ghol:solution
sankhya|sankhyaa:number
samikaran|sameekaran:equation
sutra|sootra:formula
rekha|rekhaa:line
kon|kona:angle
tribhuj:triangle
vritt|vrit|vrutt:circle
kshetrafal|kshetraphal:area
aayatan|ayatan:volume
lambai|lambaai:length
unchai|oonchai:height
bhaar|bhar|vajan|vazan:weight
paani|pani|jal:water
hawa|hava|vayu:air
prithvi|dharti:earth
surya|sooraj|suraj:sun
paudha|paudhe|paudhon:plant
jantu|janvar:animal
sharir|shareer:body
rakt|khoon|khun:blood
hriday|dil:heart
dimaag|dimag|mastishk:brain
bhojan|khana:food
ped|vriksh:tree
patti|pattiyan|patta:leaf
beej|bij:seed
mitti:soil
garam|garm:hot
thanda|thandi:cold
dishaa|disha:direction
sthiti:state
har|harek|pratyek:every
apni|apna|apne:its
badlav|parivartan:change
dar:rate
anupaat|anupat:ratio
gunanfal|gunanphal:product
yog|yogfal:sum
antar:difference
niyam:law
siddhant|sidhant:theory
prayog:experiment
udaharan|udaaharan|example:example
sawaal|sawal|prashn|prashna:question
uttar|jawab:answer
mool|mul:root
vastu:object
pind:body
seedha|sidha:straight
gol:round
bada|badi|bade:large
chhota|chhoti|chhote:small
pehle:before
baad:after
upar:above
neeche|niche:below
beech|bich:middle
shuru|aarambh:start
ant:end
kaaran|karan:cause
prabhav|asar:effect
virodh:opposition
dhakka|dhakkaa:push
khinchav|khinchaav|kheenchna|khichav:pull
saare|sare|sabhi|sab:all
tarah|prakar:type
roop|rup:form
jagah|sthan:place
cheez|chiz|vastuen:thing
kaam:work
naya|nayi|naye:new
purana|purani:old
sahi:correct
galat:wrong
aasan|asan|saral:easy
mushkil|kathin:difficult
zaroorat|jarurat:need
`
const LEX = new Map()
for (const [table, kind] of [[ROLES, 'role'], [CONTENT, 'en']])
  for (const line of table.trim().split('\n')) {
    const [keys, value] = line.split(':')
    for (const k of keys.split('|')) if (!LEX.has(norm(k))) LEX.set(norm(k), kind === 'role' ? value : { en: value })
  }
// Hindi grammar words that are also common English words. In Roman script they
// count as Hindi only inside a Hindi sentence and next to other Hindi words.
const AMBIGUOUS = new Set(['the', 'to', 'do', 'me', 'ye', 'hi', 'par', 'main', 'mai', 'so', 'bus', 'bas', 'na', 'ab', 'is', 'us', 'in', 'use', 'he', 'ho', 'are', 'kar', 'jo', 'sat', 'char', 'ant', 'dar', 'yog', 'bal', 'pind', 'gol', 'bata', 'board', 'paper', 'exam', 'important', 'imp', 'next', 'example', 'into', 'upon', 'plus', 'minus', 'discuss', 'students', 'okay', 'ok', 'basically', 'divided', 'chal', 'baat', 'band', 'mat', 'tab', 'base', 'mass', 'area'])
const ENGLISH_ONLY_ROLES = new Set(['TIMES', 'PLUS', 'MINUS', 'OVER', 'EXAM', 'IMPORTANT', 'NEXT', 'STUDY', 'FILL'])

const DEV = /[\u0900-\u097F]/
// How Hindi is a run of words, from 0 to 1.
export function hindiShare(words) {
  if (!words.length) return 0
  let n = 0
  for (const w of words) {
    if (DEV.test(w)) n++
    else {
      const k = norm(w)
      if (LEX.has(k) && !AMBIGUOUS.has(w.toLowerCase())) n++
    }
  }
  return n / words.length
}

// ---------------------------------------------------------------- loanwords
// Sound keys that ignore spelling: "फोर्स" (phors) and "force" share "frs".
function soundKey(w) {
  return w
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/ew|eu/g, 'yu')
    .replace(/^yu/, 'u')
    .replace(/aw|au/g, 'o')
    .replace(/qu/g, 'kv')
    .replace(/[tc]ia/g, 'sha')
    .replace(/tion|sion/g, 'shan')
    .replace(/ture/g, 'char')
    .replace(/ph/g, 'f')
    .replace(/ck|q/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/z/g, 'j')
    .replace(/w/g, 'v')
    .replace(/sh/g, 's')
    .replace(/([kgcjtdpb])h/g, '$1')
    .replace(/(.)\1+/g, '$1')
}
// Consonant skeleton; a leading vowel only counts as "a vowel".
const skeleton = (k) => (/[aeiouy]/.test(k[0]) ? 'a' : k[0]) + k.slice(1).replace(/[aeiouy]/g, '')
function editDistance(a, b) {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]
    d[0] = i
    for (let j = 1; j <= b.length; j++) {
      const t = d[j]
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = t
    }
  }
  return d[b.length]
}
// English words used in science lectures, for recovering loanwords when the board is silent.
const SCIENCE = `law laws push pull force mass acceleration velocity speed distance displacement time energy work power pressure temperature heat light sound wave
frequency amplitude wavelength motion gravity friction electric electricity current voltage resistance potential charge magnet magnetic field
momentum inertia torque equilibrium vector scalar quantity unit dimension newton joule watt volt ampere ohm kelvin pascal hertz coulomb tesla
kinetic potential mechanical thermal chemical nuclear atom atomic molecule molecular electron proton neutron nucleus ion isotope element compound
mixture solution solvent solute acid base salt reaction reactant product catalyst oxidation reduction bond covalent ionic metal metallic gas liquid
solid plasma density volume area length height weight radius diameter circumference graph slope intercept function equation formula derivative
integral limit matrix vector probability statistics mean median mode variance algorithm data structure array list stack queue tree graph node
cell membrane nucleus mitochondria chloroplast photosynthesis respiration enzyme protein dna rna gene chromosome organism tissue organ system
evolution species ecosystem population bacteria virus blood heart brain nerve muscle bone plant animal leaf root stem seed flower fruit
circuit series parallel resistor capacitor inductor battery lens mirror reflection refraction prism image object focus focal convex concave
projectile trajectory collision elastic inelastic spring oscillation pendulum rotation angular linear circular uniform constant variable
direction position change rate ratio product sum difference law theory experiment example question answer problem numerical diagram
first second third principle concept definition property properties type types formula derivation proof theorem lemma rule method step`
  .split(/\s+/)
// words: an array (all count as this lecture's words) or { board, heard, general }.
// Board and heard words match loosely; the general English vocabulary needs a close
// match, so native Hindi words (विरोध) are not mistaken for English ones (word).
// Names that turn up in lectures keep their capitals ("Newton's first law").
const NAMES = `Newton Einstein Ohm Faraday Kepler Coulomb Joule Bohr Darwin Mendel Pascal Archimedes Hooke Boyle Charles Avogadro
Kirchhoff Gauss Maxwell Fleming Lenz Snell Huygens Doppler Hubble Planck Rutherford Dalton Thomson Mendeleev Lamarck Pythagoras
Euclid Euler Bernoulli Galileo Hertz Volta Ampere Watt Kelvin Celsius Fahrenheit Rayleigh Raman Bose Heisenberg Schrodinger
Lagrange Hamilton Laplace Fourier Newtonian Mendelian Darwinian`.split(/\s+/)
export function makeVocab(words = []) {
  const index = new Map()
  const add = (w, weight) => {
    if (!/^[a-z][a-z-]{1,}$/i.test(w)) return
    const key = soundKey(w)
    if (!key) return
    const sk = skeleton(key)
    if (!index.has(sk)) index.set(sk, new Map())
    const bucket = index.get(sk)
    const lowerW = w.toLowerCase()
    const old = bucket.get(lowerW)
    // Keep the board's spelling (Newton, DNA) when it has capitals.
    const display = old && /[A-Z]/.test(old.display) && !/[A-Z]/.test(w) ? old.display : w
    bucket.set(lowerW, { weight: Math.max(old?.weight ?? -1, weight), display })
  }
  for (const w of SCIENCE) add(w, 1)
  for (const w of NAMES) add(w, 1)
  if (Array.isArray(words)) for (const w of words) add(w, 2)
  else {
    for (const w of words.general || []) add(w, 0)
    for (const w of words.heard || []) add(w, 2)
    for (const w of words.board || []) add(w, 2)
  }
  function lookup(latin) {
    const key = soundKey(latin)
    if (key.length < 2) return null
    const bucket = index.get(skeleton(key)) || new Map()
    let best = null,
      score = 0
    for (const [w, { weight, display }] of bucket) {
      // Two-letter keys only match exactly, and only words from this lecture.
      if (key.length < 3 && (soundKey(w) !== key || weight < 1)) continue
      const d = editDistance(key, soundKey(w))
      const sim = 1 - d / Math.max(key.length, soundKey(w).length)
      const need = weight >= 1 ? 0.6 : 0.82
      if (weight < 1 && key.length < 5) continue
      const value = sim + 0.05 * weight
      if (sim >= need && value > score) {
        score = value
        best = display
      }
    }
    if (!best && /[sz]$/.test(latin) && latin.length >= 3) {
      const one = lookup(latin.slice(0, -1))
      if (one) return one + 's'
    }
    return best
  }
  // Caches for repeated reading of the same words and phrases (live sessions re-read).
  return { add, lookup, words: new Map(), scores: new Map() }
}

// ---------------------------------------------------------------- reading a sentence
function tokenize(s) {
  return s.match(/[\u0900-\u097F]+|[A-Za-z][A-Za-z'’-]*|\d+(?:[.,]\d+)?%?|[=+×÷/<>≈∝→⇒^²³-]/gu) || []
}
// Each word becomes {en} (an English word), {role}, or is dropped.
export function read(sentence, vocab) {
  const raw = tokenize(sentence)
  const share = hindiShare(raw)
  const items = []
  for (let i = 0; i < raw.length; i++) {
    const w = raw[i]
    if (/^[\d=+×÷/<>≈∝→⇒^²³%.,-]+$/.test(w)) {
      items.push({ en: w, sym: true })
      continue
    }
    const cached = vocab?.words?.get(w)
    if (cached) {
      items.push(cached)
      continue
    }
    if (DEV.test(w)) {
      const lat = translit(w)
      // ऑ, ॉ and nukta letters (ज़, फ़) are used for English words, not Hindi ones.
      const foreign = /[ऑॉ]|[जफ]़|ज़|फ़/.test(w)
      const hit = foreign && !/^(?:इज़|ज़्यादा|ज़रूरी)$/.test(w) ? (LEX.get(norm(lat)) && /^(?:iz|oph)$/.test(norm(lat)) ? LEX.get(norm(lat)) : null) : LEX.get(norm(lat))
      if (hit) items.push(typeof hit === 'string' ? (/^\d+$/.test(hit) ? { en: hit, sym: true } : { role: hit, w }) : { en: hit.en, translated: true })
      else {
        const en = vocab?.lookup(lat)
        if (en) items.push({ en, loan: true })
        else items.push({ unknown: lat })
      }
      if (vocab?.words && vocab.words.size < 50000) vocab.words.set(w, items.at(-1))
      continue
    }
    const lowerW = w.toLowerCase()
    const hit = LEX.get(norm(w))
    const neighbourHindi = [raw[i - 1], raw[i + 1]].some((x) => x && (DEV.test(x) || (LEX.has(norm(x)) && !AMBIGUOUS.has(x.toLowerCase()))))
    const asHindi = hit && (!AMBIGUOUS.has(lowerW) || (share >= 0.25 && neighbourHindi) || (typeof hit === 'string' && ENGLISH_ONLY_ROLES.has(hit)))
    if (asHindi) {
      if (typeof hit === 'string') items.push(/^\d+$/.test(hit) ? { en: hit, sym: true } : { role: hit, w })
      else items.push({ en: hit.en, translated: true })
    } else items.push({ en: w })
  }
  return items
}

// ---------------------------------------------------------------- building notes
const STRESS_ROLES = new Set(['REMEMBER', 'ATTENTION', 'IMPORTANT', 'EXAM', 'COMES'])
const DROP_ROLES = new Set(['TO', 'IS', 'FILL', 'COP', 'ALSO', 'ONLY', 'VERY', 'NOW', 'GIVE', 'TAKE', 'BECOME', 'GET', 'APPLY', 'TALK', 'ABOUT', 'STUDY', 'TODAY', 'Q', 'LIKE', 'FIRST', 'NEXT', 'WHICH'])
const ARTICLES = /^(?:a|an|the)$/i
// Render a span of items as English, moving Hindi postpositions in front of their noun.
function render(items) {
  const out = []
  let np = []
  const flush = () => {
    if (np.length) out.push(np.join(' '))
    np = []
  }
  for (let i = 0; i < items.length; i++) {
    const it = items[i]
    if (it.en !== undefined) {
      if (/^(?:its|every)$/.test(it.en) && np.length) flush() // a possessive or quantifier starts a new noun group
      if (!ARTICLES.test(it.en) || np.length) np.push(it.en)
      continue
    }
    if (it.unknown) continue
    const r = it.role
    if (r === 'POSS') {
      // "Newton ka law" → "Newton's law"; "circle ka area" → "area of circle".
      const owner = np.join(' ')
      np = []
      const rest = []
      let j = i + 1
      while (j < items.length && items[j].en !== undefined) rest.push(items[j++].en)
      if (rest.length) {
        // Nested: "Newton ke gati ke niyam" → "Newton's law of motion".
        const nested = owner.match(/^(\S+)'s (.+)$/)
        np.push(
          nested
            ? nested[1] + "'s " + rest.join(' ') + ' of ' + nested[2]
            : /^[A-Z]/.test(owner) && !/\s/.test(owner)
              ? owner + "'s " + rest.join(' ')
              : rest.join(' ') + (owner ? ' of ' + owner : ''),
        )
        i = j - 1
      } else np.push(owner)
      continue
    }
    if (r === 'LOC' || r === 'ABL' || r === 'FOR' || r === 'WITH' || r === 'WITHOUT') {
      const word = { LOC: 'in', ABL: 'from', FOR: 'for', WITH: 'with', WITHOUT: 'without' }[r]
      const noun = np.join(' ')
      np = []
      if (noun) out.push(word + ' ' + noun)
      continue
    }
    // "current flow karta hai": the English word before "karta" is the verb.
    if (r === 'DO' && np.length >= 2) {
      const verb = np.pop()
      flush()
      out.push(/(?:s|sh|ch|x)$/.test(verb) ? verb + 'es' : verb + 's')
      continue
    }
    flush()
    if (r === 'ART') continue
    if (r === 'OF' || r === 'AND2') {
      np.push(r === 'OF' ? 'of' : 'and')
      continue
    }
    if (r === 'TO' || r === 'IS') continue
    const word = { STAY: 'remains', AND: 'and', OR: 'or', NOT: 'not', MORE: 'more', LESS: 'less', EQ: '=', INC: '↑', DEC: '↓', TIMES: '×', PLUS: '+', MINUS: '−', OVER: '/', CAN: 'can', MUST: 'must', BUT: 'but', DAT: '' }[r]
    if (word) out.push(word)
  }
  flush()
  // Hindi puts the verb last: "every object in its state remains" → "every object remains in its state".
  if (out.length >= 3 && out.at(-1) === 'remains') out.splice(1, 0, out.pop())
  // Hindi puts the place before the thing: "in circuit current" reads better as "current in circuit".
  // Hindi puts the place first: "in circuit, current flows" → "current flows in circuit".
  if (out.length >= 2 && /^(?:in|from|for|with|without) /.test(out[0])) out.push(out.shift())
  const text = out
    .join(' ')
    .replace(/\s+/g, ' ')
    .replace(/(^|\s)(?:and|or|but)\s*$/i, '')
    .replace(/^\s*(?:and|or|but|=|×|\/)\s+/i, '')
    .trim()
  return text
}
const englishWords = (items) => items.filter((x) => x.en !== undefined && !x.sym && !ARTICLES.test(x.en)).length

// One sentence of Hindi or Hinglish speech → an English note. Clauses separated
// by commas are read one by one ("yeh important hai, force ka unit newton hai").
export function hinglishNote(sentence, vocab) {
  const parts = sentence.split(/\s*[,;]\s*/).filter((p) => p.trim())
  if (parts.length < 2) return hinglishClause(sentence, vocab)
  const notes = parts.map((p) => hinglishClause(p, vocab)).filter(Boolean)
  if (!notes.length) return null
  const texts = notes.filter((n) => n.text)
  const first = texts[0] || notes[0]
  return {
    ...first,
    text: texts.length ? texts.map((n) => n.text).join('; ') : null,
    stressed: notes.some((n) => n.stressed),
    announce: notes.find((n) => n.announce)?.announce || null,
    transition: notes.some((n) => n.transition),
  }
}
function hinglishClause(sentence, vocab) {
  const items = read(sentence, vocab)
  if (!items.length) return null
  const roles = items.map((x) => x.role || (x.en !== undefined ? 'EN' : 'UNK'))
  const stressed = items.some((x) => STRESS_ROLES.has(x.role)) || /\b(?:important|exam)\b/i.test(sentence)
  const has = (r) => roles.includes(r)
  const idx = (r, from = 0) => roles.indexOf(r, from)
  // Announcements: "aaj hum X padhenge", "aaj ka topic hai X", "ab hum X ki baat karenge".
  let announce = null
  if ((has('TODAY') || has('NOW') || has('NEXT')) && !has('MEANS') && !has('CALL') && !has('SAY') && !has('IF')) {
    // Only what follows "aaj/ab/next" can be the topic.
    const marker = Math.min(...['TODAY', 'NOW', 'NEXT'].map((r) => idx(r)).filter((i) => i >= 0))
    const after = items.slice(marker + 1)
    const topicAt = after.findIndex((x) => x.en && /^topic$/i.test(x.en))
    let span
    if (topicAt >= 0) span = after.slice(topicAt + 1)
    else if (after.some((x) => x.role === 'STUDY' || x.role === 'TALK')) {
      const v = after.findIndex((x) => x.role === 'STUDY' || x.role === 'TALK')
      const tail = after.slice(v + 1)
      span = englishWords(tail) >= 1 ? tail : after.slice(0, v)
    }
    if (span) {
      const t = render(span.filter((x) => !['TODAY', 'NOW', 'NEXT', 'COP', 'PRON', 'FILL', 'POSS', 'ABOUT'].includes(x.role) || x.role === 'POSS'))
      const words = t.replace(/^(?:of|the)\s+/i, '').split(' ')
      // "inertia ki inertia ka …": stop where the topic word repeats.
      const cut = words.findIndex((w, i) => i > 0 && words.slice(0, i).some((x) => x.toLowerCase().replace(/'s$/, '') === w.toLowerCase().replace(/'s$/, '')))
      const topic = (cut > 0 ? words.slice(0, cut) : words).join(' ').replace(/'s$/, '')
      if (englishWords(span) >= 1 && topic.split(' ').length <= 8) announce = topic
    }
  }
  const transition = !!announce && (has('NOW') || has('NEXT'))
  if (announce) return { text: null, stressed, announce, transition }
  const keep = items.filter((x) => !STRESS_ROLES.has(x.role) && !(x.role === 'NOT' && false))
  const kRoles = keep.map((x) => x.role || (x.en !== undefined ? 'EN' : 'UNK'))
  const kIdx = (r, from = 0) => kRoles.indexOf(r, from)
  const span = (a, b) => keep.slice(a, b)
  let note = null,
    kind = 'point',
    term
  // "X ka matlab Y hai" / "X yani Y" → X: Y
  if (kIdx('MEANS') > 0) {
    const m = kIdx('MEANS')
    const left = span(0, m).filter((x) => x.role !== 'POSS')
    const a = render(left),
      b = render(span(m + 1))
    if (a && b && englishWords(span(m + 1)) >= 1) [note, kind, term] = [a + ': ' + b, 'definition', a]
  }
  // "X ko Y kehte hain" → Y: X
  if (!note && kIdx('DAT') > 0 && kIdx('CALL') > kIdx('DAT')) {
    const d = kIdx('DAT'),
      c = kIdx('CALL')
    const a = render(span(0, d)),
      b = render(span(d + 1, c))
    // "push ya pull ko force kehte hain": the shorter side, without operators, is the term.
    const weight = (x) => x.split(' ').length + (/[×=+/−]/.test(x) ? 5 : 0)
    if (a && b) {
      const [t, m] = weight(b) <= weight(a) ? [b, a] : [a, b]
      ;[note, kind, term] = [t + ': ' + m, 'definition', t]
    }
  }
  // "X kehta hai ki Y" → X: Y
  if (!note && kIdx('SAY') > 0) {
    const s = kIdx('SAY')
    let rest = s + 1
    while (rest < keep.length && ['COP', 'POSS'].includes(kRoles[rest])) rest++ // "hai ki"
    const a = render(span(0, s)),
      b = hinglishBody(span(rest))
    if (a && b) note = a + ': ' + b
  }
  // "agar X toh Y" → X ⇒ Y
  if (!note && (kRoles[0] === 'IF' || kIdx('IF') === 1) && kIdx('THEN') > kIdx('IF') + 1) {
    const a = hinglishBody(span(kIdx('IF') + 1, kIdx('THEN'))),
      b = hinglishBody(span(kIdx('THEN') + 1))
    if (a && b) [note, kind] = [a + ' ⇒ ' + b, 'cause']
  }
  // "X kyunki Y" → X — because Y; "isliye X" → ∴ X
  if (!note && kIdx('BECAUSE') > 0) {
    const a = hinglishBody(span(0, kIdx('BECAUSE'))),
      b = hinglishBody(span(kIdx('BECAUSE') + 1)) || render(span(kIdx('BECAUSE') + 1).filter((x) => !(x.role && DROP_ROLES.has(x.role))))
    // Short clauses on both sides are a cause and its effect, drawn as an arrow.
    if (a && b && a.split(' ').length <= 6 && b.split(' ').length <= 6 && !/^has\b/.test(b)) return finishNote(b + ' → ' + a, 'cause', { from: b, to: a })
    if (a && b) [note, kind] = [a + ' — because ' + b, 'reason']
  }
  if (!note && kIdx('SO') >= 0) {
    const before = hinglishBody(span(0, kIdx('SO'))),
      after = hinglishBody(span(kIdx('SO') + 1))
    if (before && after) [note, kind] = [before + ' → ' + after, 'cause']
    else if (after) note = '∴ ' + after
  }
  if (!note) note = hinglishBody(keep)
  return finishNote(note, kind, { term })
  function finishNote(note, kind, extra) {
  if (!note) return { text: null, stressed, announce, transition }
  note = note.replace(/\s+([:,])/g, '$1').replace(/\s{2,}/g, ' ').trim()
  // A note needs real content: at least two English words that aren't just symbols.
  if (englishWords(keep) < 2 || note.split(' ').length < 2) return { text: null, stressed, announce, transition }
  return { text: note.charAt(0).toUpperCase() + note.slice(1), kind, stressed, announce, transition, ...extra }
  }
}

// The body of a clause: "X badhta hai toh Y badhta hai", "X Y ke barabar hai", "X ek vector hai".
function hinglishBody(items) {
  const roles = items.map((x) => x.role || (x.en !== undefined ? 'EN' : 'UNK'))
  // Two changes linked: "X ↑ (toh) Y ↑"
  const inc = roles.map((r, i) => (r === 'INC' || r === 'DEC' ? i : -1)).filter((i) => i >= 0)
  if (inc.length >= 2) {
    const a = render(items.slice(0, inc[0])),
      b = render(items.slice(inc[0] + 1, inc[1]).filter((x) => x.role !== 'THEN'))
    if (a && b) return a + ' ' + (roles[inc[0]] === 'INC' ? '↑' : '↓') + ' → ' + b + ' ' + (roles[inc[1]] === 'INC' ? '↑' : '↓')
  }
  // "X Y ke barabar hai" → X = Y
  const eq = roles.indexOf('EQ')
  if (eq > 0) {
    const before = items.slice(0, eq).filter((x) => x.role !== 'POSS')
    // The left side is the first noun group; the rest is what it equals.
    // "force mass into acceleration (ke barabar)": the left side ends just before the
    // first operand of the first operator; otherwise it is the first noun group.
    const op = before.findIndex((x) => ['TIMES', 'PLUS', 'MINUS', 'OVER'].includes(x.role))
    const firstHindi = before.findIndex((x, i) => i > 0 && x.en === undefined)
    let cut = op > 1 ? op - 1 : firstHindi > 0 ? firstHindi : 1
    const left = render(before.slice(0, cut)),
      right = render(before.slice(cut))
    if (left && right) return left + ' = ' + right
  }
  // "X ek Y hai" → "X — Y"
  const art = roles.indexOf('ART')
  if (art > 0 && roles.slice(0, art).every((r) => r === 'EN') && roles.slice(art + 1).some((r) => r === 'EN')) {
    const a = render(items.slice(0, art)),
      b = render(items.slice(art + 1).filter((x) => !(x.role && DROP_ROLES.has(x.role))))
    if (a && b) return a + ' — ' + b
  }
  // "force ka SI unit newton hai" → "SI unit of force: newton"
  const poss = roles.indexOf('POSS')
  const cop = roles.lastIndexOf('COP')
  if (poss > 0 && cop === roles.length - 1 && roles.slice(0, poss).every((r) => r === 'EN') && roles.slice(poss + 1, cop).every((r) => r === 'EN') && cop - poss - 1 >= 2) {
    const owner = render(items.slice(0, poss)),
      head = render(items.slice(poss + 1, cop - 1)),
      value = render(items.slice(cop - 1, cop))
    return head + ' of ' + owner + ': ' + value
  }
  // "iski direction hoti hai" → "has direction"
  if (items[0]?.role === 'PRON' && /^(?:iski|iska|iske|uski|uska|uske|इसकी|इसका|इसके|उसकी|उसका|उसके)$/i.test(items[0].w) && roles.slice(1).filter((r) => r === 'EN').length >= 1) {
    const t = render(items.slice(1).filter((x) => !(x.role && DROP_ROLES.has(x.role))))
    if (t) return 'has ' + t
  }
  // A plain statement: drop grammar, keep English content in order.
  const text = render(items.filter((x) => !(x.role && DROP_ROLES.has(x.role))))
  return text && (text.split(' ').length >= 2 || items.some((x) => x.role === 'PRON' && /^(?:iski|iska|uski|uska)$/i.test(x.w))) ? text : null
}

// Split Hindi speech without punctuation at Hindi sentence ends and discourse markers.
// Sentence ends: a copula closes a statement; a future verb ("padhenge") often comes
// before its object in speech, so it only closes a sentence when a new clause starts.
const ENDERS = /^(?:hai|hain|tha|thi|the|hoga|hogi|honge|chahiye|hua|gaya|gayi|है|हैं|था|थी|थे|होगा|होगी|चाहिए|गया|गयी|गई)$/i
const SOFT_ENDERS = /^(?:karenge|padhenge|dekhenge|samjhenge|करेंगे|पढ़ेंगे|देखेंगे|समझेंगे|aaya|आया)$/i
const STARTERS = /^(?:toh|to|ab|achha|acha|accha|dekho|agar|isliye|lekin|chalo|aur|matlab|yani|jaise|तो|अब|अच्छा|देखो|अगर|इसलिए|लेकिन|चलो|मतलब|यानी|जैसे|okay|ok|so|now)$/i
export function hindiSplit(words, min = 5, max = 30) {
  const out = []
  let cur = []
  for (let i = 0; i < words.length; i++) {
    const w = words[i].w.replace(/[^\p{L}\p{N}]/gu, '')
    cur.push(words[i])
    const next = (words[i + 1]?.w || '').replace(/[^\p{L}\p{N}]/gu, '')
    const nextIsClause = !next || STARTERS.test(next)
    // "…inertia ki | inertia ka matlab…": a topic word said again starts a new sentence.
    const repeats = next && next.length > 2 && cur.slice(-3).some((t) => t.w.replace(/[^\p{L}\p{N}]/gu, '') === next)
    const end =
      /[।?!.]$/.test(words[i].w) ||
      (cur.length >= min && ENDERS.test(w) && !/^(?:ki|ke|ka|kya|na|ना|कि|की|के|का|kyunki|क्योंकि)$/i.test(next)) ||
      (cur.length >= 3 && SOFT_ENDERS.test(w) && nextIsClause) ||
      (cur.length >= 3 && repeats)
    if (end || cur.length >= max || (cur.length >= min && STARTERS.test(next) && words[i + 1]?.gap > 0.6)) {
      out.push(cur)
      cur = []
    }
  }
  if (cur.length) out.push(cur)
  return out
}

// Sentence boundaries for unpunctuated Hindi captions, chosen by meaning: try the
// ways to cut a stretch of speech and keep the one whose pieces read as the
// clearest notes (definitions, causes, equations, announcements).
const STRUCTURED = new Set(['definition', 'cause', 'reason'])
function pieceScore(words, vocab) {
  const text = words.map((t) => t.w).join(' ')
  const memo = vocab?.scores?.get(text)
  if (memo !== undefined) return memo
  const value = scorePiece(text, words, vocab)
  if (vocab?.scores) {
    if (vocab.scores.size > 200000) vocab.scores.clear()
    vocab.scores.set(text, value)
  }
  return value
}
function scorePiece(text, words, vocab) {
  const r = hinglishClause(text, vocab)
  const items = read(text, vocab)
  const en = englishWords(items)
  // Reward pieces that turn more of what was said into a clear note; splitting
  // a statement into fragments should never pay.
  let v = -0.6
  if (r.announce) v += 4
  else if (r.text) {
    const structured = STRUCTURED.has(r.kind) || /[=:⇒→]/.test(r.text)
    v += (structured ? 2 + 0.35 * en : 0.2 * en - 0.3) - (r.text.split(' ').length > 18 ? 1 : 0)
  } else v += en === 0 ? 0.1 : -1 - 0.3 * en
  // One statement per piece. Count verb groups ("badhta hai", "karta hai", "kehta
  // hai"); "kehta hai ki", "agar … toh" and "kyunki" join two clauses legitimately.
  const VERBAL = new Set(['COP', 'STAY', 'DO', 'INC', 'DEC', 'CALL', 'SAY'])
  let groups = 0
  items.forEach((x, i) => {
    if (VERBAL.has(x.role) && !VERBAL.has(items[i - 1]?.role)) groups++
  })
  const joins = items.filter((x) => ['SAY', 'IF', 'BECAUSE', 'SO'].includes(x.role)).length
  const links = items.filter((x) => ['MEANS', 'IF', 'BECAUSE', 'SO'].includes(x.role)).length
  v -= 2 * Math.max(0, groups - 1 - Math.min(1, joins)) + 1.5 * Math.max(0, links - 1)
  if (r.term && r.term.split(' ').length > 3) v -= 1.5
  // A sentence can't begin with "ka/ke/of/or/hai" or end on "ka/ke/of/aur/agar".
  const BAD_START = new Set(['POSS', 'OF', 'OR', 'AND', 'AND2', 'COP', 'STAY', 'DO', 'LOC', 'ABL', 'FOR', 'DAT', 'EQ', 'TIMES', 'OVER', 'PLUS', 'MINUS', 'CALL', 'TO'])
  const BAD_END = new Set(['POSS', 'OF', 'OR', 'AND', 'AND2', 'DAT', 'IF', 'BECAUSE', 'MEANS', 'ART', 'TIMES', 'OVER', 'PLUS', 'MINUS', 'TO', 'SO'])
  if (BAD_START.has(items[0]?.role)) v -= 2.5
  if (BAD_END.has(items.at(-1)?.role) && !(r.announce && items.at(-1).role === 'POSS')) v -= 2.5
  // "law newton's second law: …" — a word said twice before the colon means a bad cut.
  if (r.text && r.text.includes(':')) {
    const head = r.text.split(':')[0].toLowerCase().replace(/'s\b/g, '').split(/\s+/)
    if (new Set(head).size < head.length) v -= 1.5
  }
  // Hindi is verb-final: nouns after the last verb usually begin the next sentence
  // (except "ka matlab hota hai X", "kehta hai ki X" and announcements).
  let lastVerb = -1
  items.forEach((x, i) => {
    if (['COP', 'STAY', 'INC', 'DEC', 'CALL', 'DO'].includes(x.role)) lastVerb = i
  })
  if (lastVerb >= 0 && !r.announce && !items.some((x) => ['MEANS', 'SAY', 'STUDY', 'TALK'].includes(x.role))) {
    const trailing = items.slice(lastVerb + 1).filter((x) => x.en !== undefined && !x.sym).length
    v -= 1.5 * Math.min(2, trailing)
  }
  // "ab hum X padhenge" opens a new piece; it never sits in the middle of one.
  const marker = items.findIndex((x) => ['NOW', 'TODAY', 'NEXT'].includes(x.role))
  if (marker > 1 && items.slice(marker).some((x) => ['STUDY', 'TALK'].includes(x.role))) v -= 3
  const last = words.at(-1).w.replace(/[^\p{L}\p{N}]/gu, '')
  if (ENDERS.test(last) || SOFT_ENDERS.test(last)) v += 0.4
  if (STARTERS.test(words[0].w.replace(/[^\p{L}\p{N}]/gu, ''))) v += 0.3
  return v
}
export function segmentHindi(words, vocab, { min = 2, max = 18, window = 160 } = {}) {
  const out = []
  // Work in windows so very long turns stay fast; cut each window where it reads best.
  for (let start = 0; start < words.length; ) {
    const part = words.slice(start, start + window)
    const n = part.length
    const best = new Array(n + 1).fill(-Infinity)
    const from = new Array(n + 1).fill(0)
    best[0] = 0
    for (let i = 1; i <= n; i++)
      for (let j = Math.max(0, i - max); j <= i - Math.min(min, i); j++) {
        if (best[j] === -Infinity) continue
        const v = best[j] + pieceScore(part.slice(j, i), vocab)
        if (v > best[i]) {
          best[i] = v
          from[i] = j
        }
      }
    const cuts = []
    for (let i = n; i > 0; i = from[i]) cuts.unshift([from[i], i])
    // Keep the last piece of a window open unless this is the end of the turn.
    const done = start + window >= words.length ? cuts : cuts.slice(0, -1)
    for (const [a, b] of done) out.push(part.slice(a, b))
    start += done.length ? done.at(-1)[1] : n
  }
  return out
}

// A short Hindi or Hinglish phrase (a video title) in English: "Newton ke niyam" → "Newton's law".
export function englishPhrase(text, vocab = makeVocab()) {
  // Names keep their capitals so possessives read "Newton's".
  const items = read(text, vocab).map((x) => {
    if (x.en === undefined) return x
    const name = NAMES.find((n) => n.toLowerCase() === x.en.toLowerCase())
    return name ? { ...x, en: name } : x
  })
  return render(items.filter((x) => !x.role || !['FILL', 'PRON', 'COP', 'Q'].includes(x.role)))
}
