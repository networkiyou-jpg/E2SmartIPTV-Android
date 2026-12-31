// IndexedDB catalogue: cats(pid,kind,cat_id,name) / items(pid,kind,cat_id,key,...)
let dbp = null;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open('e2smart', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      const c = d.createObjectStore('cats', { keyPath: 'id' });
      c.createIndex('bypk', ['pid', 'kind']);
      const i = d.createObjectStore('items', { keyPath: 'key' });
      i.createIndex('bypkc', ['pid', 'kind', 'cat_id']);
      i.createIndex('bypk', ['pid', 'kind']);
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
const done = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
const reqp = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const db = {
  async clearProvider(pid) {
    const d = await open();
    const tx = d.transaction(['cats', 'items'], 'readwrite');
    for (const [store, idx] of [['cats', 'bypk'], ['items', 'bypk']]) {
      for (const kind of ['live', 'movie', 'series']) {
        const rng = IDBKeyRange.only([pid, kind]);
        const cur = tx.objectStore(store).index(idx).openKeyCursor(rng);
        await new Promise((res) => { cur.onsuccess = () => { const c = cur.result; if (c) { tx.objectStore(store).delete(c.primaryKey); c.continue(); } else res(); }; });
      }
    }
    await done(tx);
  },
  async putCats(pid, kind, cats) {
    const d = await open(); const tx = d.transaction('cats', 'readwrite'); const s = tx.objectStore('cats');
    cats.forEach((c, i) => s.put({ id: `${pid}|${kind}|${c.cat_id}`, pid, kind, cat_id: String(c.cat_id), name: c.name, ord: i }));
    await done(tx);
  },
  async putItems(items) {
    const d = await open();
    for (let i = 0; i < items.length; i += 2000) {
      const tx = d.transaction('items', 'readwrite'); const s = tx.objectStore('items');
      for (const it of items.slice(i, i + 2000)) s.put(it);
      await done(tx);
    }
  },
  async cats(pid, kind) {
    const d = await open();
    const all = await reqp(d.transaction('cats').objectStore('cats').index('bypk').getAll(IDBKeyRange.only([pid, kind])));
    return all.sort((a, b) => a.ord - b.ord);
  },
  async items(pid, kind, catId) {
    const d = await open();
    const s = d.transaction('items').objectStore('items');
    const all = await reqp(catId == null ? s.index('bypk').getAll(IDBKeyRange.only([pid, kind])) : s.index('bypkc').getAll(IDBKeyRange.only([pid, kind, String(catId)])));
    return all.sort((a, b) => (a.ord || 0) - (b.ord || 0));
  },
  async counts(pid, kind) {
    const cats = await this.cats(pid, kind); const d = await open(); const s = d.transaction('items').objectStore('items').index('bypkc');
    const counts = await Promise.all(cats.map((c) => reqp(s.count(IDBKeyRange.only([pid, kind, c.cat_id])))));
    const out = {}; cats.forEach((c, i) => { out[c.cat_id] = counts[i]; });
    return out;
  },
  /** up to n random items that have a picture (for the home hero). */
  async sample(pid, kinds, n) {
    const d = await open(); const out = [];
    for (const kind of kinds) {
      const s = d.transaction('items').objectStore('items').index('bypk');
      const total = await reqp(s.count(IDBKeyRange.only([pid, kind])));
      if (!total) continue;
      const start = Math.floor(Math.random() * Math.max(1, total - 150));
      await new Promise((res) => {
        let first = true, seen = 0;
        const cur = s.openCursor(IDBKeyRange.only([pid, kind]));
        cur.onsuccess = () => {
          const c = cur.result; if (!c || out.length >= n || seen > 400) return res();
          if (first && start > 0) { first = false; return c.advance(start); } first = false; seen++;
          if (c.value.logo) out.push(c.value); c.continue();
        };
      });
    }
    return out.slice(0, n);
  },
  async get(key) { const d = await open(); return reqp(d.transaction('items').objectStore('items').get(key)); },
  async getMany(keys) { const d = await open(); const s = d.transaction('items').objectStore('items'); return (await Promise.all(keys.map((k) => reqp(s.get(k))))).filter(Boolean); },
  async search(pid, kinds, text, limit) {
    const d = await open(); const t = text.toLowerCase(); const out = [];
    for (const kind of kinds) {
      const s = d.transaction('items').objectStore('items').index('bypk');
      await new Promise((res) => {
        const cur = s.openCursor(IDBKeyRange.only([pid, kind]));
        cur.onsuccess = () => { const c = cur.result; if (!c || out.length >= limit) return res(); if ((c.value.name || '').toLowerCase().includes(t)) out.push(c.value); c.continue(); };
      });
    }
    return out;
  },
};
