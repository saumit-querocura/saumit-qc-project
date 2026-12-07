import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import './home-film.css';

// Slow folding satin behind the Home greeting: a 24-second loop that ends exactly where it starts.
// Rendered from a shader (see scripts/home-film/README.md). Light and dark versions match the theme.
const still = () => typeof window !== 'undefined' && (window.matchMedia('(prefers-reduced-motion: reduce)').matches
  || document.documentElement.matches('[data-reduce-motion]') || navigator.connection?.saveData === true);

export default function HomeFilm({ theme, paused, custom = false }) {
  const tone = theme === 'dark' ? 'dark' : 'light';
  // Agram's own film shows the Agram mark; a team with its own colours gets the plain satin, tinted to them.
  const name = `${custom ? 'plain' : 'home'}-${tone}`;
  const video = useRef(null);
  const [ready, setReady] = useState(false);
  const [quiet, setQuiet] = useState(still);
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setQuiet(still());
    media.addEventListener?.('change', update);
    const watch = new MutationObserver(update);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduce-motion'] });
    return () => { media.removeEventListener?.('change', update); watch.disconnect(); };
  }, []);
  // Play only while it can be seen and nobody asked for stillness; otherwise hold the current frame.
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    let visible = true;
    const sync = () => { if (paused || !visible || document.hidden) el.pause(); else el.play().catch(() => {}); };
    const seen = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); });
    seen.observe(el);
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => { seen.disconnect(); document.removeEventListener('visibilitychange', sync); };
  }, [paused, name, quiet]);
  useEffect(() => { setReady(false); }, [name]);
  // The film is laid out against the page (its offset parent), full width, down to the greeting's bottom edge.
  const box = useRef(null);
  useLayoutEffect(() => {
    const el = box.current, hero = el?.parentElement;
    if (!el || !hero) return;
    const fit = () => { if (el.offsetParent) el.style.height = `${hero.offsetTop + hero.offsetHeight}px`; };
    const watch = new ResizeObserver(fit);
    watch.observe(hero);
    fit();
    return () => watch.disconnect();
  }, []);
  return (
    <div ref={box} className="home-film" data-tone={tone} data-mark={custom ? undefined : ''} data-ready={ready || quiet ? '' : undefined} aria-hidden="true">
      {quiet
        ? <img className="home-film-media" src={`./media/${name}.webp`} alt="" />
        : <video key={name} ref={video} className="home-film-media" muted loop playsInline autoPlay preload="auto"
            poster={`./media/${name}.webp`} disablePictureInPicture disableRemotePlayback tabIndex={-1}
            onCanPlay={() => setReady(true)}>
            <source src={`./media/${name}.webm`} type="video/webm" />
            <source src={`./media/${name}.mp4`} type="video/mp4" />
          </video>}
      <span className="home-film-tint" />
    </div>
  );
}

/** The same seamless film as a quiet backdrop (sign-in). Fills its positioned parent; still when motion is reduced. */
export function AmbientFilm({ name = 'plain-dark', className = '' }) {
  const [quiet] = useState(still);
  return (
    <div className={`ambient-film ${className}`} aria-hidden="true">
      {quiet
        ? <img src={`./media/${name}.webp`} alt="" />
        : <video muted loop playsInline autoPlay preload="auto" poster={`./media/${name}.webp`} disablePictureInPicture disableRemotePlayback tabIndex={-1}>
            <source src={`./media/${name}.webm`} type="video/webm" />
            <source src={`./media/${name}.mp4`} type="video/mp4" />
          </video>}
    </div>
  );
}
