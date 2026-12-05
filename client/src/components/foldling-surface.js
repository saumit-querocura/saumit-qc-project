// The Electron preload already exposes its platform. Don't infer a native
// installation from browser UA strings: wide Windows web stays a web surface.
export const FOLDLING_MOBILE_STAGE = '(max-width: 820px) and (min-height: 550px)';
export function isWindowsFoldlingDesktop() {
  return typeof window !== 'undefined' && window.qcDesktop?.platform === 'win32';
}
export function canStageFoldlings() {
  return typeof window !== 'undefined' && (isWindowsFoldlingDesktop() || window.matchMedia(FOLDLING_MOBILE_STAGE).matches);
}
