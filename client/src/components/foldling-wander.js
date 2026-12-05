// These little remarks describe a room's purpose, never its private content.
const ROOM_LINES = {
  home: ['Home base! I brought a tiny wave.', 'I found the sunny spot.', 'Can I sit here a minute?'],
  myday: ['Room for one small win.', 'A little breathing room, please.', 'One thing, then a stretch.'],
  my: ['Little steps count too.', 'I vote for a tiny first step.', 'Look at us, getting things done.'],
  all: ['A tiny wave from the board.', 'I’m only here to cheer.', 'Good work takes shape.'],
  project: ['Things are taking shape!', 'Little pieces, big picture.', 'We’re making something here.'],
  inbox: ['A wave, not another reminder.', 'I brought a tiny hello.', 'Just passing through!'],
  messages: ['A wave from this side.', 'Every chat starts somewhere.', 'Can you see my tiny wave?'],
  events: ['I pencilled in snack time.', 'Time for a tiny stretch?', 'Leave room between orbits.'],
  files: ['I have a soft spot for paper.', 'I promise not to dog-ear it.', 'Filing under: very nice.'],
  notebooks: ['A fresh page! My favourite.', 'Doodles welcome, right?', 'I brought a tiny pencil.'],
  dashboard: ['I like the little milestones.', 'Tiny progress adds up.', 'Look how far we’ve come.'],
  achievements: ['Little wins leave trails.', 'Tiny cheer incoming!', 'Even sparks deserve a moment.'],
  delegated: ['Good things travel in teams.', 'A little cheer for teamwork.', 'Teamwork looks good on you.'],
  team: ['I brought enough tiny waves for everyone.', 'One wave each. No queue, please.', 'A little hello goes a long way.'],
  digest: ['I’m here for the short version.', 'I call this my reading corner.', 'I’m saving a quiet spot.'],
  archived: ['A little room for yesterday.', 'I’ll keep this corner tidy.', 'Done things deserve a small bow.'],
  declined: ['It’s okay to leave a little space.', 'I brought a quiet wave.', 'A pause is nice sometimes.'],
  person: ['I’m just here to wave.', 'This is a nice spot to visit.', 'There’s room for a tiny hello.'],
  saved: ['I bookmarked this little spot.', 'Some corners are worth keeping.', 'Back in a favourite place.'],
};

const CAST_LINES = {
  orbit: ['I almost waved at the moon.', 'The orbit’s fine. I got dizzy.', 'One lap, then a snack.'],
  sprig: ['My leaf is having a good day.', 'I’m growing at my own pace.', 'I saved you a little sunshine.'],
  pip: ['Special delivery: one smile.', 'Air mail. Tiny, tiny air mail.', 'I folded you a good day.'],
  stack: ['I shelved my worries for now.', 'Shh. My pages are napping.', 'I keep my pep talks bookmarked.'],
  comet: ['Did I leave sparkles again?', 'Oops, that was a happy twirl.', 'I twirled the whole way here.'],
};

const CAST = Object.keys(CAST_LINES);
export const canWanderIn = view => !!view && Object.hasOwn(ROOM_LINES, view);
const pick = (values, rng) => values[Math.min(values.length - 1, Math.floor(rng() * values.length))];

// Move without replacing the current character on each click. Draw without replacement
// when the next character takes a turn, including after visiting a different room.
export function nextVisitor(current, visited, rng = Math.random) {
  let choices = CAST.filter(key => key !== current && !visited.has(key));
  if (!choices.length) {
    visited.clear();
    if (current) visited.add(current);
    choices = CAST.filter(key => key !== current);
  }
  const next = pick(choices, rng);
  visited.add(next);
  return next;
}

export function visitorLine(view, character, previous, rng = Math.random) {
  const room = ROOM_LINES[view] || ROOM_LINES.home;
  const voice = CAST_LINES[character] || CAST_LINES.orbit;
  // A mix of situational observations and a recognizable speaking voice.
  const options = (rng() < .62 ? room : voice).filter(line => line !== previous);
  return pick(options, rng);
}
