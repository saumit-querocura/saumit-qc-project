import { useEffect, useRef, useState } from 'react';
import { Icon } from './ui.jsx';

const LIBRARY = 'https://freegamemusic.com/zones/dream/';
const LICENSE = 'https://creativecommons.org/licenses/by/4.0/';
const TRACKS = [
  { file: 'cloud-watching.mp3', title: 'Cloud Watching', source: LIBRARY, mood: 'Soft beats' },
  { file: 'hot-chocolate.mp3', title: 'Hot Chocolate', source: 'https://commons.wikimedia.org/wiki/File:Purrple_Cat_-_Hot_Chocolate.ogg', mood: 'Warm keys' },
  { file: 'comfy.mp3', title: 'Comfy', source: LIBRARY, mood: 'Quiet unwind' },
];
const VOLUME_KEY = 'qc.focusMusicVolume';
function initialVolume() {
  try {
    const saved = localStorage.getItem(VOLUME_KEY);
    if (saved !== null && /^\d{1,3}$/.test(saved)) return Math.min(100, Number(saved));
  } catch { /* private browsing */ }
  return 35;
}
const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

function PlayerGlyph({ direction }) {
  return <svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true" style={direction < 0 ? { transform: 'scaleX(-1)' } : undefined}>
    <path d="M5 4.5v11l8-5.5-8-5.5ZM15.5 4.5v11" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
  </svg>;
}

export default function FocusMusic({ sessionFinished }) {
  const audioRef = useRef(null);
  const wanted = useRef(false);
  const attempt = useRef(0);
  const [selected, setSelected] = useState(0);
  const [state, setState] = useState('idle');
  const [volume, setVolume] = useState(initialVolume);
  const [muted, setMuted] = useState(false);
  const [time, setTime] = useState({ elapsed: 0, duration: 0 });
  const track = TRACKS[selected];

  useEffect(() => {
    const audio = audioRef.current;
    return () => { wanted.current = false; attempt.current++; audio.pause(); audio.removeAttribute('src'); audio.load(); };
  }, []);

  function pause() {
    wanted.current = false;
    attempt.current++;
    audioRef.current?.pause();
    setState('idle');
  }

  useEffect(() => {
    if (sessionFinished && wanted.current) pause();
  }, [sessionFinished]);

  function fail() {
    wanted.current = false;
    setState('error');
  }

  function play(index, reset = false) {
    const audio = audioRef.current;
    const url = new URL(`./audio/${TRACKS[index].file}`, document.baseURI).href;
    const thisAttempt = ++attempt.current;
    wanted.current = true;
    setState('loading');
    if (audio.src !== url || audio.error || reset) {
      audio.src = url;
      setTime({ elapsed: 0, duration: 0 });
    }
    audio.volume = volume / 100;
    audio.muted = muted;
    audio.play().catch(() => {
      if (thisAttempt === attempt.current && wanted.current) fail();
    });
  }

  function select(index, autoPlay = wanted.current) {
    const next = (index + TRACKS.length) % TRACKS.length;
    setSelected(next);
    if (autoPlay) play(next, true);
    else {
      pause();
      const audio = audioRef.current;
      audio.removeAttribute('src');
      audio.load();
      setTime({ elapsed: 0, duration: 0 });
    }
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

  const engaged = state === 'loading' || state === 'playing';
  return (
    <section className="fm-music" aria-label="Focus music" data-state={state}>
      <audio ref={audioRef} preload="none"
        onPlaying={() => { if (wanted.current) setState('playing'); }}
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
          <span><a href={track.source} data-no-tr target="_blank" rel="noopener noreferrer">Purrple Cat</a> · {track.mood}</span>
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
        <span aria-hidden="true">{time.duration ? clock(time.duration) : '–:––'}</span>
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
      <div className="fm-music-credits"><span>{selected + 1} / {TRACKS.length}</span><a href={LICENSE} target="_blank" rel="noopener noreferrer">CC BY 4.0 ↗</a></div>
      {state === 'loading' && <span className="fm-music-status" role="status">Loading track…</span>}
      {state === 'error' && <span className="fm-music-error" role="status">This track couldn’t play. Try Play again or skip to the next track.</span>}
    </section>
  );
}
