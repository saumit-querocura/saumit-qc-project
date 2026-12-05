import { useEffect, useRef, useState } from 'react';

const STAGE = '(prefers-reduced-motion: no-preference) and (forced-colors: none)';
const MAX_AGE = 750;
const LANDINGS = {
  orbit: ['loose-orbit', 860],
  sprig: ['leaf-salute', 900],
  pip: ['parcel-catch', 760],
  stack: ['folio-tidy', 840],
  comet: ['star-hop', 940],
};
const QUIET = '[data-no-playful], [data-simple], [data-reduce-motion], [data-phone-keyboard]';

export function useFoldlingLanding(ref, character, timestamp, still) {
  const seen = useRef(0);
  const [landing, setLanding] = useState(null);
  useEffect(() => {
    setLanding(null);
    if (still || !Number.isFinite(timestamp) || timestamp <= seen.current) return;
    const age = Date.now() - timestamp;
    if (age < 0 || age > MAX_AGE) return;
    const actor = ref.current;
    const media = window.matchMedia(STAGE);
    const [name, duration] = LANDINGS[character];
    let finish;
    const wait = setTimeout(() => {
      seen.current = timestamp;
      if (!media.matches || document.hidden || document.documentElement.matches(QUIET)
          || !actor?.getClientRects().length) return;
      setLanding(name);
      finish = setTimeout(() => setLanding(null), duration);
    }, Math.max(0, 225 - age));
    const stop = () => {
      seen.current = timestamp;
      clearTimeout(wait);
      clearTimeout(finish);
      setLanding(null);
    };
    media.addEventListener('change', stop);
    document.addEventListener('visibilitychange', stop);
    window.addEventListener('qc:ease', stop);
    return () => {
      clearTimeout(wait);
      clearTimeout(finish);
      media.removeEventListener('change', stop);
      document.removeEventListener('visibilitychange', stop);
      window.removeEventListener('qc:ease', stop);
    };
  }, [ref, character, timestamp, still]);
  return still ? null : landing;
}
