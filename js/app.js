import * as db from './db.js';
import * as brasa from './agent.js';
import { analisar, textoAnalise, PROGRAMAS_PADRAO, curvaTeorica, hhmm } from './firing.js';
import { CATALOGO } from './catalogo.js';

// ---------- utilidades ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = v => { const x = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(x) ? x : 0; };
const reais = v => (+v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = (v, d = 1) => (+v || 0).toLocaleString('pt-BR', { maximumFractionDigits: d });
const dataBR = s => s ? new Date(s.length === 10 ? s + 'T12:00' : s).toLocaleDateString('pt-BR') : '';
const hoje = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const mesAtual = () => hoje().slice(0, 7);
const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|\s)_(.+?)_(?=\s|$)/g, '$1<i>$2</i>').replace(/(^|\s)\*(.+?)\*(?=\s|$)/g, '$1<i>$2</i>');
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => el.classList.remove('on'), 2200); }

export const ETAPAS = ['Modelagem', 'Secagem', 'Biscoito', 'Esmaltação', 'Queima de esmalte', 'Pronta', 'Vendida'];
const CONFIG_PADRAO = { valorHora: 30, argilaKg: 18, margem: 55, tarifaKwh: 0.95, potenciaKw: 3.5, areaPlaca: 1600, custoBiscoito: 60, custoEsmalte: 90 };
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
    { k: 'obs', l: 'Observações', t: 'textarea' }] },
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
    { k: 'obs', l: 'Observações', t: 'textarea' }] },
  lancamentos: { titulo: 'Lançamento', campos: [
    { k: 'tipo', l: 'Tipo', t: 'select', op: ['Entrada', 'Saída'], meia: 1 },
    { k: 'data', l: 'Data', t: 'date', meia: 1 },
    { k: 'descricao', l: 'Descrição', t: 'text', req: 1 },
    { k: 'valor', l: 'Valor (R$)', t: 'number', meia: 1 },
    { k: 'categoria', l: 'Categoria', t: 'select', op: ['Venda', 'Encomenda', 'Aula', 'Feira', 'Material', 'Energia', 'Forno', 'Embalagem', 'Transporte', 'Outro'], meia: 1 },
    { k: 'pago', l: 'Situação', t: 'select', op: ['Pago', 'A pagar / a receber'] }] },
};

// ---------- roteador ----------
const rotas = {};
const rota = (p, f) => rotas[p] = f;
async function render() {
  const h = location.hash.replace(/^#/, '') || '/';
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
    for (const c of e.campos) { if (c.t === 'foto') obj[c.k] = fd.get(c.k) || ''; else obj[c.k] = c.t === 'number' ? (fd.get(c.k) === '' ? '' : n(fd.get(c.k))) : fd.get(c.k); }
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
  app.innerHTML = `<h1>${saud}, Talita.</h1><p class="mudo" style="margin-top:-4px">Cada peça conta.</p>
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
    <div class="btns" style="margin-top:0"><a class="btn" href="#/editar/pecas/novo">+ Peça</a><a class="btn sec" href="#/brasa">Mandar leitura do forno</a><a class="btn sec" href="#/calculadora">Calcular preço</a></div>`;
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
  }, { passive: false });
  app.addEventListener('pointerup', fim); app.addEventListener('pointercancel', fim);
}

async function custoPeca(p, cf) {
  const esm = p.esmalteId ? await db.pegar('esmaltes', p.esmalteId) : null;
  const fornadas = (await db.listar('fornadas')).filter(f => (f.pecas || []).some(x => x.id === p.id));
  let forno = 0;
  for (const f of fornadas) { const r = rateioFornada(f, await db.listar('pecas')); forno += r.find(x => x.id === p.id)?.valor || 0; }
  const estimado = !fornadas.length;
  if (estimado) forno = (n(cf.custoBiscoito) + n(cf.custoEsmalte)) * n(p.area || 150) / n(cf.areaPlaca || 1600);
  const argila = n(p.argilaG) / 1000 * n(cf.argilaKg), esmalte = n(p.esmalteG) * n(esm?.custoG), mao = n(p.horas) * n(cf.valorHora);
  return { argila, esmalte, forno, mao, total: argila + esmalte + forno + mao, estimado, esm, fornadas };
}

rota('peca', async (app, id) => {
  const p = await db.pegar('pecas', id); if (!p) { app.innerHTML = '<div class="vazio">Peça não encontrada.</div>'; return; }
  const cf = await config(); const c = await custoPeca(p, cf);
  const i = ETAPAS.indexOf(p.etapa || 'Modelagem');
  const sugerido = c.total * (1 + n(cf.margem) / 100);
  app.innerHTML = `${p.foto ? `<img class="foto-prev" src="${p.foto}" style="max-height:320px;margin:0 0 12px">` : ''}
    <div class="linha"><h1 style="margin:0">${esc(p.nome)}</h1><a class="btn sec peq" href="#/editar/pecas/${p.id}">Editar</a></div>
    <p class="mudo">${esc([p.tamanho && 'Tamanho ' + p.tamanho, p.massa, c.esm?.nome].filter(Boolean).join(' · '))}</p>
    <div class="cartao"><div class="linha"><span class="tag ${p.etapa === 'Pronta' ? 'ok' : ''}">${esc(p.etapa || 'Modelagem')}</span><span class="mudo">${p.historico?.length ? 'desde ' + dataBR(p.historico.at(-1).data) : ''}</span></div>
      <div class="btns">${i > 0 ? `<button class="btn sec peq" data-mv="${i - 1}">‹ ${ETAPAS[i - 1]}</button>` : ''}${i < ETAPAS.length - 1 ? `<button class="btn peq" data-mv="${i + 1}">${ETAPAS[i + 1]} ›</button>` : ''}</div></div>
    <div class="secao">Custo da peça</div>
    <div class="cartao"><table class="tabela">
      <tr><td>Argila (${num(p.argilaG, 0)} g)</td><td class="n">${reais(c.argila)}</td></tr>
      <tr><td>Esmalte (${num(p.esmalteG, 0)} g)</td><td class="n">${reais(c.esmalte)}</td></tr>
      <tr><td>Forno ${c.estimado ? '<span class="mudo">(estimado)</span>' : `<span class="mudo">(${c.fornadas.length} fornada${c.fornadas.length > 1 ? 's' : ''})</span>`}</td><td class="n">${reais(c.forno)}</td></tr>
      <tr><td>Trabalho (${num(p.horas)} h)</td><td class="n">${reais(c.mao)}</td></tr>
      <tr><th>Custo</th><th class="n">${reais(c.total)}</th></tr>
      <tr><td>Preço sugerido (+${num(cf.margem, 0)}%)</td><td class="n"><b>${reais(sugerido)}</b></td></tr>
      ${p.preco ? `<tr><td>Preço definido</td><td class="n">${reais(p.preco)} <span class="mudo">(margem ${num((p.preco / c.total - 1) * 100, 0)}%)</span></td></tr>` : ''}
    </table></div>
    ${p.etapa === 'Pronta' ? `<button class="btn arg cheio" id="vender">Registrar venda${p.preco ? ' por ' + reais(p.preco) : ''}</button>` : ''}
    ${p.obs ? `<div class="secao">Observações</div><div class="cartao" style="white-space:pre-wrap">${esc(p.obs)}</div>` : ''}
    ${p.historico?.length ? `<div class="secao">Histórico</div><ul class="lista">${p.historico.slice().reverse().map(h => `<li class="linha"><span>${esc(h.etapa)}</span><span class="mudo">${new Date(h.data).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span></li>`).join('')}</ul>` : ''}`;
  $$('[data-mv]', app).forEach(b => b.onclick = async () => { p.etapa = ETAPAS[+b.dataset.mv]; (p.historico ||= []).push({ etapa: p.etapa, data: new Date().toISOString() }); await db.salvar('pecas', p); toast('Etapa: ' + p.etapa); render(); });
  const v = $('#vender'); if (v) v.onclick = async () => {
    const valor = n(prompt('Valor da venda (R$):', p.preco || num(sugerido, 2))); if (!valor) return;
    await db.salvar('lancamentos', { tipo: 'Entrada', data: hoje(), descricao: 'Venda: ' + p.nome, valor, categoria: 'Venda', pago: 'Pago', pecaId: p.id });
    p.etapa = 'Vendida'; p.preco = valor; (p.historico ||= []).push({ etapa: 'Vendida', data: new Date().toISOString() }); await db.salvar('pecas', p); toast('Venda registrada'); render();
  };
});

// ---------- FORNADAS ----------
function rateioFornada(f, pecas) {
  const itens = (f.pecas || []).map(x => ({ ...x, p: pecas.find(p => p.id === x.id) })).filter(x => x.p);
  const vals = ratear(n(f.custo), itens.map(x => n(x.area) || n(x.p.area) || 100));
  return itens.map((x, i) => ({ id: x.id, nome: x.p.nome, area: n(x.area) || n(x.p.area) || 100, valor: vals[i] }));
}
rota('fornadas', async app => {
  const fs = (await db.listar('fornadas')).sort((a, b) => (b.data || '').localeCompare(a.data || ''));
  app.innerHTML = `<h1>Fornadas</h1><p class="mudo" style="margin-top:-4px">Caderno de queima: uma linha por fornada.</p>
    ${fs.length ? `<div class="cartao"><ul class="lista">${fs.map(f => `<li><a href="#/fornada/${f.id}"><div class="linha"><b>${esc(f.nome || 'Fornada')}</b><span class="tag ${f.status === 'queimando' ? 'fogo' : f.status === 'concluída' ? 'ok' : ''}">${esc(f.status || 'planejada')}</span></div>
      <span class="mudo">${dataBR(f.data)} · ${esc(f.tipo || '')} · ${esc(brasa.programaDaFornada(f)?.nome || '')} · ${(f.pecas || []).length} peças · ${reais(f.custo)}</span></a></li>`).join('')}</ul></div>`
    : '<div class="vazio"><span class="ic">🔥</span>Nenhuma fornada ainda.<br>Crie uma para registrar a carga, o custo e acompanhar a queima.</div>'}`;
  fab('#/fornada/nova');
});
rota('fornada', async (app, id) => {
  const cf = await config(); const pecas = await db.listar('pecas');
  let f = id === 'nova' ? { nome: 'Fornada ' + new Date().toLocaleDateString('pt-BR'), tipo: 'biscoito', data: hoje(), status: 'planejada', programa: PROGRAMAS_PADRAO[1], pecas: [], custo: '' } : await db.pegar('fornadas', id);
  if (!f) { app.innerHTML = '<div class="vazio">Fornada não encontrada.</div>'; return; }
  const prog = brasa.programaDaFornada(f);
  const horas = (curvaTeorica(prog, 0, 25).at(-1).t) / 60;
  const estimado = n(cf.potenciaKw) * horas * 0.6 * n(cf.tarifaKwh);
  const rat = rateioFornada(f, pecas);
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
    <div class="duas"><div class="campo"><label>Custo da fornada (R$)</label><input name="custo" inputmode="decimal" value="${esc(f.custo)}" placeholder="estimado ${num(estimado, 2)}"></div>
      <div class="campo"><label>Status</label><select name="status">${['planejada', 'queimando', 'concluída'].map(s => `<option ${f.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div></div>
    <p class="mudo" style="margin-top:-6px">Estimativa de energia: ${num(cf.potenciaKw)} kW × ${num(horas)} h × 60% × ${reais(cf.tarifaKwh)}/kWh ≈ ${reais(estimado)}.</p>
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
    f.picoReal = fd.get('picoReal'); f.custo = fd.get('custo') === '' ? Math.round(estimado * 100) / 100 : n(fd.get('custo'));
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
    <div class="chat" id="chat">${msgs.map(m => `<div class="msg ${m.de}">${md(m.texto)}<span class="hora">${new Date(m.criado).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span></div>`).join('')}</div>`;
  const comp = document.createElement('div'); comp.className = 'compor';
  comp.innerHTML = `<div class="chips">${['Começou 35 ' + new Date().toTimeString().slice(0, 5), 'Por que deu pinhole?', 'Qual cone é 1240?', 'Retração 10 8,7', 'Quais esmaltes não escorrem?', 'Estoque', 'Encomendas', 'Esmalte escorreu'].map(c => `<button class="chip">${esc(c)}</button>`).join('')}</div>
    <form><input id="msg" placeholder="Leitura do forno ou pergunta…" autocomplete="off" enterkeyhint="send"><button class="btn arg">Enviar</button></form>`;
  document.body.append(comp);
  const enviar = async texto => {
    if (!texto.trim()) return;
    const chat = $('#chat');
    chat.insertAdjacentHTML('beforeend', `<div class="msg eu">${md(texto)}</div><div class="msg ela" id="pensando">…</div>`); scrollTo(0, document.body.scrollHeight);
    await db.salvar('conversa', { de: 'eu', texto, criado: new Date().toISOString() });
    let r; try { r = await brasa.responder(texto, { usarIA }); } catch (e) { r = { texto: 'Algo deu errado: ' + e.message }; }
    await db.salvar('conversa', { de: 'ela', texto: r.texto, criado: new Date(Date.now() + 1).toISOString() });
    $('#pensando').outerHTML = `<div class="msg ela">${md(r.texto)}${r.fornada ? `<br><a href="#/fornada/${r.fornada}">ver gráfico da queima ›</a>` : ''}${r.acao ? `<br><a href="#/${r.acao}">abrir ›</a>` : ''}</div>`;
    scrollTo(0, document.body.scrollHeight);
  };
  comp.querySelector('form').onsubmit = e => { e.preventDefault(); const i = $('#msg'); const t = i.value; i.value = ''; enviar(t); };
  comp.querySelectorAll('.chip').forEach(c => c.onclick = () => enviar(c.textContent));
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
  app.innerHTML = `<h1>Ateliê</h1><div class="menu-mais">
    <a href="#/esmaltes"><span class="i">🎨</span>Esmaltes (catálogo e receitas)</a>
    <a href="#/encomendas"><span class="i">📦</span>Encomendas</a>
    <a href="#/clientes"><span class="i">👥</span>Clientes e alunas</a>
    <a href="#/estoque"><span class="i">🧱</span>Estoque de materiais</a>
    <a href="#/financeiro"><span class="i">💰</span>Financeiro</a>
    <a href="#/calculadora"><span class="i">🧮</span>Calculadora de preço</a>
    <a href="#/caderno"><span class="i">📓</span>Caderno de Queima</a>
    <a href="#/ajustes"><span class="i">⚙️</span>Ajustes e backup</a></div>
    <p class="mudo" style="margin-top:20px">Tudo fica guardado só neste aparelho. Faça backup de vez em quando em Ajustes.</p>`;
});

export async function carregarCatalogo() {
  const atuais = await db.listar('esmaltes'); let novos = 0;
  const limpa = c => (c || '').replace(/\s/g, '');
  for (const c of CATALOGO) {
    const e = atuais.find(x => limpa(x.codigo) === limpa(c.codigo));
    if (e) { for (const k of ['nome', 'marca', 'reativo', 'escorre', 'temperatura', 'acabamento']) e[k] = c[k]; if (!e.cor) e.cor = c.cor; e.catalogo = true; await db.salvar('esmaltes', e); }
    else { await db.salvar('esmaltes', { ...c, catalogo: true, custoG: '', estoqueG: '', minimoG: '' }); novos++; }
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

// ---------- CALCULADORA ----------
rota('calculadora', async app => {
  const cf = await config(); const es = await db.listar('esmaltes');
  const ult = JSON.parse(localStorage.calc || '{}');
  const v = (k, d) => ult[k] ?? d;
  app.innerHTML = `<h1>Quanto custa esta peça?</h1><p class="mudo" style="margin-top:-4px">Argila + esmalte + a parte dela na fornada + o seu tempo.</p>
    <form id="calc" class="cartao">
      <div class="duas"><div class="campo"><label>Argila (g)</label><input name="argilaG" inputmode="decimal" value="${v('argilaG', 600)}"></div><div class="campo"><label>Argila R$/kg</label><input name="argilaKg" inputmode="decimal" value="${v('argilaKg', cf.argilaKg)}"></div></div>
      <div class="campo"><label>Esmalte</label><select name="esm"><option value="">Digitar custo</option>${es.map(e => `<option value="${e.id}" ${ult.esm === e.id ? 'selected' : ''}>${esc(e.nome)} · ${reais(e.custoG)}/g</option>`).join('')}</select></div>
      <div class="duas"><div class="campo"><label>Esmalte (g)</label><input name="esmalteG" inputmode="decimal" value="${v('esmalteG', 80)}"></div><div class="campo"><label>Esmalte R$/g</label><input name="custoG" inputmode="decimal" value="${v('custoG', 0.12)}"></div></div>
      <div class="duas"><div class="campo"><label>Área na placa (cm²)</label><input name="area" inputmode="decimal" value="${v('area', 150)}"></div><div class="campo"><label>Horas de trabalho</label><input name="horas" inputmode="decimal" value="${v('horas', 1.5)}"></div></div>
      <div class="duas"><div class="campo"><label>Valor da sua hora (R$)</label><input name="valorHora" inputmode="decimal" value="${v('valorHora', cf.valorHora)}"></div><div class="campo"><label>Margem (%)</label><input name="margem" inputmode="decimal" value="${v('margem', cf.margem)}"></div></div>
      <p class="mudo">Fornada: biscoito ${reais(cf.custoBiscoito)} + esmalte ${reais(cf.custoEsmalte)} por ${num(cf.areaPlaca, 0)} cm² de placa (ajuste em Ajustes).</p>
    </form><div id="res" class="cartao"></div>`;
  const f = $('#calc');
  const calc = () => {
    const d = Object.fromEntries(new FormData(f)); localStorage.calc = JSON.stringify(d);
    const e = es.find(x => x.id === d.esm); if (e && document.activeElement !== f.custoG) f.custoG.value = e.custoG || 0;
    const argila = n(d.argilaG) / 1000 * n(d.argilaKg), esmalte = n(d.esmalteG) * n(f.custoG.value);
    const forno = (n(cf.custoBiscoito) + n(cf.custoEsmalte)) * n(d.area) / n(cf.areaPlaca || 1600), mao = n(d.horas) * n(d.valorHora);
    const custo = argila + esmalte + forno + mao, preco = custo * (1 + n(d.margem) / 100);
    const redondo = preco < 50 ? Math.ceil(preco) : Math.ceil(preco / 5) * 5;
    $('#res').innerHTML = `<table class="tabela"><tr><td>Argila</td><td class="n">${reais(argila)}</td></tr><tr><td>Esmalte</td><td class="n">${reais(esmalte)}</td></tr><tr><td>Forno (biscoito + esmalte)</td><td class="n">${reais(forno)}</td></tr><tr><td>Trabalho</td><td class="n">${reais(mao)}</td></tr><tr><th>Custo da peça</th><th class="n">${reais(custo)}</th></tr></table>
      <p class="mudo" style="margin:12px 0 0">Preço sugerido (+${num(d.margem, 0)}%)</p><div class="resultado">${reais(preco)}</div><p class="mudo" style="margin:0">Arredondado para vitrine: <b>${reais(redondo)}</b></p>`;
  };
  f.oninput = calc; calc();
});

// ---------- CADERNO ----------
rota('caderno', async app => {
  const { KB } = await import('./kb.js');
  app.innerHTML = `<h1>Caderno de Queima</h1><p class="mudo" style="margin-top:-4px">Alta temperatura · biscoito e esmalte · Pascoal e Oxid. É a base de conhecimento da Brasa.</p>
    <div class="regra" style="margin-bottom:14px"><b>Regra de ouro.</b> Cerâmica não mede calor por temperatura, mede por trabalho térmico. O cone testemunho é a única medida real.</div>
    ${KB.map((k, i) => `<details class="cartao"><summary><span class="mudo">${String(i + 1).padStart(2, '0')} ·</span> <b>${esc(k.titulo)}</b></summary><p style="white-space:pre-wrap">${esc(k.texto)}</p></details>`).join('')}`;
});

// ---------- AJUSTES ----------
rota('ajustes', async app => {
  const cf = await config();
  const campos = [['valorHora', 'Valor da sua hora (R$)'], ['margem', 'Margem padrão (%)'], ['argilaKg', 'Argila padrão (R$/kg)'], ['tarifaKwh', 'Tarifa de energia (R$/kWh)'], ['potenciaKw', 'Potência do forno (kW)'], ['areaPlaca', 'Área útil das placas (cm²)'], ['custoBiscoito', 'Custo médio da fornada de biscoito (R$)'], ['custoEsmalte', 'Custo médio da fornada de esmalte (R$)']];
  app.innerHTML = `<h1>Ajustes</h1><form id="aj" class="cartao">${campos.map(([k, l]) => `<div class="campo"><label>${l}</label><input name="${k}" inputmode="decimal" value="${num(cf[k], 2)}"></div>`).join('')}<button class="btn arg">Salvar ajustes</button></form>
    <div class="secao">Backup</div><div class="cartao"><p class="mudo" style="margin-top:0">Os dados ficam só neste aparelho. Baixe um backup e guarde no Drive ou mande para você mesma.</p>
    <div class="btns"><button class="btn" id="exp">Baixar backup</button><label class="btn sec" style="margin:0">Restaurar backup<input type="file" accept=".json,application/json" id="imp" hidden></label></div></div>
    <div class="secao">Catálogo de esmaltes</div><div class="cartao"><p class="mudo" style="margin-top:0">Carrega os 26 esmaltes do catálogo. As fotos dos fornecedores vêm num arquivo à parte (catalogo-fotos-talie.json), que não fica no site público.</p>
    <div class="btns"><button class="btn sec" id="cat2">Carregar catálogo</button><label class="btn sec" style="margin:0">Importar fotos do catálogo<input type="file" accept=".json,application/json" id="impfotos" hidden></label></div></div>
    <div class="secao">Começar com exemplos</div><div class="cartao"><p class="mudo" style="margin-top:0">Coloca algumas peças, esmaltes e uma fornada de exemplo para ver o app funcionando. Dá para apagar depois.</p><button class="btn sec" id="exemplo">Carregar exemplos</button></div>
    <p class="mudo">taliê. cerâmica · app pessoal · versão 0.1</p>`;
  $('#aj').onsubmit = async e => { e.preventDefault(); const o = {}; for (const [k] of campos) o[k] = n(e.target[k].value); await db.cfg('ateliê', o); toast('Ajustes salvos'); };
  $('#exp').onclick = async () => { const o = await db.exportar(); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(o)], { type: 'application/json' })); a.download = `talie-backup-${hoje()}.json`; a.click(); };
  $('#imp').onchange = async e => { try { const o = JSON.parse(await e.target.files[0].text()); if (!confirm('Substituir os dados atuais pelo backup?')) return; await db.importar(o); toast('Backup restaurado'); } catch (err) { toast(err.message); } };
  $('#cat2').onclick = async () => { const nv = await carregarCatalogo(); toast(`Catálogo carregado (${nv} novos)`); };
  $('#impfotos').onchange = async e => {
    try {
      const o = JSON.parse(await e.target.files[0].text()); if (o.app !== 'talie-catalogo') throw new Error('Arquivo não é o catálogo de fotos');
      await carregarCatalogo(); const es = await db.listar('esmaltes'); let k = 0;
      for (const x of es) { const f = o.fotos[(x.codigo || '').replace(/\s/g, '')]; if (f) { x.foto = f; await db.salvar('esmaltes', x); k++; } }
      toast(`${k} fotos colocadas`);
    } catch (err) { toast(err.message); }
  };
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

// ---------- iniciar ----------
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
render();
