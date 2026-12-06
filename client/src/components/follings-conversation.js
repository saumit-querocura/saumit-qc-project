// The Follings use authored dialogue and a tiny local conversation state.
// Only Home's coarse activity signals enter the director; it cannot read work.
export const FOLLINGS_LABEL = 'The Follings';
export const choices = [
  { id: 'start', label: 'A small next step' },
  { id: 'laugh', label: 'Make me laugh' },
  { id: 'quiet', label: 'Quiet company' },
  { id: 'story', label: 'Tell me a story' },
  { id: 'idea', label: 'Spark an idea' },
  { id: 'team', label: 'Talk teamwork' },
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

// Each Folling has its own contribution to the same topic. The second
// response adds or challenges something instead of restarting the conversation.
const wider = {
  story: {
    orbit: ['Once a lost moon borrowed my orbit. It turned out it just wanted someone to walk it home.', 'I like the part where it didn’t have to find its way alone.'],
    sprig: ['I grew a doorway out of two bent stems. Every morning a new visitor fits through it.', 'My version ends with everyone bringing a seed for the next visitor.'],
    pip: ['I found a letter addressed “To whoever needs this.” Inside was a map to the nearest warm sofa.', 'I delivered the letter again the next day. It never seemed to run out of recipients.'],
    stack: ['I found a book with no last page. We wrote five endings and argued about which one to leave in.', 'The margins still have the other endings. Nothing good had to get thrown away.'],
    comet: ['I chased a bright speck across the room. It was sunlight from the window, and it beat me to the sofa.', 'Maybe the speck wanted to race too. I’m insisting it was a fair match.'],
  },
  idea: {
    orbit: ['Look at the same idea from somewhere else. What would you change if the audience were a friend, not an expert?', 'Try the opposite angle as well. Sometimes the simplest version is hiding on the back.'],
    sprig: ['Keep a part that feels alive, cut the rest for now, and see what grows back.', 'Keep the cuttings somewhere. A piece that doesn’t fit here might grow into its own idea.'],
    pip: ['Describe the idea in one sentence you could send to a friend. Where do you want them to ask “how”?', 'Try reading your note out loud. If they’d need three follow-ups, choose the one that matters most.'],
    stack: ['Take two ideas that almost work and borrow one thing from each. Test that combination first.', 'Keep a note of what each half is doing. If one part doesn’t help, take it out.'],
    comet: ['Make the silly version first. Then keep the one part that would be fun even if nobody laughed.', 'Give yourself one small try, not a grand plan. You’ll get a better idea from the attempt.'],
  },
  team: {
    orbit: ['Before you divide the work, agree where you want to end up. Five good routes don’t help if they lead to five places.', 'Name who makes the next call as well. Everyone can help without everyone having to decide.'],
    sprig: ['If someone is stuck, ask what would make the next step easier. “Need anything?” is harder to answer.', 'Leave them space to say no. The help only works if it fits what they actually need.'],
    pip: ['A good handoff has three pieces: what’s ready, what’s missing, and who has it next.', 'I’d add one question: when do you need to hear back? Don’t make the other person guess.'],
    stack: ['Write down the decision in one place. A chat remembers the debate better than it remembers the answer.', 'Include why you chose it. That makes it easier to know when you should change your mind.'],
    comet: ['At the end, name something someone else did that helped. “Great job, everyone” loses the good details.', 'Notice the quiet saves too. The person who caught a mistake might never mention it.'],
  },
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
  stories: {
    topic: 'story',
    beats: [
      ['pip', 'I found a letter addressed “To whoever needs this.” Do I deliver it to everyone?'],
      ['stack', 'Start with the person on the sofa. Every good story needs someone to open it.'],
      ['comet', 'Can we take turns making up what’s inside? I vote for a tiny house key.'],
    ],
  },
  ideas: {
    topic: 'idea',
    beats: [
      ['comet', 'I want to make a lantern that changes colour when you get an idea.'],
      ['orbit', 'How would it know? Mine usually look like I’m staring at a wall.'],
      ['comet', 'Good point. What if it just helps you notice the ideas you already have?'],
    ],
  },
  teamwork: {
    topic: 'team',
    beats: [
      ['stack', 'Who’s moving the shelf? I have three notes saying “we”.'],
      ['pip', 'I’ll move it. Can you label where it goes so I don’t bring it right back?'],
      ['sprig', 'And I’ll move the plants first. That sounds like a plan the shelf can survive.'],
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
  const order = hasDue ? ['start', 'bookmark', 'teamwork', 'quiet', 'leaf', 'stories', 'ideas', ...(hasProgress ? ['progress'] : [])]
    : hasProgress ? ['progress', 'leaf', 'bookmark', 'ideas', 'quiet', 'teamwork', 'stories', 'start']
      : ['leaf', 'bookmark', 'stories', 'ideas', 'quiet', 'teamwork', 'start'];
  return order[(order.indexOf(previous) + 1) % order.length];
}

export function follingsBeat(scene, index) {
  const entry = scenes[scene];
  const [character, words] = entry.beats[index];
  const listener = index === 0 ? entry.beats[1][0] : index === 1 ? entry.beats[0][0] : null;
  return { character, words, listener, topic: entry.topic };
}

// A second visit sounds like another encounter, not the same recorded greeting.
const returnGreetings = {
  orbit: ['Oh, you’re back. I’d offer you a seat, but mine keeps going round.', 'I kept this little corner of the orbit warm.'],
  sprig: ['I turned my best leaf toward you. It does that when it’s pleased.', 'Stay a second. The light’s especially nice here.'],
  pip: ['I had a hello in my satchel. Hang on… there it is!', 'No delivery this time. I just wanted to wave.'],
  stack: ['I’ve marked my page. You’ve got my full attention.', 'I was reading the same line twice. A hello is much better.'],
  comet: ['I tried a tiny hop instead of a grand entrance. Did it count?', 'Hello again! I nearly kept both feet on the ground that time.'],
};

export function talkToFolling(character, topic = null, visits = 0) {
  const words = !topic && visits > 0 && returnGreetings[character]
    ? returnGreetings[character][(visits - 1) % returnGreetings[character].length]
    : wider[topic]?.[character][0] ?? voices[character][topic || 'hello'];
  return { character, topic, words, peer: peers[character][topic === 'laugh' ? 1 : 0] };
}

const asides = {
  orbit: 'Scoot over a little. There’s room for one more in this orbit.',
  sprig: 'I saved you the spot with the best light.',
  pip: 'Oh, hi! I was halfway through delivering a biscuit. It got complicated.',
  stack: 'Come sit. I’ll put the book down for a minute.',
  comet: 'Hi! I was just trying to see how quietly I could land.',
};

export function askFollingsPeer(reply) {
  return { character: reply.peer, topic: reply.topic, words: wider[reply.topic]?.[reply.peer][1] ?? follow[reply.peer]?.[reply.topic] ?? asides[reply.peer], peer: null };
}
