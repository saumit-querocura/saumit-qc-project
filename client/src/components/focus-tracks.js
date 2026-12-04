const LIBRARY = 'https://freegamemusic.com/zones/dream/';
export const FOCUS_MUSIC_LICENSE = 'https://creativecommons.org/licenses/by/4.0/';
export const FOCUS_MUSIC_ORIGIN = 'https://purrplecat-audio.pages.dev';
export const FOCUS_MUSIC_CATALOG = 'https://freegamemusic.com/use/';

export const LOCAL_FOCUS_TRACKS = [
  { file: 'cloud-watching.mp3', title: 'Cloud Watching', source: LIBRARY, mood: 'Soft beats' },
  { file: 'hot-chocolate.mp3', title: 'Hot Chocolate', source: 'https://commons.wikimedia.org/wiki/File:Purrple_Cat_-_Hot_Chocolate.ogg', mood: 'Warm keys' },
  { file: 'comfy.mp3', title: 'Comfy', source: LIBRARY, mood: 'Quiet unwind' },
];
const online = (title, file, mood) => ({
  title, stream: `${FOCUS_MUSIC_ORIGIN}/audio/${file}.mp3`, source: LIBRARY, mood,
});
export const ONLINE_FOCUS_TRACKS = [
  online('Indigo Dreams', 'indigo-dreams/01-indigo-dreams', 'Soft beats'),
  online('Saturday Morning', 'indigo-dreams/04-saturday-morning', 'Soft beats'),
  online('Opening the Window for Some Fresh Air', 'indigo-dreams/06-opening-the-window-for-some-fresh-air', 'Warm keys'),
  online('Loading Screen', 'nostalgia-and-moving-on/03-loading-screen', 'Quiet unwind'),
  online('Turtle Sandbox', 'nostalgia-and-moving-on/05-turtle-sandbox', 'Warm keys'),
  online('Please Hold Me', 'please-hold-me/01-please-hold-me', 'Quiet unwind'),
  online('Memories', 'memories/01-memories', 'Soft beats'),
  online('Take Me to the Moon', 'memories/04-take-me-to-the-moon', 'Warm keys'),
  online('Everchanging', 'sleep-tight/02-everchanging', 'Quiet unwind'),
  online('Still of the Night', 'sleep-tight/03-still-of-the-night', 'Quiet unwind'),
  online('Breathing Underwater', 'sleep-tight/07-breathing-underwater', 'Soft beats'),
  online('Weightless', 'sleep-tight/14-weightless', 'Quiet unwind'),
];
export const FOCUS_TRACKS = [...LOCAL_FOCUS_TRACKS, ...ONLINE_FOCUS_TRACKS];

// Start with the bundled rotation. Only cycle online once the listener chooses an online track.
export function nextFocusTrack(index, offset) {
  const localCount = LOCAL_FOCUS_TRACKS.length;
  const start = index >= localCount ? localCount : 0;
  const length = start ? ONLINE_FOCUS_TRACKS.length : localCount;
  return start + (((index - start + offset) % length) + length) % length;
}

export function focusTrackUrl(track, base) {
  return track.stream || new URL(`./audio/${track.file}`, base).href;
}
