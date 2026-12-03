// Native full screen is temporary, never kiosk mode. Preserve existing user window preferences.
function createAlarmWindowController() {
  let session = null;
  function enter(win) {
    if (!win || win.isDestroyed() || session?.win === win) return;
    session = { win, full: win.isFullScreen(), top: win.isAlwaysOnTop() };
    if (win.isMinimized()) win.restore();
    win.show();
    win.setAlwaysOnTop(true);
    if (!session.full) win.setFullScreen(true);
    win.focus();
    win.flashFrame(true);
  }
  function exit(win) {
    if (!session || session.win !== win) return;
    const previous = session;
    session = null;
    if (win.isDestroyed()) return;
    if (win.isFullScreen() !== previous.full) win.setFullScreen(previous.full);
    win.setAlwaysOnTop(previous.top);
    win.flashFrame(false);
  }
  return { enter, exit, active: win => session?.win === win };
}
module.exports = { createAlarmWindowController };
