// Focus radio playlist. Every recording is by Purrple Cat and released under Creative Commons Attribution 4.0
// through Free Game Music (https://freegamemusic.com/use/), which allows use in free and commercial apps with credit.
// `zone` is the Free Game Music page that lists the track; `original` is the MP3 that page links to.
// The first three tracks ship inside the app (public/audio/). A track whose MP3 is in public/audio/lofi/ (it has a
// length in focus-track-durations.js) plays from the Agram server; the desktop app fetches those from the server
// rather than carrying them in its installer. Any other track streams from the artist's own host (`original`).
// Add a track: append it here, run `node scripts/fetch-focus-tracks.mjs` (needs ffmpeg), commit the new MP3,
// ATTRIBUTION.md and focus-track-durations.js. Only add music whose licence you have checked.
import DURATIONS from './focus-track-durations.js';

export const FOCUS_LICENSE = { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' };
export const FOCUS_ARTIST = { name: 'Purrple Cat', url: 'https://purrplecat.com/' };
export const FOCUS_MOODS = ['Bright', 'Mellow', 'Night', 'Dreamy'];

const ZONE = {
  dream: 'https://freegamemusic.com/zones/dream/',
  village: 'https://freegamemusic.com/zones/village/',
  city: 'https://freegamemusic.com/zones/city/',
};
const CDN = 'https://purrplecat-audio.pages.dev/audio/';

// [title, album, album folder, file number, slug, zone, mood]
const LOFI = [
  ['Daydreams', 'Happy Place', 'happy-place', '01', 'daydreams', 'village', 'Bright'],
  ['Golden Hour', 'Happy Place', 'happy-place', '05', 'golden-hour', 'village', 'Bright'],
  ['Earl Grey', 'Happy Place', 'happy-place', '08', 'earl-grey', 'village', 'Bright'],
  ['Cloud 9', 'Happy Place', 'happy-place', '09', 'cloud-9', 'village', 'Bright'],
  ['Sunshine Boulevard', 'Happy Place', 'happy-place', '12', 'sunshine-boulevard', 'village', 'Bright'],
  ['Spring Showers', 'Bloom', 'bloom', '04', 'spring-showers', 'village', 'Bright'],
  ['Green Tea', 'Bloom', 'bloom', '05', 'green-tea', 'village', 'Bright'],
  ['It’s Going to Be a Good Day', 'Now or Never', 'now-or-never', '04', 'its-going-to-be-a-good-day', 'village', 'Bright'],
  ['Just Relax', 'Just Relax', 'just-relax', '02', 'just-relax', 'village', 'Mellow'],
  ['Foggy Window', 'Just Relax', 'just-relax', '05', 'foggy-window', 'village', 'Mellow'],
  ['Bookworm', 'A Good Book', 'a-good-book', '01', 'bookworm', 'village', 'Mellow'],
  ['Coffee Jelly', 'A Good Book', 'a-good-book', '02', 'coffee-jelly', 'village', 'Mellow'],
  ['Bird Watching', 'Cat Nap', 'cat-nap', '07', 'bird-watching', 'village', 'Mellow'],
  ['Serendipity', 'Signs of Life', 'signs-of-life', '06', 'serendipity', 'village', 'Mellow'],
  ['Lazy Afternoon', 'Signs of Life', 'signs-of-life', '08', 'lazy-afternoon', 'village', 'Mellow'],
  ['This Feeling', 'Indigo Dreams', 'indigo-dreams', '02', 'this-feeling', 'dream', 'Mellow'],
  ['Saturday Morning', 'Indigo Dreams', 'indigo-dreams', '04', 'saturday-morning', 'dream', 'Mellow'],
  ['Crescent Moon', 'City Nights', 'city-nights', '01', 'crescent-moon', 'city', 'Night'],
  ['Streetlights', 'City Nights', 'city-nights', '08', 'streetlights', 'city', 'Night'],
  ['Time to Think', 'City Nights', 'city-nights', '09', 'time-to-think', 'city', 'Night'],
  ['Rainy Streets', 'City Nights 2', 'city-nights-2', '03', 'rainy-streets', 'city', 'Night'],
  ['The Midnight Diner', 'City Nights 2', 'city-nights-2', '05', 'the-midnight-diner', 'city', 'Night'],
  ['Night Owls', 'City Nights 2', 'city-nights-2', '09', 'night-owls', 'city', 'Night'],
  ['Window Seat', 'City Nights 3', 'city-nights-3', '03', 'window-seat', 'city', 'Night'],
  ['Night Train', 'Night Train', 'night-train', '01', 'night-train', 'city', 'Night'],
  ['Still of the Night', 'Sleep Tight', 'sleep-tight', '03', 'still-of-the-night', 'dream', 'Dreamy'],
  ['Night Light', 'Sleep Tight', 'sleep-tight', '08', 'night-light', 'dream', 'Dreamy'],
  ['Soft', 'Sleep Tight', 'sleep-tight', '10', 'soft', 'dream', 'Dreamy'],
  ['Weightless', 'Sleep Tight', 'sleep-tight', '14', 'weightless', 'dream', 'Dreamy'],
  ['Dreaming of You', 'Memories', 'memories', '05', 'dreaming-of-you', 'dream', 'Dreamy'],
];

export const FOCUS_TRACKS = [
  { id: 'cloud-watching', file: 'cloud-watching.mp3', title: 'Cloud Watching', album: 'Indigo Dreams', mood: 'Mellow',
    zone: ZONE.dream, original: `${CDN}indigo-dreams/03-cloud-watching.mp3`, bundled: true,
    change: 'Encoded at a lower MP3 bitrate for app size; no musical edits' },
  { id: 'hot-chocolate', file: 'hot-chocolate.mp3', title: 'Hot Chocolate', album: 'Single', mood: 'Mellow',
    zone: 'https://commons.wikimedia.org/wiki/File:Purrple_Cat_-_Hot_Chocolate.ogg', original: 'https://commons.wikimedia.org/wiki/File:Purrple_Cat_-_Hot_Chocolate.ogg', bundled: true,
    change: 'Transcoded from Ogg Vorbis to MP3; no musical edits' },
  { id: 'comfy', file: 'comfy.mp3', title: 'Comfy', album: 'Sleep Tight', mood: 'Dreamy',
    zone: ZONE.dream, original: `${CDN}sleep-tight/01-comfy.mp3`, bundled: true,
    change: 'Encoded at a lower MP3 bitrate for app size; no musical edits' },
  ...LOFI.map(([title, album, folder, n, slug, zone, mood]) => ({
    id: slug, file: `lofi/${slug}.mp3`, title, album, mood, zone: ZONE[zone], original: `${CDN}${folder}/${n}-${slug}.mp3`,
    bundled: false, change: 'Encoded as 64 kbps MP3 for app size; no musical edits',
  })),
].map((t) => {
  const local = t.bundled || Object.hasOwn(DURATIONS, t.id);
  return { ...t, local, src: local ? `audio/${t.file}` : t.original, license: FOCUS_LICENSE.name, duration: DURATIONS[t.id] || 0 };
});

/** Where the desktop app (loaded from a file) finds a track that is not inside its installer. */
export function trackUrl(track, { baseURI, serverUrl, fromFile }) {
  if (!track.local) return track.src;
  if (fromFile && !track.bundled && serverUrl) return `${serverUrl}/${track.src}`;
  return new URL(`./${track.src}`, baseURI).href;
}
