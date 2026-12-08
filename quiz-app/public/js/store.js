// Trivias guardadas en el navegador del anfitrión (IndexedDB: admite imágenes).
window.Store = (() => {
  const DB = 'trivia-en-vivo', STORE = 'quizzes';
  let dbp = null;
  function db() {
    if (!dbp) dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction(STORE, mode);
      const out = fn(t.objectStore(STORE));
      t.oncomplete = () => res(out?.result ?? out);
      t.onerror = () => rej(t.error);
    });
  }
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

  function blankQuestion() { return { text: '', options: ['', '', '', ''], correct: 0, time: 0, image: null }; }
  function newQuiz(data = {}) {
    const now = Date.now();
    return {
      id: uid(), title: 'Nueva trivia', description: '', timeLimit: 20,
      questions: [blankQuestion()], createdAt: now, updatedAt: now, plays: 0,
      ...data,
    };
  }
  function isComplete(q) { return !!(q.text?.trim() && q.options?.length === 4 && q.options.every(o => o && String(o).trim())); }

  return {
    uid, newQuiz, blankQuestion, isComplete,
    all: () => tx('readonly', s => s.getAll()).then(r => r.sort((a, b) => b.updatedAt - a.updatedAt)),
    get: id => tx('readonly', s => s.get(id)),
    put: quiz => tx('readwrite', s => s.put({ ...quiz, updatedAt: Date.now() })),
    del: id => tx('readwrite', s => s.delete(id)),
  };
})();
