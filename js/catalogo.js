// Catálogo de esmaltes do Ateliê Taliê (dados dos fornecedores, 25/11/2026).
// Fotos: recorte quadrado da foto real de cada esmalte (img/esmaltes/<código>.jpg).
const OX = 'Oxid', CC = 'Casa do Ceramista';
const ALTA_OX = '1240 °C (alta)', MISTA_OX = '1000 a 1240 °C (mista)', ALTA_OX2 = '1220 a 1240 °C (alta)';
const ALTA_CC = 'Cone 6–7 (1220 a 1240 °C)', MISTA_CC = 'Mista: cone 07–7 (980 a 1240 °C)';
export const CATALOGO = [
  ['OX 0307', 'Gelatto Nevado', OX, 'Sim', 'Sim', ALTA_OX, 'Mesclado branco e marrom', '#E3D7C3'],
  ['OX 113', 'Verde Maldivas', OX, 'Sim', 'Sim', ALTA_OX, 'Brilhante com textura cristalina', '#3FA79A'],
  ['OX 263B', 'Tijolo com Brilho', OX, 'Não', 'Não', MISTA_OX, 'Brilhante', '#A2532A'],
  ['OX 35-C', 'Vermelho Reativo', OX, 'Sim', 'Sim', ALTA_OX2, 'Brilhante', '#B3283A'],
  ['OX 355', 'Laranja Intenso', OX, 'Não', 'Não', MISTA_OX, 'Cor intensa', '#E2580F'],
  ['OX 4118', 'Rosa Suspiro', OX, 'Sim', 'Sim', ALTA_OX2, 'Brilhante', '#D9707A'],
  ['OX 515B', 'Verde Cromo Brilhante', OX, 'Não', 'Não', MISTA_OX, 'Cor intensa', '#1F5A33'],
  ['OX 8017', 'Íris', OX, 'Sim', 'Sim', ALTA_OX, 'Brilhante', '#B98A3C'],
  ['OX 803', 'Amarelo Intenso', OX, 'Não', 'Não', MISTA_OX, 'Cor intensa', '#EFD22A'],
  ['OX 8011', 'Enseada de Corais', OX, 'Sim', 'Sim', ALTA_OX, 'Brilhante com textura cristalina', '#2E8FB5'],
  ['621', 'Transparente Brilhante', CC, 'Não', 'Não', ALTA_CC, 'Estável brilhante', '#EFEBE0', 'Na lista aparece como 621; no site é o produto AT 038.'],
  ['AT 548', 'Cinza Vesúvio', CC, 'Pouco', 'Não', ALTA_CC, 'Pintadinho', '#A9A38A'],
  ['AT 561', 'Cactus', CC, 'Sim', 'Fluido', ALTA_CC, 'Reativo brilhante', '#2F5560'],
  ['AT 565', 'Safira', CC, 'Sim', 'Fluido', ALTA_CC, 'Reativo brilhante', '#1E2F6B'],
  ['AT 582', 'Branco Caramelo', CC, 'Semi', 'Leve', ALTA_CC, 'Reativo semibrilho', '#D9BE8A'],
  ['AT 711', 'Roxo Místico', CC, 'Sim', 'Fluido', ALTA_CC, 'Reativo brilhante', '#5B3A63'],
  ['AT 715', 'Café Mocha', CC, 'Sim', 'Fluido', ALTA_CC, 'Reativo brilhante', '#7A6A40'],
  ['AT 718', 'Framboesa', CC, 'Semi', 'Leve', ALTA_CC, 'Reativo brilhante', '#A8245A'],
  ['AT 724', 'Curacau', CC, 'Sim', 'Fluido', ALTA_CC, 'Reativo brilhante', '#7CCBBB'],
  ['AT 726', 'Coco Queimado', CC, 'Sim', 'Fluido', ALTA_CC, 'Reativo brilhante', '#9AA596'],
  ['MX 128', 'Branco Pintadinho', CC, 'Pouco', 'Não', MISTA_CC, 'Pintadinho', '#E8DCC0'],
  ['MX 203', 'Rosa Médio', CC, 'Não', 'Não', MISTA_CC, 'Estável brilhante', '#E07A70'],
  ['MX 220', 'Lavanda Real', CC, 'Não', 'Não', MISTA_CC, 'Estável brilhante', '#B497A8'],
  ['MX 602', 'Preto Ébano', CC, 'Não', 'Não', MISTA_CC, 'Estável brilhante', '#1A1A1A'],
  ['123', 'Branco Brilhante', CC, 'Não', 'Não', MISTA_CC, 'Estável brilhante', '#F4F2EC'],
  ['AT 530', 'Vermelho Amor', CC, 'Não', 'Não', ALTA_CC, 'Estável brilhante', '#C9282C'],
].map(([codigo, nome, marca, reativo, escorre, temperatura, acabamento, cor, obs]) => ({ codigo, nome, marca, reativo, escorre, temperatura, acabamento, cor, obs: obs || '', foto: 'img/esmaltes/' + codigo.replace(/\s/g, '') + '.jpg' }));

export const LEGENDA = {
  reativo: 'Sim: reage na queima e cria nuances, manchas ou cristais (cada peça sai diferente). Semi: nuances suaves. Pouco: base uniforme com leve efeito de borda. Não: cor uniforme e previsível.',
  escorre: 'Sim: escorre, deixe margem perto do pé. Fluido/Leve: a Casa do Ceramista fala em fluidez; trate como possível escorrimento. Não: fica onde foi aplicado.',
  temperatura: 'Alta: 1220 a 1240 °C (cone 6–7). Mista: funciona de ~980–1000 °C até 1240 °C.',
};
