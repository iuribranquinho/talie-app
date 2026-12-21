// Armazenamento local (IndexedDB): tudo fica no aparelho, sem servidor.
const NOME = 'talie', VERSAO = 1;
export const COLECOES = ['pecas', 'fornadas', 'esmaltes', 'materiais', 'encomendas', 'clientes', 'lancamentos', 'conversa', 'config'];
let dbp;
function abrir() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(NOME, VERSAO);
    r.onupgradeneeded = () => { for (const c of COLECOES) if (!r.result.objectStoreNames.contains(c)) r.result.createObjectStore(c, { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
function tx(col, modo, fn) {
  return abrir().then(db => new Promise((res, rej) => {
    const t = db.transaction(col, modo); const st = t.objectStore(col);
    const out = fn(st); t.oncomplete = () => res(out && 'result' in out ? out.result : out); t.onerror = () => rej(t.error);
  }));
}
export const novoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const listar = col => tx(col, 'readonly', st => st.getAll());
export const pegar = (col, id) => tx(col, 'readonly', st => st.get(id));
export async function salvar(col, obj) {
  if (!obj.id) obj.id = novoId();
  if (!obj.criado) obj.criado = new Date().toISOString();
  obj.atualizado = new Date().toISOString();
  await tx(col, 'readwrite', st => st.put(obj));
  return obj;
}
export const apagar = (col, id) => tx(col, 'readwrite', st => st.delete(id));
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
  for (const c of COLECOES) {
    if (!Array.isArray(o[c])) continue;
    await tx(c, 'readwrite', st => { st.clear(); for (const x of o[c]) st.put(x); });
  }
}
