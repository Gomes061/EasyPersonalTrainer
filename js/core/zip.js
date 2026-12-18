/* ZIP mínimo, sem compressão (método "store"), sem bibliotecas.
   Serve para o backup: backup.json + arquivos/<id> (fotos, vídeos, anexos).
   Os dados são lidos em pedaços, então vídeos grandes não são carregados inteiros na memória. */

const enc = new TextEncoder();
const dec = new TextDecoder();
const PEDACO = 4 * 1024 * 1024;
const MAX = 0xFFFFFFFF;

const TABELA = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export async function crc32(blob) {
  let crc = 0xFFFFFFFF;
  for (let o = 0; o < blob.size; o += PEDACO) {
    const b = new Uint8Array(await blob.slice(o, o + PEDACO).arrayBuffer());
    for (let i = 0; i < b.length; i++) crc = TABELA[(crc ^ b[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

// entradas: [{ nome, blob }]  →  Blob (application/zip)
export async function criarZip(entradas) {
  const agora = new Date();
  const hora = (agora.getHours() << 11) | (agora.getMinutes() << 5) | (agora.getSeconds() >> 1);
  const dia = ((agora.getFullYear() - 1980) << 9) | ((agora.getMonth() + 1) << 5) | agora.getDate();
  if (entradas.length > 0xFFFF) throw new Error('Arquivos demais para um único backup.');
  const partes = [];
  const central = [];
  let pos = 0;

  for (const { nome, blob } of entradas) {
    const n = enc.encode(nome);
    const crc = await crc32(blob);
    if (blob.size >= MAX || pos >= MAX) throw new Error('O backup ficou grande demais (limite de 4 GB).');

    const local = new Uint8Array(30 + n.length);
    const v = new DataView(local.buffer);
    v.setUint32(0, 0x04034b50, true);
    v.setUint16(4, 20, true);
    v.setUint16(6, 0x0800, true); // nomes em UTF-8
    v.setUint16(10, hora, true);
    v.setUint16(12, dia, true);
    v.setUint32(14, crc, true);
    v.setUint32(18, blob.size, true);
    v.setUint32(22, blob.size, true);
    v.setUint16(26, n.length, true);
    local.set(n, 30);

    const cd = new Uint8Array(46 + n.length);
    const c = new DataView(cd.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(12, hora, true);
    c.setUint16(14, dia, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, blob.size, true);
    c.setUint32(24, blob.size, true);
    c.setUint16(28, n.length, true);
    c.setUint32(42, pos, true);
    cd.set(n, 46);

    partes.push(local, blob);
    central.push(cd);
    pos += local.length + blob.size;
  }

  const tamCentral = central.reduce((s, x) => s + x.length, 0);
  const fim = new Uint8Array(22);
  const e = new DataView(fim.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, entradas.length, true);
  e.setUint16(10, entradas.length, true);
  e.setUint32(12, tamCentral, true);
  e.setUint32(16, pos, true);
  return new Blob([...partes, ...central, fim], { type: 'application/zip' });
}

// File/Blob zip  →  [{ nome, blob, crc }]   (só aceita zips sem compressão, como os criados acima)
export async function lerZip(arquivo) {
  const invalido = () => new Error('Arquivo de backup inválido ou danificado.');
  const tam = arquivo.size;
  if (tam < 22) throw invalido();
  const cauda = new Uint8Array(await arquivo.slice(Math.max(0, tam - 65557), tam).arrayBuffer());
  let i = cauda.length - 22;
  while (i >= 0 && !(cauda[i] === 0x50 && cauda[i + 1] === 0x4b && cauda[i + 2] === 5 && cauda[i + 3] === 6)) i--;
  if (i < 0) throw invalido();

  const fim = new DataView(cauda.buffer, i);
  const n = fim.getUint16(10, true);
  const tamCD = fim.getUint32(12, true);
  const offCD = fim.getUint32(16, true);
  if (n === 0xFFFF || offCD === MAX || offCD + tamCD > tam) throw invalido();

  const cd = new DataView(await arquivo.slice(offCD, offCD + tamCD).arrayBuffer());
  const lista = [];
  let p = 0;
  for (let k = 0; k < n; k++) {
    if (p + 46 > cd.byteLength || cd.getUint32(p, true) !== 0x02014b50) throw invalido();
    const metodo = cd.getUint16(p + 10, true);
    const crc = cd.getUint32(p + 16, true);
    const tamanho = cd.getUint32(p + 24, true);
    const nl = cd.getUint16(p + 28, true);
    const el = cd.getUint16(p + 30, true);
    const cl = cd.getUint16(p + 32, true);
    const off = cd.getUint32(p + 42, true);
    const nome = dec.decode(new Uint8Array(cd.buffer, p + 46, nl));
    p += 46 + nl + el + cl;
    if (metodo !== 0) throw new Error('Este .zip foi recompactado por outro programa. Use o arquivo de backup original, sem abrir e salvar de novo.');
    lista.push({ nome, off, tamanho, crc });
  }

  const saida = [];
  for (const e of lista) {
    const lh = new DataView(await arquivo.slice(e.off, e.off + 30).arrayBuffer());
    if (lh.byteLength < 30 || lh.getUint32(0, true) !== 0x04034b50) throw invalido();
    const ini = e.off + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    if (ini + e.tamanho > tam) throw invalido();
    saida.push({ nome: e.nome, crc: e.crc, blob: arquivo.slice(ini, ini + e.tamanho) });
  }
  return saida;
}
