// Some Android hosts resize only the visible viewport when the keyboard opens.
// Size the app and its dialogs to that viewport, without taking over pinch zoom.
export function trackPhoneViewport(win = window) {
  const root = win.document.documentElement;
  const viewport = win.visualViewport;
  const narrow = win.matchMedia('(max-width: 820px)');
  let frame;
  let lastWidth = 0;
  let restingHeight = 0;

  const update = () => {
    const width = win.innerWidth;
    const height = win.innerHeight;
    if (lastWidth !== width) {
      lastWidth = width;
      restingHeight = height;
    }
    if (!narrow.matches || (viewport && Math.abs(viewport.scale - 1) > 0.01)) {
      root.style.removeProperty('--agram-visual-height');
      delete root.dataset.phoneKeyboard;
      return;
    }
    const field = win.document.activeElement;
    const editing = field?.matches('textarea, [contenteditable="true"], input:not([type=date]):not([type=datetime-local]):not([type=time]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]):not([type=button]):not([type=submit]):not([type=color])');
    if (!editing) restingHeight = height;
    const visible = Math.floor(viewport?.height ?? height);
    const keyboard = editing && Math.max(restingHeight, height) - visible >= 96;
    if (keyboard) {
      root.dataset.phoneKeyboard = '';
      root.style.setProperty('--agram-visual-height', `${visible}px`);
    } else {
      delete root.dataset.phoneKeyboard;
      root.style.removeProperty('--agram-visual-height');
    }
  };
  const schedule = () => {
    win.cancelAnimationFrame(frame);
    frame = win.requestAnimationFrame(update);
  };
  win.addEventListener('resize', schedule, { passive: true });
  viewport?.addEventListener('resize', schedule, { passive: true });
  win.document.addEventListener('focusin', schedule);
  win.document.addEventListener('focusout', schedule);
  update();
}
