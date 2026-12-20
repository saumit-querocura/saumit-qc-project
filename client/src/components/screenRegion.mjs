// Finds the lecture inside a captured screen or browser tab: the area where the
// video plays, not the page around it (titles, recommendations, comments,
// other windows). It watches which parts of the picture change over time,
// ignores changes of the whole screen such as scrolling, and snaps the busy
// area to a video-shaped rectangle. Works on small luminance thumbnails, so
// it costs well under a millisecond per frame.

export const GRID_W = 96
export const GRID_H = 54

// Average luminance of an RGBA frame on a GRID_W × GRID_H grid.
export function thumbnail(rgba, width, height, stride = width * 4, offset = 0) {
  const out = new Float32Array(GRID_W * GRID_H)
  for (let gy = 0; gy < GRID_H; gy++) {
    const y0 = Math.floor((gy * height) / GRID_H),
      y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * height) / GRID_H))
    for (let gx = 0; gx < GRID_W; gx++) {
      const x0 = Math.floor((gx * width) / GRID_W),
        x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * width) / GRID_W))
      let sum = 0,
        n = 0
      // Sample a 3 × 3 lattice inside the cell: enough to see change, cheap to compute.
      for (let sy = 0; sy < 3; sy++) {
        const y = y0 + Math.floor(((sy + 0.5) * (y1 - y0)) / 3)
        for (let sx = 0; sx < 3; sx++) {
          const x = x0 + Math.floor(((sx + 0.5) * (x1 - x0)) / 3)
          const i = offset + y * stride + x * 4
          sum += rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114
          n++
        }
      }
      out[gy * GRID_W + gx] = sum / n
    }
  }
  return out
}

export class RegionTracker {
  constructor({ minFrames = 6, aspect = 16 / 9 } = {}) {
    this.activity = new Float32Array(GRID_W * GRID_H)
    this.previous = null
    this.frames = 0
    this.minFrames = minFrames
    this.aspect = aspect
    this.region = null
    this.stable = 0
  }
  // Feed one thumbnail. Returns the current region in 0–1 coordinates, or null.
  update(thumb) {
    const prev = this.previous
    this.previous = thumb
    if (!prev) return this.region
    let changed = 0
    const diff = new Uint8Array(thumb.length)
    for (let i = 0; i < thumb.length; i++)
      if (Math.abs(thumb[i] - prev[i]) > 10) {
        diff[i] = 1
        changed++
      }
    // Scrolling, switching tabs or windows: the whole picture moves. Start over.
    if (changed > thumb.length * 0.55) {
      for (let i = 0; i < this.activity.length; i++) this.activity[i] *= 0.2
      this.frames = Math.min(this.frames, 2)
      this.stable = 0
      return this.region
    }
    for (let i = 0; i < thumb.length; i++) this.activity[i] = this.activity[i] * 0.985 + diff[i]
    if (changed) this.frames++
    if (this.frames < this.minFrames) return this.region
    const found = this.estimate(thumb)
    if (!found) return this.region
    // Only move an established region when the new one is clearly different.
    if (this.region && iou(this.region, found) > 0.6) this.stable++
    else if (!this.region || ++this.stable > 3 || iou(this.region, found) < 0.2) {
      this.region = found
      this.stable = 0
    }
    if (!this.region) this.region = found
    return this.region
  }
  estimate(thumb) {
    const a = this.activity
    let max = 0
    for (const v of a) if (v > max) max = v
    if (max < 2) return null
    const active = new Uint8Array(a.length)
    const limit = Math.max(1, max * 0.05)
    for (let i = 0; i < a.length; i++) active[i] = a[i] >= limit ? 1 : 0
    // Close small gaps so a slide with text in several places reads as one area.
    const closed = dilate(active, 2)
    const comps = components(closed)
    if (!comps.length) return null
    // The lecture is the largest busy area, plus nearby busy areas (a webcam inset).
    comps.sort((x, y) => y.cells - x.cells)
    let [x0, y0, x1, y1] = comps[0].box
    if (comps[0].cells < 12) return null
    for (const c of comps.slice(1)) {
      if (c.cells < 4) continue
      const [cx0, cy0, cx1, cy1] = c.box
      const near = cx0 <= x1 + 4 && cx1 >= x0 - 4 && cy0 <= y1 + 4 && cy1 >= y0 - 4
      if (near) [x0, y0, x1, y1] = [Math.min(x0, cx0), Math.min(y0, cy0), Math.max(x1, cx1), Math.max(y1, cy1)]
    }
    // Grow to the player's edges: stop where the picture meets a strong, straight border.
    ;[x0, y0, x1, y1] = growToEdges(thumb, x0, y0, x1, y1)
    // Snap to a video shape when the busy area is only part of the picture.
    ;[x0, y0, x1, y1] = toAspect(x0, y0, x1, y1, this.aspect)
    const w = x1 - x0 + 1,
      h = y1 - y0 + 1
    if (w * h < GRID_W * GRID_H * 0.05) return null
    return { x: x0 / GRID_W, y: y0 / GRID_H, w: w / GRID_W, h: h / GRID_H }
  }
}

function dilate(mask, r) {
  const out = new Uint8Array(mask.length)
  for (let y = 0; y < GRID_H; y++)
    for (let x = 0; x < GRID_W; x++) {
      if (!mask[y * GRID_W + x]) continue
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const yy = y + dy,
            xx = x + dx
          if (yy >= 0 && yy < GRID_H && xx >= 0 && xx < GRID_W) out[yy * GRID_W + xx] = 1
        }
    }
  return out
}
function components(mask) {
  const seen = new Uint8Array(mask.length)
  const out = []
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || seen[i]) continue
    const stack = [i]
    seen[i] = 1
    let cells = 0,
      x0 = GRID_W,
      y0 = GRID_H,
      x1 = 0,
      y1 = 0
    while (stack.length) {
      const j = stack.pop()
      const x = j % GRID_W,
        y = (j - x) / GRID_W
      cells++
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
      for (const k of [j - 1, j + 1, j - GRID_W, j + GRID_W]) {
        if (k < 0 || k >= mask.length || seen[k] || !mask[k]) continue
        if ((k === j - 1 && x === 0) || (k === j + 1 && x === GRID_W - 1)) continue
        seen[k] = 1
        stack.push(k)
      }
    }
    out.push({ cells, box: [x0, y0, x1, y1] })
  }
  return out
}
// Grow each side outward to the player's border: a straight line of strong contrast
// along most of that side. Text and shapes inside a slide do not form such a line.
function growToEdges(t, x0, y0, x1, y1) {
  const at = (x, y) => t[y * GRID_W + x]
  const vertical = (x, ya, yb) => {
    let n = 0
    for (let y = ya; y <= yb; y++) if (Math.abs(at(x, y) - at(x + 1, y)) > 30) n++
    return n / (yb - ya + 1)
  }
  const horizontal = (y, xa, xb) => {
    let n = 0
    for (let x = xa; x <= xb; x++) if (Math.abs(at(x, y) - at(x, y + 1)) > 30) n++
    return n / (xb - xa + 1)
  }
  // Reach far: a small busy area (a presenter inset) may sit in a corner of the player.
  const reachX = Math.ceil(GRID_W * 0.6),
    reachY = Math.ceil(GRID_H * 0.6)
  for (let pass = 0; pass < 2; pass++) {
    // Left: the border is between column x-1 (outside) and x (inside).
    for (let x = x0, k = 0; x > 0 && k < reachX; x--, k++) if (vertical(x - 1, y0, y1) > 0.8) { x0 = x; break }
    for (let x = x1, k = 0; x < GRID_W - 1 && k < reachX; x++, k++) if (vertical(x, y0, y1) > 0.8) { x1 = x; break }
    for (let y = y0, k = 0; y > 0 && k < reachY; y--, k++) if (horizontal(y - 1, x0, x1) > 0.8) { y0 = y; break }
    for (let y = y1, k = 0; y < GRID_H - 1 && k < reachY; y++, k++) if (horizontal(y, x0, x1) > 0.8) { y1 = y; break }
  }
  return [x0, y0, x1, y1]
}
function toAspect(x0, y0, x1, y1, aspect) {
  // Thumbnail cells are not square in screen pixels; correct for a 16:9 screen grid.
  const cellAspect = 16 / 9 / (GRID_W / GRID_H)
  const w = (x1 - x0 + 1) * cellAspect,
    h = y1 - y0 + 1
  const ratio = w / h
  if (ratio < aspect * 0.8) {
    // Too tall and narrow: widen around the centre.
    const want = Math.round((h * aspect) / cellAspect)
    const grow = want - (x1 - x0 + 1)
    x0 = Math.max(0, x0 - Math.floor(grow / 2))
    x1 = Math.min(GRID_W - 1, x0 + want - 1)
  } else if (ratio > aspect * 1.25) {
    const want = Math.round(w / aspect)
    const grow = want - (y1 - y0 + 1)
    y0 = Math.max(0, y0 - Math.floor(grow / 2))
    y1 = Math.min(GRID_H - 1, y0 + want - 1)
  }
  return [x0, y0, x1, y1]
}
function iou(a, b) {
  const x0 = Math.max(a.x, b.x),
    y0 = Math.max(a.y, b.y),
    x1 = Math.min(a.x + a.w, b.x + b.w),
    y1 = Math.min(a.y + a.h, b.y + b.h)
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0)
  return inter / (a.w * a.h + b.w * b.h - inter)
}
// Leave out player chrome inside the video: the title bar on top and the controls below.
export function inner(region) {
  if (!region) return null
  return { x: region.x + region.w * 0.01, y: region.y + region.h * 0.08, w: region.w * 0.98, h: region.h * 0.8 }
}

// For slideReader: decides which part of each captured frame to read.
// Returns a pixel rectangle, null to skip the frame while the lecture is still
// being located, or undefined to read the whole frame (nothing found in time).
export function screenLocator({ waitMs = 6000, now = () => performance.now() } = {}) {
  const tracker = new RegionTracker()
  const started = now()
  return {
    tracker,
    crop(rgba, width, height, stride = width * 4, offset = 0) {
      const region = inner(tracker.update(thumbnail(rgba, width, height, stride, offset)))
      if (!region) return now() - started > waitMs ? undefined : null
      const x = Math.max(0, Math.floor(region.x * width)),
        y = Math.max(0, Math.floor(region.y * height))
      return { x, y, w: Math.min(width - x, Math.ceil(region.w * width)), h: Math.min(height - y, Math.ceil(region.h * height)) }
    },
    // The strip under the player, where video sites show the title.
    titleArea(width, height) {
      const r = tracker.region
      // Only a player-sized area has a title under it.
      if (!r || r.w * r.h < 0.12) return null
      const y = Math.floor((r.y + r.h) * height) + 4
      const h = Math.min(Math.floor(height * 0.14), height - y)
      if (h < 16) return null
      return { x: Math.max(0, Math.floor(r.x * width)), y, w: Math.min(width - Math.floor(r.x * width), Math.ceil(r.w * width)), h }
    },
  }
}
