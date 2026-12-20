// Theme metadata is stored on the notebook heading. Never interpolate lecture
// text into CSS or SVG. Fallback uses the existing pencil and paper treatment.
const rules = {
  physics: [
    'Physics',
    '#204c88',
    '#e7f3ff',
    '#95cdfb',
    'blue',
    '↗',
    /\b(?:force|velocity|acceleration|gravity|newton|mechanics|momentum|projectile|friction|kinetic|voltage|magnetism|photon|optics)\b|त्वरण|गुरुत्वाकर्षण|वेग/gi,
    '<path d="M9 51H86M13 57V11M13 51Q45 -25 82 50" stroke-dasharray="4 4"/><circle cx="44" cy="14" r="7" fill="ACCENT"/><path d="M48 11L77 6L69 3M77 6L71 12"/>',
  ],
  thermal: [
    'Thermodynamics',
    '#94451f',
    '#fff2dd',
    '#ffbf78',
    'yellow',
    '♨',
    /\b(?:entropy|thermodynamics|thermodynamic|enthalpy|isothermal|adiabatic|carnot|ideal gas|heat engine|heat capacity|reversible expansion)\b|ऊष्मागतिकी/gi,
    '<path d="M26 12v36h40V12M21 16h50v8H21zM44 16V4h5v12" fill="ACCENT"/><path d="M36 59q-5-4 0-8m10 8q-5-4 0-8m10 8q-5-4 0-8M75 33V9l-4 6m4-6 4 6"/><circle cx="37" cy="34" r="2"/><circle cx="55" cy="40" r="2"/>',
  ],
  biology: [
    'Biology',
    '#196149',
    '#e7f6e9',
    '#92dab1',
    'green',
    '❧',
    /\b(?:biology|cell[s]?|cellular|dna|rna|ribosome[s]?|protein[s]?|chlorophyll|chloroplasts?|genetic|photosynthesis|mitochondri\w*|organism[s]?|ecosystem[s]?|enzymes?|membrane)\b|प्रकाश संश्लेषण|कोशिका/gi,
    '<path d="M20 46Q8 12 74 6Q75 58 20 46Z" fill="ACCENT"/><path d="M10 56Q27 33 63 15M29 37L32 22M42 29L58 33M29 37l15 4"/>',
  ],
  chemistry: [
    'Chemistry',
    '#6a3899',
    '#f4ebff',
    '#d1abfb',
    'purple',
    '⚗',
    /\b(?:chemistry|molecules?|molarity|moles?|acid|base pair|equilibrium|oxidation|reduction reaction|stoichiometry|catalyst|ionic|covalent|reactants?|titration|ph)\b|⇌|रसायन/gi,
    '<path d="M32 6h23M36 6v19L19 50q-3 7 6 7h38q7 0 3-8L51 25V6"/><path d="M29 36q9-5 16 0t13 0l10 16q1 5-6 5H24q-8 0-4-7Z" fill="ACCENT"/><circle cx="66" cy="16" r="5"/><circle cx="75" cy="6" r="3"/>',
  ],
  math: [
    'Mathematics',
    '#384990',
    '#eeefff',
    '#b2baf9',
    'blue',
    '∑',
    /\b(?:calculus|derivative|integral|probability|theorem|matrix|algebra|eigenvalue|vector space|function of x|gradient|polynomial|geometry|quadratic|trigonometry)\b|गणित|अवकलन/gi,
    '<path d="M6 43H84m-6-5 6 5-6 5M38 55V6l-5 6m5-6 5 6"/><path d="M10 6Q39 102 76 5" stroke-width="4" stroke="ACCENT"/><circle cx="56" cy="43" r="3"/>',
  ],
  computing: [
    'Computer science',
    '#165b72',
    '#e0f7f9',
    '#82dde0',
    'blue',
    '⌘',
    /\b(?:binary search|algorithm[s]?|recursion|compiler|database|runtime|arrays?|programming|sorting|linked list|data structure|javascript|python)\b/gi,
    '<rect x="10" y="6" width="72" height="44" rx="7" fill="ACCENT"/><path d="M31 20l-9 8 9 8m28-16 10 8-10 8M49 15L41 40M44 50v7m-14 0h30"/>',
  ],
  history: [
    'History',
    '#81462b',
    '#fbefdf',
    '#efbd87',
    'yellow',
    '✦',
    /\b(?:dynasty|historian[s]?|empire|revolution|colonial|independence|treaty|medieval|civilization|archaeology|world war)\b|इतिहास/gi,
    '<path d="M9 21L45 4l37 17ZM12 50h67v6H12Z" fill="ACCENT"/><path d="M18 26v20m8-20v20m15-20v20m8-20v20m15-20v20m8-20v20"/>',
  ],
  economics: [
    'Economics',
    '#246047',
    '#e3f4ee',
    '#86d8bf',
    'green',
    '↗',
    /\b(?:economics|inflation|elasticity|monetary|demand|supply curve|marginal cost|gdp|fiscal|interest rates?)\b/gi,
    '<path d="M9 5V55H85"/><path d="M18 47L68 10M18 10L68 47"/><circle cx="43" cy="29" r="6" fill="ACCENT"/>',
  ],
}
const fallback = ['Lecture', '#165747', '#eef7ef', '#ffdf78', 'blue', '💡']
export function themeFor(id) {
  const [label, ink, base, accent, tone, icon] = Object.hasOwn(rules, id) ? rules[id] : fallback
  return { label, ink, base, accent, tone, icon }
}
export function topicOf(value, previous = 'general') {
  let best = 0,
    topic = previous
  for (const [key, rule] of Object.entries(rules)) {
    const matches = new Set(value.toLowerCase().match(rule[6]) || [])
    const score = matches.size + (key === 'thermal' && matches.size ? 1 : 0)
    if (score > best || (score && score === best && key === previous)) {
      best = score
      topic = key
    }
  }
  return topic
}
export const topicCSS = Object.entries(rules)
  .map(([key, [label, ink, base, accent, , , , art]]) => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 92 64" stroke="' +
      ink +
      '" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" fill="none">' +
      art.replaceAll('ACCENT', accent) +
      '</svg>'
    const h = 'h2[data-lecture="' + key + '"]'
    return `${h}{color:${ink}!important;background:${base} url("data:image/svg+xml,${encodeURIComponent(svg)}") right 14px center/76px auto no-repeat;border-radius:14px 22px 13px 19px;padding:18px 92px 18px 19px!important;border-bottom:3px solid ${accent};line-height:1.15;overflow-wrap:anywhere}
${h}::before{content:"${label}";display:block;letter-spacing:1.6px;text-transform:uppercase;font:700 11px system-ui;margin-bottom:7px}
${h} time{color:${ink};opacity:.82}
@media(max-width:500px){${h}{font-size:1.4em;background-size:52px;padding-right:68px!important}}`
  })
  .join('\n')

export function decorate(nodes, topic) {
  if (topic === 'general') return nodes
  const theme = themeFor(topic)
  function visit(n) {
    if (n.type === 'heading' && n.attrs.level === 2) n.attrs.lectureTopic = topic
    if (n.type === 'callout' && n.attrs.emoji === '💡')
      Object.assign(n.attrs, { tone: theme.tone, emoji: theme.icon })
    for (const m of n.marks || []) if (m.type === 'highlight') m.attrs.color = theme.accent + '99'
    n.content?.forEach(visit)
  }
  nodes.forEach(visit)
  return nodes
}
