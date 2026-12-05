/** A safe landing area in normal page flow. It never wraps an interactive control. */
export default function FoldlingDock({ id, compact = false }) {
  return <span className={`foldling-page-dock${compact ? ' foldling-page-dock-compact' : ''}`}
    data-foldling-dock={id} aria-hidden="true" />;
}
