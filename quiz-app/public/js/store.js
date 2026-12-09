// Acceso a la API (cuentas y trivias en el servidor).
// Las trivias de versiones anteriores vivían en IndexedDB; LocalDB permite migrarlas una vez.

class ApiError extends Error {
  constructor(msg, status, data) { super(msg); this.status = status; this.data = data || {}; }
}

window.API = async function API(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method, credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch {}
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth')) location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search);
    throw new ApiError(data.error || 'Ocurrió un error. Intenta de nuevo.', res.status, data);
  }
  return data;
};

window.Store = (() => {
  // Tipos: trivia clásica (con puntaje) y actividades sin puntaje
  const OPTION_TYPES = ['poll', 'ranking', 'points'];
  function blankQuestion(type = 'quiz') {
    if (type === 'quiz') return { text: '', options: ['', '', '', ''], correct: 0, time: 0, image: null };
    if (OPTION_TYPES.includes(type)) return { type, text: '', options: ['', '', ''] };
    return { type, text: '' };
  }
  function typeOf(q) { return q?.type && q.type !== 'quiz' ? q.type : 'quiz'; }
  function isComplete(q) {
    const t = typeOf(q);
    if (!String(q?.text || '').trim()) return false;
    if (t === 'quiz') return !!(q.options?.length === 4 && q.options.every(o => o && String(o).trim()));
    if (OPTION_TYPES.includes(t)) { const n = (q.options || []).filter(o => String(o || '').trim()).length; return n >= 2 && n <= 6; }
    return true;
  }
  const body = q => ({ title: q.title, description: q.description || '', timeLimit: q.timeLimit, questions: q.questions });
  return {
    blankQuestion, isComplete, typeOf, OPTION_TYPES,
    all: () => API('/quizzes').then(r => r.quizzes),
    get: id => API('/quizzes/' + id).then(r => r.quiz),
    create: (data = {}) => API('/quizzes', { method: 'POST', body: { title: 'Nueva trivia', timeLimit: 20, questions: [blankQuestion()], ...data } }).then(r => r.quiz),
    put: q => API('/quizzes/' + q.id, { method: 'PUT', body: body(q) }).then(r => r.quiz),
    del: id => API('/quizzes/' + id, { method: 'DELETE' }),
    dup: id => API(`/quizzes/${id}/duplicate`, { method: 'POST' }),
  };
})();

// Trivias guardadas en este navegador por la versión anterior
window.LocalDB = (() => {
  function open() {
    return new Promise(res => {
      if (!window.indexedDB) return res(null);
      const r = indexedDB.open('trivia-en-vivo', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('quizzes', { keyPath: 'id' });
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    });
  }
  return {
    async all() {
      const d = await open(); if (!d) return [];
      return new Promise(res => {
        const t = d.transaction('quizzes', 'readonly').objectStore('quizzes').getAll();
        t.onsuccess = () => res(t.result || []); t.onerror = () => res([]);
      });
    },
    async clear() {
      const d = await open(); if (!d) return;
      d.transaction('quizzes', 'readwrite').objectStore('quizzes').clear();
    },
  };
})();
