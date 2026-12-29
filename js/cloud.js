// Conta e dados na nuvem (Firebase, plano grátis). Cada login tem os próprios dados,
// guardados em dados/{uid}/{coleção}/{id}, com cache offline no aparelho.
import * as fb from './vendor/firebase.js';
import { FIREBASE_CONFIG, ADMIN_EMAIL } from './firebase-config.js';

export const ativo = !!FIREBASE_CONFIG;
let app, auth, fs;
export let usuario = null;   // usuário do Firebase Auth
export let perfil = null;    // documento usuarios/{uid}

export function iniciar() {
  if (!ativo || app) return;
  app = fb.initializeApp(FIREBASE_CONFIG);
  auth = fb.getAuth(app);
  fs = fb.initializeFirestore(app, { localCache: fb.persistentLocalCache({ tabManager: fb.persistentMultipleTabManager() }), ignoreUndefinedProperties: true });
  if (FIREBASE_CONFIG.emulador) { fb.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); fb.connectFirestoreEmulator(fs, '127.0.0.1', FIREBASE_CONFIG.portaFirestore || 8080); }
}

export const ehAdmin = () => !!usuario && usuario.email?.toLowerCase() === ADMIN_EMAIL && usuario.emailVerified;
export const emailAdmin = () => !!usuario && usuario.email?.toLowerCase() === ADMIN_EMAIL;
export const liberado = () => ehAdmin() || perfil?.aprovado === true;

// tipo da conta: 'cliente' (vê as compras) | 'aluno' | 'ceramista' (usam o app) | 'admin'
export const tipo = () => ehAdmin() ? 'admin' : perfil?.aprovado ? (perfil.tipo && perfil.tipo !== 'cliente' ? perfil.tipo : 'ceramista') : 'cliente';
// chama fn(estado) quando o login muda: 'sem-login' | 'cliente' | 'verificar-email' | 'ok'
export function observar(fn) {
  iniciar();
  fb.getRedirectResult(auth).catch(e => console.warn('google', e));
  fb.onAuthStateChanged(auth, async u => {
    if (usuario?.uid !== u?.uid) fecharTudo();
    usuario = u; perfil = null;
    if (!u) return fn('sem-login');
    perfil = await lerPerfil(u.uid);
    if (!perfil) perfil = await criarPerfil(u, nomePendente || u.displayName || '');
    if (emailAdmin() && !u.emailVerified) return fn('verificar-email');
    fn(liberado() ? 'ok' : 'cliente');
  });
}
async function lerPerfil(uid) {
  try { const s = await fb.getDoc(fb.doc(fs, 'usuarios', uid)); return s.exists() ? s.data() : null; } catch { return null; }
}
async function criarPerfil(u, nome) {
  const p = { uid: u.uid, email: u.email.toLowerCase(), nome: nome || u.email.split('@')[0], aprovado: u.email.toLowerCase() === ADMIN_EMAIL, tipo: u.email.toLowerCase() === ADMIN_EMAIL ? 'admin' : 'cliente', criado: new Date().toISOString() };
  try { await fb.setDoc(fb.doc(fs, 'usuarios', u.uid), p); if (!p.aprovado) avisarAdmin(p.nome, p.email); } catch (e) { console.warn('perfil', e); }
  return p;
}
export async function recarregar() { await usuario?.reload(); await usuario?.getIdToken(true); usuario = auth.currentUser; perfil = await lerPerfil(usuario.uid); }

export async function entrar(email, senha) { await fb.signInWithEmailAndPassword(auth, email.trim(), senha); }
let nomePendente = '';
export async function cadastrar(nome, email, senha) {
  nomePendente = nome;
  const c = await fb.createUserWithEmailAndPassword(auth, email.trim(), senha);
  await fb.updateProfile(c.user, { displayName: nome }).catch(() => {});
  // confirmar o e-mail protege as compras de cada cliente (e o papel da administradora)
  await fb.sendEmailVerification(c.user).catch(() => {});
}
// entrar com Google: janela (popup); se o navegador bloquear, vai pela página do Google e volta
export async function entrarGoogle() {
  const prov = new fb.GoogleAuthProvider(); prov.setCustomParameters({ prompt: 'select_account' });
  try { await fb.signInWithPopup(auth, prov); }
  catch (e) { if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') await fb.signInWithRedirect(auth, prov); else throw e; }
}
export const reenviarVerificacao = () => fb.sendEmailVerification(auth.currentUser);
export const esqueciSenha = email => fb.sendPasswordResetEmail(auth, email.trim());
export const sair = () => fb.signOut(auth);

// aviso por e-mail para quem aprova (FormSubmit: grátis, sem conta; o 1º e-mail pede para ativar)
function avisarAdmin(nome, email) {
  fetch('https://formsubmit.co/ajax/' + ADMIN_EMAIL, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ _subject: 'Taliê: nova conta criada', _template: 'box', _captcha: 'false', nome, email, mensagem: 'A conta entrou como cliente (vê só as próprias compras). Se for aluna ou ceramista, abra o app em Mais → Contas e libere o app.', link: location.origin + location.pathname + '#/aprovar' }),
  }).catch(() => {});
}

// ----- aprovação (só a administradora) -----
export async function listarUsuarios() {
  const s = await fb.getDocs(fb.collection(fs, 'usuarios'));
  return s.docs.map(d => d.data()).sort((a, b) => (a.aprovado - b.aprovado) || (b.criado || '').localeCompare(a.criado || ''));
}
export const aprovar = (uid, sim = true) => definirTipo(uid, sim ? 'ceramista' : 'cliente');
export const definirTipo = (uid, t) => fb.setDoc(fb.doc(fs, 'usuarios', uid), { tipo: t, aprovado: t !== 'cliente', aprovadoEm: new Date().toISOString() }, { merge: true });
export const recusar = uid => fb.deleteDoc(fb.doc(fs, 'usuarios', uid));

// ----- dados do usuário logado -----
const col = c => fb.collection(fs, 'dados', usuario.uid, c);
const limpa = o => JSON.parse(JSON.stringify(o));
// cópia em memória de cada coleção, mantida em dia pelo Firestore (onSnapshot):
// as telas leem na hora, sem esperar a internet, e mudanças de outro aparelho chegam sozinhas.
const MEM = new Map(); // col -> { mapa: Map(id -> obj), pronto: Promise, parar }
let aoMudarRemoto = () => {};
export const quandoMudarRemoto = fn => { aoMudarRemoto = fn; };
function abrir(c) {
  let m = MEM.get(c); if (m) return m;
  m = { mapa: new Map() };
  m.pronto = new Promise(ok => {
    let primeira = true;
    m.parar = fb.onSnapshot(col(c), snap => {
      const novo = new Map(); snap.docs.forEach(d => novo.set(d.id, d.data())); m.mapa = novo;
      if (primeira) { primeira = false; ok(); } else if (!snap.metadata.hasPendingWrites) aoMudarRemoto(c);
    }, e => { console.warn('snapshot', c, e); ok(); });
  });
  MEM.set(c, m); return m;
}
export function preparar(cols) { cols.forEach(abrir); return Promise.all(cols.map(c => MEM.get(c).pronto)); }
export function fecharTudo() { MEM.forEach(m => m.parar?.()); MEM.clear(); }
export async function listar(c) { const m = abrir(c); await m.pronto; return [...m.mapa.values()].map(o => structuredClone(o)); }
export async function pegar(c, id) { const m = abrir(c); await m.pronto; const o = m.mapa.get(id); return o ? structuredClone(o) : undefined; }
export function gravar(c, obj) { const o = limpa(obj); abrir(c).mapa.set(o.id, o); return fb.setDoc(fb.doc(col(c), o.id), o); }
export function remover(c, id) { abrir(c).mapa.delete(id); return fb.deleteDoc(fb.doc(col(c), id)); }
export async function limparColecao(c) {
  const s = await fb.getDocs(col(c)); let b = fb.writeBatch(fs), n = 0;
  for (const d of s.docs) { b.delete(d.ref); if (++n % 400 === 0) { await b.commit(); b = fb.writeBatch(fs); } }
  await b.commit();
}
export async function gravarVarios(c, objs) {
  let b = fb.writeBatch(fs), n = 0;
  for (const o of objs) { b.set(fb.doc(col(c), o.id), limpa(o)); if (++n % 400 === 0) { await b.commit(); b = fb.writeBatch(fs); } }
  await b.commit();
}

// ----- loja pública (só a administradora publica; qualquer visitante lê) -----
// loja/{pecaId}: só o que a vitrine precisa (nunca custo, cliente ou anotação interna)
export async function lojaPublicar(item) { if (ehAdmin()) await fb.setDoc(fb.doc(fs, 'loja', item.id), limpa(item)); }
export async function lojaTirar(id) { if (ehAdmin()) await fb.deleteDoc(fb.doc(fs, 'loja', id)).catch(() => {}); }
export async function lojaIds() { const s = await fb.getDocs(fb.collection(fs, 'loja')); return s.docs.map(d => d.id); }
export async function siteConfig(v) {
  const ref = fb.doc(fs, 'site', 'config');
  if (v === undefined) { const s = await fb.getDoc(ref).catch(() => null); return s?.exists() ? s.data() : {}; }
  if (ehAdmin()) await fb.setDoc(ref, limpa(v));
}

// ----- compras dos clientes (a Talita registra a venda com o e-mail do cliente) -----
export async function registrarCompra(c) { if (ehAdmin()) await fb.setDoc(fb.doc(fs, 'compras', c.id), limpa({ ...c, email: c.email.trim().toLowerCase() })); }
export async function minhasCompras() {
  const s = await fb.getDocs(fb.query(fb.collection(fs, 'compras'), fb.where('email', '==', usuario.email.toLowerCase())));
  return s.docs.map(d => d.data()).sort((a, b) => (b.data || '').localeCompare(a.data || ''));
}
