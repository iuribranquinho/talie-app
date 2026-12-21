// Camada de dados: na nuvem (por login) quando o Firebase está configurado, senão só neste aparelho.
import * as local from './dblocal.js';
import * as cloud from './cloud.js';

export const COLECOES = local.COLECOES;
export const novoId = local.novoId;
const nuvem = () => cloud.ativo && cloud.usuario;

// ouvintes: a Brasa e as telas podem saber quando algo mudou
const ouvintes = new Set();
export const aoMudar = fn => ouvintes.add(fn);
const avisa = (col, obj, acao) => ouvintes.forEach(f => { try { f(col, obj, acao); } catch {} });

// abre todas as coleções de uma vez depois do login (em paralelo)
export const preparar = () => nuvem() ? cloud.preparar(COLECOES) : Promise.resolve();
export const listar = col => nuvem() ? cloud.listar(col) : local.listar(col);
export const pegar = (col, id) => nuvem() ? cloud.pegar(col, id) : local.pegar(col, id);
export async function salvar(col, obj) {
  if (!nuvem()) { const r = await local.salvar(col, obj); avisa(col, r, 'salvar'); return r; }
  if (!obj.id) obj.id = novoId();
  if (!obj.criado) obj.criado = new Date().toISOString();
  obj.atualizado = new Date().toISOString();
  // grava no cache local na hora (funciona offline); a sincronização segue em segundo plano
  cloud.gravar(col, obj).catch(e => console.warn('sync', e));
  avisa(col, obj, 'salvar');
  return obj;
}
export async function apagar(col, id) {
  if (!nuvem()) { await local.apagar(col, id); avisa(col, { id }, 'apagar'); return; }
  cloud.remover(col, id).catch(e => console.warn('sync', e)); avisa(col, { id }, 'apagar');
}
export async function cfg(chave, valor) {
  if (valor === undefined) { const r = await pegar('config', chave); return r ? r.v : undefined; }
  return salvar('config', { id: chave, v: valor });
}
export async function exportar() {
  const o = { app: 'talie', versao: 1, data: new Date().toISOString() };
  for (const c of COLECOES) o[c] = await listar(c);
  return o;
}
export async function importar(o) {
  if (o.app !== 'talie') throw new Error('Arquivo não é um backup da Taliê');
  if (!nuvem()) return local.importar(o);
  for (const c of COLECOES) { if (!Array.isArray(o[c])) continue; await cloud.limparColecao(c); await cloud.gravarVarios(c, o[c]); }
}
// dados que ficaram salvos só neste aparelho (versão sem login)
export async function dadosLocais() {
  const o = { app: 'talie', versao: 1 }; let total = 0;
  for (const c of COLECOES) { o[c] = await local.listar(c); if (c !== 'config' && c !== 'conversa') total += o[c].length; }
  return { o, total };
}
export async function levarLocaisParaConta() {
  const { o } = await dadosLocais();
  for (const c of COLECOES) if (o[c]?.length) await cloud.gravarVarios(c, o[c]);
}
