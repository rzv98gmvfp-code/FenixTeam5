// Planes y límites. Se aplican en el servidor.
const PLANS = {
  free: {
    key: 'free', name: 'Básico',
    maxQuizzes: 3, maxQuestions: 10, maxPlayers: 15,
    importExcel: false, images: false, exportResults: false,
    proTemplates: false, historyDetail: false, historyLimit: 5,
    customTime: false, branding: true,
  },
  pro: {
    key: 'pro', name: 'Pro',
    maxQuizzes: 200, maxQuestions: 100, maxPlayers: 150,
    importExcel: true, images: true, exportResults: true,
    proTemplates: true, historyDetail: true, historyLimit: 500,
    customTime: true, branding: false,
  },
};

// Plan efectivo de un usuario: admin y Pro vigente → pro; prueba vigente → pro (trial).
function planOf(user) {
  const now = Date.now();
  if (!user) return { ...PLANS.free, status: 'free' };
  if (user.role === 'admin') return { ...PLANS.pro, status: 'admin' };
  if (user.pro_until && new Date(user.pro_until).getTime() > now) return { ...PLANS.pro, status: 'pro', until: user.pro_until };
  if (user.trial_until && new Date(user.trial_until).getTime() > now) return { ...PLANS.pro, status: 'trial', until: user.trial_until };
  return { ...PLANS.free, status: 'free' };
}

module.exports = { PLANS, planOf };
