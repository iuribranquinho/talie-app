# taliê. cerâmica — app pessoal do ateliê

App web (PWA) que funciona offline e pode ser instalado na tela inicial do celular.
Os dados ficam só no aparelho (IndexedDB). Faça backup em Mais → Ajustes.

## O que tem
- Início: queima em andamento, peças por etapa, entregas próximas, estoque baixo, resultado do mês.
- Peças: kanban Modelagem → Secagem → Biscoito → Esmaltação → Queima de esmalte → Pronta → Vendida (segure e arraste), foto, custo e preço sugerido, histórico.
- Fornadas: caderno de queima (programa, cones, foto da carga), rateio do custo por área na placa (bate ao centavo), acompanhamento da queima com gráfico e previsões.
- Brasa: assistente local. Entende leituras ("437 23:10", "descendo 568 06:28"), faz contas (retração, absorção, patamar) e responde pelo Caderno de Queima. IA opcional no próprio aparelho (WebLLM + Qwen 2.5, grátis, precisa de WebGPU).
- Precificação (Ceres): custo real da peça pelas medidas (argila e esmalte estimados), queima rateada pela área na placa, minutos por etapa × valor da hora, custos fixos, perdas, embalagem e taxa de venda; compara com preços de ateliês autorais (dez/2026) e explica o preço. A Brasa também responde "quanto cobrar numa caneca 8x9".
- Esmaltes (catálogo com foto da plaquinha, receita, custo/g, estoque), Encomendas, Clientes, Estoque, Financeiro, Calculadora de preço.

## Rodar no PC
Dê dois cliques em `abrir_no_pc.bat` (usa o Python que já está instalado).

## Arquivos
index.html · css/app.css · js/app.js (telas) · js/agent.js (Brasa) · js/firing.js (motor da queima) · js/kb.js (Caderno de Queima) · js/db.js (dados) · sw.js (offline)
