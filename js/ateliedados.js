// O que a Brasa sabe do ateliê: lê todas as coleções do app (da conta logada) e responde.
import * as db from './db.js';

const fold = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const R = v => (+v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const N = (v, d = 0) => (+v || 0).toLocaleString('pt-BR', { maximumFractionDigits: d });
const dBR = s => s ? new Date(s.length === 10 ? s + 'T12:00' : s).toLocaleDateString('pt-BR') : '';
const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export async function carregarTudo() {
  const [pecas, fornadas, esmaltes, materiais, encomendas, clientes, lancamentos] = await Promise.all(
    ['pecas', 'fornadas', 'esmaltes', 'materiais', 'encomendas', 'clientes', 'lancamentos'].map(c => db.listar(c)));
  return { pecas, fornadas, esmaltes, materiais, encomendas, clientes, lancamentos };
}

// período citado na pergunta: "dezembro", "este mês", "mês passado", "2026"
function periodo(t) {
  const hoje = new Date(); let ano = hoje.getFullYear();
  const a = t.match(/\b(20\d\d)\b/); if (a) ano = +a[1];
  const m = MESES.findIndex(x => t.includes(x));
  if (m >= 0) return { pref: `${ano}-${String(m + 1).padStart(2, '0')}`, nome: `${MESES[m].replace('marco', 'março')}/${ano}` };
  if (/mes passado/.test(t)) { const d = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1); return { pref: d.toISOString().slice(0, 7), nome: 'mês passado' }; }
  if (/(este|esse|neste|nesse) mes|do mes|no mes/.test(t)) return { pref: hoje.toISOString().slice(0, 7), nome: `${MESES[hoje.getMonth()].replace('marco', 'março')}/${hoje.getFullYear()}` };
  if (a) return { pref: String(ano), nome: String(ano) };
  return null;
}

function descreverFornada(f, pecas) {
  const ac = f.acompanhamento; const ps = (f.pecas || []).map(x => pecas.find(p => p.id === x.id)?.nome).filter(Boolean);
  const leit = ac?.leituras || [];
  const maxT = leit.length ? Math.max(...leit.map(l => l.T)) : null;
  return `**${f.nome || 'Fornada'}** · ${dBR(f.data)} · ${f.tipo || ''} · ${f.status || 'planejada'}\n` +
    [f.programa?.nome && `Programa: ${f.programa.nome}`, (f.coneAlvo || f.coneReal) && `Cone alvo ${f.coneAlvo || '?'} / real ${f.coneReal || '?'}`, f.picoReal && `Pico real ${f.picoReal} °C`,
      leit.length && `${leit.length} leituras registradas (máx. ${N(maxT)} °C)`, ps.length && `Peças: ${ps.join(', ')}`, f.custo && `Custo ${R(f.custo)}`, f.obs && `Obs.: ${f.obs}`].filter(Boolean).map(x => '• ' + x).join('\n');
}

// tenta responder com os dados do app; devolve null se a pergunta não for sobre eles
export async function responderDados(texto, termoDoCaderno = () => false) {
  const t = fold(texto);
  const D = await carregarTudo();
  const per = periodo(t);
  const noPer = d => !per || (d || '').startsWith(per.pref);

  // visão geral
  if (/resumo|como (esta|anda|vai) o atelie|visao geral|panorama|tudo do atelie/.test(t)) return { texto: retrato(D) };

  // queimas / fornadas
  if (/queima|fornada|forno/.test(t) && (per || /ultima|historico|quantas|lista|quais (fornadas|queimas)|registrad|fizemos|tivemos|anterior|passad|mostra|todas|minhas (queimas|fornadas)/.test(t))) {
    let fs = D.fornadas.filter(f => noPer(f.data)).sort((a, b) => (b.data || '').localeCompare(a.data || '') || (b.criado || '').localeCompare(a.criado || ''));
    if (/biscoito/.test(t)) fs = fs.filter(f => f.tipo === 'biscoito'); else if (/esmalte/.test(t)) fs = fs.filter(f => f.tipo === 'esmalte');
    if (!fs.length) return { texto: `Não encontrei fornadas${per ? ' em ' + per.nome : ''} registradas no app.`, acao: 'fornadas' };
    if (/ultima|anterior/.test(t)) return { texto: descreverFornada(fs[0], D.pecas), acao: 'fornada/' + fs[0].id, acaoRotulo: 'abrir a fornada' };
    const custo = fs.reduce((s, f) => s + (+f.custo || 0), 0);
    return { texto: `**${fs.length} fornada${fs.length > 1 ? 's' : ''}${per ? ' em ' + per.nome : ''}** (${fs.filter(f => f.tipo === 'biscoito').length} de biscoito, ${fs.filter(f => f.tipo === 'esmalte').length} de esmalte; custo total ${R(custo)}):\n` + fs.slice(0, 12).map(f => `• ${dBR(f.data)} · ${f.nome} · ${f.tipo} · ${f.status || 'planejada'}${f.coneReal ? ' · cone ' + f.coneReal : ''}${(f.pecas || []).length ? ' · ' + f.pecas.length + ' peças' : ''}`).join('\n') + (fs.length > 12 ? `\n…e mais ${fs.length - 12}.` : ''), acao: 'fornadas' };
  }

  // alunos e clientes
  if (/aluno|aluna|alunas|alunos|cliente/.test(t)) {
    const aluno = /alun/.test(t);
    const ps = D.clientes.filter(c => aluno ? /alun/i.test(c.tipo || '') : !/alun/i.test(c.tipo || ''));
    if (!ps.length) return { texto: aluno ? 'Nenhuma aluna/aluno cadastrado. Cadastre em Mais → Clientes e alunas, com o tipo "Aluna/aluno".' : 'Nenhum cliente cadastrado ainda.', acao: 'clientes' };
    return { texto: `**${ps.length} ${aluno ? 'alunas/alunos' : 'clientes'}:**\n` + ps.sort((a, b) => (a.nome || '').localeCompare(b.nome || '')).map(c => {
      const encs = D.encomendas.filter(e => fold(e.cliente) === fold(c.nome));
      return `• ${c.nome}${c.telefone ? ' · ' + c.telefone : ''}${c.instagram ? ' · ' + c.instagram : ''}${encs.length ? ` · ${encs.length} encomenda${encs.length > 1 ? 's' : ''}` : ''}`;
    }).join('\n'), acao: 'clientes' };
  }

  // dinheiro
  if (!(/queima|forno|energia|kwh/.test(t) && !/financeiro/.test(t)) && /vend|faturei|faturamento|ganhei|entrou|receita|lucro|resultado|gastei|gasto|despesa|saiu|financeiro|caixa|a receber|a pagar/.test(t) && !/quanto cobrar|precific|preco d/.test(t)) {
    const p = per || { pref: new Date().toISOString().slice(0, 7), nome: `${MESES[new Date().getMonth()].replace('marco', 'março')}/${new Date().getFullYear()}` };
    const ls = D.lancamentos.filter(l => (l.data || '').startsWith(p.pref));
    const soma = f => ls.filter(f).reduce((s, l) => s + (+l.valor || 0), 0);
    const ent = soma(l => l.tipo === 'Entrada' && l.pago === 'Pago'), sai = soma(l => l.tipo === 'Saída' && l.pago === 'Pago');
    const rec = soma(l => l.tipo === 'Entrada' && l.pago !== 'Pago'), pag = soma(l => l.tipo === 'Saída' && l.pago !== 'Pago');
    const vendas = ls.filter(l => l.tipo === 'Entrada' && /venda/i.test(l.categoria || ''));
    const cats = {}; ls.filter(l => l.tipo === 'Saída').forEach(l => cats[l.categoria || 'Outro'] = (cats[l.categoria || 'Outro'] || 0) + (+l.valor || 0));
    return { texto: `**Financeiro de ${p.nome}:**\n• Entradas: ${R(ent)}${vendas.length ? ` (${vendas.length} venda${vendas.length > 1 ? 's' : ''} de peças)` : ''}\n• Saídas: ${R(sai)}\n• Resultado: **${R(ent - sai)}**${rec || pag ? `\n• Pendentes: a receber ${R(rec)}, a pagar ${R(pag)}` : ''}` +
      (Object.keys(cats).length ? '\n\nMaiores gastos: ' + Object.entries(cats).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${R(v)}`).join(' · ') : ''), acao: 'financeiro/' + (p.pref.length === 7 ? p.pref : ''), acaoRotulo: 'abrir o financeiro' };
  }

  // peças por etapa / prontas
  if (/peca|pecas|producao|prontas|kanban/.test(t) && /quant|quais|lista|pronta|produc|etapa|tenho|temos|andamento/.test(t)) {
    const por = {}; D.pecas.forEach(p => (por[p.etapa || 'Modelagem'] ||= []).push(p));
    if (/pronta/.test(t)) { const ps = por['Pronta'] || []; return { texto: ps.length ? `**${ps.length} peças prontas para vender:**\n` + ps.map(p => `• ${p.nome}${p.preco ? ' · ' + R(p.preco) : ''}`).join('\n') : 'Nenhuma peça pronta no momento.', acao: 'pecas' }; }
    return { texto: D.pecas.length ? '**Peças por etapa:**\n' + Object.entries(por).map(([k, v]) => `• ${k}: ${v.length} (${v.slice(0, 4).map(p => p.nome).join(', ')}${v.length > 4 ? '…' : ''})`).join('\n') : 'Nenhuma peça cadastrada ainda.', acao: 'pecas' };
  }

  // busca por nome em tudo (cliente, peça, esmalte, encomenda, material, fornada)
  const palavras = t.replace(/[^a-z0-9 ]/g, ' ').split(' ').filter(w => w.length >= 4 && !/^(qual|quais|como|quando|onde|sobre|tenho|temos|esta|estao|para|pela|pelo|esse|essa|isso|minha|minhas|meus|cade|queima|forno|esmalte|peca|pecas)$/.test(w) && !termoDoCaderno(w));
  if (palavras.length) {
    const fontes = [
      ['Cliente', D.clientes, c => c.nome, c => [c.tipo, c.telefone, c.instagram, c.obs].filter(Boolean).join(' · '), 'editar/clientes/'],
      ['Peça', D.pecas, p => p.nome, p => [p.etapa, p.massa, p.preco && R(p.preco), p.obs].filter(Boolean).join(' · '), 'peca/'],
      ['Esmalte', D.esmaltes, e => `${e.codigo || ''} ${e.nome}`, e => [e.marca, e.acabamento, e.reativo && 'reativo ' + e.reativo.toLowerCase(), e.escorre && 'escorre ' + e.escorre.toLowerCase(), e.estoqueG && N(e.estoqueG) + ' g em estoque', e.obs].filter(Boolean).join(' · '), 'esmalte/'],
      ['Encomenda', D.encomendas, e => `${e.titulo} ${e.cliente || ''}`, e => [e.status, e.prazo && 'prazo ' + dBR(e.prazo), e.valor && R(e.valor), e.itens].filter(Boolean).join(' · '), 'editar/encomendas/'],
      ['Material', D.materiais, m => m.nome, m => [m.tipo, `${N(m.qtd, 1)} ${m.unidade || ''}`, m.minimo !== '' && m.minimo != null && 'mínimo ' + m.minimo].filter(Boolean).join(' · '), 'editar/materiais/'],
      ['Fornada', D.fornadas, f => f.nome, f => [dBR(f.data), f.tipo, f.status, f.obs].filter(Boolean).join(' · '), 'fornada/'],
    ];
    const hits = [];
    for (const [rot, itens, nome, det, rota] of fontes) for (const i of itens) {
      const nm = fold(nome(i)); const pts = palavras.filter(w => new RegExp('\\b' + w).test(nm)).length;
      if (pts) hits.push({ pts, txt: `• **${rot}: ${nome(i).trim()}**${det(i) ? ' · ' + det(i) : ''}`, rota: rota + i.id });
    }
    if (hits.length) { hits.sort((a, b) => b.pts - a.pts); const top = hits.filter(h => h.pts === hits[0].pts).slice(0, 6); return { texto: top.map(h => h.txt).join('\n'), acao: top.length === 1 ? top[0].rota : null, acaoRotulo: 'abrir' }; }
  }
  return null;
}

// retrato compacto do ateliê (para o resumo e para a IA local)
export function retrato(D) {
  const mes = new Date().toISOString().slice(0, 7);
  const ls = D.lancamentos.filter(l => (l.data || '').startsWith(mes));
  const ent = ls.filter(l => l.tipo === 'Entrada' && l.pago === 'Pago').reduce((s, l) => s + (+l.valor || 0), 0);
  const sai = ls.filter(l => l.tipo === 'Saída' && l.pago === 'Pago').reduce((s, l) => s + (+l.valor || 0), 0);
  const ativas = D.pecas.filter(p => !['Pronta', 'Vendida'].includes(p.etapa));
  const ultF = [...D.fornadas].sort((a, b) => (b.data || '').localeCompare(a.data || ''))[0];
  const baixos = D.materiais.filter(m => m.minimo !== '' && +m.qtd <= +m.minimo).map(m => m.nome).concat(D.esmaltes.filter(e => e.minimoG !== '' && e.minimoG != null && +e.estoqueG <= +e.minimoG).map(e => 'esmalte ' + e.nome));
  const encs = D.encomendas.filter(e => e.status !== 'Entregue').sort((a, b) => (a.prazo || '9').localeCompare(b.prazo || '9'));
  return `**Ateliê agora**\n• ${ativas.length} peças em produção, ${D.pecas.filter(p => p.etapa === 'Pronta').length} prontas, ${D.pecas.filter(p => p.etapa === 'Vendida').length} vendidas\n` +
    `• ${D.fornadas.length} fornadas registradas${ultF ? `; a última: ${ultF.nome} (${dBR(ultF.data)}, ${ultF.tipo}, ${ultF.status || 'planejada'})` : ''}\n` +
    `• ${encs.length} encomendas abertas${encs[0] ? `; a próxima: ${encs[0].titulo}${encs[0].prazo ? ' até ' + dBR(encs[0].prazo) : ''}` : ''}\n` +
    `• ${D.clientes.filter(c => !/alun/i.test(c.tipo || '')).length} clientes e ${D.clientes.filter(c => /alun/i.test(c.tipo || '')).length} alunas/alunos\n` +
    `• ${D.esmaltes.length} esmaltes no catálogo${baixos.length ? `; estoque baixo: ${baixos.join(', ')}` : '; estoque em dia'}\n` +
    `• Este mês: entradas ${R(ent)}, saídas ${R(sai)}, resultado ${R(ent - sai)}`;
}
