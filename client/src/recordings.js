const KEY = 'qc.recording.draft';
const DB = 'agram-call-recordings';

function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('chunks', { keyPath: 'key' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function draftRecordings() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(saved) ? saved : saved ? [saved] : [];
  } catch { return []; }
}
export function beginRecording(id, mime, userId, at) {
  localStorage.setItem(KEY, JSON.stringify([...draftRecordings(), { id, mime, userId, at }]));
}
export async function saveRecordingChunk(id, index, blob) {
  const db = await database();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction('chunks', 'readwrite');
      tx.objectStore('chunks').put({ key: `${id}:${String(index).padStart(8, '0')}`, blob });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}
export async function recordingChunks(id) {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('chunks', 'readonly');
      const request = tx.objectStore('chunks').getAll();
      request.onsuccess = () => resolve(request.result.filter((row) => row.key.startsWith(`${id}:`)).sort((a, b) => a.key.localeCompare(b.key)).map((row) => row.blob));
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}
export async function clearRecording(id) {
  const db = await database();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction('chunks', 'readwrite');
      const store = tx.objectStore('chunks');
      const keys = store.getAllKeys();
      keys.onsuccess = () => keys.result.filter((key) => key.startsWith(`${id}:`)).forEach((key) => store.delete(key));
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
  localStorage.setItem(KEY, JSON.stringify(draftRecordings().filter((recording) => recording.id !== id)));
}

export function downloadRecording(chunks, mime, at) {
  if (!chunks.length) return false;
  const blob = new Blob(chunks, { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `agram-call-${at.replace(/[:.]/g, '-')}.${mime.includes('mp4') ? 'm4a' : 'webm'}`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}
