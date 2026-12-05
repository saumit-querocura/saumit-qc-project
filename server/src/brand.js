// A team's look: its logo, colours, name for the app, font and corner style. The whole app re-themes from this.
const HEX = /^#[0-9a-fA-F]{6}$/;
const IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const FONTS = ['modern', 'friendly', 'classic', 'system'];
const CORNERS = ['rounded', 'soft', 'sharp'];
const MAX_IMAGE = 400_000; // ~300 KB image after base64

/**
 * Keep only known, safe values. With strict=true, a bad value is an error (shown to the admin);
 * otherwise it is silently dropped (used when creating a team).
 */
export function cleanBrand(input = {}, strict = false) {
  const out = {};
  const fail = (msg) => { if (strict) throw new Error(msg); };
  const color = (k, label) => {
    if (input[k] === undefined || input[k] === null || input[k] === '') return;
    if (HEX.test(input[k])) out[k] = input[k].toLowerCase(); else fail(`${label} must be a colour like #0e8f83`);
  };
  color('primary', 'Main colour');
  color('secondary', 'Second colour');
  color('sidebar', 'Sidebar colour');
  for (const k of ['logo', 'logo_dark']) {
    const v = input[k];
    if (v === undefined || v === null || v === '') continue;
    if (!IMAGE.test(String(v))) { fail('The logo must be a PNG, JPEG or WebP image'); continue; }
    if (v.length > MAX_IMAGE) { fail('That logo is too large. Please use an image under 300 KB.'); continue; }
    out[k] = v;
  }
  if (typeof input.app_name === 'string' && input.app_name.trim()) out.app_name = input.app_name.trim().slice(0, 40);
  if (typeof input.tagline === 'string' && input.tagline.trim()) out.tagline = input.tagline.trim().slice(0, 80);
  if (FONTS.includes(input.font)) out.font = input.font;
  if (CORNERS.includes(input.corners)) out.corners = input.corners;
  if (typeof input.hide_xfactor === 'boolean') out.hide_xfactor = input.hide_xfactor;
  if (input.preset === 'querocura') out.preset = 'querocura';
  return out;
}

/** What every member (and an invitee) may see about a team. Never the invite code. */
export function teamPublic(t) {
  if (!t) return null;
  let brand = {};
  try { brand = JSON.parse(t.brand || '{}'); } catch { /* keep default */ }
  return { id: t.id, uid: t.uid, name: t.name, kind: t.kind || 'team', brand, timezone: t.timezone, created_at: t.created_at, require_2fa: !!t.require_2fa };
}
