// Ceres: motor de custo e preço de cada peça (sem internet).
// Estima argila e esmalte pelas medidas, rateia a queima pela área na placa,
// soma o tempo de cada etapa, custos fixos, perdas, embalagem e taxa de venda,
// e compara com o preço de ateliês autorais brasileiros.

// Tipos de peça: geometria + tempos padrão (min) por etapa
export const ETAPAS_TEMPO = [
  ['preparo', 'Preparar/sovar a argila'], ['modelagem', 'Tornear ou modelar'], ['acabamento', 'Retornear, alça e acabamento'],
  ['limpeza', 'Lixar e limpar o biscoito'], ['esmaltacao', 'Esmaltar'], ['final', 'Fotografar, embalar e atender'],
];
export const TIPOS = {
  xicara: { nome: 'Xícara', forma: 'cilindro', alca: true, med: { d: 7, h: 6.5 }, t: { preparo: 5, modelagem: 15, acabamento: 20, limpeza: 5, esmaltacao: 8, final: 8 } },
  caneca: { nome: 'Caneca', forma: 'cilindro', alca: true, med: { d: 8, h: 9 }, t: { preparo: 5, modelagem: 20, acabamento: 25, limpeza: 5, esmaltacao: 10, final: 10 } },
  copo: { nome: 'Copo', forma: 'cilindro', med: { d: 7.5, h: 9 }, t: { preparo: 5, modelagem: 15, acabamento: 10, limpeza: 5, esmaltacao: 8, final: 8 } },
  bowl: { nome: 'Bowl / tigela', forma: 'bowl', med: { d: 15, h: 7 }, t: { preparo: 5, modelagem: 25, acabamento: 20, limpeza: 5, esmaltacao: 10, final: 10 } },
  prato: { nome: 'Prato', forma: 'prato', med: { d: 22, h: 2.5 }, t: { preparo: 5, modelagem: 15, acabamento: 12, limpeza: 5, esmaltacao: 8, final: 8 } },
  travessa: { nome: 'Travessa / petisqueira', forma: 'prato', med: { d: 28, h: 4 }, t: { preparo: 8, modelagem: 40, acabamento: 30, limpeza: 10, esmaltacao: 12, final: 12 } },
  vaso: { nome: 'Vaso', forma: 'vaso', med: { d: 12, h: 18 }, t: { preparo: 8, modelagem: 35, acabamento: 30, limpeza: 8, esmaltacao: 12, final: 12 } },
  outro: { nome: 'Outra peça', forma: 'cilindro', med: { d: 10, h: 10 }, t: { preparo: 5, modelagem: 30, acabamento: 20, limpeza: 5, esmaltacao: 10, final: 10 } },
};

// Preços de ateliês autorais pesquisados em dez/2026 (R$). Fonte: sites dos ateliês.
export const MERCADO = {
  xicara: { faixa: [55, 95], obs: 'xícaras de 100–160 ml', ex: [['Ateliê Ise, 150 ml', 59.9], ['WK Cerâmica, 160 ml', 55], ['Carol Melo, 100 ml', 95]] },
  caneca: { faixa: [64, 120], obs: 'canecas de 200–300 ml; peças especiais e com pires chegam a R$ 150–160', ex: [['Alice Garcia, 257 ml (7,5×8,5 cm)', 64], ['Carol Melo, 250 ml', 90], ['CasaLu, 200 ml (8×8 cm)', 94.9], ['Ateliê Ise, 250 ml', 99.9], ['CasaLu, 400 ml', 120], ['Ateliê Crua, 300 ml com pires', 154], ['Grün, esmalte Iron', 160]] },
  copo: { faixa: [40, 80], obs: 'copos de 160–180 ml', ex: [['Ateliê Ise, 180 ml', 39.9], ['WK Cerâmica, 160 ml', 45], ['Carol Melo, 180 ml', 80]] },
  bowl: { faixa: [60, 190], obs: 'bowl pequeno ~R$ 60; bowl médio R$ 120–190', ex: [['Barro Bueno, bowl petit', 60], ['Grün, bowl M', 120], ['Ceramicando, bowl médio', 160], ['Ceramicando, bowl médio decorado', 180]] },
  prato: { faixa: [46, 140], obs: 'prato de sobremesa ~20 cm R$ 46–95; raso/grande R$ 98–140', ex: [['Ateliê Ise, 20 cm', 45.9], ['Carol Melo, pequeno', 75], ['WK Cerâmica, 20 cm', 95], ['Grün, prato bolo inglês', 98], ['Ceramicando, prato oval', 140]] },
  travessa: { faixa: [80, 260], obs: 'petisqueiras e travessas', ex: [['WK Cerâmica, 12 cm', 80], ['Ateliê Ise, folha', 109.89], ['Ceramicando, petisqueira', 210], ['Ceramicando, tábua circular', 260]] },
  vaso: { faixa: [100, 220], obs: 'poucos dados: vaso pequeno ~R$ 100', ex: [['Barro Bueno, vaso amassado', 100], ['Grün, krater', 120]] },
  outro: { faixa: [60, 200], obs: 'sem referência específica', ex: [] },
};
export const FONTES = [
  ['Alice Garcia', 'https://www.alicegarcia.com.br/product-page/caneca'], ['Ateliê Ise', 'https://www.atelieise.com.br/'], ['Carol Melo Cerâmica', 'https://www.carolmeloceramica.com.br/'],
  ['WK Cerâmica', 'https://wkceramica.com.br/'], ['Ceramicando', 'https://www.ceramicando.com.br/pecas-em-ceramica/'], ['Barro Bueno', 'https://www.barrobueno.com.br/'],
  ['Grün Cerâmicas', 'https://www.grunceramicas.com/produtos/caneca'], ['Ateliê Crua', 'https://ateliecrua.com/produto/caneca-ilustrada-com-pires/'], ['CasaLu (Artesanou)', 'https://artesanou.com.br/produto/casalu-ceramica-artesanal/caneca-origem-em-ceramica-artesanal-200ml-6725/NzcxMjg5'],
];

export const PADRAO = { espessura: 0.6, densidade: 1.8, sobraArgila: 0.25, gEsmaltePorCm2: 0.12, embalagem: 5, perdaPct: 10, taxaPct: 0, custosFixosMes: 300, pecasMes: 60 };

// geometria aproximada (cm): área de parede e base, volume interno (ml) e pegada na placa
export function geometria(tipo, d, h, base) {
  const T = TIPOS[tipo] || TIPOS.outro; const r = d / 2; const rb = (base || d * (T.forma === 'bowl' ? 0.45 : T.forma === 'prato' ? 0.7 : 0.85)) / 2;
  let parede, fundo, volume;
  if (T.forma === 'bowl') { parede = Math.PI * (r * r + h * h); fundo = Math.PI * rb * rb * 0.3; volume = Math.PI * h * (3 * r * r + h * h) / 6; }
  else if (T.forma === 'prato') { parede = Math.PI * r * r * 1.08; fundo = 0; volume = Math.PI * r * r * h * 0.4; }
  else if (T.forma === 'vaso') { parede = Math.PI * d * h * 0.92; fundo = Math.PI * rb * rb; volume = Math.PI * r * r * h * 0.7; }
  else { parede = Math.PI * d * h; fundo = Math.PI * rb * rb; volume = Math.PI * r * r * (h - 0.7) * 0.92; }
  const alca = T.alca ? parede * 0.1 : 0;
  return { area: parede + fundo + alca, volume: Math.max(0, volume), pegada: d * d, alca: !!T.alca };
}

// cálculo completo. p = { tipo, d, h, base, espessura?, argilaG?, esmalteG?, custoG, argilaKg, tempos{}, valorHora, margem, ... }
export function precificar(p, cfg, fornoCusto) {
  const T = TIPOS[p.tipo] || TIPOS.outro;
  const c = { ...PADRAO, ...cfg, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== '' && v != null)) };
  const g = geometria(p.tipo, +c.d, +c.h, +c.base || 0);
  const argilaG = +p.argilaG || Math.round(g.area * (+c.espessura) * (+c.densidade) * (1 + +c.sobraArgila) / 10) * 10;
  const esmalteG = +p.esmalteG || Math.round(g.area * 2 * (+c.gEsmaltePorCm2) * (T.forma === 'prato' ? 0.9 : 0.85));
  const argila = argilaG / 1000 * (+c.argilaKg);
  const esmalte = esmalteG * (+c.custoG);
  const pegada = +p.pegada || g.pegada;
  const forno = p.fornoValor != null ? +p.fornoValor : (fornoCusto.biscoitoCm2 + fornoCusto.esmalteCm2) * pegada;
  const tempos = { ...T.t, ...(p.tempos || {}) };
  const minutos = Object.values(tempos).reduce((a, b) => a + (+b || 0), 0);
  const mao = minutos / 60 * (+c.valorHora);
  const fixos = (+c.custosFixosMes) / Math.max(1, +c.pecasMes);
  const embalagem = +c.embalagem;
  const subtotal = argila + esmalte + forno + mao + fixos + embalagem;
  const perdas = subtotal / (1 - (+c.perdaPct) / 100) - subtotal;
  const custo = subtotal + perdas;
  const lucro = custo * (+c.margem) / 100;
  const precoCusto = (custo + lucro) / (1 - (+c.taxaPct) / 100);
  const taxa = precoCusto - custo - lucro;
  const m = MERCADO[p.tipo] || MERCADO.outro;
  // ajusta a faixa de mercado pelo tamanho em relação à peça de referência
  const ref = T.med; const escala = Math.max(0.6, Math.min(1.8, Math.sqrt((g.area) / geometria(p.tipo, ref.d, ref.h).area)));
  const faixa = [m.faixa[0] * (escala < 1 ? escala : 1), m.faixa[1] * (escala > 1 ? escala : 1)];
  const arred = v => v < 50 ? Math.ceil(v) : Math.ceil(v / 5) * 5;
  let recomendado = arred(Math.max(precoCusto, faixa[0])), posicao;
  if (precoCusto < faixa[0]) posicao = 'abaixo';
  else if (precoCusto > faixa[1]) posicao = 'acima';
  else posicao = 'dentro';
  const partes = { argila, esmalte, forno, mao, fixos, embalagem, perdas, lucro, taxa };
  return { argilaG, esmalteG, pegada, volume: g.volume, area: g.area, minutos, tempos, partes, custo, precoCusto, faixa, recomendado, posicao, mercado: m, escala, c, tipoNome: T.nome };
}

const R = v => (+v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const N = (v, d = 0) => (+v || 0).toLocaleString('pt-BR', { maximumFractionDigits: d });

export function explicar(r, nome) {
  const p = r.partes; const L = [];
  const peso = Object.entries({ 'trabalho': p.mao, 'queima': p.forno, 'argila': p.argila, 'esmalte': p.esmalte, 'custos fixos do ateliê': p.fixos }).sort((a, b) => b[1] - a[1]);
  L.push(`**${nome || r.tipoNome}: preço sugerido ${R(r.recomendado)}**`);
  L.push(`Medidas: ${N(r.c.d, 1)} cm de diâmetro × ${N(r.c.h, 1)} cm de altura${r.volume > 30 && !/Prato|Travessa/.test(r.tipoNome) ? ` (cabe ~${N(Math.round(r.volume / 10) * 10)} ml)` : ''}. Estimei ${N(r.argilaG)} g de argila (com sobra de torno) e ${N(r.esmalteG)} g de esmalte; ocupa ~${N(r.pegada)} cm² da placa.`);
  L.push(`\n**Custo de fazer: ${R(r.custo)}**`);
  L.push(`• Trabalho: ${N(r.minutos)} min × ${R(r.c.valorHora)}/h = ${R(p.mao)}`);
  L.push(`• Queima (biscoito + esmalte, pela área na placa): ${R(p.forno)}`);
  L.push(`• Argila ${R(p.argila)} · esmalte ${R(p.esmalte)} · embalagem ${R(p.embalagem)}`);
  L.push(`• Custos fixos do ateliê por peça: ${R(p.fixos)}`);
  L.push(`• Reserva para perdas (${N(r.c.perdaPct)}% das peças): ${R(p.perdas)}`);
  L.push(`\nCom ${N(r.c.margem)}% de lucro${+r.c.taxaPct ? ` e ${N(r.c.taxaPct, 1)}% de taxa de venda` : ''}, o preço pelo custo dá **${R(r.precoCusto)}**. O que mais pesa é ${peso[0][0]} (${N(peso[0][1] / r.custo * 100)}% do custo).`);
  L.push(`\n**Mercado** (ateliês autorais, dez/2026): ${r.mercado.obs}. Para este tamanho, a faixa fica em ${R(r.faixa[0])}–${R(r.faixa[1])}.`);
  if (r.posicao === 'abaixo') L.push(`O seu custo permite cobrar menos que o mercado, então sugiro subir até o piso da faixa: ${R(r.recomendado)}. A diferença vira lucro extra sem sair do padrão das peças autorais.`);
  else if (r.posicao === 'acima') L.push(`O preço pelo custo passa do teto do mercado. Dá para justificar com esmalte especial, peça única ou personalização. Se não for o caso, veja onde reduzir: ${peso[0][0]} é o maior peso.`);
  else L.push(`Está dentro do que o mercado pratica.`);
  return L.join('\n');
}

// custo de energia de uma queima: potência × horas × % de uso × tarifa
export const QUEIMA_PADRAO = { potenciaKw: 3.5, tarifaKwh: 0.95, usoPct: 60, tempoBiscoito: 9, tempoEsmalte: 8 };
export function custoQueima(cfg, tipo) {
  const c = { ...QUEIMA_PADRAO, ...cfg };
  const horas = +(tipo === 'biscoito' ? c.tempoBiscoito : c.tempoEsmalte) || 0;
  return (+c.potenciaKw) * horas * (+c.usoPct / 100) * (+c.tarifaKwh);
}
// custo da queima por cm² de placa: usa a média das fornadas com custo informado à mão, senão a conta de energia
export function custoFornoPorCm2(fornadas, cfg) {
  const area = +cfg.areaPlaca || 1600;
  const med = tipo => { const fs = fornadas.filter(f => f.tipo === tipo && +f.custo > 0 && f.custoManual); return fs.length ? fs.reduce((s, f) => s + +f.custo, 0) / fs.length : null; };
  const b = med('biscoito'), e = med('esmalte');
  return { biscoitoCm2: (b ?? custoQueima(cfg, 'biscoito')) / area, esmalteCm2: (e ?? custoQueima(cfg, 'esmalte')) / area, real: { biscoito: b != null, esmalte: e != null } };
}

// lê "caneca 8x9", "bowl 15 cm de diâmetro e 7 de altura, 1h20"
export function lerPedido(txt) {
  const t = txt.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const tipo = /xicara/.test(t) ? 'xicara' : /caneca/.test(t) ? 'caneca' : /copo/.test(t) ? 'copo' : /bowl|tigela|cumbuca/.test(t) ? 'bowl' : /travessa|petisq|tabua/.test(t) ? 'travessa' : /prato/.test(t) ? 'prato' : /vaso/.test(t) ? 'vaso' : null;
  if (!tipo) return null;
  const out = { tipo };
  const x = t.match(/(\d+(?:[.,]\d+)?)\s*(?:cm)?\s*[x×]\s*(\d+(?:[.,]\d+)?)/);
  const num = s => parseFloat(s.replace(',', '.'));
  if (x) { out.d = num(x[1]); out.h = num(x[2]); }
  const dm = t.match(/(\d+(?:[.,]\d+)?)\s*(?:cm)?\s*(?:de\s*)?(?:diametro|boca|largura)/) || t.match(/(?:diametro|boca|largura)\s*(?:de\s*)?(\d+(?:[.,]\d+)?)/);
  const hm = t.match(/(\d+(?:[.,]\d+)?)\s*(?:cm)?\s*(?:de\s*)?(?:altura|alto)/) || t.match(/(?:altura)\s*(?:de\s*)?(\d+(?:[.,]\d+)?)/);
  if (dm) out.d = num(dm[1]); if (hm) out.h = num(hm[1]);
  const hr = t.match(/(\d+)\s*h\s*(\d+)?/); const mn = t.match(/(\d+)\s*min/);
  if (hr) { const m = (+hr[1]) * 60 + (+(hr[2] || 0)); if (m > 0 && m < 600) out.minutosTotal = m; }
  else if (mn) out.minutosTotal = +mn[1];
  return out;
}
