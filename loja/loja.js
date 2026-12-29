// Loja pública da Taliê: lê só a vitrine (loja/*) e os dados de contato (site/config).
// Nada de custos, clientes ou outras informações do ateliê chega até aqui.
import { initializeApp, getFirestore, connectFirestoreEmulator, collection, getDocs, doc, getDoc, getAuth, onAuthStateChanged, connectAuthEmulator } from '../js/vendor/firebase.js';
import { FIREBASE_CONFIG } from '../js/firebase-config.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reais = v => (+v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const WA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .1-1.3c0-.1-.2-.2-.5-.3z"/></svg>';

// peças de exemplo, só para a prévia enquanto a loja está vazia
const EXEMPLOS = [
  ['Caneca Curaçau', 120, 'Canecas', 'AT726', '8 cm × 9 cm · 300 ml', 'Esmalte reativo azul, cada uma sai de um jeito.'],
  ['Bowl Celadon', 160, 'Bowls', 'OX355', '15 cm × 7 cm', 'Para sopa, salada ou o café da manhã.'],
  ['Prato raso Areia', 140, 'Pratos', 'AT548', '26 cm', 'Borda irregular, acabamento acetinado.'],
  ['Vaso Ferrugem', 220, 'Vasos', 'OX8017', '12 cm × 18 cm', 'Esmalte com variação de tons terrosos.'],
  ['Xícara Leite', 95, 'Xícaras', 'AT530', '7 cm × 7 cm · 180 ml', 'Branco suave, para café coado.'],
  ['Travessa Mar', 260, 'Travessas', 'MX203', '30 cm × 20 cm', 'Para servir à mesa.'],
].map(([nome, preco, categoria, cod, medidas, descricao], i) => ({ id: 'ex' + i, nome, preco, categoria, medidas, descricao, foto: `../img/esmaltes/${cod}.jpg`, quantidade: 1, exemplo: true, vendida: i === 5, prontaEm: i < 2 ? new Date().toISOString() : '' }));

// WhatsApp do ateliê (o número não é mostrado na página; só abre a conversa)
const WHATS_PADRAO = '5516991550608';
let PECAS = [], CFG = {}, CAT = 'Todas';

async function carregar() {
  try {
    if (!FIREBASE_CONFIG) throw new Error('sem nuvem');
    const app = initializeApp(FIREBASE_CONFIG); const db = getFirestore(app);
    if (FIREBASE_CONFIG.emulador) connectFirestoreEmulator(db, '127.0.0.1', FIREBASE_CONFIG.portaFirestore || 8080);
    // mesmo login do app: se a pessoa já entrou, o botão vira "Minha conta"
    const auth = getAuth(app); if (FIREBASE_CONFIG.emulador) connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    onAuthStateChanged(auth, u => { const b = $('#entrar'); b.classList.toggle('logado', !!u); $('#entrarTxt').textContent = u ? 'Minha conta' : 'Entrar'; });
    const [s, c] = await Promise.all([getDocs(collection(db, 'loja')), getDoc(doc(db, 'site', 'config')).catch(() => null)]);
    PECAS = s.docs.map(d => d.data()).sort((a, b) => (a.vendida - b.vendida) || (b.prontaEm || b.atualizado || '').localeCompare(a.prontaEm || a.atualizado || ''));
    CFG = c?.exists() ? c.data() : {};
  } catch (e) { console.warn('loja', e); PECAS = []; }
  if (!PECAS.length) {
    PECAS = EXEMPLOS;
    const av = $('#aviso'); av.hidden = false;
    av.innerHTML = '<b>Prévia.</b> Estas peças são exemplos, com fotos dos esmaltes do ateliê. As peças de verdade aparecem aqui quando a Talita abrir uma peça pronta no app e tocar em “Mostrar na loja do site”.';
  }
  aplicarConfig(); chips(); grade(); abrirDoLink();
}

function aplicarConfig() {
  if (CFG.frase) $('#frase').textContent = CFG.frase;
  if (CFG.entrega) $('#entrega').textContent = CFG.entrega;
  const ig = (CFG.instagram || '@talieceramica').replace(/^@/, '');
  for (const a of [$('#ig'), $('#ig2'), $('#ig3')]) a.href = 'https://instagram.com/' + encodeURIComponent(ig);
  $('#ig2').textContent = '@' + ig;
}

function chips() {
  const cats = ['Todas', ...new Set(PECAS.map(p => p.categoria || 'Outros'))];
  $('#chips').hidden = cats.length < 3;
  $('#chips').innerHTML = cats.map(c => `<button type="button" aria-pressed="${c === CAT}" data-c="${esc(c)}">${esc(c)}</button>`).join('');
  document.querySelectorAll('#chips button').forEach(b => b.onclick = () => { CAT = b.dataset.c; chips(); grade(); });
}

function grade() {
  const ps = PECAS.filter(p => CAT === 'Todas' || (p.categoria || 'Outros') === CAT);
  $('#grade').innerHTML = ps.length ? ps.map(p => `<button class="peca" data-id="${esc(p.id)}" aria-label="${esc(p.nome)}, ${reais(p.preco)}">
      <div class="foto${p.vendida ? ' vendida' : ''}">${p.foto ? `<img src="${esc(p.foto)}" alt="" loading="lazy">` : ''}${p.vendida ? '<span class="selo">vendida</span>' : novo(p) ? '<span class="selo fogo">saiu do forno</span>' : p.quantidade === 1 ? '<span class="selo">peça única</span>' : ''}</div>
      <p class="nome">${esc(p.nome)}</p><span class="preco">${p.vendida ? 'vendida' : reais(p.preco)}</span></button>`).join('')
    : '<p class="vazio">Nenhuma peça nesta categoria agora. Siga o Instagram para ver as próximas fornadas.</p>';
  document.querySelectorAll('.peca').forEach(b => b.onclick = () => ficha(b.dataset.id));
}

const novo = p => p.prontaEm && Date.now() - new Date(p.prontaEm) < 21 * 864e5;
function linkWhats(p) {
  const msg = `Olá! Vi no site e tenho interesse na peça "${p.nome}" (${reais(p.preco)}). Ainda está disponível?`;
  const num = (CFG.whatsapp || WHATS_PADRAO).replace(/\D/g, '');
  if (num) return 'https://wa.me/' + (num.length <= 11 ? '55' + num : num) + '?text=' + encodeURIComponent(msg);
  return null;
}

function ficha(id) {
  const p = PECAS.find(x => x.id === id); if (!p) return;
  const wa = linkWhats(p);
  const ig = 'https://ig.me/m/' + encodeURIComponent((CFG.instagram || '@talieceramica').replace(/^@/, ''));
  $('#fichaConteudo').innerHTML = `<button class="fechar" aria-label="Fechar">×</button>
    ${p.foto ? `<img src="${esc(p.foto)}" alt="${esc(p.nome)}">` : '<div></div>'}
    <div class="txt"><h2>${esc(p.nome)}</h2><p class="valor">${reais(p.preco)}</p>
      ${p.descricao ? `<p>${esc(p.descricao)}</p>` : ''}
      <dl>${p.medidas ? `<dt>Medidas</dt><dd>${esc(p.medidas)}</dd>` : ''}${p.esmalte ? `<dt>Esmalte</dt><dd>${esc(p.esmalte)}</dd>` : ''}<dt>Disponível</dt><dd>${p.quantidade > 1 ? p.quantidade + ' unidades' : 'peça única'}</dd></dl>
      ${p.vendida ? '<span class="comprar" style="background:var(--suave)">Esta já foi para casa nova</span><p class="nota">Gostou? Chame no WhatsApp: dá para encomendar uma parecida.</p>' : p.exemplo ? '<span class="comprar" style="opacity:.55">Exemplo da prévia</span>' : wa ? `<a class="comprar" href="${wa}" target="_blank" rel="noopener">${WA} Quero esta peça</a>` : `<a class="comprar" href="${ig}" target="_blank" rel="noopener">Quero esta peça (Instagram)</a>`}
      <p class="nota">Feita à mão: pequenas variações de cor e forma fazem parte da peça.</p></div>`;
  const d = $('#ficha'); d.showModal(); history.replaceState(null, '', '#' + encodeURIComponent(p.id));
  d.querySelector('.fechar').onclick = () => d.close();
  d.onclick = e => { if (e.target === d) d.close(); };
  d.onclose = () => history.replaceState(null, '', location.pathname);
}
function abrirDoLink() { const id = decodeURIComponent(location.hash.slice(1)); if (id) ficha(id); }

carregar();
