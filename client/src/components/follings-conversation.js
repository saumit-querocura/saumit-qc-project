// The Follings use authored dialogue and a tiny local conversation state.
// Only Home's coarse activity signals enter the director; it cannot read work.
export const FOLLINGS_LABEL = 'The Follings';
export const choices = [
  { id: 'start', label: 'A small next step' },
  { id: 'laugh', label: 'Make me laugh' },
  { id: 'quiet', label: 'Quiet company' },
];

const voices = {
  orbit: {
    hello: 'Come float with me. Things look a little different one orbit up.',
    start: 'Pick the thing that would make the rest of the day easier. Circle that one first.',
    laugh: 'I waved at the moon. It’s been taking its time to wave back.',
    quiet: 'We can be quiet together. I’m quite good at going around in silence.',
  },
  sprig: {
    hello: 'You’re welcome in my patch of sun. We can share it.',
    start: 'Make the first step small enough to grow on its own. Open the thing. That counts as planting it.',
    laugh: 'I planted patience. I’ve dug it up three times to see if it’s ready.',
    quiet: 'I’ll sit beside you. Growing is mostly quieter than people think.',
  },
  pip: {
    hello: 'Delivery for you. No signature required unless you feel like talking.',
    start: 'What could you send, ask, or hand off in one message? Get that parcel moving first.',
    laugh: 'I delivered a parcel to myself. Five stars for the courier, obviously.',
    quiet: 'I’ll put the parcels down. No rush. The floor’s exceptionally reliable.',
  },
  stack: {
    hello: 'I saved you a seat and the good page. The seat’s not a metaphor.',
    start: 'Write one line that starts “Done means…” If it turns into a paragraph, narrow it down.',
    laugh: 'Pelliko told me to think outside the box. It was a very well-organised box.',
    quiet: 'I can read here while you do your thing. We don’t have to fill the silence.',
  },
  comet: {
    hello: 'Oh, hey! I was practising my calm entrance. This is it.',
    start: 'Try the smallest bit you can finish in five minutes. That’s a launch, not a promise to fly all day.',
    laugh: 'I can cartwheel without hands. Brackit says that’s called falling.',
    quiet: 'I’ll trade the big sparkles for a little glow. Much better for sitting still.',
  },
};

const peers = {
  orbit: ['sprig', 'comet'],
  sprig: ['stack', 'orbit'],
  pip: ['stack', 'comet'],
  stack: ['pip', 'sprig'],
  comet: ['orbit', 'pip'],
};
const follow = {
  orbit: { start: 'And leave a little space around that step. Not everything has to fit in the same orbit.', laugh: 'For the record, I thought it was funny on the way down.', quiet: 'I’ll make a slow lap. No need to follow.' },
  sprig: { start: 'If even that feels big, take the first minute. A seed is already doing something.', laugh: 'I laughed quietly so the seedlings wouldn’t think it was spring.', quiet: 'I’ll keep the sunny side of the seat warm.' },
  pip: { start: 'If the first step needs someone else, tell them what you need. A parcel needs an address.', laugh: 'I’m sending that joke straight back with a “fragile” sticker.', quiet: 'I’ll leave the next hello by the door instead of ringing.' },
  stack: { start: 'Good. Put the rest on another page. A short plan is allowed to stay short.', laugh: 'I’m entering that under “unlikely, but regrettably plausible.”', quiet: 'I’ll turn the pages gently.' },
  comet: { start: 'The minute you start, you’re allowed to have a little victory. I’m very strict about that.', laugh: 'I’m laughing so hard my sparkles are coming out sideways.', quiet: 'One little star, no fireworks. I can do that.' },
};

const scenes = {
  leaf: {
    topic: null,
    beats: [
      ['orbit', 'Mimri, your leaf is tickling my orbit. Does it do that on purpose?'],
      ['sprig', 'Only when it likes someone. It’s been suspiciously polite to Brackit.'],
      ['stack', 'I’ve been asked to keep the leaf’s confidence. Come sit with us?'],
    ],
  },
  bookmark: {
    topic: 'laugh',
    beats: [
      ['pip', 'Brackit, one emergency bookmark. Delivered warm, as requested.'],
      ['stack', 'Pelliko, that’s a biscuit. I did not request crumbs between pages.'],
      ['pip', 'Then I’ll hold your place. Want half while I’m here?'],
    ],
  },
  start: {
    topic: 'start',
    beats: [
      ['stack', 'A busy day doesn’t need a long plan. Which piece can we finish first?'],
      ['comet', 'The little one! Nobody ever said a launch had to be impressive.'],
      ['pip', 'If someone else is waiting on it, that’s the parcel I’d send first. Want a hand getting started?'],
    ],
  },
  progress: {
    topic: null,
    beats: [
      ['comet', 'Something moved forward! Can we do the small victory lap?'],
      ['orbit', 'One lap. The point is to notice, not to give ourselves another job.'],
      ['sprig', 'Let’s leave a little room to enjoy it. You don’t have to rush straight into the next thing.'],
    ],
  },
  quiet: {
    topic: 'quiet',
    beats: [
      ['sprig', 'Brackit, what’s the word for sitting together and not talking?'],
      ['stack', 'Company. Though you’re doing a rather talkative version of it.'],
      ['sprig', 'I’ll practise. There’s a spot beside us if you’d like it.'],
    ],
  },
};

export function nextFollingsScene(previous, { hasDue = false, hasProgress = false } = {}) {
  const order = hasDue ? ['start', 'bookmark', 'quiet', 'leaf', ...(hasProgress ? ['progress'] : [])]
    : hasProgress ? ['progress', 'leaf', 'bookmark', 'quiet', 'start']
      : ['leaf', 'bookmark', 'quiet', 'start'];
  return order[(order.indexOf(previous) + 1) % order.length];
}

export function follingsBeat(scene, index) {
  const entry = scenes[scene];
  const [character, words] = entry.beats[index];
  const listener = index === 0 ? entry.beats[1][0] : index === 1 ? entry.beats[0][0] : null;
  return { character, words, listener, topic: entry.topic };
}

export function talkToFolling(character, topic = null) {
  return { character, topic, words: voices[character][topic || 'hello'], peer: peers[character][topic === 'laugh' ? 1 : 0] };
}

export function askFollingsPeer(reply) {
  return { character: reply.peer, topic: reply.topic, words: follow[reply.peer][reply.topic], peer: null };
}
