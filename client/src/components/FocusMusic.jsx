import { useEffect, useRef, useState } from 'react';
import { Icon } from './ui.jsx';
import { getServerUrl, desktop } from '../api.js';
import { FOCUS_TRACKS as TRACKS, FOCUS_MOODS, FOCUS_LICENSE, FOCUS_ARTIST, trackUrl } from '../focus-tracks.js';
import './focus-music.css';

const VOLUME_KEY = 'qc.focusMusicVolume';
const TRACK_KEY = 'qc.focusMusicTrack';
const LIST_ID = 'fm-track-list';
// A streamed track that hasn't started after this long counts as failed, and Focus radio moves on
const STREAM_PATIENCE_MS = 12000;
function initialVolume() {
  try {
    const saved = localStorage.getItem(VOLUME_KEY);
    if (saved !== null && /^\d{1,3}$/.test(saved)) return Math.min(100, Number(saved));
  } catch { /* private browsing */ }
  return 35;
}
/** The track someone listened to last, so Focus radio picks up where they left it. */
function initialTrack() {
  try {
    const at = TRACKS.findIndex((t) => t.id === localStorage.getItem(TRACK_KEY));
    if (at >= 0) return at;
  } catch { /* private browsing */ }
  return 0;
}
const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const urlOf = (track) => trackUrl(track, {
  baseURI: document.baseURI, serverUrl: getServerUrl(), fromFile: location.protocol === 'file:' || !!desktop,
});

function PlayerGlyph({ direction }) {
  return <svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true" style={direction < 0 ? { transform: 'scaleX(-1)' } : undefined}>
    <path d="M5 4.5v11l8-5.5-8-5.5ZM15.5 4.5v11" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
  </svg>;
}

export default function FocusMusic({ sessionFinished }) {
  const audioRef = useRef(null);
  const nextRef = useRef(null);
  const stall = useRef(null);
  const failures = useRef(0);
  const playing = useRef(0); // the track the audio element was last asked to play
  const listRef = useRef(null);
  const wanted = useRef(false);
  const attempt = useRef(0);
  const [selected, setSelected] = useState(initialTrack);
  const [state, setState] = useState('idle');
  const [volume, setVolume] = useState(initialVolume);
  const [muted, setMuted] = useState(false);
  const [time, setTime] = useState({ elapsed: 0, duration: 0 });
  const [listOpen, setListOpen] = useState(false);
  const [movedOn, setMovedOn] = useState(false);
  const [mood, setMood] = useState('All');
  const track = TRACKS[selected];
  const shown = TRACKS.map((t, i) => [t, i]).filter(([t]) => mood === 'All' || t.mood === mood);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      wanted.current = false; attempt.current++; clearTimeout(stall.current);
      audio.pause(); audio.removeAttribute('src'); audio.load();
      const next = nextRef.current;
      if (next) { next.removeAttribute('src'); next.load(); }
    };
  }, []);

  // While a track plays, the next one starts loading quietly (an audio element that is never played or shown),
  // so skipping or moving on starts without a wait
  useEffect(() => {
    if (state !== 'playing' || typeof Audio === 'undefined') return;
    if (!nextRef.current) { nextRef.current = new Audio(); nextRef.current.preload = 'auto'; }
    const next = nextRef.current;
    const url = urlOf(TRACKS[(selected + 1) % TRACKS.length]);
    if (next.src !== url) { next.src = url; next.load(); }
  }, [state, selected]);

  // Opening the list shows the track that is on now
  useEffect(() => {
    if (listOpen) listRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [listOpen, mood]);

  function pause() {
    wanted.current = false;
    attempt.current++;
    clearTimeout(stall.current);
    audioRef.current?.pause();
    setState('idle');
  }

  useEffect(() => {
    if (sessionFinished && wanted.current) pause();
  }, [sessionFinished]);

  function fail() {
    clearTimeout(stall.current);
    // A streamed track that can't be reached is skipped, as a radio would. After three in a row, Focus radio
    // goes back to the first track that Agram carries itself.
    const at = playing.current;
    if (wanted.current && !TRACKS[at].local && failures.current < 3) {
      failures.current++;
      setMovedOn(true);
      const nextIndex = failures.current >= 3 ? 0 : (at + 1) % TRACKS.length;
      select(nextIndex, true, false);
      return;
    }
    wanted.current = false;
    setState('error');
  }
  const failRef = useRef(fail);
  failRef.current = fail;

  function play(index, reset = false) {
    const audio = audioRef.current;
    const url = urlOf(TRACKS[index]);
    const thisAttempt = ++attempt.current;
    playing.current = index;
    wanted.current = true;
    setState('loading');
    if (audio.src !== url || audio.error || reset) {
      audio.src = url;
      setTime({ elapsed: 0, duration: 0 });
    }
    audio.volume = volume / 100;
    audio.muted = muted;
    clearTimeout(stall.current);
    if (!TRACKS[index].local) {
      stall.current = setTimeout(() => {
        if (thisAttempt === attempt.current && wanted.current && audio.currentTime === 0) failRef.current();
      }, STREAM_PATIENCE_MS);
    }
    audio.play().catch(() => {
      if (thisAttempt === attempt.current && wanted.current) fail();
    });
  }

  function select(index, autoPlay = wanted.current, byPerson = true) {
    const next = (index + TRACKS.length) % TRACKS.length;
    if (byPerson) { failures.current = 0; setMovedOn(false); }
    setSelected(next);
    try { localStorage.setItem(TRACK_KEY, TRACKS[next].id); } catch { /* private browsing */ }
    if (autoPlay) play(next, true);
    else {
      pause();
      const audio = audioRef.current;
      audio.removeAttribute('src');
      audio.load();
      setTime({ elapsed: 0, duration: 0 });
    }
  }

  /** Choosing a track in the list plays it; choosing the one already playing leaves it alone. */
  function choose(index) {
    if (index === selected && (state === 'playing' || state === 'loading')) return;
    select(index, true);
  }

  function syncTime() {
    const audio = audioRef.current;
    setTime({ elapsed: audio.currentTime || 0, duration: Number.isFinite(audio.duration) ? audio.duration : 0 });
  }

  function changeVolume(value) {
    setVolume(value);
    setMuted(false);
    audioRef.current.volume = value / 100;
    audioRef.current.muted = false;
    try { localStorage.setItem(VOLUME_KEY, String(value)); } catch { /* private browsing */ }
  }

  function listKeys(e) {
    if (e.key !== 'Escape') return;
    // Esc closes the list first; the next Esc leaves Focus mode as usual
    e.nativeEvent.stopPropagation();
    setListOpen(false);
    e.currentTarget.closest('.fm-music')?.querySelector('.fm-list-toggle')?.focus();
  }

  const engaged = state === 'loading' || state === 'playing';
  return (
    <section className="fm-music" aria-label="Focus music" data-state={state}>
      <audio ref={audioRef} preload="none"
        onPlaying={() => { if (wanted.current) { clearTimeout(stall.current); failures.current = 0; setState('playing'); } }}
        onWaiting={() => { if (wanted.current) setState('loading'); }}
        onPause={(e) => { if (e.currentTarget.paused && !e.currentTarget.ended && wanted.current && !e.currentTarget.error) pause(); }}
        onError={(e) => { if (e.currentTarget.error && wanted.current) fail(); }}
        onEnded={() => { if (wanted.current) select(selected + 1, true); }}
        onLoadedMetadata={syncTime} onTimeUpdate={syncTime} />
      <div className="fm-now-playing">
        <div className="fm-record" aria-hidden="true"><i /><i /><i /><i /></div>
        <div className="fm-music-copy">
          <span className="fm-music-kicker">Focus radio</span>
          <b data-no-tr>{track.title}</b>
          <span><a href={track.zone} data-no-tr target="_blank" rel="noopener noreferrer">{FOCUS_ARTIST.name}</a> · {track.mood}</span>
        </div>
      </div>
      <div className="fm-transport" role="group" aria-label="Playback controls">
        <button type="button" className="btn glass sm" aria-label="Previous track" onClick={() => select(selected - 1)}><PlayerGlyph direction={-1} /></button>
        <button type="button" className="btn glass sm fm-play" aria-label={engaged ? 'Pause focus music' : 'Play focus music'} onClick={() => engaged ? pause() : play(selected)}>{engaged ? <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5.5 4v8m5-8v8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg> : <Icon name="play" size={16} />}</button>
        <button type="button" className="btn glass sm" aria-label="Next track" onClick={() => select(selected + 1)}><PlayerGlyph direction={1} /></button>
      </div>
      <div className="fm-track-progress">
        <span aria-hidden="true">{clock(time.elapsed)}</span>
        <progress aria-label="Track progress" max={time.duration || 1} value={time.elapsed} />
        <span aria-hidden="true">{time.duration ? clock(time.duration) : track.duration ? clock(track.duration) : '–:––'}</span>
      </div>
      <div className="fm-volume-wrap">
        <button type="button" className="btn glass sm fm-mute" aria-label={muted ? 'Unmute music' : 'Mute music'} onClick={() => { audioRef.current.muted = !muted; setMuted(!muted); }}>
          <svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M3 8h3l4-4v12l-4-4H3z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
            <path d={muted ? 'm13 8 4 4m0-4-4 4' : 'M13 7a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10'} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
        <label className="fm-volume">
          <span>Volume</span><output aria-hidden="true">{muted ? 0 : volume}%</output>
          <input type="range" min="0" max="100" value={volume} onChange={(e) => changeVolume(Number(e.target.value))} aria-label="Focus music volume" aria-valuetext={muted ? 'Muted' : `${volume}%`} />
        </label>
      </div>
      <div className="fm-music-credits">
        <button type="button" className="btn glass sm fm-list-toggle" aria-expanded={listOpen} aria-controls={LIST_ID} onClick={() => setListOpen(!listOpen)}>
          <Icon name="list" size={15} /><span>All tracks</span><span className="fm-list-count" aria-hidden="true">{selected + 1} / {TRACKS.length}</span>
        </button>
        <a href={FOCUS_LICENSE.url} target="_blank" rel="noopener noreferrer">CC BY 4.0 ↗</a>
      </div>
      {state === 'loading' && <span className="fm-music-status" role="status">Loading track…</span>}
      {movedOn && state !== 'error' && <span className="fm-music-status" role="status">That track couldn’t load, so another one is playing.</span>}
      {state === 'error' && <span className="fm-music-error" role="status">This track couldn’t play. Try Play again or skip to the next track.</span>}
      {listOpen && (
        <div className="fm-picker" id={LIST_ID} role="region" aria-label="Choose a track" onKeyDown={listKeys}>
          <div className="fm-picker-head">
            <b>Choose a track</b>
            <span>{`${shown.length} tracks`}</span>
            <button type="button" className="btn glass sm fm-picker-close" aria-label="Close track list" onClick={() => setListOpen(false)}><Icon name="close" size={14} /></button>
          </div>
          <div className="fm-moods" role="group" aria-label="Mood">
            {['All', ...FOCUS_MOODS].map((m) => (
              <button key={m} type="button" className={`btn glass sm ${mood === m ? 'on' : ''}`} aria-pressed={mood === m} onClick={() => setMood(m)}>{m === 'All' ? 'All moods' : m}</button>
            ))}
          </div>
          <ol className="fm-tracklist" ref={listRef}>
            {shown.map(([t, i]) => {
              const current = i === selected;
              return (
                <li key={t.id}>
                  <button type="button" aria-current={current ? 'true' : undefined} data-playing={current && engaged ? 'true' : undefined} onClick={() => choose(i)}>
                    <span className="fm-track-no" aria-hidden="true">{current && engaged ? <span className="fm-track-bars"><i /><i /><i /></span> : i + 1}</span>
                    <span className="fm-track-name"><b data-no-tr>{t.title}</b><small data-no-tr>{t.album}</small></span>
                    <span className="fm-track-time" aria-hidden="true">{t.duration ? clock(t.duration) : ''}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}
