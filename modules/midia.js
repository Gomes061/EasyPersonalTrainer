/* Aba Mídia: fotos e vídeos do aluno, guardados no aparelho (IndexedDB), com galeria, filtro e comparação. */
import { db, uid } from '../core/db.js';
import { registry } from '../core/registry.js';
import { route, back, replace, go } from '../core/router.js';
import { h, icon, hojeISO, fmtData, fmtDataHora, confirmar, toast, salvarArquivo } from '../core/ui.js';
import { campo, seletor, erro, fmtTam, enc, dado, topoAluno, rotaAluno, buscarAluno, alunoAusente, registroAusente, urlTemp, liberarUrls } from '../core/forms.js';
import { obterConsentimento, ativo } from './consentimento.js';

const CATEGORIAS = ['Evolução corporal', 'Avaliação postural', 'Avaliação física', 'Execução de exercícios', 'Outros registros'];
const FOTO_MAX = 2048, THUMB = 320;
const rotaM = (id, fim = '') => rotaAluno(id, `/midia${fim}`);
const filtro = { alunoId: null, cat: 'todas', ordem: 'desc' };

/* ---------- Processamento de arquivos ---------- */
const paraBlob = (canvas, tipo, q) => new Promise((ok, falha) => canvas.toBlob((b) => (b ? ok(b) : falha(new Error('canvas'))), tipo, q));

async function abrirImagem(arq) {
  try { return await createImageBitmap(arq, { imageOrientation: 'from-image' }); } catch { /* tenta via <img> */ }
  const url = URL.createObjectURL(arq);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 10000); }
}
const tam = (o) => [o.width ?? o.naturalWidth, o.height ?? o.naturalHeight];

// Reduz e recodifica em JPEG: economiza espaço e remove EXIF (inclusive localização GPS).
async function prepararFoto(arq) {
  const img = await abrirImagem(arq);
  const [w, h0] = tam(img);
  const k = Math.min(1, FOTO_MAX / Math.max(w, h0));
  const grande = document.createElement('canvas');
  grande.width = Math.max(1, Math.round(w * k)); grande.height = Math.max(1, Math.round(h0 * k));
  grande.getContext('2d').drawImage(img, 0, 0, grande.width, grande.height);
  const blob = await paraBlob(grande, 'image/jpeg', 0.85);
  const kt = Math.min(1, THUMB / Math.max(grande.width, grande.height));
  const mini = document.createElement('canvas');
  mini.width = Math.max(1, Math.round(grande.width * kt)); mini.height = Math.max(1, Math.round(grande.height * kt));
  mini.getContext('2d').drawImage(grande, 0, 0, mini.width, mini.height);
  img.close?.();
  return { blob, mime: 'image/jpeg', thumb: mini.toDataURL('image/jpeg', 0.7), largura: grande.width, altura: grande.height };
}

// Miniatura do vídeo; se o aparelho não conseguir, a galeria mostra um ícone.
function miniaturaVideo(arq) {
  return new Promise((ok) => {
    const url = URL.createObjectURL(arq);
    const v = document.createElement('video');
    const fim = (r) => { clearTimeout(t); URL.revokeObjectURL(url); v.removeAttribute('src'); v.load(); ok(r); };
    const t = setTimeout(() => fim({ thumb: null }), 6000);
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.onerror = () => fim({ thumb: null });
    v.onloadedmetadata = () => { v.currentTime = Math.min(0.5, (v.duration || 1) / 2); };
    v.onseeked = () => {
      try {
        const k = Math.min(1, THUMB / Math.max(v.videoWidth, v.videoHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(v.videoWidth * k)); c.height = Math.max(1, Math.round(v.videoHeight * k));
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        fim({ thumb: c.toDataURL('image/jpeg', 0.7), largura: v.videoWidth, altura: v.videoHeight });
      } catch { fim({ thumb: null }); }
    };
    v.src = url;
  });
}

const tile = (m, props = {}, extra = []) => h(props.href ? 'a' : 'button', { class: 'tile', ...(props.href ? {} : { type: 'button' }), ...props },
  m.thumb ? h('img', { src: m.thumb, alt: `${m.categoria}, ${fmtData(m.data)}`, loading: 'lazy' }) : h('span', { class: 'ph' }, icon(m.tipo === 'video' ? 'film' : 'image', 32)),
  m.tipo === 'video' && h('span', { class: 'vid' }, icon('play', 18)),
  h('span', { class: 'leg' }, fmtData(m.data).slice(0, 5)), ...extra);

/* ---------- Galeria ---------- */
async function viewGaleria({ params }) {
  liberarUrls();
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  if (filtro.alunoId !== a.id) Object.assign(filtro, { alunoId: a.id, cat: 'todas', ordem: 'desc' });
  const todas = await db.porIndice('midias', 'alunoId', a.id);
  const cons = await obterConsentimento(a.id);
  let selecionando = false;
  const sel = new Set();

  const grade = h('div'), barra = h('div'), contagem = h('p', { class: 'rodape' });
  const desenhar = () => {
    const ord = filtro.ordem === 'desc' ? -1 : 1;
    const itens = todas.filter((m) => filtro.cat === 'todas' || m.categoria === filtro.cat)
      .sort((x, y) => ord * (x.data.localeCompare(y.data) || x.criadoEm.localeCompare(y.criadoEm)));
    barra.replaceChildren(h('div', { class: 'barra' },
      h('button', { class: 'btn pequeno', type: 'button', onclick: () => { filtro.ordem = filtro.ordem === 'desc' ? 'asc' : 'desc'; desenhar(); } }, filtro.ordem === 'desc' ? 'Mais recentes primeiro' : 'Mais antigas primeiro'),
      todas.some((m) => m.tipo === 'foto') && h('button', { class: 'btn pequeno', type: 'button', onclick: () => { selecionando = !selecionando; sel.clear(); desenhar(); } }, selecionando ? 'Cancelar' : 'Comparar fotos'),
      selecionando && h('button', { class: 'btn pequeno primary', type: 'button', disabled: sel.size < 2, onclick: () => go(rotaM(a.id, `/comparar/${[...sel].map(enc).join(',')}`)) }, `Ver (${sel.size})`)));
    grade.replaceChildren(itens.length
      ? h('div', { class: 'galeria' }, ...itens.map((m) => (selecionando
        ? tile(m, { 'aria-pressed': String(sel.has(m.id)), disabled: m.tipo !== 'foto', onclick: () => {
          if (sel.has(m.id)) sel.delete(m.id); else if (sel.size >= 4) { toast('Compare até 4 fotos por vez.'); return; } else sel.add(m.id);
          desenhar();
        } }, [h('span', { class: 'marca' }, icon('check', 14))])
        : tile(m, { href: `#${rotaM(a.id, `/${enc(m.id)}`)}` }))))
      : h('p', { class: 'vazio', style: 'padding-top:24px' }, todas.length ? 'Nada nesta categoria.' : 'Nenhuma foto ou vídeo ainda.'));
    contagem.textContent = todas.length ? `${itens.length} de ${todas.length} arquivo(s)` : '';
  };
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar por categoria' },
    ...['todas', ...CATEGORIAS].map((c) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(filtro.cat === c), onclick: (e) => {
      filtro.cat = c; chips.querySelectorAll('.chip').forEach((x) => x.setAttribute('aria-pressed', String(x === e.currentTarget))); desenhar();
    } }, c === 'todas' ? 'Todas' : c)));
  desenhar();

  return {
    title: 'Mídia', back: '/alunos', tab: 'alunos',
    actions: [h('a', { class: 'icon-btn', href: `#${rotaM(a.id, '/novo')}`, 'aria-label': 'Adicionar foto ou vídeo' }, icon('plus', 26))],
    content: h('div', { class: 'page' }, ...topoAluno(a, 'midia'),
      !ativo(cons, 'imagem') && h('div', { class: 'cartao aviso' }, h('p', null, 'Para adicionar fotos e vídeos, registre a autorização de uso de imagem do aluno.'),
        h('a', { class: 'btn pequeno', href: `#${rotaAluno(a.id, '/consentimento')}` }, 'Registrar autorização')),
      todas.length > 0 && chips, todas.length > 0 && barra, grade, contagem,
      !todas.length && ativo(cons, 'imagem') && h('a', { class: 'btn primary block', href: `#${rotaM(a.id, '/novo')}` }, icon('camera', 20), 'Adicionar foto ou vídeo')),
  };
}

/* ---------- Adicionar / editar ---------- */
async function viewForm({ params }) {
  liberarUrls();
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const editando = params.mid != null;
  const base = editando ? await db.get('midias', params.mid) : null;
  if (editando && (!base || base.alunoId !== a.id)) return registroAusente(rotaM(a.id));
  const voltar = rotaM(a.id);

  if (!editando && !ativo(await obterConsentimento(a.id), 'imagem')) {
    return { title: 'Adicionar mídia', back: voltar, tab: 'alunos', hideTabs: true,
      content: h('div', { class: 'page vazio' }, h('p', { class: 'vazio-titulo' }, 'Autorização necessária'),
        h('p', null, 'Registre que o aluno autorizou o uso de imagem antes de adicionar fotos ou vídeos.'),
        h('a', { class: 'btn primary', href: `#${rotaAluno(a.id, '/consentimento')}`, dataset: { replace: '' } }, 'Registrar autorização')) };
  }

  let escolhidos = [];
  const f = {
    categoria: seletor('categoria', CATEGORIAS, base?.categoria ?? CATEGORIAS[0], null),
    data: h('input', { id: 'data', type: 'date', max: hojeISO(), value: base?.data ?? hojeISO() }),
    descricao: h('input', { id: 'descricao', type: 'text', maxlength: 120, placeholder: 'Ex.: frente, perfil, agachamento…', value: base?.descricao ?? '' }),
    obs: h('textarea', { id: 'obs', rows: 3, value: base?.obs ?? '' }),
  };
  f.categoria.querySelector('option[value=""]')?.remove(); f.categoria.value = base?.categoria ?? CATEGORIAS[0];

  const resumo = h('p', { class: 'nota', style: 'margin:0 0 12px;text-align:center' }, 'Nenhum arquivo selecionado.');
  const progresso = h('p', { class: 'progresso', hidden: true });
  const salvarBtn = h('button', { class: 'btn primary block', type: 'submit', disabled: !editando }, editando ? 'Salvar alterações' : 'Salvar');

  const entrada = h('input', { type: 'file', accept: 'image/*,video/*', multiple: true, hidden: true, onchange: (e) => {
    escolhidos = [...e.target.files].filter((x) => /^(image|video)\//.test(x.type) || /\.(heic|heif|jpe?g|png|mov|mp4|m4v)$/i.test(x.name));
    resumo.textContent = escolhidos.length ? `${escolhidos.length} arquivo(s): ${escolhidos.slice(0, 3).map((x) => x.name).join(', ')}${escolhidos.length > 3 ? '…' : ''} · ${fmtTam(escolhidos.reduce((s, x) => s + x.size, 0))}` : 'Nenhum arquivo selecionado.';
    salvarBtn.disabled = !escolhidos.length;
    salvarBtn.textContent = escolhidos.length ? `Salvar ${escolhidos.length} arquivo(s)` : 'Salvar';
  } });

  const form = h('form', { novalidate: true },
    !editando && h('div', { class: 'pilha' }, h('button', { class: 'btn block', type: 'button', onclick: () => entrada.click() }, icon('camera', 20), 'Tirar foto, gravar ou escolher da galeria'), entrada, resumo),
    campo('Categoria', f.categoria), campo('Data do registro', f.data), campo('Descrição', f.descricao), campo('Observações', f.obs),
    !editando && h('p', { class: 'nota', style: 'margin:-4px 4px 16px' }, 'Categoria, data e textos valem para todos os arquivos desta seleção. Fotos são reduzidas e salvas sem dados de localização.'),
    progresso, salvarBtn);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    erro(form, 'data', '');
    if (!f.data.value || f.data.value > hojeISO() || f.data.value < '1900-01-01') { erro(form, 'data', 'Informe uma data válida (não futura).'); return; }
    const meta = { categoria: f.categoria.value, data: f.data.value, descricao: f.descricao.value.trim(), obs: f.obs.value.trim() };
    salvarBtn.disabled = true;
    if (editando) {
      await db.put('midias', { ...base, ...meta, atualizadoEm: new Date().toISOString() });
      toast('Alterações salvas'); back(rotaM(a.id, `/${enc(base.id)}`)); return;
    }
    progresso.hidden = false;
    let ok = 0; const falhas = [];
    for (const [i, arq] of escolhidos.entries()) {
      progresso.textContent = `Salvando ${i + 1} de ${escolhidos.length}…`;
      try {
        const video = arq.type.startsWith('video/') || /\.(mov|mp4|m4v)$/i.test(arq.name);
        const p = video ? { blob: arq, mime: arq.type || 'video/mp4', ...(await miniaturaVideo(arq)) } : await prepararFoto(arq);
        const id = uid(), agora = new Date().toISOString();
        const mid = { id, alunoId: a.id, tipo: video ? 'video' : 'foto', mime: p.mime, tamanho: p.blob.size, nomeOriginal: arq.name, largura: p.largura ?? null, altura: p.altura ?? null, thumb: p.thumb ?? null, ...meta, criadoEm: agora, atualizadoEm: agora };
        await db.putMany([['arquivos', { id, alunoId: a.id, tipo: 'midia', mime: p.mime, tamanho: p.blob.size, blob: p.blob }], ['midias', mid]]); // as duas gravações juntas
        ok++;
      } catch (err) {
        console.error(err);
        falhas.push(err?.name === 'QuotaExceededError' ? `${arq.name} (sem espaço no aparelho)` : arq.name);
      }
    }
    if (falhas.length) toast(`${ok} salvo(s). Não foi possível salvar: ${falhas.join(', ')}`, 'erro');
    else toast(`${ok} arquivo(s) salvo(s)`);
    if (ok) replace(voltar, true);
    else { progresso.hidden = true; salvarBtn.disabled = false; }
  });

  return { title: editando ? 'Editar mídia' : 'Adicionar mídia', back: voltar, tab: 'alunos', hideTabs: true, content: h('div', { class: 'page' }, h('p', { class: 'nota', style: 'margin:0 0 12px' }, a.nome), form) };
}

/* ---------- Visualizar ---------- */
async function viewMidia({ params }) {
  liberarUrls();
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const m = await db.get('midias', params.mid);
  if (!m || m.alunoId !== a.id) return registroAusente(rotaM(params.id));
  const arq = await db.get('arquivos', m.id);
  if (!arq || arq.alunoId !== a.id) return registroAusente(rotaM(params.id));
  const url = urlTemp(arq.blob);

  const visor = m.tipo === 'video' ? h('video', { src: url, controls: true, playsinline: true, preload: 'metadata', poster: m.thumb ?? undefined }) : h('img', { src: url, alt: `${m.categoria}, ${fmtData(m.data)}` });
  const nomeArq = `${a.nome.split(/\s+/)[0]}-${m.data}-${m.id.slice(0, 6)}.${m.tipo === 'video' ? (m.mime.includes('quicktime') ? 'mov' : 'mp4') : 'jpg'}`.replace(/[^\p{L}\p{N}. _-]/gu, '');
  return {
    title: fmtData(m.data), back: rotaM(a.id), tab: 'alunos', hideTabs: true,
    actions: [h('a', { class: 'icon-btn', href: `#${rotaM(a.id, `/${enc(m.id)}/editar`)}`, 'aria-label': 'Editar informações' }, icon('pencil', 22))],
    content: h('div', { class: 'page' }, h('p', { class: 'nota', style: 'margin:0 0 12px' }, a.nome), h('div', { class: 'visor' }, visor),
      h('div', { class: 'cartao', style: 'margin-top:12px' },
        dado('Categoria', h('div', { class: 'txt' }, m.categoria)), dado('Data', h('div', { class: 'txt' }, fmtData(m.data))),
        m.descricao && dado('Descrição', h('div', { class: 'txt' }, m.descricao)), m.obs && dado('Observações', h('div', { class: 'txt' }, m.obs)),
        dado('Arquivo', h('div', { class: 'txt' }, `${m.tipo === 'video' ? 'Vídeo' : 'Foto'} · ${fmtTam(m.tamanho)}${m.largura ? ` · ${m.largura}×${m.altura}` : ''}`))),
      h('div', { class: 'pilha' },
        h('button', { class: 'btn block', type: 'button', onclick: () => salvarArquivo(arq.blob, nomeArq).catch(() => toast('Não foi possível exportar.', 'erro')) }, icon('share', 18), 'Salvar / compartilhar cópia'),
        h('button', { class: 'btn block perigo', type: 'button', onclick: async () => {
          const ok = await confirmar({ titulo: `Excluir ${m.tipo === 'video' ? 'vídeo' : 'foto'}?`, mensagem: 'O arquivo será apagado deste aparelho. Esta ação não pode ser desfeita.', rotulo: 'Excluir', perigo: true });
          if (!ok) return;
          await db.removeMany([['midias', m.id], ['arquivos', m.id]]);
          toast('Arquivo excluído'); back(rotaM(a.id));
        } }, 'Excluir')),
      h('p', { class: 'rodape' }, `Adicionado em ${fmtDataHora(m.criadoEm)}`)),
  };
}

/* ---------- Comparar fotos ---------- */
async function viewComparar({ params }) {
  liberarUrls();
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const ids = [...new Set(params.ids.split(',').map((s) => { try { return decodeURIComponent(s); } catch { return ''; } }).filter(Boolean))].slice(0, 4);
  const ms = (await Promise.all(ids.map((i) => db.get('midias', i)))).filter((m) => m && m.alunoId === a.id && m.tipo === 'foto').sort((x, y) => x.data.localeCompare(y.data));
  if (ms.length < 2) return registroAusente(rotaM(a.id));
  const arqs = await Promise.all(ms.map((m) => db.get('arquivos', m.id)));
  return {
    title: 'Comparar fotos', back: rotaM(a.id), tab: 'alunos', hideTabs: true,
    content: h('div', { class: 'page' }, h('p', { class: 'nota', style: 'margin:0 0 12px' }, `${a.nome} · da mais antiga à mais recente`),
      h('div', { class: 'comp-grid' }, ...ms.map((m, i) => h('div', { class: 'comp-item' },
        arqs[i] ? h('img', { src: urlTemp(arqs[i].blob), alt: `${m.categoria}, ${fmtData(m.data)}` }) : h('div', { class: 'tile' }, h('span', { class: 'ph' }, icon('image', 32))),
        h('div', null, h('strong', null, fmtData(m.data)), m.categoria, m.descricao ? ` · ${m.descricao}` : '')))),
      h('p', { class: 'nota', style: 'margin:0 16px 20px' }, 'Dica: use o mesmo enquadramento, distância e iluminação nas fotos para uma comparação justa.')),
  };
}

export function register() {
  const A = '/alunos/:id/midia';
  route(A, viewGaleria);
  route(`${A}/novo`, viewForm);
  route(`${A}/comparar/:ids`, viewComparar);
  route(`${A}/:mid`, viewMidia);
  route(`${A}/:mid/editar`, viewForm);
  registry.addProfileTab({ id: 'midia', label: 'Mídia', order: 30, path: (id) => rotaM(id) });
  registry.onAlunoDelete((id) => db.removePorAluno(['midias', 'arquivos'], id));
}
