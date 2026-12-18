// Pontos de extensão: cada módulo se registra aqui e o restante do app apenas consome.
// Novas funcionalidades = novo arquivo em js/modules/ + uma linha em js/app.js.
const porOrdem = (a, b) => (a.order ?? 100) - (b.order ?? 100);
const abas = [];
const widgets = [];
const secoes = [];
const ganchos = [];
const abasPerfil = [];

export const registry = {
  // { id, label, icon, path, order }
  addTab: (t) => abas.push(t),
  // { id, order, render: async () => Node | null }  — cartões da tela inicial
  addDashboardWidget: (w) => widgets.push(w),
  // { id, order, render: async (aluno) => Node | null }  — seções no perfil do aluno
  addProfileSection: (s) => secoes.push(s),
  // { id, label, path: (alunoId) => '/rota', order }  — abas do perfil do aluno (Resumo, Anamnese…)
  addProfileTab: (t) => abasPerfil.push(t),
  // fn(alunoId) executada antes de excluir um aluno (para apagar dados vinculados)
  onAlunoDelete: (fn) => ganchos.push(fn),

  tabs: () => [...abas].sort(porOrdem),
  dashboardWidgets: () => [...widgets].sort(porOrdem),
  profileSections: () => [...secoes].sort(porOrdem),
  profileTabs: () => [...abasPerfil].sort(porOrdem),
  alunoDeleteHooks: () => [...ganchos],
};
