import * as db from './db.js';
import * as cloud from './cloud.js';
import * as brasa from './agent.js';
import { analisar, textoAnalise, PROGRAMAS_PADRAO, curvaTeorica, hhmm } from './firing.js';
import { CATALOGO } from './catalogo.js';
import { TIPOS, ETAPAS_TEMPO, FONTES, precificar, explicar, custoFornoPorCm2, custoQueima } from './pricing.js';

// ---------- utilidades ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = v => {
  let t = String(v ?? '').trim().replace(/\s|R\$/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.'); // 1.600,50
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ''); // 1.600
  const x = parseFloat(t); return isFinite(x) ? x : 0;
};
const reais = v => (+v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = (v, d = 1) => (+v || 0).toLocaleString('pt-BR', { maximumFractionDigits: d });
const dataBR = s => s ? new Date(s.length === 10 ? s + 'T12:00' : s).toLocaleDateString('pt-BR') : '';
const hoje = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const mesAtual = () => hoje().slice(0, 7);
const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|\s)_(.+?)_(?=\s|$)/g, '$1<i>$2</i>').replace(/(^|\s)\*(.+?)\*(?=\s|$)/g, '$1<i>$2</i>');
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => el.classList.remove('on'), 2200); }

export const ETAPAS = ['Modelagem', 'Secagem', 'Biscoito', 'Esmaltação', 'Queima de esmalte', 'Pronta', 'Vendida'];
const CONFIG_PADRAO = { valorHora: 30, argilaKg: 18, margem: 55, tarifaKwh: 0.95, potenciaKw: 3.5, usoPct: 60, tempoBiscoito: 9, tempoEsmalte: 8, areaPlaca: 1600, custosFixosMes: 300, pecasMes: 60, perdaPct: 10, embalagem: 5, taxaPct: 0 };
async function config() { return { ...CONFIG_PADRAO, ...(await db.cfg('ateliê') || {}) }; }

// foto -> JPEG reduzido
function lerFoto(file, max = 1000) {
  return new Promise((res, rej) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = rej; img.src = url;
  });
}

// rateio exato ao centavo (maiores restos)
export function ratear(totalReais, pesos) {
  const tot = Math.round(totalReais * 100), soma = pesos.reduce((a, b) => a + b, 0);
  if (!soma) return pesos.map(() => 0);
  const brutos = pesos.map(p => tot * p / soma), base = brutos.map(Math.floor);
  let resto = tot - base.reduce((a, b) => a + b, 0);
  brutos.map((b, i) => [b - Math.floor(b), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (resto-- > 0) base[i]++; });
  return base.map(c => c / 100);
}

// ---------- esquemas dos cadastros ----------
const ESQ = {
  pecas: { titulo: 'Peça', campos: [
    { k: 'foto', l: 'Foto', t: 'foto' },
    { k: 'nome', l: 'Nome da peça', t: 'text', req: 1 },
    { k: 'etapa', l: 'Etapa', t: 'select', op: ETAPAS },
    { k: 'tamanho', l: 'Tamanho', t: 'select', op: ['P', 'M', 'G'], meia: 1 },
    { k: 'quantidade', l: 'Quantidade', t: 'number', meia: 1 },
    { k: 'massa', l: 'Massa (argila)', t: 'text', dica: 'ex.: Oxid Stone Beige', meia: 1 },
    { k: 'argilaG', l: 'Argila (g)', t: 'number', meia: 1 },
    { k: 'esmalteId', l: 'Esmalte', t: 'ref', col: 'esmaltes', meia: 1 },
    { k: 'esmalteG', l: 'Esmalte (g)', t: 'number', meia: 1 },
    { k: 'area', l: 'Área na placa (cm²)', t: 'number', dica: 'diâmetro × diâmetro da base', meia: 1 },
    { k: 'horas', l: 'Horas de trabalho', t: 'number', meia: 1 },
    { k: 'preco', l: 'Preço de venda (R$)', t: 'number', meia: 1 },
    { k: 'encomendaId', l: 'Encomenda', t: 'ref', col: 'encomendas', rot: 'titulo', meia: 1 },
    { k: 'obs', l: 'Observações (internas)', t: 'textarea' },
    { k: 'naLoja', l: 'Mostrar na loja do site', t: 'select', op: ['Não', 'Sim'], meia: 1 },
    { k: 'categoria', l: 'Categoria na loja', t: 'select', op: ['Canecas', 'Xícaras', 'Pratos', 'Bowls', 'Vasos', 'Travessas', 'Decoração', 'Outros'], meia: 1 },
    { k: 'medidas', l: 'Medidas para a loja', t: 'text', dica: 'ex.: 8 cm × 9 cm, 300 ml' },
    { k: 'descricaoLoja', l: 'Descrição na loja', t: 'textarea', dica: 'o que o cliente vê: cor, uso, cuidados…' }] },
  esmaltes: { titulo: 'Esmalte', campos: [
    { k: 'foto', l: 'Foto da amostra / plaquinha', t: 'foto' },
    { k: 'nome', l: 'Nome', t: 'text', req: 1 },
    { k: 'codigo', l: 'Código', t: 'text', meia: 1 },
    { k: 'marca', l: 'Marca', t: 'text', dica: 'Oxid, próprio…', meia: 1 },
    { k: 'cor', l: 'Cor principal', t: 'color', meia: 1 },
    { k: 'acabamento', l: 'Acabamento', t: 'text', dica: 'Brilhante, reativo, fosco…', meia: 1 },
    { k: 'reativo', l: 'Reativo', t: 'select', op: ['Não', 'Pouco', 'Semi', 'Sim'], meia: 1 },
    { k: 'temperatura', l: 'Temperatura (°C)', t: 'text', dica: '1220–1240', meia: 1 },
    { k: 'camadas', l: 'Camadas', t: 'text', dica: '3 a 4', meia: 1 },
    { k: 'custoG', l: 'Custo por grama (R$)', t: 'number', meia: 1 },
    { k: 'estoqueG', l: 'Estoque (g)', t: 'number', meia: 1 },
    { k: 'minimoG', l: 'Estoque mínimo (g)', t: 'number', meia: 1 },
    { k: 'escorre', l: 'Escorre', t: 'select', op: ['Não', 'Leve', 'Fluido', 'Sim'], meia: 1 },
    { k: 'receita', l: 'Receita / lote', t: 'textarea', dica: 'matérias-primas e %; data do lote; rendimento' },
    { k: 'obs', l: 'Testes e observações', t: 'textarea' }] },
  materiais: { titulo: 'Material', campos: [
    { k: 'nome', l: 'Nome', t: 'text', req: 1 },
    { k: 'tipo', l: 'Tipo', t: 'select', op: ['Argila', 'Óxido', 'Matéria-prima', 'Ferramenta', 'Embalagem', 'Outro'], meia: 1 },
    { k: 'unidade', l: 'Unidade', t: 'select', op: ['kg', 'g', 'L', 'un'], meia: 1 },
    { k: 'qtd', l: 'Quantidade', t: 'number', meia: 1 },
    { k: 'minimo', l: 'Mínimo', t: 'number', meia: 1 },
    { k: 'custo', l: 'Custo por unidade (R$)', t: 'number', meia: 1 },
    { k: 'fornecedor', l: 'Fornecedor', t: 'text', meia: 1 },
    { k: 'obs', l: 'Observações', t: 'textarea' }] },
  encomendas: { titulo: 'Encomenda', campos: [
    { k: 'titulo', l: 'Título', t: 'text', req: 1, dica: 'ex.: 6 xícaras azuis' },
    { k: 'cliente', l: 'Cliente', t: 'ref', col: 'clientes', valorNome: 1, meia: 1 },
    { k: 'status', l: 'Status', t: 'select', op: ['Aberta', 'Em produção', 'Pronta', 'Entregue'], meia: 1 },
    { k: 'prazo', l: 'Prazo', t: 'date', meia: 1 },
    { k: 'valor', l: 'Valor total (R$)', t: 'number', meia: 1 },
    { k: 'sinal', l: 'Sinal recebido (R$)', t: 'number', meia: 1 },
    { k: 'itens', l: 'Itens e detalhes', t: 'textarea' }] },
  clientes: { titulo: 'Cliente', campos: [
    { k: 'nome', l: 'Nome', t: 'text', req: 1 },
    { k: 'telefone', l: 'WhatsApp', t: 'tel', meia: 1 },
    { k: 'instagram', l: 'Instagram', t: 'text', meia: 1 },
    { k: 'tipo', l: 'Tipo', t: 'select', op: ['Cliente', 'Aluna/aluno', 'Loja parceira'] },
    { k: 'email', l: 'E-mail', t: 'email', meia: 1 },
    { k: 'obs', l: 'Observações', t: 'textarea' }] },
  lancamentos: { titulo: 'Lançamento', campos: [
    { k: 'tipo', l: 'Tipo', t: 'select', op: ['Entrada', 'Saída'], meia: 1 },
    { k: 'data', l: 'Data', t: 'date', meia: 1 },
    { k: 'descricao', l: 'Descrição', t: 'text', req: 1 },
    { k: 'valor', l: 'Valor (R$)', t: 'number', meia: 1 },
    { k: 'categoria', l: 'Categoria', t: 'select', op: ['Venda', 'Encomenda', 'Aula', 'Feira', 'Material', 'Energia', 'Forno', 'Embalagem', 'Transporte', 'Outro'], meia: 1 },
    { k: 'pago', l: 'Situação', t: 'select', op: ['Pago', 'A pagar / a receber'] }] },
};

// endereço da loja a partir do app
const LOJA_URL = 'loja/';

// ---------- roteador ----------
const rotas = {};
const rota = (p, f) => rotas[p] = f;
// uma tela por vez: se pedirem outra enquanto esta ainda monta, a mais nova roda logo em seguida
// (antes, uma tela lenta podia terminar depois e cobrir a que a aba já mostrava)
let montando = false, pendente = false;
async function render() {
  if (montando) { pendente = true; return; }
  montando = true;
  try {
    do { pendente = false; await Promise.race([montar(), new Promise(r => setTimeout(r, 6000))]); } while (pendente);
  } finally { montando = false; }
}
async function montar() {
  if (!LIBERADO) return;
  const h = location.hash.replace(/^#/, '').split('?')[0] || '/';
  const [_, a = '', b = '', c = ''] = h.split('/');
  const app = $('#app'); $('#topo-acao').innerHTML = '';
  document.querySelector('.fab')?.remove(); document.querySelector('.compor')?.remove();
  const aba = { '': 'inicio', pecas: 'pecas', peca: 'pecas', brasa: 'brasa', fornadas: 'fornadas', fornada: 'fornadas' }[a] || 'mais';
  $$('#abas a').forEach(x => x.classList.toggle('ativa', x.dataset.aba === aba));
  $('#voltar').hidden = !['peca', 'fornada', 'editar', 'esmaltes', 'encomendas', 'clientes', 'estoque', 'financeiro', 'calculadora', 'ajustes', 'caderno', 'esmalte'].includes(a);
  try { await (rotas[a] || rotas[''])(app, b, c); } catch (e) { console.error(e); app.innerHTML = `<div class="cartao">Erro: ${esc(e.message)}</div>`; }
  window.scrollTo(0, a === 'brasa' ? document.body.scrollHeight : 0);
}
addEventListener('hashchange', render);
// tocar na aba da tela atual também redesenha (no celular, se algo travou, um toque resolve)
$$('#abas a').forEach(a => a.addEventListener('click', () => { if (a.getAttribute('href') === location.hash || (a.getAttribute('href') === '#/' && !location.hash)) render(); }));
$('#voltar').onclick = () => history.length > 1 ? history.back() : (location.hash = '#/');

function fab(href, rot = '+') { const a = document.createElement('a'); a.className = 'btn arg fab'; a.href = href; a.textContent = rot; a.setAttribute('aria-label', 'Adicionar'); document.body.append(a); }

// ---------- formulário genérico ----------
async function campoHTML(c, v) {
  const id = 'f_' + c.k; let inp;
  if (c.t === 'select') inp = `<select id="${id}" name="${c.k}">${c.op.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  else if (c.t === 'textarea') inp = `<textarea id="${id}" name="${c.k}" placeholder="${esc(c.dica || '')}">${esc(v)}</textarea>`;
  else if (c.t === 'foto') inp = `<input type="file" accept="image/*" id="${id}" data-foto="${c.k}"><input type="hidden" name="${c.k}" value="${esc(v || '')}">${v ? `<img class="foto-prev" src="${v}">` : ''}`;
  else if (c.t === 'ref') {
    const itens = await db.listar(c.col); const rot = c.rot || 'nome';
    inp = `<select id="${id}" name="${c.k}"><option value="">—</option>${itens.map(i => { const val = c.valorNome ? i[rot] : i.id; return `<option value="${esc(val)}" ${val === v ? 'selected' : ''}>${esc(i[rot])}</option>`; }).join('')}</select>`;
  } else {
    const tipo = c.t === 'number' ? 'text" inputmode="decimal' : c.t;
    inp = `<input type="${tipo}" id="${id}" name="${c.k}" value="${esc(c.t === 'color' ? (v || '#7FA6A0') : v)}" placeholder="${esc(c.dica || '')}" ${c.req ? 'required' : ''}>`;
  }
  return `<div class="campo"><label for="${id}">${esc(c.l)}</label>${inp}</div>`;
}
async function formulario(app, col, id, padrao = {}) {
  const e = ESQ[col]; const obj = id ? await db.pegar(col, id) : { ...padrao };
  if (id && !obj) { app.innerHTML = '<div class="vazio">Não encontrado.</div>'; return; }
  let html = '', buf = [];
  for (const c of e.campos) {
    const h = await campoHTML(c, obj[c.k]);
    if (c.meia) { buf.push(h); if (buf.length === 2) { html += `<div class="duas">${buf.join('')}</div>`; buf = []; } }
    else { if (buf.length) { html += `<div class="duas">${buf.join('')}</div>`; buf = []; } html += h; }
  }
  if (buf.length) html += `<div class="duas">${buf.join('')}<div></div></div>`;
  app.innerHTML = `<h1>${id ? 'Editar' : 'Nova'} ${e.titulo.toLowerCase()}</h1><form id="frm">${html}
    <div class="btns"><button class="btn arg" type="submit">Salvar</button>${id ? '<button class="btn perigo" type="button" id="apagar">Apagar</button>' : ''}</div></form>`;
  $$('[data-foto]', app).forEach(inp => inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return; const url = await lerFoto(f);
    const h = inp.nextElementSibling; h.value = url;
    let img = h.nextElementSibling; if (!img) { img = document.createElement('img'); img.className = 'foto-prev'; h.after(img); } img.src = url;
  });
  $('#frm').onsubmit = async ev => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    for (const c of e.campos) { if (c.t === 'foto') { const v = fd.get(c.k) || ''; if (v !== obj[c.k]) { obj.fotoPropria = true; obj.fotoCatalogo = false; } obj[c.k] = v; } else obj[c.k] = c.t === 'number' ? (fd.get(c.k) === '' ? '' : n(fd.get(c.k))) : fd.get(c.k); }
    if (col === 'pecas') { obj.historico = obj.historico || []; if (!obj.historico.length || obj.historico.at(-1).etapa !== obj.etapa) obj.historico.push({ etapa: obj.etapa, data: new Date().toISOString() }); }
    await db.salvar(col, obj); toast('Salvo'); history.back();
  };
  if (id) $('#apagar').onclick = async () => { if (confirm('Apagar de vez?')) { await db.apagar(col, id); toast('Apagado'); history.go(-2); } };
}
rota('editar', (app, col, id) => formulario(app, col, id === 'novo' ? null : id, Object.fromEntries(new URLSearchParams(location.hash.split('?')[1] || ''))));

// ---------- INÍCIO ----------
rota('', async app => {
  const [pecas, encs, mats, esms, lancs, f, cf] = await Promise.all([db.listar('pecas'), db.listar('encomendas'), db.listar('materiais'), db.listar('esmaltes'), db.listar('lancamentos'), brasa.queimaAtiva(), config()]);
  const h = new Date().getHours(); const saud = h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  const mes = lancs.filter(l => (l.data || '').startsWith(mesAtual()));
  const ent = mes.filter(l => l.tipo === 'Entrada').reduce((s, l) => s + n(l.valor), 0), sai = mes.filter(l => l.tipo === 'Saída').reduce((s, l) => s + n(l.valor), 0);
  const ativas = pecas.filter(p => !['Pronta', 'Vendida'].includes(p.etapa));
  const prox = encs.filter(e => e.status !== 'Entregue' && e.prazo).sort((a, b) => a.prazo.localeCompare(b.prazo)).slice(0, 4);
  const baixos = [...mats.filter(m => m.minimo !== '' && n(m.qtd) <= n(m.minimo)).map(m => m.nome), ...esms.filter(e => e.minimoG !== '' && e.minimoG != null && n(e.estoqueG) <= n(e.minimoG)).map(e => 'Esmalte ' + e.nome)];
  let queima = '';
  if (f?.acompanhamento?.leituras?.length) {
    const a = analisar({ programa: brasa.programaDaFornada(f), inicio: f.acompanhamento.inicio, leituras: f.acompanhamento.leituras, desligou: f.acompanhamento.desligou });
    const p = a.previsoes[a.previsoes.length - 1 > 0 ? (a.descendo ? 0 : a.previsoes.length - 1) : 0];
    queima = `<a class="cartao link" href="#/fornada/${f.id}" style="border-color:var(--forno)"><div class="linha"><span class="tag fogo">🔥 queimando</span><span class="mudo">${hhmm(a.ult.t, a.ult.t)}</span></div>
      <h2 style="margin:8px 0 2px">${num(a.ult.T, 0)} °C · ${esc(a.fase.nome)}</h2><div class="mudo">${p ? esc(p.rotulo) + ': ' + (p.hora2 ? `${hhmm(p.hora, a.ult.t)}–${hhmm(p.hora2, a.ult.t)}` : hhmm(p.hora, a.ult.t)) : ''}</div></a>`;
  }
  app.innerHTML = `<h1>${saud}, ${esc((cloud.ativo && cloud.perfil?.nome ? cloud.perfil.nome : "Talita").split(" ")[0])}.</h1><p class="mudo" style="margin-top:-4px">Cada peça conta.</p>
    ${queima}
    <div class="secao">0 1 · Ateliê agora</div>
    <div class="grade">
      <a class="kpi" href="#/pecas" style="text-decoration:none;color:inherit"><b>${ativas.length}</b><span>peças em produção</span></a>
      <div class="kpi"><b>${pecas.filter(p => p.etapa === 'Pronta').length}</b><span>prontas para vender</span></div>
      <a class="kpi" href="#/encomendas" style="text-decoration:none;color:inherit"><b>${encs.filter(e => e.status !== 'Entregue').length}</b><span>encomendas abertas</span></a>
      <a class="kpi" href="#/financeiro" style="text-decoration:none;color:inherit"><b style="color:${ent - sai >= 0 ? 'var(--celadon)' : 'var(--perigo)'}">${reais(ent - sai)}</b><span>resultado do mês</span></a>
    </div>
    <div class="secao">0 2 · Produção por etapa</div>
    <div class="cartao">${ETAPAS.slice(0, 6).map(e => { const q = pecas.filter(p => (p.etapa || 'Modelagem') === e).length; const mx = Math.max(1, ...ETAPAS.map(x => pecas.filter(p => (p.etapa || 'Modelagem') === x).length)); return `<div style="margin:6px 0"><div class="linha"><span>${e}</span><b>${q}</b></div><div class="progresso"><i style="width:${q / mx * 100}%"></i></div></div>`; }).join('')}</div>
    ${prox.length ? `<div class="secao">0 3 · Próximas entregas</div><div class="cartao"><ul class="lista">${prox.map(e => `<li><a href="#/editar/encomendas/${e.id}" class="linha"><span>${esc(e.titulo)}<br><span class="mudo">${esc(e.cliente || '')}</span></span><span class="tag ${e.prazo < hoje() ? 'alerta' : ''}">${dataBR(e.prazo)}</span></a></li>`).join('')}</ul></div>` : ''}
    ${baixos.length ? `<div class="secao">Estoque baixo</div><div class="regra">${baixos.map(esc).join(' · ')}</div>` : ''}
    <div class="secao">Atalhos</div>
    <div class="btns" style="margin-top:0"><a class="btn" href="#/editar/pecas/novo">+ Peça</a><a class="btn sec" href="#/brasa">Mandar leitura do forno</a><a class="btn sec" href="#/calculadora">Precificar peça</a></div>`;
});

// ---------- PEÇAS (kanban) ----------
rota('pecas', async app => {
  const [pecas, esms] = await Promise.all([db.listar('pecas'), db.listar('esmaltes')]);
  const esm = Object.fromEntries(esms.map(e => [e.id, e]));
  const busca = sessionStorage.buscaPecas || '';
  const filtra = p => !busca || (p.nome + ' ' + (p.massa || '') + ' ' + (esm[p.esmalteId]?.nome || '')).toLowerCase().includes(busca.toLowerCase());
  app.innerHTML = `<div class="linha"><h1>Produção</h1><span class="mudo">${pecas.length} peças</span></div>
    <input id="busca" placeholder="Buscar peça, massa ou esmalte" value="${esc(busca)}" style="margin-bottom:12px">
    <p class="mudo" style="margin:-4px 0 10px">Segure e arraste um cartão para mudar de etapa, ou abra a peça.</p>
    <div class="kanban">${ETAPAS.map(et => { const ps = pecas.filter(p => (p.etapa || 'Modelagem') === et && filtra(p)); return `<section class="coluna" data-etapa="${et}"><h3><span>${et}</span><span>${ps.length}</span></h3>
      ${ps.map(p => `<a class="card-peca" href="#/peca/${p.id}" data-id="${p.id}">${p.foto ? `<img class="miniatura" src="${p.foto}">` : `<span class="miniatura" style="background:${esm[p.esmalteId]?.cor || '#E8DCCB'}"></span>`}
        <span><span class="t">${esc(p.nome)}</span><br><span class="mudo">${esc([p.tamanho, esm[p.esmalteId]?.nome].filter(Boolean).join(' · '))}${p.quantidade > 1 ? ' · ' + p.quantidade + ' un' : ''}</span></span></a>`).join('') || '<p class="mudo" style="text-align:center">—</p>'}</section>`; }).join('')}</div>`;
  $('#busca').oninput = e => { sessionStorage.buscaPecas = e.target.value; clearTimeout(render.t); render.t = setTimeout(render, 300); };
  fab('#/editar/pecas/novo');
  arrastar(app);
});
function arrastar(app) {
  app._fimArrastar?.abort(); const ac = new AbortController(); app._fimArrastar = ac; const sig = { signal: ac.signal };
  let seg, card, fantasma, alvo, mover = false;
  app.querySelectorAll('.card-peca').forEach(c => {
    c.addEventListener('pointerdown', e => {
      card = c; mover = false;
      seg = setTimeout(() => { mover = true; c.classList.add('arrastando'); navigator.vibrate?.(15);
        fantasma = c.cloneNode(true); Object.assign(fantasma.style, { position: 'fixed', pointerEvents: 'none', width: c.offsetWidth + 'px', zIndex: 30, opacity: .9, left: e.clientX - 40 + 'px', top: e.clientY - 20 + 'px' }); document.body.append(fantasma); }, 350);
    });
    c.addEventListener('click', e => { if (mover) e.preventDefault(); });
    c.addEventListener('contextmenu', e => e.preventDefault());
  });
  const fim = async () => {
    clearTimeout(seg);
    if (mover && card && alvo) {
      const p = await db.pegar('pecas', card.dataset.id); const et = alvo.dataset.etapa;
      if (p.etapa !== et) { p.etapa = et; (p.historico ||= []).push({ etapa: et, data: new Date().toISOString() }); await db.salvar('pecas', p); toast(`${p.nome} → ${et}`); }
    }
    fantasma?.remove(); fantasma = null; card?.classList.remove('arrastando'); $$('.coluna').forEach(x => x.classList.remove('alvo'));
    if (mover && alvo) render(); card = null; alvo = null; setTimeout(() => mover = false, 50);
  };
  app.addEventListener('pointermove', e => {
    if (!mover) { if (card && seg && (Math.abs(e.movementX) + Math.abs(e.movementY) > 6)) clearTimeout(seg); return; }
    e.preventDefault(); fantasma.style.left = e.clientX - 40 + 'px'; fantasma.style.top = e.clientY - 20 + 'px';
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('.coluna');
    $$('.coluna').forEach(x => x.classList.toggle('alvo', x === el)); alvo = el;
    const k = $('.kanban'); const r = k.getBoundingClientRect(); if (e.clientX > r.right - 30) k.scrollLeft += 12; if (e.clientX < r.left + 30) k.scrollLeft -= 12;
  }, { passive: false, signal: ac.signal });
  app.addEventListener('pointerup', fim, sig); app.addEventListener('pointercancel', fim, sig);
}

async function custoPeca(p, cf) {
  const esm = p.esmalteId ? await db.pegar('esmaltes', p.esmalteId) : null;
  const todas = await db.listar('fornadas'); const pecas = await db.listar('pecas');
  const fornadas = todas.filter(f => (f.pecas || []).some(x => x.id === p.id));
  let fornoValor = null;
  if (fornadas.length) { fornoValor = 0; for (const f of fornadas) fornoValor += rateioFornada(f, pecas, cf).find(x => x.id === p.id)?.valor || 0; }
  const fi = p.ficha || {}; const tipo = fi.tipo || 'outro'; const T = TIPOS[tipo];
  const tempos = { ...(fi.tempos || T.t) };
  if (p.horas && !fi.tempos) { const s = Object.values(tempos).reduce((a, b) => a + b, 0); for (const k in tempos) tempos[k] = tempos[k] * p.horas * 60 / s; }
  const r = precificar({ ...fi, tipo, d: fi.d || T.med.d, h: fi.h || T.med.h, argilaG: p.argilaG || fi.argilaG, esmalteG: p.esmalteG || fi.esmalteG, pegada: p.area || '', custoG: n(esm?.custoG) || fi.custoG || 0.15, tempos, margem: fi.margem ?? cf.margem, taxaPct: fi.taxaPct ?? cf.taxaPct, fornoValor }, cf, custoFornoPorCm2(todas, cf));
  return { r, esm, fornadas, estimado: !fornadas.length };
}

rota('peca', async (app, id) => {
  const p = await db.pegar('pecas', id); if (!p) { app.innerHTML = '<div class="vazio">Peça não encontrada.</div>'; return; }
  const cf = await config(); const c = await custoPeca(p, cf);
  const i = ETAPAS.indexOf(p.etapa || 'Modelagem');
  const r = c.r, P = r.partes;
  app.innerHTML = `${p.foto ? `<img class="foto-prev" src="${p.foto}" style="max-height:320px;margin:0 0 12px">` : ''}
    <div class="linha"><h1 style="margin:0">${esc(p.nome)}</h1><a class="btn sec peq" href="#/editar/pecas/${p.id}">Editar</a></div>
    <p class="mudo">${esc([p.tamanho && 'Tamanho ' + p.tamanho, p.massa, c.esm?.nome].filter(Boolean).join(' · '))}</p>
    <div class="cartao"><div class="linha"><span class="tag ${p.etapa === 'Pronta' ? 'ok' : ''}">${esc(p.etapa || 'Modelagem')}</span><span class="mudo">${p.historico?.length ? 'desde ' + dataBR(p.historico.at(-1).data) : ''}</span></div>
      <div class="btns">${i > 0 ? `<button class="btn sec peq" data-mv="${i - 1}">‹ ${ETAPAS[i - 1]}</button>` : ''}${i < ETAPAS.length - 1 ? `<button class="btn peq" data-mv="${i + 1}">${ETAPAS[i + 1]} ›</button>` : ''}</div></div>
    <div class="secao">Custo da peça</div>
    <div class="cartao"><table class="tabela">
      <tr><td>Argila (${num(r.argilaG, 0)} g)</td><td class="n">${reais(P.argila)}</td></tr>
      <tr><td>Esmalte (${num(r.esmalteG, 0)} g)</td><td class="n">${reais(P.esmalte)}</td></tr>
      <tr><td>Queima ${c.estimado ? '<span class="mudo">(pela área na placa)</span>' : `<span class="mudo">(${c.fornadas.length} fornada${c.fornadas.length > 1 ? 's' : ''} real${c.fornadas.length > 1 ? 'is' : ''})</span>`}</td><td class="n">${reais(P.forno)}</td></tr>
      <tr><td>Trabalho (${num(r.minutos, 0)} min)</td><td class="n">${reais(P.mao)}</td></tr>
      <tr><td>Fixos, embalagem e perdas</td><td class="n">${reais(P.fixos + P.embalagem + P.perdas)}</td></tr>
      <tr><th>Custo</th><th class="n">${reais(r.custo)}</th></tr>
      <tr><td>Preço sugerido</td><td class="n"><b>${reais(r.recomendado)}</b></td></tr>
      ${p.preco ? `<tr><td>Preço definido</td><td class="n">${reais(p.preco)} <span class="mudo">(lucro ${num((p.preco / r.custo - 1) * 100, 0)}%)</span></td></tr>` : ''}
    </table>${p.ficha ? '' : '<p class="mudo" style="margin-bottom:0">Estimativa rápida. Precifique com a Ceres para usar as medidas e os tempos reais.</p>'}</div>
    <a class="btn sec cheio" href="#/calculadora/${p.id}" style="margin-bottom:10px">${p.ficha ? 'Refazer a precificação' : 'Precificar com a Ceres'}</a>
    ${p.etapa === 'Pronta' && cloud.ehAdmin() ? `<button class="btn sec cheio" id="loja" style="margin-bottom:10px">${p.naLoja === 'Sim' ? '✓ Na loja do site · tirar' : 'Mostrar na loja do site'}</button>` : ''}
    ${p.etapa === 'Pronta' ? `<button class="btn arg cheio" id="vender">Registrar venda${p.preco ? ' por ' + reais(p.preco) : ''}</button>` : ''}
    ${p.obs ? `<div class="secao">Observações</div><div class="cartao" style="white-space:pre-wrap">${esc(p.obs)}</div>` : ''}
    ${p.historico?.length ? `<div class="secao">Histórico</div><ul class="lista">${p.historico.slice().reverse().map(h => `<li class="linha"><span>${esc(h.etapa)}</span><span class="mudo">${new Date(h.data).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span></li>`).join('')}</ul>` : ''}`;
  $$('[data-mv]', app).forEach(b => b.onclick = async () => { p.etapa = ETAPAS[+b.dataset.mv]; (p.historico ||= []).push({ etapa: p.etapa, data: new Date().toISOString() }); await db.salvar('pecas', p); toast('Etapa: ' + p.etapa); render(); });
  const lj = $('#loja'); if (lj) lj.onclick = async () => {
    if (p.naLoja !== 'Sim' && !p.preco) { const pr = n(prompt('Preço na loja (R$):', num(r.recomendado, 2))); if (!pr) return; p.preco = pr; }
    p.naLoja = p.naLoja === 'Sim' ? 'Não' : 'Sim'; await db.salvar('pecas', p); toast(p.naLoja === 'Sim' ? 'Está na loja' : 'Saiu da loja'); render();
  };
  const v = $('#vender'); if (v) v.onclick = async () => {
    const valor = n(prompt('Valor da venda (R$):', p.preco || num(r.recomendado, 2))); if (!valor) return;
    const email = cloud.ativo && cloud.ehAdmin() ? (prompt('E-mail do cliente (para a compra aparecer na conta dele). Pode deixar vazio:', '') || '').trim() : '';
    const lanc = await db.salvar('lancamentos', { tipo: 'Entrada', data: hoje(), descricao: 'Venda: ' + p.nome, valor, categoria: 'Venda', pago: 'Pago', pecaId: p.id, emailCliente: email });
    if (email.includes('@')) { try { await cloud.registrarCompra({ id: lanc.id, email, nome: p.nome, valor, data: hoje(), foto: await fotoLoja(p.foto, 300), pecaId: p.id }); } catch (e) { console.warn('compra', e); } }
    p.etapa = 'Vendida'; p.preco = valor; (p.historico ||= []).push({ etapa: 'Vendida', data: new Date().toISOString() }); await db.salvar('pecas', p); toast('Venda registrada'); render();
  };
});

// ---------- FORNADAS ----------
function rateioFornada(f, pecas, cf) {
  const total = f.custoManual || !cf ? n(f.custo) : custoQueima(cf, f.tipo);
  const itens = (f.pecas || []).map(x => ({ ...x, p: pecas.find(p => p.id === x.id) })).filter(x => x.p);
  const vals = ratear(total, itens.map(x => n(x.area) || n(x.p.area) || 100));
  return itens.map((x, i) => ({ id: x.id, nome: x.p.nome, area: n(x.area) || n(x.p.area) || 100, valor: vals[i] }));
}
rota('fornadas', async app => {
  const fs = (await db.listar('fornadas')).sort((a, b) => (b.data || '').localeCompare(a.data || ''));
  const cf = await config();
  app.innerHTML = `<h1>Fornadas</h1><p class="mudo" style="margin-top:-4px">Caderno de queima: uma linha por fornada.</p>
    ${fs.length ? `<div class="cartao"><ul class="lista">${fs.map(f => `<li><a href="#/fornada/${f.id}"><div class="linha"><b>${esc(f.nome || 'Fornada')}</b><span class="tag ${f.status === 'queimando' ? 'fogo' : f.status === 'concluída' ? 'ok' : ''}">${esc(f.status || 'planejada')}</span></div>
      <span class="mudo">${dataBR(f.data)} · ${esc(f.tipo || '')} · ${esc(brasa.programaDaFornada(f)?.nome || '')} · ${(f.pecas || []).length} peças · ${reais(f.custoManual ? f.custo : custoQueima(cf, f.tipo))}</span></a></li>`).join('')}</ul></div>`
    : '<div class="vazio"><span class="ic">🔥</span>Nenhuma fornada ainda.<br>Crie uma para registrar a carga, o custo e acompanhar a queima.</div>'}`;
  fab('#/fornada/nova');
});
rota('fornada', async (app, id) => {
  const cf = await config(); const pecas = await db.listar('pecas');
  let f = id === 'nova' ? { nome: 'Fornada ' + new Date().toLocaleDateString('pt-BR'), tipo: 'biscoito', data: hoje(), status: 'planejada', programa: PROGRAMAS_PADRAO[1], pecas: [], custo: '' } : await db.pegar('fornadas', id);
  if (!f) { app.innerHTML = '<div class="vazio">Fornada não encontrada.</div>'; return; }
  const prog = brasa.programaDaFornada(f);
  const horas = n(f.tipo === 'biscoito' ? cf.tempoBiscoito : cf.tempoEsmalte) || (curvaTeorica(prog, 0, 25).at(-1).t) / 60;
  const estimado = custoQueima({ ...cf, tempoBiscoito: horas, tempoEsmalte: horas }, f.tipo);
  const rat = rateioFornada(f, pecas, cf);
  const areaUsada = rat.reduce((s, x) => s + x.area, 0);
  const etapaAlvo = f.tipo === 'biscoito' ? 'Biscoito' : 'Queima de esmalte';
  const candidatas = pecas.filter(p => !(f.pecas || []).some(x => x.id === p.id) && ['Secagem', 'Biscoito', 'Esmaltação', 'Queima de esmalte'].includes(p.etapa));
  let analise = null;
  if (f.acompanhamento?.leituras?.length) analise = analisar({ programa: prog, inicio: f.acompanhamento.inicio, leituras: f.acompanhamento.leituras, desligou: f.acompanhamento.desligou });

  app.innerHTML = `<form id="ff">
    <div class="campo"><label>Nome</label><input name="nome" value="${esc(f.nome)}"></div>
    <div class="duas"><div class="campo"><label>Tipo</label><select name="tipo">${['biscoito', 'esmalte'].map(t => `<option ${f.tipo === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="campo"><label>Data</label><input type="date" name="data" value="${esc(f.data)}"></div></div>
    <div class="campo"><label>Programa do controlador</label><select name="programa">${PROGRAMAS_PADRAO.map(p => `<option value="${p.id}" ${prog.id === p.id ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}<option value="custom" ${prog.id === 'custom' ? 'selected' : ''}>Personalizado…</option></select></div>
    <div id="custom" ${prog.id === 'custom' ? '' : 'hidden'} class="cartao"><label>Segmentos: rampa °C/h, alvo °C, patamar min (um por linha)</label>
      <textarea name="segs" placeholder="150, 1195, 20">${prog.id === 'custom' ? prog.segmentos.map(s => `${s.rate}, ${s.alvo}, ${s.patamar}`).join('\n') : ''}</textarea></div>
    <div class="duas"><div class="campo"><label>Custo da fornada (R$)</label><input name="custo" inputmode="decimal" value="${f.custoManual ? esc(f.custo) : ''}" placeholder="estimado ${num(estimado, 2)}"></div>
      <div class="campo"><label>Status</label><select name="status">${['planejada', 'queimando', 'concluída'].map(s => `<option ${f.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div></div>
    <p class="mudo" style="margin-top:-6px">Estimativa de energia: ${num(cf.potenciaKw)} kW × ${num(horas)} h × ${num(cf.usoPct)}% × ${reais(cf.tarifaKwh)}/kWh ≈ ${reais(estimado)}. Deixe em branco para usar essa conta; preencha só se souber o custo real (ex.: pelo medidor).</p>
    <div class="tres"><div class="campo"><label>Cone alvo</label><input name="coneAlvo" value="${esc(f.coneAlvo || '')}"></div><div class="campo"><label>Cone real</label><input name="coneReal" value="${esc(f.coneReal || '')}"></div><div class="campo"><label>Pico real °C</label><input name="picoReal" inputmode="decimal" value="${esc(f.picoReal || '')}"></div></div>
    <div class="campo"><label>Foto da carga</label><input type="file" accept="image/*" data-foto="foto"><input type="hidden" name="foto" value="${esc(f.foto || '')}">${f.foto ? `<img class="foto-prev" src="${f.foto}">` : ''}</div>
    <div class="campo"><label>Observações / resultado</label><textarea name="obs">${esc(f.obs || '')}</textarea></div>
    <div class="btns"><button class="btn arg">Salvar fornada</button>${id !== 'nova' ? '<button type="button" class="btn perigo" id="apagar">Apagar</button>' : ''}</div></form>
    ${id === 'nova' ? '' : `
    <div class="secao">Carga e rateio do custo</div>
    <div class="cartao"><p class="mudo" style="margin-top:0">O custo é dividido pela área que cada peça ocupa na placa. A soma bate ao centavo. Área usada: ${num(areaUsada, 0)} de ${num(cf.areaPlaca, 0)} cm² (${num(areaUsada / n(cf.areaPlaca) * 100, 0)}%).</p>
      ${rat.length ? `<table class="tabela"><tr><th>Peça</th><th class="n">cm²</th><th class="n">Parte</th><th></th></tr>${rat.map(x => `<tr><td>${esc(x.nome)}</td><td class="n"><input data-area="${x.id}" value="${num(x.area, 0)}" inputmode="decimal" style="width:70px;padding:4px 6px;text-align:right"></td><td class="n">${reais(x.valor)}</td><td><button class="btn sec peq" data-tirar="${x.id}">×</button></td></tr>`).join('')}
        <tr><th>Total</th><th class="n">${num(areaUsada, 0)}</th><th class="n">${reais(rat.reduce((s, x) => s + x.valor, 0))}</th><th></th></tr></table>` : '<p class="mudo">Nenhuma peça nesta fornada.</p>'}
      ${candidatas.length ? `<div class="campo" style="margin-top:12px"><label>Colocar peça na fornada</label><select id="add"><option value="">Escolha…</option>${candidatas.map(p => `<option value="${p.id}">${esc(p.nome)} · ${esc(p.etapa)}</option>`).join('')}</select></div>` : ''}
      ${rat.length ? `<button class="btn sec peq" id="mover">Mover peças da carga para “${etapaAlvo}”</button>` : ''}</div>

    <div class="secao" id="sec-q">Acompanhar a queima</div>
    <div class="cartao" id="card-q">
      <div class="duas"><div class="campo"><label>Temperatura no visor (°C)</label><input id="lt" inputmode="numeric" placeholder="ex.: 437"></div><div class="campo"><label>Hora da leitura</label><input id="lh" type="time" value="${new Date().toTimeString().slice(0, 5)}"></div></div>
      <div class="btns" style="margin-top:0"><button class="btn arg" id="ler">${f.acompanhamento ? 'Registrar leitura' : 'Começar queima com esta leitura'}</button>${f.acompanhamento && !f.acompanhamento.desligou ? '<button class="btn sec" id="desl">Desligou agora</button>' : ''}${f.acompanhamento ? '<button class="btn sec" id="encerrar">Encerrar</button>' : ''}</div>
      ${analise ? grafico(prog, f.acompanhamento, analise) + `<div class="msg ela" style="max-width:100%;margin-top:10px">${md(textoAnalise(analise))}</div>
        <details style="margin-top:10px"><summary class="mudo">Leituras (${f.acompanhamento.leituras.length})</summary><ul class="lista">${f.acompanhamento.leituras.map((l, i) => `<li class="linha"><span>${hhmm(l.t, 0)} · ${num(l.T, 0)} °C</span><button class="btn sec peq" data-del="${i}">apagar</button></li>`).join('')}</ul></details>` : `<p class="mudo">Ao ligar o forno, registre a temperatura inicial. Depois mande leituras quando olhar o visor (aqui ou na Brasa). A previsão segue o programa <b>${esc(prog.nome)}</b>.</p>`}
    </div>`}`;
  if (f.acompanhamento && !f.acompanhamento.encerrada) { const c = $('#card-q'), sq = $('#sec-q'); app.prepend(c); app.prepend(sq); app.insertAdjacentHTML('afterbegin', `<h1>${esc(f.nome)}</h1>`); sq.style.marginTop = '0'; $('#card-q').insertAdjacentHTML('afterend', '<div class="secao">Dados da fornada</div>'); }
  $$('[data-foto]', app).forEach(inp => inp.onchange = async () => { const url = await lerFoto(inp.files[0]); inp.nextElementSibling.value = url; toast('Foto pronta. Salve a fornada.'); });
  const fm = $('#ff');
  fm.programa.onchange = () => $('#custom').hidden = fm.programa.value !== 'custom';
  fm.onsubmit = async ev => {
    ev.preventDefault(); const fd = new FormData(fm);
    for (const k of ['nome', 'tipo', 'data', 'status', 'coneAlvo', 'coneReal', 'obs', 'foto']) f[k] = fd.get(k);
    f.picoReal = fd.get('picoReal'); f.custoManual = fd.get('custo') !== '' && n(fd.get('custo')) !== Math.round(estimado * 100) / 100; f.custo = f.custoManual ? n(fd.get('custo')) : Math.round(estimado * 100) / 100;
    if (fd.get('programa') === 'custom') {
      const segs = String(fd.get('segs')).split('\n').map(l => l.split(/[;,\s]+/).map(n)).filter(a => a.length >= 2 && a[0] > 0).map(([rate, alvo, patamar = 0]) => ({ rate, alvo, patamar }));
      if (!segs.length) { toast('Informe ao menos um segmento'); return; }
      f.programa = { id: 'custom', nome: 'Personalizado · ' + segs.at(-1).alvo + ' °C', tipo: f.tipo, segmentos: segs };
    } else f.programa = PROGRAMAS_PADRAO.find(p => p.id === fd.get('programa'));
    f = await db.salvar('fornadas', f); toast('Fornada salva');
    if (id === 'nova') location.replace('#/fornada/' + f.id); else render();
  };
  if (id === 'nova') return;
  $('#apagar').onclick = async () => { if (confirm('Apagar esta fornada?')) { await db.apagar('fornadas', f.id); history.back(); } };
  const add = $('#add'); if (add) add.onchange = async () => { const p = pecas.find(x => x.id === add.value); (f.pecas ||= []).push({ id: p.id, area: n(p.area) || 100 }); await db.salvar('fornadas', f); render(); };
  $$('[data-tirar]', app).forEach(b => b.onclick = async () => { f.pecas = f.pecas.filter(x => x.id !== b.dataset.tirar); await db.salvar('fornadas', f); render(); });
  $$('[data-area]', app).forEach(i => i.onchange = async () => { f.pecas.find(x => x.id === i.dataset.area).area = n(i.value); await db.salvar('fornadas', f); render(); });
  const mv = $('#mover'); if (mv) mv.onclick = async () => { for (const x of f.pecas) { const p = await db.pegar('pecas', x.id); if (p && p.etapa !== etapaAlvo) { p.etapa = etapaAlvo; (p.historico ||= []).push({ etapa: etapaAlvo, data: new Date().toISOString() }); await db.salvar('pecas', p); } } toast('Peças movidas'); };
  $('#ler').onclick = async () => {
    const T = n($('#lt').value); if (!$('#lt').value) { toast('Digite a temperatura'); return; }
    const [hh, mm] = $('#lh').value.split(':').map(Number);
    await brasa.registrarLeitura(f, T, hh * 60 + mm, !f.acompanhamento); render();
  };
  const ds = $('#desl'); if (ds) ds.onclick = async () => { const ult = f.acompanhamento.leituras.at(-1); f.acompanhamento.desligou = Math.max(ult?.t || 0, Math.round((Date.now() - new Date(f.acompanhamento.dataBase)) / 6e4)); await db.salvar('fornadas', f); toast('Desligamento anotado'); render(); };
  const en = $('#encerrar'); if (en) en.onclick = async () => { f.acompanhamento.encerrada = true; f.status = 'concluída'; await db.salvar('fornadas', f); render(); };
  $$('[data-del]', app).forEach(b => b.onclick = async () => { f.acompanhamento.leituras.splice(+b.dataset.del, 1); await db.salvar('fornadas', f); render(); });
}
);

function grafico(prog, ac, a) {
  const curva = curvaTeorica(prog, ac.inicio.t, ac.inicio.T);
  const L = ac.leituras; const t0 = ac.inicio.t;
  const tMax = Math.max(curva.at(-1).t, ...L.map(l => l.t), ...(a.previsoes || []).map(p => p.hora2 || p.hora)) + 20;
  const W = 340, H = 180, px = t => 30 + (t - t0) / (tMax - t0) * (W - 40), py = T => H - 20 - T / 1300 * (H - 30);
  const linhaT = curva.map((p, i) => `${i ? 'L' : 'M'}${px(p.t).toFixed(1)},${py(p.T).toFixed(1)}`).join('');
  const linhaR = L.map((p, i) => `${i ? 'L' : 'M'}${px(p.t).toFixed(1)},${py(p.T).toFixed(1)}`).join('');
  const grade = [0, 573, 1000].map(T => `<line x1="30" x2="${W - 10}" y1="${py(T)}" y2="${py(T)}" stroke="${T === 573 ? '#D9822B' : '#E3D8C9'}" stroke-dasharray="${T === 573 ? '3 3' : ''}"/><text x="2" y="${py(T) + 3}" font-size="9" fill="#6F645C">${T}</text>`).join('');
  return `<svg class="grafico" viewBox="0 0 ${W} ${H}" role="img" aria-label="Curva teórica e leituras">${grade}
    <path d="${linhaT}" fill="none" stroke="#B9AB9B" stroke-width="1.5" stroke-dasharray="5 4"/>
    <path d="${linhaR}" fill="none" stroke="#A4573A" stroke-width="2.2"/>
    ${L.map(p => `<circle cx="${px(p.t)}" cy="${py(p.T)}" r="2.6" fill="#A4573A"/>`).join('')}
    <text x="${W - 10}" y="12" font-size="9" text-anchor="end" fill="#6F645C">— leituras · - - programa</text></svg>`;
}

// ---------- BRASA (agente) ----------
rota('brasa', async app => {
  const msgs = (await db.listar('conversa')).sort((a, b) => a.criado.localeCompare(b.criado)).slice(-60);
  const usarIA = !!(await db.cfg('usarIA'));
  if (!msgs.length) msgs.push({ de: 'ela', texto: (await brasa.responder('oi')).texto, criado: new Date().toISOString() });
  app.innerHTML = `<div class="linha" style="margin-bottom:8px"><h1 style="margin:0">Brasa</h1><button class="btn sec peq" id="ia">${brasa.iaPronta() ? 'IA local: ligada' : 'IA local'}</button></div>
    <div id="iapainel"></div>
    <div class="chat" id="chat">${msgs.map(m => `<div class="msg ${m.de}">${m.foto ? `<img src="${m.foto}" style="max-width:180px;border-radius:10px;display:block">` : md(m.texto)}<span class="hora">${new Date(m.criado).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span></div>`).join('')}</div>`;
  const comp = document.createElement('div'); comp.className = 'compor';
  comp.innerHTML = `<div class="chips">${['Começou 35 ' + new Date().toTimeString().slice(0, 5), 'Por que deu pinhole?', 'Qual cone é 1240?', 'Retração 10 8,7', 'Quanto cobrar numa caneca 8x9?', 'Quais esmaltes não escorrem?', 'Estoque', 'Encomendas', 'Esmalte escorreu'].map(c => `<button class="chip">${esc(c)}</button>`).join('')}</div>
    <form><label class="btn sec" style="border-radius:22px;padding:10px 12px" title="Foto">📷<input type="file" accept="image/*" id="fotochat" hidden></label><input id="msg" placeholder="Leitura do forno ou pergunta…" autocomplete="off" enterkeyhint="send"><button class="btn arg">Enviar</button></form>`;
  document.body.append(comp);
  const enviar = async texto => {
    if (!texto.trim()) return;
    const chat = $('#chat');
    chat.insertAdjacentHTML('beforeend', `<div class="msg eu">${md(texto)}</div><div class="msg ela" id="pensando">…</div>`); scrollTo(0, document.body.scrollHeight);
    await db.salvar('conversa', { de: 'eu', texto, criado: new Date().toISOString() });
    let r; try { r = await brasa.responder(texto, { usarIA }); } catch (e) { r = { texto: 'Algo deu errado: ' + e.message }; }
    await db.salvar('conversa', { de: 'ela', texto: r.texto, criado: new Date(Date.now() + 1).toISOString() });
    $('#pensando').outerHTML = `<div class="msg ela">${md(r.texto)}${r.fornada ? `<br><a href="#/fornada/${r.fornada}">ver gráfico da queima ›</a>` : ''}${r.acao ? `<br><a href="#/${r.acao}">${r.acaoRotulo || 'abrir'} ›</a>` : ''}</div>`;
    scrollTo(0, document.body.scrollHeight);
  };
  comp.querySelector('form').onsubmit = e => { e.preventDefault(); const i = $('#msg'); const t = i.value; i.value = ''; enviar(t); };
  comp.querySelectorAll('.chip').forEach(c => c.onclick = () => enviar(c.textContent));
  $('#fotochat').onchange = async e => {
    const url = await lerFoto(e.target.files[0], 700); sessionStorage.fotoPrecificar = url;
    const txt = 'Recebi a foto da peça. Para precificar, me diga o tipo e as medidas, por exemplo: **"caneca 8x9, 1h15 de trabalho"** (diâmetro × altura em cm). A foto vai junto para a ficha da peça.';
    await db.salvar('conversa', { de: 'eu', texto: '📷 foto da peça', foto: url, criado: new Date().toISOString() });
    await db.salvar('conversa', { de: 'ela', texto: txt, criado: new Date(Date.now() + 1).toISOString() });
    $('#chat').insertAdjacentHTML('beforeend', `<div class="msg eu"><img src="${url}" style="max-width:180px;border-radius:10px;display:block"></div><div class="msg ela">${md(txt)}</div>`); scrollTo(0, document.body.scrollHeight);
  };
  $('#ia').onclick = () => painelIA(usarIA);
});
async function painelIA(usarIA) {
  const p = $('#iapainel');
  if (p.innerHTML) { p.innerHTML = ''; return; }
  if (!brasa.iaDisponivel()) { p.innerHTML = `<div class="regra" style="margin-bottom:10px">Este navegador não tem WebGPU, então a IA local não roda aqui. A Brasa continua funcionando: acompanha a queima, faz as contas e responde pelo Caderno de Queima sem internet. (No iPhone, a IA local precisa do iOS 26 ou mais novo no Safari.)</div>`; return; }
  p.innerHTML = `<div class="cartao"><b>IA no próprio celular</b><p class="mudo">Baixa um modelo pequeno uma vez (fica guardado no aparelho) e a Brasa passa a responder com as próprias palavras, sempre usando o Caderno de Queima. Grátis e sem enviar dados para fora. Use no Wi-Fi.</p>
    ${brasa.MODELOS.map(m => `<button class="btn sec peq" data-m="${m.id}" style="margin:0 6px 6px 0">${m.nome}<span class="mudo"> · ${m.obs}</span></button>`).join('')}
    <label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="usar" ${usarIA ? 'checked' : ''} style="width:auto"> Usar IA nas respostas</label><div id="prog" class="mudo"></div></div>`;
  $('#usar').onchange = async e => { await db.cfg('usarIA', e.target.checked); toast(e.target.checked ? 'IA ligada (carregue um modelo)' : 'IA desligada'); };
  $$('[data-m]', p).forEach(b => b.onclick = async () => {
    const pr = $('#prog'); pr.textContent = 'Preparando…';
    try { await brasa.carregarIA(b.dataset.m, x => pr.textContent = x.text); await db.cfg('usarIA', true); await db.cfg('modeloIA', b.dataset.m); pr.textContent = 'Pronto! A IA local está ligada.'; setTimeout(render, 800); }
    catch (e) { pr.textContent = 'Não deu para carregar: ' + e.message; }
  });
}

// ---------- MAIS ----------
rota('mais', async app => {
  let pend = 0; if (cloud.ehAdmin()) { try { const visto = (await db.cfg('contasVistas')) || ''; pend = (await cloud.listarUsuarios()).filter(u => !u.aprovado && (u.criado || '') > visto).length; } catch {} }
  app.innerHTML = `<h1>Ateliê</h1><div class="menu-mais">
    <a href="#/esmaltes"><span class="i">🎨</span>Esmaltes (catálogo e receitas)</a>
    <a href="#/encomendas"><span class="i">📦</span>Encomendas</a>
    <a href="#/clientes"><span class="i">👥</span>Clientes e alunas</a>
    <a href="#/estoque"><span class="i">🧱</span>Estoque de materiais</a>
    <a href="#/financeiro"><span class="i">💰</span>Financeiro</a>
    <a href="#/calculadora"><span class="i">🧮</span>Precificação (Ceres)</a>
    <a href="#/caderno"><span class="i">📓</span>Caderno de Queima</a>
    <a href="#/ajustes"><span class="i">⚙️</span>Ajustes e backup</a>
    <a href="${LOJA_URL}"><span class="i">🛍️</span>Ver a loja do site</a>
    ${cloud.ehAdmin() ? `<a href="#/aprovar"><span class="i">✅</span>Contas (clientes, alunas, ceramistas)${pend ? ` <span class="tag alerta">${pend} nova${pend > 1 ? 's' : ''}</span>` : ''}</a>` : ''}
    ${cloud.ativo && cloud.usuario ? `<a href="#/" id="sair"><span class="i">🚪</span>Sair <span class="mudo">(${esc(cloud.usuario.email)})</span></a>` : ''}</div>
    <p class="mudo" style="margin-top:20px">${cloud.ativo ? 'Seus dados ficam na sua conta e aparecem em qualquer aparelho em que você entrar. Funciona offline e sincroniza quando voltar a internet.' : 'Tudo fica guardado só neste aparelho. Faça backup de vez em quando em Ajustes.'}</p>`;
  const sr = $('#sair'); if (sr) sr.onclick = async e => { e.preventDefault(); if (confirm('Sair da conta neste aparelho?')) await cloud.sair(); };
});

export async function carregarCatalogo() {
  const atuais = await db.listar('esmaltes'); let novos = 0;
  const limpa = c => (c || '').replace(/\s/g, '');
  for (const c of CATALOGO) {
    const e = atuais.find(x => limpa(x.codigo) === limpa(c.codigo));
    if (e) { for (const k of ['nome', 'marca', 'reativo', 'escorre', 'temperatura', 'acabamento']) e[k] = c[k]; if (!e.cor) e.cor = c.cor; if (!e.foto || e.fotoCatalogo || String(e.foto).startsWith('data:') && !e.fotoPropria) { e.foto = c.foto; e.fotoCatalogo = true; } e.catalogo = true; await db.salvar('esmaltes', e); }
    else { await db.salvar('esmaltes', { ...c, catalogo: true, fotoCatalogo: true, custoG: '', estoqueG: '', minimoG: '' }); novos++; }
  }
  return novos;
}
const escorreRisco = e => ['Sim', 'Fluido', 'Leve'].includes(e.escorre);
const FILTROS = {
  todos: ['Todos', () => true], oxid: ['Oxid', e => e.marca === 'Oxid'], cc: ['Casa do Ceramista', e => e.marca === 'Casa do Ceramista'],
  reativo: ['Reativos', e => ['Sim', 'Semi'].includes(e.reativo)], estavel: ['Cor uniforme', e => e.reativo === 'Não'],
  naoescorre: ['Não escorrem', e => e.escorre === 'Não'], escorre: ['Escorrem', escorreRisco], mista: ['Temp. mista', e => /mista/i.test(e.temperatura || '')],
};
rota('esmaltes', async app => {
  const es = (await db.listar('esmaltes')).sort((a, b) => (a.marca || '').localeCompare(b.marca || '') || (a.codigo || a.nome || '').localeCompare(b.codigo || b.nome || '', 'pt', { numeric: true }));
  const temCat = es.some(e => e.catalogo);
  const fil = FILTROS[sessionStorage.filtroEsm] ? sessionStorage.filtroEsm : 'todos', q = (sessionStorage.buscaEsm || '').toLowerCase();
  const lista = es.filter(FILTROS[fil][1]).filter(e => !q || `${e.nome} ${e.codigo} ${e.marca} ${e.acabamento}`.toLowerCase().includes(q));
  const bolinha = (v, rot) => `<span class="tag ${v && v !== 'Não' ? 'fogo' : ''}">${v && v !== 'Não' ? '●' : '○'} ${rot}${v && !['Sim', 'Não'].includes(v) ? ' (' + v.toLowerCase() + ')' : ''}</span>`;
  app.innerHTML = `<div class="linha"><h1 style="margin:0">Esmaltes</h1><span class="mudo">${lista.length} de ${es.length}</span></div>
    ${temCat ? '' : `<div class="cartao" style="margin-top:12px"><b>Catálogo da Taliê</b><p class="mudo">26 esmaltes da Oxid e da Casa do Ceramista, com reativo, escorrimento, temperatura e acabamento.</p><button class="btn arg" id="cat">Carregar catálogo</button></div>`}
    ${es.length ? `<input id="bq" placeholder="Buscar nome, código ou acabamento" value="${esc(sessionStorage.buscaEsm || '')}" style="margin:12px 0 8px">
    <div style="display:flex;gap:6px;overflow-x:auto;margin-bottom:12px">${Object.entries(FILTROS).map(([k, [r]]) => `<button class="chip" data-f="${k}" style="${k === fil ? 'background:var(--tinta);color:#fff;border-color:var(--tinta)' : ''}">${r}</button>`).join('')}</div>
    <div class="esm-grade">${lista.map(e => `<a class="esm" href="#/esmalte/${e.id}"><div class="amostra" style="background-color:${esc(e.cor || '#ccc')};${e.foto ? `background-image:url(${e.foto})` : ''}"></div>
    <div class="info"><b>${esc(e.nome)}</b><span>${esc([e.codigo, e.marca].filter(Boolean).join(' · '))}</span><div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:5px">${bolinha(e.reativo, 'reativo')}${bolinha(e.escorre, 'escorre')}</div>${e.minimoG !== '' && e.minimoG != null && n(e.estoqueG) <= n(e.minimoG) ? '<span class="tag alerta" style="margin-top:4px">estoque baixo</span>' : ''}</div></a>`).join('') || '<p class="mudo">Nenhum esmalte com esse filtro.</p>'}</div>` : ''}`;
  const cb = $('#cat'); if (cb) cb.onclick = async () => { const nv = await carregarCatalogo(); toast(`${nv} esmaltes adicionados`); render(); };
  $$('[data-f]', app).forEach(b => b.onclick = () => { sessionStorage.filtroEsm = b.dataset.f; render(); });
  const bq = $('#bq'); if (bq) bq.oninput = e => { sessionStorage.buscaEsm = e.target.value; clearTimeout(render.t); render.t = setTimeout(async () => { await render(); const i = $('#bq'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 400); };
  fab('#/editar/esmaltes/novo');
});
rota('esmalte', async (app, id) => {
  const e = await db.pegar('esmaltes', id); if (!e) return;
  const pecas = (await db.listar('pecas')).filter(p => p.esmalteId === id);
  app.innerHTML = `<div class="amostra" style="height:180px;border-radius:16px;background:${esc(e.cor || '#ccc')} ${e.foto ? `url(${e.foto}) center/cover` : ''};margin-bottom:12px"></div>
    <div class="linha"><h1 style="margin:0">${esc(e.nome)}</h1><a class="btn sec peq" href="#/editar/esmaltes/${e.id}">Editar</a></div>
    <p class="mudo">${esc([e.codigo, e.marca, e.acabamento, e.temperatura && (/°C/.test(e.temperatura) ? e.temperatura : e.temperatura + ' °C'), e.camadas && e.camadas + ' camadas'].filter(Boolean).join(' · '))}</p>
    <div class="grade" style="margin-bottom:10px"><div class="kpi"><b>${esc(e.reativo || '—')}</b><span>reativo</span></div><div class="kpi"><b>${esc(e.escorre || '—')}</b><span>escorre</span></div></div>
    <div class="grade"><div class="kpi"><b>${num(e.estoqueG, 0)} g</b><span>em estoque</span></div><div class="kpi"><b>${reais(e.custoG)}</b><span>por grama</span></div><div class="kpi"><b>${pecas.length}</b><span>peças com ele</span></div></div>
    ${e.receita ? `<div class="secao">Receita / lote</div><div class="cartao" style="white-space:pre-wrap">${esc(e.receita)}</div>` : ''}
    ${e.obs ? `<div class="secao">Testes</div><div class="cartao" style="white-space:pre-wrap">${esc(e.obs)}</div>` : ''}
    ${escorreRisco(e) ? `<div class="regra" style="margin-top:10px">${e.escorre === 'Sim' ? 'Escorre na queima' : 'Pode escorrer (fluidez)'}: deixe uma margem sem esmalte perto do pé e use bolachinha de proteção. Patamar longo ou pico alto aumentam o escorrimento.</div>` : ''}
    ${['Sim', 'Semi'].includes(e.reativo) ? '<div class="regra" style="margin-top:10px">Reativo: cada peça sai diferente. A espessura da camada e o resfriamento mudam bastante o efeito.</div>' : ''}
    ${/mista/i.test(e.temperatura || '') ? '<p class="mudo">Temperatura mista: funciona de ~980–1000 °C até 1240 °C.</p>' : ''}
    <div class="secao">Usar do estoque</div><div class="linha"><input id="uso" inputmode="decimal" placeholder="gramas usadas"><button class="btn" id="baixa">Dar baixa</button></div>`;
  $('#baixa').onclick = async () => { const g = n($('#uso').value); if (!g) return; e.estoqueG = n(e.estoqueG) - g; await db.salvar('esmaltes', e); toast(`Baixa de ${num(g, 0)} g`); render(); };
});

function listaSimples(col, titulo, linha, vazio, ord) {
  rota(col === 'materiais' ? 'estoque' : col, async app => {
    let itens = await db.listar(col); if (ord) itens.sort(ord);
    app.innerHTML = `<h1>${titulo}</h1>${itens.length ? `<div class="cartao"><ul class="lista">${itens.map(i => `<li><a href="#/editar/${col}/${i.id}">${linha(i)}</a></li>`).join('')}</ul></div>` : `<div class="vazio">${vazio}</div>`}`;
    fab(`#/editar/${col}/novo`);
  });
}
listaSimples('encomendas', 'Encomendas', e => `<div class="linha"><b>${esc(e.titulo)}</b><span class="tag ${e.status === 'Entregue' ? 'ok' : e.prazo && e.prazo < hoje() ? 'alerta' : ''}">${esc(e.status || 'Aberta')}</span></div><span class="mudo">${esc(e.cliente || '')}${e.prazo ? ' · prazo ' + dataBR(e.prazo) : ''}${e.valor ? ' · ' + reais(e.valor) + (e.sinal ? ` (sinal ${reais(e.sinal)})` : '') : ''}</span>`,
  'Nenhuma encomenda.', (a, b) => (a.status === 'Entregue') - (b.status === 'Entregue') || (a.prazo || '9').localeCompare(b.prazo || '9'));
listaSimples('clientes', 'Clientes e alunas', c => `<div class="linha"><b>${esc(c.nome)}</b><span class="tag">${esc(c.tipo || 'Cliente')}</span></div><span class="mudo">${esc([c.telefone, c.instagram].filter(Boolean).join(' · '))}</span>`, 'Nenhum cliente ainda.', (a, b) => (a.nome || '').localeCompare(b.nome || ''));
listaSimples('materiais', 'Estoque', m => `<div class="linha"><b>${esc(m.nome)}</b><span class="tag ${m.minimo !== '' && n(m.qtd) <= n(m.minimo) ? 'alerta' : 'ok'}">${num(m.qtd)} ${esc(m.unidade || '')}</span></div><span class="mudo">${esc(m.tipo || '')}${m.minimo !== '' ? ' · mínimo ' + num(m.minimo) : ''}${m.custo ? ' · ' + reais(m.custo) + '/' + esc(m.unidade || 'un') : ''}</span>`, 'Cadastre argilas, óxidos e outros materiais com o estoque mínimo para receber alerta.', (a, b) => (a.nome || '').localeCompare(b.nome || ''));

rota('financeiro', async (app, mesArg) => {
  const mes = mesArg || mesAtual();
  const ls = (await db.listar('lancamentos')).filter(l => (l.data || '').startsWith(mes)).sort((a, b) => (b.data || '').localeCompare(a.data || ''));
  const soma = (f) => ls.filter(f).reduce((s, l) => s + n(l.valor), 0);
  const ent = soma(l => l.tipo === 'Entrada' && l.pago === 'Pago'), sai = soma(l => l.tipo === 'Saída' && l.pago === 'Pago');
  const aRec = soma(l => l.tipo === 'Entrada' && l.pago !== 'Pago'), aPag = soma(l => l.tipo === 'Saída' && l.pago !== 'Pago');
  const d = new Date(mes + '-15'); const mv = k => { const x = new Date(d); x.setMonth(x.getMonth() + k); return x.toISOString().slice(0, 7); };
  const cats = {}; ls.filter(l => l.tipo === 'Saída').forEach(l => cats[l.categoria || 'Outro'] = (cats[l.categoria || 'Outro'] || 0) + n(l.valor));
  app.innerHTML = `<div class="linha"><a class="btn sec peq" href="#/financeiro/${mv(-1)}">‹</a><h1 style="margin:0;text-transform:capitalize">${d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</h1><a class="btn sec peq" href="#/financeiro/${mv(1)}">›</a></div>
    <div class="grade" style="margin-top:12px"><div class="kpi"><b style="color:var(--celadon)">${reais(ent)}</b><span>entradas</span></div><div class="kpi"><b style="color:var(--perigo)">${reais(sai)}</b><span>saídas</span></div>
      <div class="kpi"><b>${reais(ent - sai)}</b><span>resultado</span></div><div class="kpi"><b>${reais(aRec - aPag)}</b><span>a receber ${reais(aRec)} · a pagar ${reais(aPag)}</span></div></div>
    ${Object.keys(cats).length ? `<div class="secao">Para onde foi o dinheiro</div><div class="cartao">${Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div style="margin:6px 0"><div class="linha"><span>${esc(k)}</span><span>${reais(v)}</span></div><div class="progresso"><i style="width:${v / Math.max(...Object.values(cats)) * 100}%;background:var(--argila)"></i></div></div>`).join('')}</div>` : ''}
    <div class="secao">Lançamentos</div>${ls.length ? `<div class="cartao"><ul class="lista">${ls.map(l => `<li><a href="#/editar/lancamentos/${l.id}" class="linha"><span>${esc(l.descricao)}<br><span class="mudo">${dataBR(l.data)} · ${esc(l.categoria || '')}${l.pago !== 'Pago' ? ' · pendente' : ''}</span></span><b style="color:${l.tipo === 'Entrada' ? 'var(--celadon)' : 'var(--perigo)'}">${l.tipo === 'Entrada' ? '+' : '−'}${reais(l.valor)}</b></a></li>`).join('')}</ul></div>` : '<div class="vazio">Nenhum lançamento neste mês.</div>'}`;
  fab(`#/editar/lancamentos/novo?data=${mes === mesAtual() ? hoje() : mes + '-01'}&tipo=Saída&pago=Pago`);
});

// ---------- PRECIFICAÇÃO (Ceres) ----------
rota('calculadora', async (app, pecaId) => {
  const cf = await config(); const es = (await db.listar('esmaltes')).sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
  const forno = custoFornoPorCm2(await db.listar('fornadas'), cf);
  const qs = Object.fromEntries(new URLSearchParams(location.hash.split('?')[1] || ''));
  const peca = pecaId ? await db.pegar('pecas', pecaId.split('?')[0]) : null;
  const ult = JSON.parse(localStorage.prec || '{}');
  const base = peca?.ficha || (qs.tipo ? {} : ult);
  const st = {
    nome: peca?.nome || base.nome || '', tipo: peca?.ficha?.tipo || qs.tipo || base.tipo || 'caneca', foto: peca?.foto || sessionStorage.fotoPrecificar || '',
    d: qs.d || base.d || '', h: qs.h || base.h || '', base: base.base || '', espessura: base.espessura || '', argilaG: base.argilaG || '', esmalteG: base.esmalteG || '',
    esmalteId: peca?.esmalteId || base.esmalteId || '', custoG: base.custoG || '', tempos: base.tempos || null, taxaPct: base.taxaPct ?? cf.taxaPct, margem: base.margem ?? cf.margem,
  };
  if (!st.d) { st.d = TIPOS[st.tipo].med.d; st.h = TIPOS[st.tipo].med.h; }
  if (!st.tempos || qs.tipo) { st.tempos = { ...TIPOS[st.tipo].t }; if (qs.min) escalarTempos(st.tempos, +qs.min); }
  sessionStorage.removeItem('fotoPrecificar');

  app.innerHTML = `<h1>Precificação</h1><p class="mudo" style="margin-top:-4px">Ceres calcula o custo real da peça (material, queima, tempo, perdas) e compara com o que ateliês autorais cobram.</p>
    <form id="pf">
      <div class="cartao">
        <div class="campo"><label>Foto da peça (opcional)</label><input type="file" accept="image/*" id="pfoto">${st.foto ? `<img class="foto-prev" id="pimg" src="${st.foto}">` : '<img class="foto-prev" id="pimg" hidden>'}</div>
        <div class="campo"><label>Nome</label><input name="nome" value="${esc(st.nome)}" placeholder="ex.: Caneca Curacau"></div>
        <div class="campo"><label>Tipo de peça</label><select name="tipo">${Object.entries(TIPOS).map(([k, t]) => `<option value="${k}" ${k === st.tipo ? 'selected' : ''}>${t.nome}</option>`).join('')}</select></div>
        <div class="duas"><div class="campo"><label>Diâmetro / largura (cm)</label><input name="d" inputmode="decimal" value="${esc(st.d)}"></div><div class="campo"><label>Altura (cm)</label><input name="h" inputmode="decimal" value="${esc(st.h)}"></div></div>
        <div class="campo"><label>Esmalte</label><select name="esmalteId"><option value="">Escolha…</option>${es.map(e => `<option value="${e.id}" ${e.id === st.esmalteId ? 'selected' : ''}>${esc(e.nome)}${e.custoG ? ' · ' + reais(e.custoG) + '/g' : ''}</option>`).join('')}</select></div>
        <details><summary class="mudo">Ajuste fino (peso real, espessura, custo do esmalte)</summary>
          <div class="duas" style="margin-top:10px"><div class="campo"><label>Argila usada (g)</label><input name="argilaG" inputmode="decimal" value="${esc(st.argilaG)}" placeholder="estimado"></div><div class="campo"><label>Esmalte usado (g)</label><input name="esmalteG" inputmode="decimal" value="${esc(st.esmalteG)}" placeholder="estimado"></div></div>
          <div class="duas"><div class="campo"><label>Espessura da parede (cm)</label><input name="espessura" inputmode="decimal" value="${esc(st.espessura)}" placeholder="0,6"></div><div class="campo"><label>Esmalte R$/g</label><input name="custoG" inputmode="decimal" value="${esc(st.custoG)}" placeholder="do cadastro ou 0,15"></div></div>
        </details>
      </div>
      <div class="secao">Tempo de trabalho (minutos por peça)</div>
      <div class="cartao"><div class="duas">${ETAPAS_TEMPO.map(([k, l]) => `<div class="campo"><label>${l}</label><input data-t="${k}" inputmode="numeric" value="${st.tempos[k] ?? 0}"></div>`).join('')}</div>
        <p class="mudo" style="margin:0">Valor da sua hora: ${reais(cf.valorHora)} (muda em Ajustes). Os tempos começam com uma média para o tipo de peça; troque pelos seus.</p></div>
      <div class="secao">Venda</div>
      <div class="cartao"><div class="duas"><div class="campo"><label>Lucro sobre o custo (%)</label><input name="margem" inputmode="decimal" value="${esc(st.margem)}"></div><div class="campo"><label>Taxa da venda (%)</label><input name="taxaPct" inputmode="decimal" value="${esc(st.taxaPct)}"></div></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">${[['Pix/dinheiro', 0], ['Cartão', 4.5], ['Marketplace', 20]].map(([r, v]) => `<button type="button" class="chip" data-taxa="${v}">${r} ${v}%</button>`).join('')}</div>
        <p class="mudo" style="margin-bottom:0">Taxas de exemplo; confira a da sua maquininha ou loja.</p></div>
    </form>
    <div id="pres"></div>`;

  const f = $('#pf');
  const ler = () => {
    const d = Object.fromEntries(new FormData(f)); const tempos = {}; $$('[data-t]', f).forEach(i => tempos[i.dataset.t] = n(i.value));
    const esm = es.find(e => e.id === d.esmalteId);
    return { ...d, d: n(d.d), h: n(d.h), base: '', espessura: d.espessura ? n(d.espessura) : '', argilaG: d.argilaG ? n(d.argilaG) : '', esmalteG: d.esmalteG ? n(d.esmalteG) : '',
      custoG: d.custoG ? n(d.custoG) : (n(esm?.custoG) || 0.15), custoGInformado: !!(d.custoG || n(esm?.custoG)), margem: n(d.margem), taxaPct: n(d.taxaPct), tempos, foto: $('#pimg').hidden ? '' : $('#pimg').src };
  };
  const calc = () => {
    const p = ler(); if (!(p.d > 0 && p.h > 0)) { $('#pres').innerHTML = ''; return; }
    localStorage.prec = JSON.stringify({ ...p, foto: '' });
    const r = precificar(p, cf, forno);
    const cores = { mao: '#A4573A', forno: '#D9822B', argila: '#8C6E54', esmalte: '#6F8C78', fixos: '#36527A', embalagem: '#B9AB9B', perdas: '#C7A38A', lucro: '#2A2320', taxa: '#9A8F86' };
    const rot = { mao: 'Trabalho', forno: 'Queima', argila: 'Argila', esmalte: 'Esmalte', fixos: 'Fixos', embalagem: 'Embalagem', perdas: 'Perdas', lucro: 'Lucro', taxa: 'Taxa' };
    const tot = Object.values(r.partes).reduce((a, b) => a + b, 0);
    const [lo, hi] = r.faixa; const max = Math.max(hi, r.precoCusto, r.recomendado) * 1.1; const pos = v => Math.min(100, v / max * 100);
    $('#pres').innerHTML = `<div class="secao">Resultado</div><div class="cartao">
      <p class="mudo" style="margin:0">Preço sugerido</p><div class="resultado">${reais(r.recomendado)}</div>
      <p class="mudo" style="margin:2px 0 12px">Custo de fazer ${reais(r.custo)} · preço pelo custo ${reais(r.precoCusto)}</p>
      <div style="display:flex;height:16px;border-radius:8px;overflow:hidden">${Object.entries(r.partes).filter(([, v]) => v > 0).map(([k, v]) => `<i title="${rot[k]}" style="width:${v / tot * 100}%;background:${cores[k]}"></i>`).join('')}</div>
      <div style="display:flex;flex-wrap:wrap;gap:4px 12px;margin:8px 0 14px;font-size:.78rem">${Object.entries(r.partes).filter(([, v]) => v > 0).map(([k, v]) => `<span><i style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${cores[k]};margin-right:4px"></i>${rot[k]} ${reais(v)}</span>`).join('')}</div>
      <p class="mudo" style="margin:0 0 6px">Faixa de ateliês autorais para este tamanho</p>
      <div style="position:relative;height:30px;background:#EEE6DA;border-radius:8px"><div style="position:absolute;left:${pos(lo)}%;width:${pos(hi) - pos(lo)}%;top:0;bottom:0;background:#E2ECE4;border-radius:8px"></div>
        <div title="pelo custo" style="position:absolute;left:${pos(r.precoCusto)}%;top:-3px;bottom:-3px;width:3px;background:var(--argila)"></div><div title="sugerido" style="position:absolute;left:${pos(r.recomendado)}%;top:-3px;bottom:-3px;width:3px;background:var(--tinta)"></div></div>
      <div class="linha mudo" style="font-size:.75rem;margin-top:4px"><span>${reais(lo)}</span><span><b style="color:var(--argila)">|</b> pelo custo · <b>|</b> sugerido</span><span>${reais(hi)}</span></div>
      <div class="msg ela" style="max-width:100%;margin-top:14px">${md(explicar(r, p.nome))}${p.custoGInformado ? '' : '\n\n<i>Esmalte sem custo cadastrado: usei R$ 0,15/g. Cadastre o custo real na ficha do esmalte.</i>'}${forno.real.biscoito || forno.real.esmalte ? '' : '\n<i>Queima calculada pela energia (potência, horas de cada queima e tarifa em Ajustes). Se você informar o custo real de uma fornada, uso a média real.</i>'}</div>
      ${r.mercado.ex.length ? `<details style="margin-top:10px"><summary class="mudo">Referências de mercado (dez/2026)</summary><ul class="lista">${r.mercado.ex.map(([q, v]) => `<li class="linha"><span>${esc(q)}</span><b>${reais(v)}</b></li>`).join('')}</ul><p class="mudo">Fontes: ${FONTES.map(([a, u]) => `<a href="${u}" target="_blank" rel="noopener">${esc(a)}</a>`).join(' · ')}</p></details>` : ''}
      <div class="btns"><button class="btn arg" id="salvarp">${peca ? 'Atualizar a peça' : 'Salvar como peça'}</button></div></div>`;
    $('#salvarp').onclick = async () => {
      const alvo = peca || { etapa: 'Modelagem', historico: [{ etapa: 'Modelagem', data: new Date().toISOString() }], quantidade: 1 };
      Object.assign(alvo, { nome: p.nome || r.tipoNome, foto: p.foto || alvo.foto || '', esmalteId: p.esmalteId || alvo.esmalteId, argilaG: r.argilaG, esmalteG: r.esmalteG, area: Math.round(r.pegada), horas: Math.round(r.minutos / 6) / 10, preco: r.recomendado,
        tamanho: alvo.tamanho || (r.area < 300 ? 'P' : r.area < 700 ? 'M' : 'G'), ficha: { ...p, foto: '', tipo: p.tipo, custo: Math.round(r.custo * 100) / 100, data: new Date().toISOString() } });
      const s = await db.salvar('pecas', alvo); toast('Peça salva com o preço'); location.hash = '#/peca/' + s.id;
    };
  };
  f.oninput = e => { if (e.target.name === 'tipo') { const T = TIPOS[e.target.value]; f.d.value = T.med.d; f.h.value = T.med.h; $$('[data-t]', f).forEach(i => i.value = T.t[i.dataset.t]); } calc(); };
  $$('[data-taxa]', app).forEach(b => b.onclick = () => { f.taxaPct.value = b.dataset.taxa; calc(); });
  $('#pfoto').onchange = async e => { const url = await lerFoto(e.target.files[0]); const i = $('#pimg'); i.src = url; i.hidden = false; };
  calc();
});
function escalarTempos(t, total) { const s = Object.values(t).reduce((a, b) => a + b, 0); for (const k in t) t[k] = Math.round(t[k] * total / s); }

// ---------- CADERNO ----------
rota('caderno', async app => {
  const { KB } = await import('./kb.js');
  app.innerHTML = `<h1>Caderno de Queima</h1><p class="mudo" style="margin-top:-4px">Alta temperatura · biscoito e esmalte · Pascoal e Oxid. É a base de conhecimento da Brasa.</p>
    <div class="regra" style="margin-bottom:14px"><b>Regra de ouro.</b> Cerâmica não mede calor por temperatura, mede por trabalho térmico. O cone testemunho é a única medida real.</div>
    ${KB.map((k, i) => `<details class="cartao"><summary><span class="mudo">${String(i + 1).padStart(2, '0')} ·</span> <b>${esc(k.titulo)}</b></summary><p style="white-space:pre-wrap">${esc(k.texto)}</p></details>`).join('')}`;
});

// ---------- AJUSTES ----------
rota('ajustes', async app => {
  const sc = cloud.ativo && cloud.ehAdmin() ? await cloud.siteConfig() : {};
  const cf = await config();
  const campos = [['valorHora', 'Valor da sua hora (R$)'], ['margem', 'Margem padrão (%)'], ['argilaKg', 'Argila padrão (R$/kg)'], ['tarifaKwh', 'Tarifa de energia (R$/kWh)'], ['potenciaKw', 'Potência do forno (kW)'], ['usoPct', 'Uso médio da potência durante a queima (%)'], ['tempoBiscoito', 'Duração da queima de biscoito (horas)'], ['tempoEsmalte', 'Duração da queima de esmalte (horas)'], ['areaPlaca', 'Área útil das placas (cm²)'], ['custosFixosMes', 'Custos fixos do ateliê por mês (R$): aluguel, internet, ferramentas'], ['pecasMes', 'Peças feitas por mês (média)'], ['perdaPct', 'Perdas: % de peças que quebram ou saem com defeito'], ['embalagem', 'Embalagem por peça (R$)'], ['taxaPct', 'Taxa de venda padrão (%)']];
  app.innerHTML = `<h1>Ajustes</h1><form id="aj" class="cartao">${campos.map(([k, l]) => `<div class="campo"><label>${l}</label><input name="${k}" inputmode="decimal" value="${String(+cf[k] || 0).replace('.', ',')}"></div>${k === 'tempoEsmalte' ? '<div class="regra" id="custoq" style="margin:-2px 0 14px"></div>' : ''}`).join('')}<button class="btn arg">Salvar ajustes</button></form>
    ${cloud.ativo && cloud.ehAdmin() ? `<div class="secao">Loja do site</div><form class="cartao" id="fsite"><p class="mudo" style="margin-top:0">Aparece para os clientes na loja. Para pôr uma peça à venda, abra a peça pronta e toque em "Mostrar na loja do site".</p>
      <div class="duas"><div class="campo"><label>WhatsApp (com DDD)</label><input name="whatsapp" inputmode="tel" value="${esc(sc.whatsapp || '')}" placeholder="padrão: o WhatsApp da Talita"></div><div class="campo"><label>Instagram</label><input name="instagram" value="${esc(sc.instagram || '')}" placeholder="@talieceramica"></div></div>
      <div class="campo"><label>Frase de apresentação</label><textarea name="frase" placeholder="Peças autorais em cerâmica de alta temperatura, feitas à mão.">${esc(sc.frase || '')}</textarea></div>
      <div class="campo"><label>Como funciona a entrega</label><textarea name="entrega" placeholder="ex.: Retirada no ateliê ou envio por Correios. Combinamos pelo WhatsApp.">${esc(sc.entrega || '')}</textarea></div>
      <div class="btns"><button class="btn arg">Salvar dados da loja</button><a class="btn sec" href="loja/" target="_blank">Ver a loja</a></div></form>` : ''}
    <div class="secao">Backup</div><div class="cartao"><p class="mudo" style="margin-top:0">${cloud.ativo ? 'Seus dados já ficam na sua conta. Mesmo assim, um backup de vez em quando não faz mal.' : 'Os dados ficam só neste aparelho. Baixe um backup e guarde no Drive ou mande para você mesma.'}</p>
    <div class="btns"><button class="btn" id="exp">Baixar backup</button><label class="btn sec" style="margin:0">Restaurar backup<input type="file" accept=".json,application/json" id="imp" hidden></label></div></div>
    <div class="secao">Catálogo de esmaltes</div><div class="cartao"><p class="mudo" style="margin-top:0">Carrega (ou atualiza) os 26 esmaltes do catálogo, com a foto real de cada um. Não apaga custo, estoque nem anotações.</p>
    <div class="btns"><button class="btn sec" id="cat2">Carregar / atualizar catálogo</button></div></div>
    <div class="secao">Começar com exemplos</div><div class="cartao"><p class="mudo" style="margin-top:0">Coloca algumas peças, esmaltes e uma fornada de exemplo para ver o app funcionando. Dá para apagar depois.</p><button class="btn sec" id="exemplo">Carregar exemplos</button></div>
    <p class="mudo">taliê. cerâmica · app pessoal · versão 0.1</p>`;
  const mostraQueima = () => { const o = {}; for (const [k] of campos) o[k] = n($('#aj')[k].value); const b = custoQueima(o, 'biscoito'), e = custoQueima(o, 'esmalte');
    $('#custoq').innerHTML = `Cada queima de biscoito custa <b>${reais(b)}</b> e cada queima de esmalte <b>${reais(e)}</b> de energia (potência × horas × uso × tarifa). A Ceres divide esse valor pela área que cada peça ocupa na placa.`; };
  $('#aj').oninput = mostraQueima; mostraQueima();
  $('#aj').onsubmit = async e => { e.preventDefault(); const o = {}; for (const [k] of campos) o[k] = n(e.target[k].value); await db.cfg('ateliê', o); toast('Ajustes salvos'); };
  $('#exp').onclick = async () => { const o = await db.exportar(); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(o)], { type: 'application/json' })); a.download = `talie-backup-${hoje()}.json`; a.click(); };
  $('#imp').onchange = async e => { try { const o = JSON.parse(await e.target.files[0].text()); if (!confirm('Substituir os dados atuais pelo backup?')) return; await db.importar(o); toast('Backup restaurado'); } catch (err) { toast(err.message); } };
  $('#cat2').onclick = async () => { const nv = await carregarCatalogo(); toast(`Catálogo carregado (${nv} novos)`); };
  const fs = $('#fsite'); if (fs) {
    fs.onsubmit = async e => { e.preventDefault(); const o = {}; for (const k of ['whatsapp', 'instagram', 'frase', 'entrega']) o[k] = fs[k].value.trim(); try { await cloud.siteConfig(o); toast('Dados da loja salvos'); } catch (err) { toast('Não salvou: ' + err.message); } };
  }
  $('#exemplo').onclick = async () => { await exemplos(); toast('Exemplos carregados'); location.hash = '#/'; };
});

async function exemplos() {
  await carregarCatalogo();
  const es = await db.listar('esmaltes'); const cod = c => es.find(x => x.codigo === c);
  const e1 = cod('AT 724'), e2 = cod('OX 35-C');
  for (const [c, custo, est, min] of [['AT 724', 0.16, 800, 300], ['OX 35-C', 0.18, 250, 300], ['621', 0.10, 1200, 400]]) { const x = cod(c); Object.assign(x, { custoG: custo, estoqueG: est, minimoG: min }); await db.salvar('esmaltes', x); }
  const mk = (nome, etapa, extra) => db.salvar('pecas', { nome, etapa, tamanho: 'M', quantidade: 1, massa: 'Oxid Stone Beige', argilaG: 550, esmalteG: 70, area: 120, horas: 1.5, historico: [{ etapa, data: new Date().toISOString() }], ...extra });
  const p1 = await mk('Caneca Curacau', 'Esmaltação', { esmalteId: e1.id, preco: 95 });
  const p2 = await mk('Bowl grande', 'Biscoito', { tamanho: 'G', argilaG: 1100, area: 380, esmalteId: e2.id, horas: 2.5 });
  await mk('Prato de sobremesa', 'Modelagem', { tamanho: 'P', argilaG: 400, area: 250 });
  await mk('Vaso torneado', 'Pronta', { esmalteId: e2.id, preco: 160, tamanho: 'G', area: 200 });
  await db.salvar('fornadas', { nome: 'Biscoito de exemplo', tipo: 'biscoito', data: hoje(), status: 'concluída', programa: PROGRAMAS_PADRAO[1], custo: 58.4, pecas: [{ id: p1.id, area: 120 }, { id: p2.id, area: 380 }], coneAlvo: '06', coneReal: '06', obs: 'Exemplo.' });
  await db.salvar('materiais', { nome: 'Stone Beige 10 kg', tipo: 'Argila', unidade: 'kg', qtd: 6, minimo: 10, custo: 18, fornecedor: 'Oxid' });
  await db.salvar('clientes', { nome: 'Cliente exemplo', telefone: '', tipo: 'Cliente' });
  await db.salvar('encomendas', { titulo: '6 canecas Curacau', cliente: 'Cliente exemplo', status: 'Em produção', prazo: new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10), valor: 540, sinal: 270 });
  await db.salvar('lancamentos', { tipo: 'Entrada', data: hoje(), descricao: 'Sinal 6 canecas', valor: 270, categoria: 'Encomenda', pago: 'Pago' });
  await db.salvar('lancamentos', { tipo: 'Saída', data: hoje(), descricao: 'Argila Stone Beige', valor: 180, categoria: 'Material', pago: 'Pago' });
}

// ---------- LOGIN ----------
let LIBERADO = !cloud.ativo;
function telaAcesso(html) {
  document.body.classList.add('sem-login');
  $('#voltar').hidden = true; $('#topo-acao').innerHTML = '';
  document.querySelector('.fab')?.remove(); document.querySelector('.compor')?.remove();
  $('#app').innerHTML = `<div style="max-width:420px;margin:24px auto 0">${html}</div>`;
}
const errosFirebase = e => ({
  'auth/invalid-credential': 'E-mail ou senha incorretos.', 'auth/wrong-password': 'Senha incorreta.', 'auth/user-not-found': 'Não existe conta com esse e-mail.',
  'auth/email-already-in-use': 'Já existe uma conta com esse e-mail. Use "Entrar".', 'auth/weak-password': 'A senha precisa ter pelo menos 6 caracteres.',
  'auth/invalid-email': 'E-mail inválido.', 'auth/too-many-requests': 'Muitas tentativas. Espere um pouco e tente de novo.', 'auth/network-request-failed': 'Sem internet. Conecte-se para entrar.', 'auth/unauthorized-domain': 'Este endereço ainda não foi autorizado no Firebase (Authentication → Configurações → Domínios autorizados).', 'auth/operation-not-allowed': 'Este jeito de entrar ainda não foi ativado no Firebase.', 'auth/account-exists-with-different-credential': 'Já existe uma conta com esse e-mail. Entre com e-mail e senha.',
}[e.code] || e.message);
function telaLogin(modo = 'entrar') {
  const cad = modo === 'cadastro', esq = modo === 'esqueci';
  telaAcesso(`<h1 style="font-size:2rem;margin-bottom:2px">${cad ? 'Criar conta' : esq ? 'Recuperar senha' : 'Entrar'}</h1>
    <p class="mudo" style="margin-top:0">${cad ? 'Com a conta você acompanha suas compras. Alunas e ceramistas: depois de criar, a Talita libera o app para você.' : esq ? 'Enviamos um link para criar uma nova senha.' : 'Uma conta só para tudo: compras, aulas e ateliê.'}</p>
    <form id="fl" class="cartao">
      ${cad ? '<div class="campo"><label>Nome</label><input name="nome" required autocomplete="name"></div>' : ''}
      <div class="campo"><label>E-mail</label><input name="email" type="email" required autocomplete="email" inputmode="email"></div>
      ${esq ? '' : `<div class="campo"><label>Senha</label><input name="senha" type="password" required minlength="6" autocomplete="${cad ? 'new-password' : 'current-password'}"></div>`}
      <p id="erro" class="mudo" style="color:var(--perigo);min-height:1em;margin:0 0 8px"></p>
      <button class="btn arg cheio">${cad ? 'Criar conta' : esq ? 'Enviar link' : 'Entrar'}</button>
      ${esq ? '' : `<div class="mudo" style="text-align:center;margin:12px 0 10px">ou</div>
      <button type="button" class="btn sec cheio" id="google" style="display:flex;align-items:center;justify-content:center;gap:10px"><svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.5 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.8 6.1C12.3 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z"/><path fill="#FBBC05" d="M10.4 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.8-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.7-4.1-13.6-9.8l-7.8 6.1C6.6 42.6 14.6 48 24 48z"/></svg>${cad ? 'Criar conta com Google' : 'Entrar com Google'}</button>`}
    </form>
    <div class="btns" style="justify-content:center">${cad || esq ? '<button class="btn sec peq" data-m="entrar">Já tenho conta</button>' : '<button class="btn sec peq" data-m="cadastro">Criar conta</button><button class="btn sec peq" data-m="esqueci">Esqueci a senha</button>'}</div>
    <p style="text-align:center;margin-top:18px"><a href="${LOJA_URL}">← Ver a loja</a></p>`);
  $$('[data-m]').forEach(b => b.onclick = () => telaLogin(b.dataset.m));
  const gg = $('#google'); if (gg) gg.onclick = async () => { $('#erro').textContent = ''; try { await cloud.entrarGoogle(); } catch (err) { if (!/popup-closed|cancelled-popup/.test(err.code || '')) $('#erro').textContent = errosFirebase(err); } };
  $('#fl').onsubmit = async e => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); const bt = e.target.querySelector('button'); bt.disabled = true; $('#erro').textContent = '';
    try {
      if (cad) await cloud.cadastrar(d.nome, d.email, d.senha);
      else if (esq) { await cloud.esqueciSenha(d.email); $('#erro').style.color = 'var(--celadon)'; $('#erro').textContent = 'Pronto! Confira seu e-mail (e o spam).'; }
      else await cloud.entrar(d.email, d.senha);
    } catch (err) { $('#erro').textContent = errosFirebase(err); }
    bt.disabled = false;
  };
}
async function telaCliente() {
  const u = cloud.usuario, nome = esc((cloud.perfil?.nome || u.displayName || '').split(' ')[0]);
  telaAcesso(`<h1>Olá${nome ? ', ' + nome : ''}!</h1><p class="mudo" style="margin-top:0">${esc(u.email)}</p>
    <div class="secao">Minhas compras</div><div id="compras"><div class="vazio">Carregando…</div></div>
    <div class="btns" style="margin-top:14px"><a class="btn arg" href="${LOJA_URL}">Ver a loja</a><button class="btn sec" id="sair">Sair</button></div>
    <p class="mudo" style="margin-top:18px">É aluna ou ceramista do ateliê? Peça para a Talita liberar o app na sua conta e depois toque em <a href="#/" id="denovo">verificar de novo</a>.</p>`);
  $('#sair').onclick = () => cloud.sair();
  $('#denovo').onclick = async e => { e.preventDefault(); await cloud.recarregar(); if (cloud.liberado()) posLogin(); else toast('O app ainda não foi liberado nesta conta'); };
  const box = $('#compras');
  if (!u.emailVerified) {
    box.innerHTML = `<div class="cartao"><p style="margin-top:0">Para ver suas compras, confirme seu e-mail: mandamos um link para <b>${esc(u.email)}</b> (veja também o spam).</p><div class="btns"><button class="btn arg peq" id="jaconf">Já confirmei</button><button class="btn sec peq" id="reenv">Reenviar e-mail</button></div></div>`;
    $('#jaconf').onclick = async () => { await cloud.recarregar(); if (cloud.usuario.emailVerified) telaCliente(); else toast('Ainda não confirmado'); };
    $('#reenv').onclick = async () => { try { await cloud.reenviarVerificacao(); toast('E-mail reenviado'); } catch (e) { toast(errosFirebase(e)); } };
    return;
  }
  try {
    const cs = await cloud.minhasCompras();
    box.innerHTML = cs.length ? `<div class="cartao"><ul class="lista">${cs.map(c => `<li class="linha" style="gap:12px">${c.foto ? `<img src="${c.foto}" alt="" style="width:56px;height:56px;object-fit:cover;border-radius:10px">` : ''}<span style="flex:1"><b>${esc(c.nome)}</b><br><span class="mudo">${dataBR(c.data)}</span></span><b>${reais(c.valor)}</b></li>`).join('')}</ul></div>`
      : '<div class="vazio">Nenhuma compra ainda. Quando você comprar uma peça, ela aparece aqui.</div>';
  } catch (e) { console.warn(e); box.innerHTML = '<div class="vazio">Não deu para carregar agora. Tente de novo mais tarde.</div>'; }
}
function telaVerificarEmail() {
  telaAcesso(`<h1>Confirme seu e-mail</h1><div class="cartao"><p style="margin-top:0">Como esta é a conta que aprova os cadastros, mandamos um link de confirmação para <b>${esc(cloud.usuario.email)}</b>. Abra o e-mail (veja também o spam), toque no link e volte aqui.</p>
    <div class="btns"><button class="btn arg" id="denovo">Já confirmei</button><button class="btn sec" id="reenviar">Reenviar e-mail</button><button class="btn sec" id="sair">Sair</button></div></div>`);
  $('#denovo').onclick = async () => { await cloud.recarregar(); if (cloud.usuario.emailVerified) posLogin(); else toast('Ainda não confirmado'); };
  $('#reenviar').onclick = async () => { try { await cloud.reenviarVerificacao(); toast('E-mail reenviado'); } catch (e) { toast(errosFirebase(e)); } };
  $('#sair').onclick = () => cloud.sair();
}
async function posLogin() {
  $('#app').innerHTML = '<div class="vazio">Abrindo o ateliê…</div>';
  await db.preparar();
  LIBERADO = true; document.body.classList.remove('sem-login');
  // dados que estavam só neste aparelho (antes do login)
  if (cloud.ativo && !(await db.cfg('locaisVerificados'))) {
    const { total } = await db.dadosLocais();
    if (total > 0 && confirm(`Encontrei ${total} registros salvos neste aparelho (peças, fornadas, esmaltes…). Levar para a sua conta?`)) { await db.levarLocaisParaConta(); toast('Dados levados para a sua conta'); }
    await db.cfg('locaisVerificados', true);
  }
  await migracoes();
  render();
  sincronizarLoja();
}
async function migracoes() {
  // corrige área da placa salva como "1,6" por causa do separador de milhar (versões até 21/12)
  const c = await db.cfg('ateliê'); if (c && +c.areaPlaca > 0 && +c.areaPlaca < 50) { c.areaPlaca = Math.round(c.areaPlaca * 1000); await db.cfg('ateliê', c); }
  // atualiza o catálogo de quem já tinha carregado a versão sem fotos
  if ((await db.cfg('catalogoVersao') || 0) < 2) { if ((await db.listar('esmaltes')).some(e => e.catalogo)) await carregarCatalogo(); await db.cfg('catalogoVersao', 2); }
}

rota('aprovar', async app => {
  if (!cloud.ehAdmin()) { app.innerHTML = '<div class="vazio">Só a administradora do ateliê mexe nas contas.</div>'; return; }
  const us = await cloud.listarUsuarios(); const visto = (await db.cfg('contasVistas')) || '';
  const comApp = us.filter(u => u.aprovado), cli = us.filter(u => !u.aprovado);
  const NOME = { admin: 'administradora', aluno: 'aluna/aluno', ceramista: 'ceramista' };
  const linha = (u, botoes) => `<li><div class="linha" style="flex-wrap:wrap"><span><b>${esc(u.nome)}</b>${!u.aprovado && (u.criado || '') > visto ? ' <span class="tag alerta">nova</span>' : ''}<br><span class="mudo">${esc(u.email)} · desde ${dataBR(u.criado)}</span></span><span style="display:flex;gap:6px;flex-wrap:wrap">${botoes}</span></div></li>`;
  app.innerHTML = `<h1>Contas</h1>
    <p class="mudo" style="margin-top:-4px">Toda conta nova entra como <b>cliente</b> e vê só as próprias compras. Para uma aluna ou ceramista usar o app, libere aqui.</p>
    <div class="secao">Usam o app (${comApp.length})</div><div class="cartao"><ul class="lista">${comApp.map(u => linha(u, u.email === cloud.usuario.email ? '<span class="tag ok">você</span>' : `<span class="tag">${NOME[u.tipo] || 'ceramista'}</span><button class="btn sec peq" data-tipo="cliente" data-uid="${u.uid}">Tirar o app</button>`)).join('')}</ul></div>
    <div class="secao">Clientes (${cli.length})</div>${cli.length ? `<div class="cartao"><ul class="lista">${cli.map(u => linha(u, `<button class="btn sec peq" data-tipo="aluno" data-uid="${u.uid}">Liberar como aluna</button><button class="btn sec peq" data-tipo="ceramista" data-uid="${u.uid}">Como ceramista</button>`)).join('')}</ul></div>` : '<div class="vazio">Nenhum cliente com conta ainda.</div>'}
    <p class="mudo">Quem usa o app tem o próprio ateliê: os dados de uma conta não aparecem para outra.</p>`;
  db.cfg('contasVistas', new Date().toISOString());
  $$('[data-tipo]', app).forEach(b => b.onclick = async () => {
    const t = b.dataset.tipo; if (t === 'cliente' && !confirm('Tirar o app desta conta? Ela continua vendo as compras.')) return;
    await cloud.definirTipo(b.dataset.uid, t); toast(t === 'cliente' ? 'Agora é cliente' : 'App liberado'); render();
  });
});

// ---------- loja do site ----------
// a vitrine pública recebe só: nome, preço, foto reduzida, categoria, medidas, descrição e esmalte
function fotoLoja(dataUrl, max = 700) {
  return new Promise(res => {
    if (!dataUrl) return res('');
    const img = new Image(); img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', 0.8)); };
    img.onerror = () => res(''); img.src = dataUrl;
  });
}
const vaiParaLoja = p => p && p.naLoja === 'Sim' && ['Pronta', 'Vendida'].includes(p.etapa) && n(p.preco) > 0;
async function itemLoja(p) {
  const esm = p.esmalteId ? await db.pegar('esmaltes', p.esmalteId) : null;
  return { id: p.id, nome: p.nome || 'Peça', preco: n(p.preco), foto: await fotoLoja(p.foto), categoria: p.categoria || 'Outros', medidas: p.medidas || '', descricao: p.descricaoLoja || '', esmalte: esm?.nome || '', quantidade: Math.max(1, n(p.quantidade) || 1), vendida: p.etapa === 'Vendida', prontaEm: (p.historico || []).filter(h => h.etapa === 'Pronta').at(-1)?.data || '', atualizado: new Date().toISOString() };
}
async function lojaPeca(p) { if (!cloud.ativo || !cloud.ehAdmin()) return; try { if (vaiParaLoja(p)) await cloud.lojaPublicar(await itemLoja(p)); else await cloud.lojaTirar(p.id); } catch (e) { console.warn('loja', e); } }
db.aoMudar((col, obj, acao) => { if (col === 'pecas') acao === 'apagar' ? cloud.ativo && cloud.ehAdmin() && cloud.lojaTirar(obj.id) : lojaPeca(obj); });
async function sincronizarLoja() {
  if (!cloud.ativo || !cloud.ehAdmin()) return;
  try { const pecas = await db.listar('pecas'); const ids = new Set(pecas.filter(vaiParaLoja).map(p => p.id));
    for (const id of await cloud.lojaIds()) if (!ids.has(id)) await cloud.lojaTirar(id);
    for (const p of pecas.filter(vaiParaLoja)) await cloud.lojaPublicar(await itemLoja(p));
  } catch (e) { console.warn('loja', e); }
}

// mudança feita em outro aparelho: atualiza as telas de lista (não mexe em formulário aberto)
let tRemoto; cloud.quandoMudarRemoto(() => { clearTimeout(tRemoto); tRemoto = setTimeout(() => {
  const a = (location.hash.replace(/^#\/?/, '').split(/[/?]/)[0]) || '';
  const foco = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
  if (LIBERADO && !foco && ['', 'pecas', 'fornadas', 'encomendas', 'clientes', 'estoque', 'financeiro', 'esmaltes', 'aprovar'].includes(a)) render();
}, 500); });

// ---------- iniciar ----------
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
if (cloud.ativo) {
  $('#app').innerHTML = '<div class="vazio">Carregando…</div>';
  cloud.observar(estado => {
    LIBERADO = false;
    if (estado === 'sem-login') telaLogin();
    else if (estado === 'cliente') telaCliente();
    else if (estado === 'verificar-email') telaVerificarEmail();
    else posLogin();
  });
} else { migracoes().then(render); }
