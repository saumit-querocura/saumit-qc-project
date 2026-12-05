/** A small decorative character for quiet or completed states. Copy carries the meaning. */
export default function OrbitBuddy({ kind = 'rest', className = '' }) {
  const mail = kind === 'mail';
  const done = kind === 'done';
  return (
    <svg className={`orbit-buddy ${className}`} data-buddy={kind} viewBox="0 0 112 83"
      width="112" height="83" fill="none" aria-hidden="true" focusable="false">
      <ellipse className="ob-shadow" cx="51" cy="72" rx="28" ry="4" />
      <path className="ob-orbit" d="M17 48c-8 6-11 10-9 14 3 6 24 4 47-4s40-20 38-26c-1-4-10-5-19-3" />
      <circle className="ob-body" cx="47" cy="39" r="23" />
      <path className="ob-light" d="M30 31c3-7 8-10 14-11" />
      <path className="ob-ink" d={done ? 'M36 38q3-4 6 0m10 0q3-4 6 0' : 'M39 38v2m17-2v2'} />
      <path className="ob-ink" d="M44 46q3.5 4 7 0" />
      <ellipse className="ob-blush" cx="34" cy="46" rx="3" ry="1.6" />
      <ellipse className="ob-blush" cx="60" cy="46" rx="3" ry="1.6" />
      <path className="ob-orbit ob-orbit-front" d="M8 62c3 6 24 4 47-4 8-3 16-6 22-10" />
      {mail ? (
        <g transform="rotate(-10 84 32)">
          <rect className="ob-token" x="72" y="24" width="25" height="17" rx="4" />
          <path className="ob-ink" d="m75 28 9 6 10-6" />
        </g>
      ) : done ? (
        <>
          <circle className="ob-token" cx="84" cy="33" r="12" />
          <path className="ob-ink" d="m78 33 4 4 7-8" />
        </>
      ) : kind === 'plan' ? (
        <g transform="rotate(8 85 34)">
          <rect className="ob-token" x="75" y="21" width="21" height="25" rx="4" />
          <path className="ob-ink" d="M80 19v6m10-6v6m-10 7 2 2 4-4m-6 9h10" />
        </g>
      ) : (
        <path className="ob-token" d="M81 22l2.8 7.7L92 32l-8.2 3.1L81 43l-2.8-7.9L70 32l8.2-2.3z" />
      )}
      <path className="ob-orbit" d="M93 12v8m-4-4h8M17 21v6m-3-3h6" />
      <circle className="ob-blush" cx="100" cy="51" r="2.5" />
      <circle className="ob-shadow" cx="19" cy="12" r="2.5" />
    </svg>
  );
}
