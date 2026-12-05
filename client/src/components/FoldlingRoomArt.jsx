export default function FoldlingRoomArt() {
  return (
    <div className="foldling-room-art" aria-hidden="true">
      <svg className="foldling-room-window" viewBox="0 0 126 96" fill="none">
        <path fill="var(--room-wall)" stroke="var(--room-line)" strokeWidth="2" d="M26 78V39a37 37 0 1 1 74 0v39z"/>
        <path fill="var(--room-sky)" d="M32 72V39a31 31 0 0 1 62 0v33z"/>
        <circle cx="75" cy="32" r="8" fill="var(--room-sun)"/>
        <path d="M32 66c12-14 21-12 33-6s21 3 29-5v17H32z" fill="var(--room-leaf)"/>
        <path d="M63 9v63M32 45h62M23 79h80" stroke="var(--room-line)" strokeWidth="2" strokeLinecap="round"/>
      </svg>
      <svg className="foldling-room-sofa" viewBox="0 0 162 98" fill="none">
        <ellipse cx="81" cy="87" rx="69" ry="8" fill="var(--room-floor)"/>
        <path d="M30 72v9m104-9v9" stroke="var(--room-line)" strokeWidth="4" strokeLinecap="round"/>
        <path d="M25 55V37c0-11 7-17 17-17h78c12 0 16 9 16 17v18" fill="var(--room-wall)" stroke="var(--room-line)" strokeWidth="2"/>
        <path d="M22 78 14 54c-4-14 16-21 23-8l5 12h77l7-12c8-13 26-5 23 8l-8 24z" fill="var(--room-sky)" stroke="var(--room-line)" strokeWidth="2" strokeLinejoin="round"/>
        <path d="M41 60h80m-40-35v15" stroke="var(--room-line)" strokeWidth="2" strokeLinecap="round"/>
        <path d="M44 53c3-16 10-21 26-15l8 16z" fill="var(--room-sun)"/>
      </svg>
      <svg className="foldling-room-shelf" viewBox="0 0 130 96" fill="none">
        <path d="M30 83V14h78v69z" fill="var(--room-wall)" stroke="var(--room-line)" strokeWidth="2" strokeLinejoin="round"/>
        <path d="M28 85h82M32 48h74" stroke="var(--room-line)" strokeWidth="2" strokeLinecap="round"/>
        <path fill="var(--room-sky)" d="M38 24h10v23H38zm11 6h9v17h-9zm10-7h8l5 23-9 1z"/>
        <path fill="var(--room-leaf)" d="M82 30h16l-3 15H85zm-4 28h9v24h-9zm11 3h9v21h-9z"/>
        <path d="M90 30q-7-10-13-7 2 7 13 7m0 0q4-11 12-10-1 9-12 10" stroke="var(--room-leaf)" strokeWidth="2"/>
        <path fill="var(--room-sun)" d="M37 66h31v7H37zm5 8h32v8H42z"/>
      </svg>
    </div>
  );
}
