// Motor de acompanhamento de queima: previsões a partir das leituras do visor.
// Tempos em minutos desde a meia-noite do dia da partida (podem passar de 1440).

export const PROGRAMAS_PADRAO = [
  { id: 'esm-1195', nome: 'Esmalte 2,5 °C/min · 1195 °C · 20 min', tipo: 'esmalte',
    segmentos: [{ rate: 150, alvo: 1195, patamar: 20 }] },
  { id: 'bis-900', nome: 'Biscoito 1,6 °C/min · 900 °C · 10 min', tipo: 'biscoito',
    segmentos: [{ rate: 96, alvo: 900, patamar: 10 }] },
  { id: 'bis-caderno', nome: 'Biscoito do caderno · 950 °C (4 segmentos)', tipo: 'biscoito',
    segmentos: [{ rate: 70, alvo: 120, patamar: 45 }, { rate: 125, alvo: 600, patamar: 0 }, { rate: 90, alvo: 950, patamar: 0 }, { rate: 70, alvo: 980, patamar: 15 }] },
  { id: 'esm-caderno', nome: 'Esmalte do caderno · 1240 °C (Glazy/Stecno)', tipo: 'esmalte',
    segmentos: [{ rate: 150, alvo: 350, patamar: 0 }, { rate: 180, alvo: 850, patamar: 0 }, { rate: 150, alvo: 1220, patamar: 15 }] },
];

export const AMBIENTE = 25;

let REF = 0; // dia de referência (o da última leitura) para dizer "amanhã"
export function hhmm(min, ref = REF) {
  const m = Math.round(((min % 1440) + 1440) % 1440);
  const dia = Math.floor(Math.round(min) / 1440) - Math.floor(ref / 1440);
  const s = String(Math.floor(m / 60)).padStart(2, '0') + 'h' + String(m % 60).padStart(2, '0');
  return dia > 0 ? s + (dia === 1 ? ' de amanhã' : ` (daqui a ${dia} dias)`) : dia < 0 ? s + (dia === -1 ? ' de ontem' : '') : s;
}

export function dur(min) {
  min = Math.max(0, Math.round(min));
  const h = Math.floor(min / 60), m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${String(m).padStart(2, '0')} min` : `${h} h`;
}

const fmt = (n, d = 1) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: d, minimumFractionDigits: 0 });

// Lê frases como "437 23:10", "Descendo 568 06:28", "Começou agora 47° 01:20", "Ligamos 35 graus"
export function lerMensagem(txt, agoraMin) {
  const t = txt.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  let hora = null;
  const mh = t.match(/\b([01]?\d|2[0-3])\s*[:h]\s*([0-5]\d)\b/);
  let resto = t;
  if (mh) { hora = (+mh[1]) * 60 + (+mh[2]); resto = t.replace(mh[0], ' '); }
  const mt = resto.match(/(\d{1,4}(?:[.,]\d+)?)\s*(?:°|º|graus|c\b)?/);
  if (!mt) return null;
  const temp = parseFloat(mt[1].replace(',', '.'));
  if (!(temp >= 0 && temp <= 1400)) return null;
  const desc = /descend|desce|esfri|resfri|caindo|baixou|desligou/.test(t);
  const inicio = /comec|ligamos|liguei|ligou|partida|iniciou|iniciamos/.test(t);
  return { temp, hora: hora ?? agoraMin, horaInformada: hora != null, desc, inicio };
}

// Constrói a curva teórica a partir da partida: lista de pontos {t, T}
export function curvaTeorica(prog, t0, T0) {
  const pts = [{ t: t0, T: T0, rotulo: 'partida' }];
  let t = t0, T = T0;
  for (const s of prog.segmentos) {
    if (s.alvo > T) { t += (s.alvo - T) / (s.rate / 60); T = s.alvo; }
    pts.push({ t, T, rotulo: `chega a ${s.alvo} °C` });
    if (s.patamar) { t += s.patamar; pts.push({ t, T, rotulo: `fim do patamar de ${s.patamar} min` }); }
  }
  return pts;
}

export function tempTeorica(curva, t) {
  if (t <= curva[0].t) return curva[0].T;
  for (let i = 1; i < curva.length; i++) {
    const a = curva[i - 1], b = curva[i];
    if (t <= b.t) return a.T + (b.T - a.T) * (t - a.t) / Math.max(1e-9, b.t - a.t);
  }
  return curva[curva.length - 1].T;
}

function rateEm(prog, T) {
  let prev = -Infinity;
  for (const s of prog.segmentos) { if (T < s.alvo && T >= prev) return s.rate; prev = s.alvo; }
  return prog.segmentos[prog.segmentos.length - 1].rate;
}

// A partir do ponto atual, quanto tempo até chegar em Tx seguindo o programa (com fator de atraso)
function minutosAte(prog, Tcur, Tx, fator) {
  let T = Tcur, min = 0;
  for (const s of prog.segmentos) {
    if (T >= s.alvo) continue;
    const fim = Math.min(s.alvo, Tx);
    min += (fim - T) / ((s.rate * fator) / 60);
    T = fim;
    if (T >= Tx) return min;
    min += 0; // patamares intermediários abaixo do alvo final contam abaixo
    if (s.patamar && s.alvo < Tx) min += s.patamar;
  }
  return T >= Tx ? min : null;
}

export function fase(T, subindo) {
  if (!subindo) {
    if (T > 700) return { nome: 'Início do resfriamento', dica: 'O vidrado ainda está mole. Mantenha o forno fechado.' };
    if (T > 600) return { nome: 'Vidrado solidificando (700–450 °C)', dica: 'Mantenha fechado. Logo vem a passagem por 573 °C.' };
    if (T >= 545) return { nome: 'Inversão do quartzo na descida (573 °C)', dica: 'Fase crítica: o quartzo contrai ~2%. Porta e espias totalmente fechadas.' };
    if (T > 250) return { nome: 'Resfriamento seguro', dica: 'A zona crítica passou. Continue com o forno fechado.' };
    if (T > 100) return { nome: 'Reta final do resfriamento', dica: 'A descida fica mais lenta agora. Não abra antes de 100 °C.' };
    return { nome: 'Pronto para abrir com cuidado', dica: 'Abaixo de 100 °C já pode abrir; para pegar sem luva espere 50–60 °C.' };
  }
  if (T < 100) return { nome: 'Secagem inicial', dica: 'Subida lenta obrigatória. Espias abertas.' };
  if (T < 200) return { nome: 'Saída da água livre (100–200 °C)', dica: 'Acelerar aqui pode explodir peças. Espias abertas.' };
  if (T < 450) return { nome: 'Oxidação: queima de orgânicos (200–700 °C)', dica: 'Mantenha espias/chaminé abertas para o carbono queimar e os gases saírem.' };
  if (T < 545) return { nome: 'Saída da água química (450–600 °C)', dica: 'Não interrompa a curva. A inversão do quartzo está chegando.' };
  if (T <= 600) return { nome: 'Inversão do quartzo (573 °C)', dica: 'Expansão de ~2%: a rampa lenta protege as peças espessas.' };
  if (T < 780) return { nome: 'Fim da oxidação', dica: 'Por volta de 600–630 °C é hora de fechar as espias para reter calor.' };
  if (T < 950) return { nome: 'Início da sinterização (780–950 °C)', dica: 'Fritas e fundentes começam a fundir; a peça contrai.' };
  if (T < 1200) return { nome: 'Vitrificação começando (950–1.200 °C)', dica: 'Espias fechadas. Caminho para o pico.' };
  return { nome: 'Alta temperatura (1.200 °C+)', dica: 'Feldspato funde e o esmalte amadurece. Confira o cone testemunho depois.' };
}

// Analisa uma queima com suas leituras. queima = {programa, inicio:{t,T}, leituras:[{t,T}], desligou?:t}
export function analisar(queima) {
  const prog = queima.programa;
  const lt = [...queima.leituras].sort((a, b) => a.t - b.t);
  if (!lt.length) return null;
  const ini = queima.inicio || lt[0];
  const curva = curvaTeorica(prog, ini.t, ini.T);
  const pico = Math.max(...prog.segmentos.map(s => s.alvo));
  const fimProg = curva[curva.length - 1].t;
  const ult = lt[lt.length - 1];
  REF = ult.t;
  const ant = lt.length > 1 ? lt[lt.length - 2] : (ini !== lt[0] ? ini : null);
  const out = { ult, pico, curva, linhas: [], previsoes: [] };

  // Descendo? (leitura menor que a anterior, ou depois do fim do programa)
  const maxLido = Math.max(...lt.map(l => l.T));
  const descendo = (ant && ult.T < ant.T - 2) || (ult.t > fimProg + 10 && ult.T < pico - 20) || (maxLido >= pico - 15 && ult.T < maxLido - 20);
  out.descendo = descendo;
  out.fase = fase(ult.T, !descendo);

  if (!descendo) {
    if (ant) {
      const dt = ult.t - ant.t, dT = ult.T - ant.T;
      if (dt > 0) out.linhas.push(`Das ${hhmm(ant.t)} às ${hhmm(ult.t)} (${dur(dt)}): ${fmt(ant.T, 0)} → ${fmt(ult.T, 0)} °C (${dT >= 0 ? '+' : ''}${fmt(dT, 0)} °C), taxa de ${fmt(dT / dt, 2)} °C/min.`);
    }
    const esperado = tempTeorica(curva, ult.t);
    const diff = ult.T - esperado;
    out.esperado = esperado; out.diff = diff;
    const decorrido = ult.t - ini.t;
    if (decorrido > 0) out.linhas.push(`Desde a partida (${hhmm(ini.t)} com ${fmt(ini.T, 0)} °C), em ${dur(decorrido)} a curva teórica previa ${fmt(esperado, 0)} °C. O visor marca ${fmt(ult.T, 0)} °C (${diff >= 0 ? '+' : ''}${fmt(diff, 0)} °C).`);
    // fator de atraso: só se o forno estiver claramente abaixo do programa
    let fator = 1;
    if (ant && ult.t - ant.t >= 10) {
      const real = (ult.T - ant.T) / (ult.t - ant.t) * 60;
      const prev = rateEm(prog, (ult.T + ant.T) / 2);
      const f = real / prev;
      if (f < 0.9) fator = Math.max(0.4, f);
    }
    out.fator = fator;
    if (fator < 1) out.linhas.push(`O forno está subindo a ${Math.round(fator * 100)}% da rampa programada; as previsões abaixo já consideram esse atraso.`);
    const marcos = [100, 573, 600, 900, ...prog.segmentos.map(s => s.alvo)];
    const vistos = new Set();
    for (const m of marcos.sort((a, b) => a - b)) {
      if (m <= ult.T || vistos.has(m) || m > pico) continue; vistos.add(m);
      const mins = minutosAte(prog, ult.T, m, fator);
      if (mins == null) continue;
      const rot = m === 573 ? 'Inversão do quartzo (573 °C)' : m === 600 ? 'Fechar espias (~600 °C)' : m === pico ? `Pico de ${m} °C (início do patamar)` : `${m} °C`;
      out.previsoes.push({ rotulo: rot, falta: m - ult.T, mins, hora: ult.t + mins });
    }
    // fim do patamar final
    const ultSeg = prog.segmentos[prog.segmentos.length - 1];
    const mPico = ult.T < pico ? minutosAte(prog, ult.T, pico, fator) : 0;
    if (mPico != null) {
      let fim = ult.t + mPico + (ultSeg.patamar || 0);
      if (ult.T >= pico - 5) {
        // já no patamar: estima pelo programa
        const inicioPat = curva.find(p => p.T >= pico)?.t ?? ult.t;
        fim = Math.max(ult.t, inicioPat + (ultSeg.patamar || 0));
      }
      out.fimPatamar = fim;
      out.previsoes.push({ rotulo: `Fim do patamar (${ultSeg.patamar || 0} min) e desligamento`, falta: 0, mins: fim - ult.t, hora: fim });
    }
  } else {
    // Resfriamento: lei de Newton ajustada para fornos (o fim é mais lento que a teoria)
    const desl = queima.desligou ?? (out.fimPatamarProg = fimProg);
    const descidas = lt.filter(l => l.t >= desl - 1);
    let k, base;
    if (descidas.length >= 2) {
      const a = descidas[descidas.length - 2], b = descidas[descidas.length - 1];
      k = Math.log((a.T - AMBIENTE) / (b.T - AMBIENTE)) / (b.t - a.t);
      base = `entre as duas últimas leituras`;
      out.linhas.push(`Das ${hhmm(a.t)} às ${hhmm(b.t)} (${dur(b.t - a.t)}): ${fmt(a.T, 0)} → ${fmt(b.T, 0)} °C, média de ${fmt((a.T - b.T) / (b.t - a.t) * 60, 0)} °C/h.`);
    } else {
      const dt = ult.t - desl;
      k = dt > 0 ? Math.log((pico - AMBIENTE) / (ult.T - AMBIENTE)) / dt * 0.66 : 0.002;
      base = 'desde o desligamento';
      if (dt > 0) out.linhas.push(`Desde o desligamento (~${hhmm(desl)} a ${fmt(pico, 0)} °C): desceu ${fmt(pico - ult.T, 0)} °C em ${dur(dt)}, média de ${fmt((pico - ult.T) / dt * 60, 0)} °C/h.`);
    }
    if (!(k > 0) || !isFinite(k)) k = 0.002;
    const kLento = k * 0.75; // faixa conservadora
    for (const [Tx, rot] of [[573, 'Passagem por 573 °C'], [100, 'Abaixo de 100 °C (pode abrir)'], [60, 'Uns 60 °C (pegar as peças sem luva)']]) {
      if (ult.T <= Tx) continue;
      const m1 = Math.log((ult.T - AMBIENTE) / (Tx - AMBIENTE)) / k;
      const m2 = Math.log((ult.T - AMBIENTE) / (Tx - AMBIENTE)) / kLento;
      out.previsoes.push({ rotulo: rot, falta: ult.T - Tx, mins: m1, mins2: m2, hora: ult.t + m1, hora2: ult.t + m2 });
    }
    out.linhas.push(`Previsão de descida calculada ${base}; fornos esfriam mais devagar no fim, por isso dou uma faixa de horário.`);
  }
  return out;
}

export function textoAnalise(a) {
  if (!a) return 'Ainda não tenho leituras desta queima.';
  REF = a.ult.t;
  const L = [];
  L.push(a.descendo ? `**${fmt(a.ult.T, 0)} °C às ${hhmm(a.ult.t)}: resfriamento.**` : `**${fmt(a.ult.T, 0)} °C às ${hhmm(a.ult.t)}.**`);
  if (!a.descendo && a.diff != null) {
    const d = Math.abs(a.diff);
    L.push(d <= 15 ? 'O forno está seguindo a curva programada.' : a.diff < 0 ? `O forno está ${fmt(d, 0)} °C abaixo da curva programada.` : `O forno está ${fmt(d, 0)} °C acima da curva programada.`);
  }
  L.push(...a.linhas);
  L.push(`\n**Agora: ${a.fase.nome}.** ${a.fase.dica}`);
  if (a.previsoes.length) {
    L.push('\n**Previsões:**');
    for (const p of a.previsoes) {
      if (p.hora2) L.push(`• ${p.rotulo}: entre ${hhmm(p.hora)} e ${hhmm(p.hora2)}.`);
      else L.push(`• ${p.rotulo}: ${p.falta > 0 ? `faltam ${fmt(p.falta, 0)} °C (≈ ${dur(p.mins)}), ` : ''}por volta das ${hhmm(p.hora)}.`);
    }
  }
  return L.join('\n');
}
