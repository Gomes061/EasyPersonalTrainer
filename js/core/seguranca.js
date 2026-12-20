/* Segurança local: bloqueio por PIN, backup criptografado (AES-GCM) e apagamento total.
   Tudo roda no aparelho (Web Crypto). Os dados do banco em si não são criptografados pelo navegador:
   o PIN impede o acesso casual ao app; para proteger o arquivo de backup use a criptografia por senha. */
import { APP } from './config.js';
import { getMeta, setMeta, db, restaurarBackup, versaoDoBanco } from './db.js';
import { h, $ } from './ui.js';

const M_HASH = '_pinHash', M_SALT = '_pinSalt'; // "_" = fica fora do backup (só deste aparelho)
const enc = new TextEncoder();
const b64 = (u8) => { let s = ''; for (const b of u8) s += String.fromCharCode(b); return btoa(s); };
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const chave = async (texto, salt, usos, iter) => crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, await crypto.subtle.importKey('raw', enc.encode(texto), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, true, usos);
const hashPin = async (pin, salt) => b64(new Uint8Array(await crypto.subtle.exportKey('raw', await chave(pin, salt, ['encrypt'], 150000))));

export const temPin = async () => !!(await getMeta(M_HASH));
export async function definirPin(pin) { const salt = crypto.getRandomValues(new Uint8Array(16)); await setMeta(M_SALT, b64(salt)); await setMeta(M_HASH, await hashPin(pin, salt)); pinAtivo = true; }
export async function removerPin() { await db.remove('meta', M_HASH); await db.remove('meta', M_SALT); pinAtivo = false; }
export async function conferirPin(pin) {
  const [esp, salt] = await Promise.all([getMeta(M_HASH), getMeta(M_SALT)]);
  if (!esp || !salt) return true;
  const got = await hashPin(pin, unb64(salt));
  let dif = got.length ^ esp.length; for (let i = 0; i < got.length; i++) dif |= got.charCodeAt(i) ^ (esp.charCodeAt(i) || 0);
  return dif === 0;
}
export const pinValido = (p) => /^\d{4,8}$/.test(p);

/* ---------- Diálogo de entrada (usa o mesmo painel de confirmação) ---------- */
export function pedir({ titulo, mensagem, campos, rotulo = 'Confirmar', perigo = false }) {
  return new Promise((resolve) => {
    const ov = $('#overlay'), erroEl = h('div', { class: 'erro', role: 'alert' });
    const ins = campos.map((c) => h('input', { id: `p-${c.id}`, type: c.tipo ?? 'password', placeholder: c.rot, 'aria-label': c.rot, inputmode: c.modo ?? null, maxlength: c.max ?? 64, autocomplete: 'off', autocapitalize: 'off' }));
    const fim = (v) => { ov.classList.remove('aberto'); ov.replaceChildren(); resolve(v); };
    const ok = () => {
      const v = Object.fromEntries(campos.map((c, i) => [c.id, ins[i].value]));
      const er = campos.map((c, i) => c.validar?.(v[c.id], v)).find(Boolean);
      if (er) { erroEl.textContent = er; return; }
      fim(v);
    };
    ov.replaceChildren(h('div', { class: 'fundo', onclick: () => fim(null) }),
      h('div', { class: 'folha', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo }, h('h2', null, titulo), mensagem && h('p', null, mensagem), ...ins, erroEl,
        h('button', { class: `btn block ${perigo ? 'danger' : 'primary'}`, type: 'button', onclick: ok }, rotulo), h('button', { class: 'btn block', type: 'button', onclick: () => fim(null) }, 'Cancelar')));
    ov.classList.add('aberto'); ins[0]?.focus();
  });
}

/* ---------- Backup criptografado ---------- */
const MAGIA = enc.encode('PTBAK1');
export async function cifrar(blob, senha) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await chave(senha, salt, ['encrypt'], 200000), await blob.arrayBuffer());
  return new Blob([MAGIA, salt, iv, ct], { type: 'application/octet-stream' });
}
export async function ehCifrado(arquivo) { const c = new Uint8Array(await arquivo.slice(0, MAGIA.length).arrayBuffer()); return c.length === MAGIA.length && MAGIA.every((b, i) => c[i] === b); }
export async function decifrar(arquivo, senha) {
  const buf = await arquivo.arrayBuffer(), o = MAGIA.length;
  try {
    return new Blob([await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(buf, o + 16, 12) }, await chave(senha, new Uint8Array(buf, o, 16), ['decrypt'], 200000), buf.slice(o + 28))], { type: 'application/zip' });
  } catch { throw new Error('Senha incorreta ou arquivo danificado. Nenhum dado foi alterado.'); }
}

/* ---------- Apagar tudo ---------- */
export async function apagarTudo() {
  await restaurarBackup({ app: APP.id, esquema: await versaoDoBanco(), dados: {} }); // esvazia todos os stores em uma transação
  await removerPin();
  try { for (const k of await caches.keys()) if (!k.startsWith('personal-v')) await caches.delete(k); } catch { /* sem cache extra */ }
}

/* ---------- Tela de bloqueio ---------- */
let pinAtivo = false, bloqueado = false, ocultoEm = 0, falhas = 0;
const app = () => $('#app');
export const estaBloqueado = () => bloqueado;

export function bloquear() {
  if (bloqueado) return;
  bloqueado = true; app().inert = true; app().style.visibility = 'hidden';
  const msg = h('div', { class: 'erro', role: 'alert' }), campoPin = h('input', { id: 'pin', type: 'password', inputmode: 'numeric', maxlength: 8, autocomplete: 'off', 'aria-label': 'PIN' });
  const btn = h('button', { class: 'btn primary', type: 'submit', style: 'min-width:220px' }, 'Desbloquear');
  const tela = h('form', { class: 'bloqueio', id: 'bloqueio' }, h('h2', null, 'Personal'), h('p', null, 'Digite seu PIN para abrir'), campoPin, msg, btn,
    h('button', { class: 'txt-btn', type: 'button', onclick: esqueci }, 'Esqueci o PIN'));
  async function esqueci() {
    const r = await pedir({ titulo: 'Esqueci o PIN', mensagem: 'Sem o PIN não é possível abrir os dados. A única saída é APAGAR todos os dados deste aparelho e depois restaurar um backup. Digite APAGAR para confirmar.', campos: [{ id: 't', rot: 'APAGAR', tipo: 'text', validar: (v) => (v.trim().toUpperCase() === 'APAGAR' ? '' : 'Digite APAGAR.') }], rotulo: 'Apagar tudo', perigo: true });
    if (r) { await apagarTudo(); location.reload(); }
  }
  tela.addEventListener('submit', async (e) => {
    e.preventDefault(); if (btn.disabled) return;
    if (await conferirPin(campoPin.value)) { falhas = 0; bloqueado = false; tela.remove(); app().inert = false; app().style.visibility = ''; return; }
    campoPin.value = ''; falhas++;
    if (falhas % 5 === 0) { btn.disabled = true; let s = 30; const t = setInterval(() => { msg.textContent = `Muitas tentativas. Aguarde ${s}s.`; if (--s < 0) { clearInterval(t); btn.disabled = false; msg.textContent = ''; } }, 1000); } else msg.textContent = 'PIN incorreto.';
  });
  document.body.append(tela); campoPin.focus();
}

export async function iniciarBloqueio() {
  pinAtivo = await temPin();
  if (pinAtivo) bloquear();
  document.addEventListener('visibilitychange', () => {
    if (!pinAtivo) return;
    if (document.hidden) { ocultoEm = Date.now(); app().style.visibility = 'hidden'; } // esconde o conteúdo no seletor de apps
    else { if (Date.now() - ocultoEm > 60000) bloquear(); if (!bloqueado) app().style.visibility = ''; }
  });
}
