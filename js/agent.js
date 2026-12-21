// Agente "Brasa": roda 100% no celular.
// 1) entende leituras do forno e calcula previsões (motor determinístico);
// 2) faz contas de bancada (retração, absorção, patamar);
// 3) responde dúvidas buscando no Caderno de Queima;
// 4) opcional: um modelo de IA pequeno rodando no próprio aparelho (WebLLM) reescreve a resposta.
import { KB } from './kb.js';
import { lerMensagem, analisar, textoAnalise, PROGRAMAS_PADRAO } from './firing.js';
import * as db from './db.js';
import { responderDados, carregarTudo, retrato } from './ateliedados.js';
import { lerPedido, precificar, explicar, custoFornoPorCm2, TIPOS, QUEIMA_PADRAO } from './pricing.js';

const fold = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const STOP = new Set('a o as os de da do das dos e em um uma uns umas que qual quais por para pra com sem no na nos nas ao aos se eu voce meu minha minhas meus isso esse essa este esta como quando onde porque por que qual e é ser foi tem ter ja mais muito pode posso devo fazer faz the'.split(' '));
const tok = s => fold(s).replace(/[^a-z0-9.,°]+/g, ' ').split(' ').map(w => w.replace(/[.,]$/, '')).filter(w => w && !STOP.has(w));

// índice BM25 simples
const DOCS = KB.map(d => ({ d, toks: [...tok(d.titulo), ...tok(d.titulo), ...tok(d.tags), ...tok(d.tags), ...tok(d.texto)] }));
const N = DOCS.length, avg = DOCS.reduce((s, x) => s + x.toks.length, 0) / N;
const DF = {};
for (const x of DOCS) for (const w of new Set(x.toks)) DF[w] = (DF[w] || 0) + 1;
export function buscar(q, n = 2) {
  const qt = tok(q);
  const pref = w => Object.keys(DF).filter(k => k.length > 4 && w.length > 4 && k.startsWith(w.slice(0, 5)));
  const termos = new Set(qt.flatMap(w => DF[w] ? [w] : pref(w)));
  const res = DOCS.map(x => {
    let s = 0;
    for (const w of termos) {
      const f = x.toks.filter(t => t === w).length; if (!f) continue;
      const idf = Math.log(1 + (N - DF[w] + 0.5) / (DF[w] + 0.5));
      s += idf * f * 2.2 / (f + 1.2 * (0.25 + 0.75 * x.toks.length / avg));
    }
    return { d: x.d, s };
  }).filter(r => r.s > 0).sort((a, b) => b.s - a.s);
  return res.slice(0, n);
}

const num = s => parseFloat(String(s).replace(',', '.'));
const fmt = (n, d = 1) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: d });
export const minDoDia = (d = new Date()) => d.getHours() * 60 + d.getMinutes();

// ---------- queima ativa ----------
export async function queimaAtiva() {
  const fs = await db.listar('fornadas');
  return fs.filter(f => f.acompanhamento && !f.acompanhamento.encerrada).sort((a, b) => (b.atualizado || '').localeCompare(a.atualizado || ''))[0];
}

// minutos relativos à meia-noite do dia da partida
function minRel(acomp, minutoDoDia, agora = new Date()) {
  const base = new Date(acomp.dataBase); // meia-noite do dia da partida
  const hoje = new Date(agora); hoje.setHours(0, 0, 0, 0);
  let dias = Math.round((hoje - base) / 864e5);
  let t = dias * 1440 + minutoDoDia;
  // se a hora digitada é "do futuro" em relação a agora, era de ontem
  if (t > dias * 1440 + minDoDia(agora) + 30) t -= 1440;
  return t;
}

export function programaDaFornada(f) {
  if (f.programa?.segmentos?.length) return f.programa;
  return PROGRAMAS_PADRAO.find(p => p.tipo === (f.tipo === 'biscoito' ? 'biscoito' : 'esmalte'));
}

export async function registrarLeitura(f, temp, minutoDoDia, inicio = false) {
  const agora = new Date();
  if (!f.acompanhamento || inicio) {
    const base = new Date(agora); base.setHours(0, 0, 0, 0);
    if (minutoDoDia > minDoDia(agora) + 30) base.setDate(base.getDate() - 1);
    f.acompanhamento = { dataBase: base.toISOString(), inicio: { t: minutoDoDia, T: temp }, leituras: [] };
    if (!f.status || f.status === 'planejada') f.status = 'queimando';
  }
  const t = minRel(f.acompanhamento, minutoDoDia, agora);
  f.acompanhamento.leituras.push({ t, T: temp });
  await db.salvar('fornadas', f);
  return analisar({ programa: programaDaFornada(f), inicio: f.acompanhamento.inicio, leituras: f.acompanhamento.leituras, desligou: f.acompanhamento.desligou });
}

// ---------- IA local opcional (WebLLM) ----------
let engine = null, carregando = null;
export const MODELOS = [
  { id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', nome: 'Leve (~400 MB)', obs: 'rápido, respostas mais simples' },
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', nome: 'Médio (~1 GB)', obs: 'melhor português, precisa de celular recente' },
];
export const iaDisponivel = () => !!navigator.gpu;
export const iaPronta = () => !!engine;
export async function carregarIA(modelo, progresso) {
  if (engine) return engine;
  if (carregando) return carregando;
  carregando = (async () => {
    const webllm = await import('https://esm.run/@mlc-ai/web-llm');
    engine = await webllm.CreateMLCEngine(modelo, { initProgressCallback: p => progresso && progresso(p) });
    return engine;
  })();
  try { return await carregando; } finally { carregando = null; }
}
async function reescreverComIA(pergunta, trechos, base) {
  if (!engine) return null;
  const ctx = trechos.map(t => `## ${t.d.titulo}\n${t.d.texto}`).join('\n\n');
  let foto = ''; try { foto = retrato(await carregarTudo()).replace(/\*\*/g, ''); } catch (e) { }
  const r = await engine.chat.completions.create({
    messages: [
      { role: 'system', content: 'Você é a Brasa, assistente do ateliê de cerâmica Taliê. Responda em português do Brasil, curto e prático, usando SOMENTE as informações do ateliê e do caderno abaixo. Se não tiver a resposta, diga que não sabe.\n\n' + foto + '\n\n' + ctx },
      { role: 'user', content: pergunta },
    ], temperature: 0.3, max_tokens: 350,
  });
  return r.choices?.[0]?.message?.content?.trim() || base;
}

// ---------- roteador de intenções ----------
export async function responder(texto, { usarIA = false } = {}) {
  const t = fold(texto);
  const nums = (texto.match(/\d+(?:[.,]\d+)?/g) || []).map(num);

  // contas de bancada
  if (/retra/.test(t) && nums.length >= 2) {
    const [c0, cf] = nums; const r = (c0 - cf) / c0 * 100;
    return { texto: `**Retração linear: ${fmt(r, 1)}%**\nR = (C₀ − Cf) ÷ C₀ × 100 = (${fmt(c0, 2)} − ${fmt(cf, 2)}) ÷ ${fmt(c0, 2)} × 100.\nReferência: a Oxid Stone Beige retrai 12–14% a 1.240 °C (14–16% com pintas).` };
  }
  if (/absor/.test(t) && nums.length >= 2) {
    let [mu, ms] = nums; if (ms > mu) [mu, ms] = [ms, mu];
    const a = (mu - ms) / ms * 100;
    return { texto: `**Absorção de água: ${fmt(a, 2)}%**\nA = (Mu − Ms) ÷ Ms × 100 = (${fmt(mu, 2)} − ${fmt(ms, 2)}) ÷ ${fmt(ms, 2)} × 100.\n${a < 1 ? 'Abaixo de 1%: massa bem vitrificada (alta temperatura).' : a > 15 ? 'Acima de 15%: porosidade de biscoito, boa para receber esmalte.' : 'Faixa intermediária: confira se a queima chegou ao cone alvo.'}` };
  }
  if (/patamar|soak/.test(t) && /convert|troca|equival|sem patamar|baixar|reduz/.test(t) && nums.length >= 2) {
    const [a, b] = nums.filter(n => n > 500);
    if (a && b) return { texto: `Regra de bolso do caderno: −1 °C no pico = +1 min de patamar.\nPara sair de ${fmt(a, 0)} °C e ir para ${fmt(b, 0)} °C, acrescente **~${fmt(Math.abs(a - b), 0)} min de patamar**. Confirme com cone testemunho.` };
  }

  // leitura de forno: mensagem curta com temperatura (e hora)
  const leitura = lerMensagem(texto, minDoDia());
  const pareceLeitura = leitura && texto.trim().length <= 40 && !/\?/.test(texto) && (leitura.temp >= 15) && !/retra|absor|cone|massa|esmalte\b/.test(t);
  if (pareceLeitura) {
    let f = await queimaAtiva();
    if (!f) {
      if (!leitura.inicio) return { texto: 'Não tem nenhuma queima em andamento. Abra **Fornadas → nova fornada → Acompanhar queima**, ou me mande algo como "começou 35 01:20" para eu iniciar uma queima de esmalte padrão (2,5 °C/min, 1195 °C, 20 min).', acao: 'fornadas' };
      f = await db.salvar('fornadas', { nome: 'Queima ' + new Date().toLocaleDateString('pt-BR'), tipo: 'esmalte', data: new Date().toISOString().slice(0, 10), status: 'queimando', programa: PROGRAMAS_PADRAO[0], custo: '', pecas: [] });
    }
    if (leitura.desc && f.acompanhamento && !f.acompanhamento.desligou && /desligou/.test(t)) {
      f.acompanhamento.desligou = minRel(f.acompanhamento, leitura.hora);
    }
    const a = await registrarLeitura(f, leitura.temp, leitura.hora, leitura.inicio && !f.acompanhamento);
    const prog = programaDaFornada(f);
    return { texto: `🔥 *${f.nome}* · ${prog.nome}\n\n` + textoAnalise(a), fornada: f.id };
  }

  // catálogo de esmaltes
  if (/esmalte/.test(t) && /quais|lista|catalogo|tenho|temos|mostra|algum/.test(t)) {
    const es = await db.listar('esmaltes');
    if (!es.length) return { texto: 'O catálogo ainda não foi carregado. Abra **Esmaltes → Carregar catálogo**.', acao: 'esmaltes' };
    let f = es, crit = [];
    if (/nao escorr|sem escorr|que nao escorre/.test(t)) { f = f.filter(e => e.escorre === 'Não'); crit.push('não escorrem'); }
    else if (/escorr|flui/.test(t)) { f = f.filter(e => ['Sim', 'Fluido', 'Leve'].includes(e.escorre)); crit.push('podem escorrer'); }
    if (/nao reativ|uniforme|estave/.test(t)) { f = f.filter(e => e.reativo === 'Não'); crit.push('cor uniforme'); }
    else if (/reativ/.test(t)) { f = f.filter(e => ['Sim', 'Semi'].includes(e.reativo)); crit.push('reativos'); }
    if (/mista|baixa|1000|980/.test(t)) { f = f.filter(e => /mista/i.test(e.temperatura || '')); crit.push('temperatura mista'); }
    if (/oxid/.test(t)) { f = f.filter(e => e.marca === 'Oxid'); crit.push('Oxid'); }
    if (/casa do ceramista/.test(t)) { f = f.filter(e => e.marca === 'Casa do Ceramista'); crit.push('Casa do Ceramista'); }
    const cores = { verd: /verde|cactus|maldivas|curacau|coco/, azu: /azul|safira|enseada|maldivas|curacau|cactus/, vermelh: /vermelh|framboesa|tijolo/, ros: /rosa|framboesa/, branc: /branco|transparente|gelatto/, rox: /roxo|lavanda|iris|íris/, amarel: /amarelo|caramelo/, pret: /preto/, marr: /cafe|café|tijolo|gelatto|iris|íris|coco/ };
    for (const [c, re] of Object.entries(cores)) if (new RegExp('\\b' + c).test(t)) { f = f.filter(e => re.test(fold(e.nome))); crit.push({ verd: 'verde', azu: 'azul', vermelh: 'vermelho', ros: 'rosa', branc: 'branco', rox: 'roxo', amarel: 'amarelo', pret: 'preto', marr: 'marrom' }[c]); }
    return { texto: f.length ? `**${f.length} esmalte${f.length > 1 ? 's' : ''}${crit.length ? ' (' + crit.join(', ') + ')' : ''}:**\n` + f.map(e => `• ${e.codigo} ${e.nome} · ${e.marca} · reativo ${(e.reativo || '?').toLowerCase()}, escorre ${(e.escorre || '?').toLowerCase()}`).join('\n') : 'Nenhum esmalte do catálogo com esse critério.', acao: 'esmaltes' };
  }

  // perguntas sobre os dados do ateliê
  if (/estoque|acabando|falta/.test(t) && !/patamar/.test(t)) {
    const ms = await db.listar('materiais');
    const baixos = ms.filter(m => +m.qtd <= +m.minimo);
    if (!ms.length) return { texto: 'Ainda não há materiais cadastrados no estoque.' };
    return { texto: baixos.length ? '**Abaixo do mínimo:**\n' + baixos.map(m => `• ${m.nome}: ${fmt(m.qtd)} ${m.unidade || ''} (mínimo ${fmt(m.minimo)})`).join('\n') : 'Tudo acima do estoque mínimo. 👍' };
  }
  if (/encomenda|prazo|entrega/.test(t)) {
    const es = (await db.listar('encomendas')).filter(e => e.status !== 'Entregue').sort((a, b) => (a.prazo || '9').localeCompare(b.prazo || '9'));
    return { texto: es.length ? '**Encomendas em aberto:**\n' + es.map(e => `• ${e.titulo || 'Encomenda'}${e.cliente ? ' · ' + e.cliente : ''}${e.prazo ? ' · prazo ' + new Date(e.prazo + 'T12:00').toLocaleDateString('pt-BR') : ''}`).join('\n') : 'Nenhuma encomenda em aberto.' };
  }
  if (/quantas pecas|pecas (em|na|no)|producao/.test(t)) {
    const ps = await db.listar('pecas'); const por = {};
    for (const p of ps) por[p.etapa || 'Modelagem'] = (por[p.etapa || 'Modelagem'] || 0) + 1;
    return { texto: ps.length ? '**Peças por etapa:**\n' + Object.entries(por).map(([k, v]) => `• ${k}: ${v}`).join('\n') : 'Nenhuma peça cadastrada ainda.' };
  }
  if (/vendi|vendemos|faturei|faturamento|faturou|ganhei|lucro|resultado|gastei|gastamos|despesa|financeiro|a receber|a pagar/.test(t)) {
    const r = await responderDados(texto); if (r) return r;
  }
  if (/preco|precific|cobrar|custo d|quanto vend|quanto cust/.test(t)) {
    const ped = lerPedido(texto);
    if (!ped) return { texto: 'Me diga o tipo de peça e as medidas, por exemplo **"quanto cobrar numa caneca 8x9"** ou **"preço de um bowl 15x7, 1h20 de trabalho"** (diâmetro × altura em cm). Ou abra a tela completa.', acao: 'calculadora', acaoRotulo: 'abrir a precificação' };
    const T = TIPOS[ped.tipo];
    const usouPadrao = !ped.d; if (!ped.d) { ped.d = T.med.d; ped.h = T.med.h; } if (!ped.h) ped.h = T.med.h;
    const cfg = { valorHora: 30, argilaKg: 18, margem: 55, areaPlaca: 1600, ...QUEIMA_PADRAO, custosFixosMes: 300, pecasMes: 60, perdaPct: 10, embalagem: 5, taxaPct: 0, ...(await db.cfg('ateliê') || {}) };
    const forno = custoFornoPorCm2(await db.listar('fornadas'), cfg);
    const tempos = { ...T.t }; if (ped.minutosTotal) { const s = Object.values(tempos).reduce((a, b) => a + b, 0); for (const k in tempos) tempos[k] = Math.round(tempos[k] * ped.minutosTotal / s); }
    const r = precificar({ ...ped, tempos, custoG: 0.15 }, cfg, forno);
    const q = new URLSearchParams({ tipo: ped.tipo, d: ped.d, h: ped.h, ...(ped.minutosTotal ? { min: ped.minutosTotal } : {}) });
    const aviso = (usouPadrao ? `\n\n_Sem medidas, usei um tamanho típico de ${T.nome.toLowerCase()} (${ped.d}×${ped.h} cm)._` : '') + (ped.minutosTotal ? '' : `\n_Tempo: usei a média de ${r.minutos} min para ${T.nome.toLowerCase()}; me diga o seu (ex.: "1h10") para afinar._`);
    return { texto: explicar(r) + aviso + '\n_Esmalte a R$ 0,15/g; na tela completa dá para escolher o esmalte e ajustar cada etapa._', acao: 'calculadora?' + q, acaoRotulo: 'ajustar e salvar a peça' };
  }
  if (/^(oi|ola|bom dia|boa tarde|boa noite|ajuda|help)\b/.test(t) || t.trim() === '?') {
    return { texto: 'Oi! Eu sou a Brasa, do ateliê Taliê. Posso:\n• acompanhar a queima: mande a leitura do visor, ex. **"437 23:10"** ou **"descendo 568 06:28"**;\n• fazer contas: **"retração 10 8,7"**, **"absorção 52,1 50"**;\n• tirar dúvidas do Caderno de Queima: **"por que deu pinhole?"**, **"qual cone é 1240?"**;\n• ver tudo do ateliê: **"resumo"**, **"última queima"**, **"queimas de dezembro"**, **"alunas"**, **"clientes"**, **"quanto vendi este mês"**, **"peças prontas"**, **"estoque"**, **"encomendas"**, ou o nome de uma cliente, peça ou esmalte.' };
  }

  // tudo o que está registrado no app (fornadas, alunas, clientes, financeiro, peças, nomes)
  try { const r = await responderDados(texto, w => !!DF[w]); if (r) return r; } catch (e) { console.warn(e); }

  // conhecimento
  const achados = buscar(texto, 2);
  if (!achados.length) return { texto: 'Não achei isso no Caderno de Queima. Tente outras palavras (ex.: "patamar", "cone 6", "esmalte escorreu", "biscoito").' };
  let base = achados.map((r, i) => `**${r.d.titulo}**\n${r.d.texto}`).join('\n\n');
  if (usarIA && engine) {
    try { const ia = await reescreverComIA(texto, achados, base); if (ia) return { texto: ia + `\n\n_Fonte: Caderno de Queima · ${achados.map(a => a.d.titulo).join(', ')}_`, ia: true }; } catch (e) { console.warn(e); }
  }
  return { texto: base + '\n\n_Fonte: Caderno de Queima Taliê_' };
}
