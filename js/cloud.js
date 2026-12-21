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

// chama fn(estado) quando o login muda: 'sem-login' | 'aguardando' | 'verificar-email' | 'ok'
export function observar(fn) {
  iniciar();
  fb.getRedirectResult(auth).catch(e => console.warn('google', e));
  fb.onAuthStateChanged(auth, async u => {
    usuario = u; perfil = null;
    if (!u) return fn('sem-login');
    perfil = await lerPerfil(u.uid);
    if (!perfil) perfil = await criarPerfil(u, nomePendente || u.displayName || '');
    if (emailAdmin() && !u.emailVerified) return fn('verificar-email');
    fn(liberado() ? 'ok' : 'aguardando');
  });
}
async function lerPerfil(uid) {
  try { const s = await fb.getDoc(fb.doc(fs, 'usuarios', uid)); return s.exists() ? s.data() : null; } catch { return null; }
}
async function criarPerfil(u, nome) {
  const p = { uid: u.uid, email: u.email.toLowerCase(), nome: nome || u.email.split('@')[0], aprovado: u.email.toLowerCase() === ADMIN_EMAIL, criado: new Date().toISOString() };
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
  if (email.trim().toLowerCase() === ADMIN_EMAIL) await fb.sendEmailVerification(c.user);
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
    body: JSON.stringify({ _subject: 'Taliê: novo cadastro aguardando aprovação', _template: 'box', _captcha: 'false', nome, email, mensagem: 'Abra o app da Taliê, vá em Mais → Aprovar usuários e libere (ou recuse) este cadastro.', link: location.origin + location.pathname + '#/aprovar' }),
  }).catch(() => {});
}

// ----- aprovação (só a administradora) -----
export async function listarUsuarios() {
  const s = await fb.getDocs(fb.collection(fs, 'usuarios'));
  return s.docs.map(d => d.data()).sort((a, b) => (a.aprovado - b.aprovado) || (b.criado || '').localeCompare(a.criado || ''));
}
export const aprovar = (uid, sim = true) => fb.setDoc(fb.doc(fs, 'usuarios', uid), { aprovado: sim, aprovadoEm: new Date().toISOString() }, { merge: true });
export const recusar = uid => fb.deleteDoc(fb.doc(fs, 'usuarios', uid));

// ----- dados do usuário logado -----
const col = c => fb.collection(fs, 'dados', usuario.uid, c);
const limpa = o => JSON.parse(JSON.stringify(o));
export async function listar(c) { const s = await fb.getDocs(col(c)); return s.docs.map(d => d.data()); }
export async function pegar(c, id) { const s = await fb.getDoc(fb.doc(col(c), id)); return s.exists() ? s.data() : undefined; }
export async function gravar(c, obj) { await fb.setDoc(fb.doc(col(c), obj.id), limpa(obj)); }
export async function remover(c, id) { await fb.deleteDoc(fb.doc(col(c), id)); }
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
