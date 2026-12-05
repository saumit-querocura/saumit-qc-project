// The Electron preload already exposes its platform. Don't infer a native
// installation from browser UA strings: wide Windows web stays a web surface.
export const FOLDLING_MOBILE_STAGE = '(max-width: 820px) and (min-height: 550px)';
export function isWindowsFoldlingDesktop(win = globalThis.window) {
  if (!win) return false;
  if (win.qcDesktop?.platform) return win.qcDesktop.platform === 'win32';
  // Cosmetic fallback for packaged Windows: do not infer a desktop install
  // from a regular browser's user agent, and never use this for capabilities.
  return win.location?.protocol === 'file:' &&
    /\bWindows\b/.test(win.navigator?.userAgent || '') && /\bElectron\//.test(win.navigator?.userAgent || '');
}
export function canStageFoldlings() {
  return typeof window !== 'undefined' && (isWindowsFoldlingDesktop() || window.matchMedia(FOLDLING_MOBILE_STAGE).matches);
}
