// Agram's input marks share the open corners and rounded strokes of its orbit.
export function AttachGlyph() {
  return (
    <svg className="composer-glyph" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M11 20H6.4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h6.5l4.7 4.7V11m-4.7-7v3.2a1.5 1.5 0 0 0 1.5 1.5h3.2M8 12.3h3.1M8 15.6h2.2" />
      <path d="M17.4 13.4v6.4m-3.2-3.2h6.4" />
    </svg>
  );
}

export function DictateGlyph({ listening = false }) {
  return (
    <svg className="composer-glyph" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {listening ? <>
        <rect x="8.5" y="8.5" width="7" height="7" rx="1.35" fill="currentColor" stroke="none" />
        <path d="M5 8.5v7m14-7v7M2.2 10.5v3m19.6-3v3" />
      </> : <>
        <rect x="9" y="3.1" width="6" height="10.6" rx="3" />
        <path d="M6.5 11.1v.3a5.5 5.5 0 0 0 11 0v-.3M12 16.9v3.5m-2.8 0h5.6M3.3 9.4v3.1m17.4-3.1v3.1" />
      </>}
    </svg>
  );
}
