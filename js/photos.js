// Photo storage. Pictures are large, so they live in IndexedDB on this device;
// the job keeps only each photo's caption, tag and time.

const DB = 'surveybuddy-photos';
const STORE = 'photos';
let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch (e) { reject(e); }
  });
  return dbPromise;
}

function tx(mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    const out = fn(store);
    t.oncomplete = () => resolve(out?.result ?? out);
    t.onerror = () => reject(t.error);
  }));
}

export const putPhoto = (id, rec) => tx('readwrite', (s) => s.put(rec, id));
export const getPhoto = (id) => tx('readonly', (s) => s.get(id));
export const deletePhoto = (id) => tx('readwrite', (s) => s.delete(id));

/** Shrink a camera photo to at most `max` pixels on its long side, as JPEG. Also makes a thumbnail. */
export async function shrink(file, max = 1600, thumbMax = 320) {
  const bmp = await loadImage(file);
  const draw = (limit, quality) => {
    const scale = Math.min(1, limit / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise((res) => c.toBlob((b) => res({ blob: b, w: c.width, h: c.height }), 'image/jpeg', quality));
  };
  const full = await draw(max, 0.85);
  const thumb = await draw(thumbMax, 0.7);
  return { blob: full.blob, thumb: thumb.blob, w: full.w, h: full.h };
}

async function loadImage(file) {
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fall back */ }
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('That file is not an image this browser can open.'));
    img.src = URL.createObjectURL(file);
  });
}
