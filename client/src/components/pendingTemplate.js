// A notebook template link (/t/<key>) is often opened by someone new: they sign up, confirm their email (the page
// reloads), choose a workspace and answer the welcome questions before the app is ready. The key is kept in this
// browser until they make the notebook or cancel, so none of those steps can lose it.
const KEY = 'qc.pendingTemplate';
const KEEP = 3 * 86400e3;
const valid = (v) => (/^[a-z0-9-]{1,40}$/.test(v || '') ? v : null);

export function rememberTemplate(key) {
  if (!valid(key)) return;
  try { localStorage.setItem(KEY, JSON.stringify({ key, at: Date.now() })); } catch { /* private mode */ }
}
export function pendingTemplate() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && valid(v.key) && Date.now() - v.at < KEEP) return v.key;
    localStorage.removeItem(KEY);
  } catch { /* private mode or old value */ }
  return null;
}
export function forgetTemplate() {
  try { localStorage.removeItem(KEY); } catch { /* private mode */ }
  window.dispatchEvent(new Event('agram:template-done'));
}

// Read the link as soon as the app loads, before any sign-in step can change the address
try { rememberTemplate(new URLSearchParams(location.search).get('template')); } catch { /* ignore */ }
