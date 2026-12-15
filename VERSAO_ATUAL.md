## v1.2.1196-entrada-variacao-reposicao — 2026-12-15
- Entrada: produto com variação do pré-cadastro do Bling — uma linha por variação (quantidade, preço do site, preço de venda, peso, EAN); pai e variações ativam juntos e cada variação ganha o seu custo e as suas etiquetas.
- Entrada: reposição de produto que já está no MdV — "Ver custo médio" mostra o custo novo (site + 10% + frete do lote) e o médio com o estoque; "Confirmar" grava o custo médio e manda as etiquetas para a P50.
- Entrada: categoria nova sugerida ("Criar e usar") cria a categoria no MdV (herda config e margens do pai) e no Bling.
- Lotes de frete guardam os itens do pedido do site: o preço do site já vem preenchido quando o SKU bate.


## v1.2.1195-entrada-conferencia — 2026-12-15
- Entrada: painel "Conferência da chegada" — produto do pré-cadastro do Bling (inativo) é completado na tela (quantidade, preço do site, preço de venda, peso, EAN ou sem EAN, categoria sugerida) e, ao concluir, é ativado no Bling, importado no MdV e recebe o custo = site + 10% de imposto + frete do lote diluído pelo valor.
- Lotes de frete na própria tela (frete pago ÷ valor dos produtos; NFs do lote).
- Etiquetas: saem sozinhas na P50 com a quantidade que chegou; produto que já existe no MdV imprime as etiquetas pelo mesmo painel.
- API: /admin/entrada/conferencia/* (services/entradaConferenciaServer.cjs).

## v1.2.1194-imei-15-digitos — 2026-12-14
- Entrada (Bipar): campos de IMEI 1 e IMEI 2 aceitam só números e no máximo 15 dígitos.
- Dados: IMEI 2 do A07 Verde serial TGSA582G8000 corrigido (estava com o IMEI 2 de outro aparelho).

## v1.2.1193-entrada-custo-medio — 2026-12-14
- Entrada (Bipar): embaixo do Custo aparecem o custo médio em estoque, o custo médio móvel e o último custo de compra da configuração, com "Usar" para preencher.

## v1.2.1192-tv-selo-nfc — 2026-12-14
- TV da loja: "NFC: Sim" embaixo do nome virou selo com o ícone do NFC no canto de cima do vídeo (só quando tem NFC); NFC não ocupa mais um dos 4 cards.

## v1.2.1191-tv-preco-cabe — 2026-12-14
- TV da loja: "Total no cartão" não sai mais do card de preço (altura das linhas fixa; com 1 ou 2 memórias o card fica mais alto).

## v1.2.1190-bling-entradas-backup — 2026-12-14
- API do pré-cadastro: modo 'entradas' (entradas de estoque do Bling por produto, para a Bia do Bling) e modo 'backup' (descrição completa no Bling, ativo ou inativo, só quando é maior).

## v1.2.1189-tv-ficha-fonte — 2026-12-14
- Ficha da TV / blueprint: o valor de cada card usa a maior fonte que cabe na largura e na altura (processador e vídeo não cortam mais); layout tv-ficha-2 (a Bruna gera os blueprints de novo).

## v1.2.1188-blueprint-ficha-tv — 2026-12-14
- Blueprint dos celulares = a ficha da TV, gerado sozinho: página /tv?ficha=<modelo>&render=1, hash do que aparece, rota da Telma para gravar o JPEG no modelo.

## v1.2.1187-tv-rodape-centro — 2026-12-14
- TV da loja: Instagram (QR) no centro da coluna da esquerda e o site no centro da coluna dos preços.

## v1.2.1186-tv-ficha-cabe — 2026-12-14
- TV da loja (ficha): o texto cabe no card (fonte pela largura, até 3 linhas), sem repetir o número embaixo; nome com fundo claro; foto do produto pai (todas as cores).

## v1.2.1185-atalho-tv-loja — 2026-12-14
- Admin: atalho fixo "TV da loja" nos Mais usados do menu.
- TV da loja: cards de preço começam abaixo do logo (o logo cobria o primeiro card).

## v1.2.1184-tv-tablets — 2026-12-14
- TV da loja: tablets (categoria Tablet, com estoque e preço) entram na TV e no admin, junto da marca.

## v1.2.1183-tv-rodape-instagram — 2026-12-14
- TV da loja: rodapé fixo — Instagram com QR Code no canto inferior esquerdo (no lugar de "Peça para ver o aparelho no balcão") e o site no canto inferior direito, na tela do aparelho e na ficha.

## v1.2.1182-tv-so-aparelhos — 2026-12-14
- TV da loja: retiradas as páginas por marca com vários cards; a TV passa só a tela de cada aparelho. O destaque (ex.: NFC) vai para a tela do aparelho, embaixo do nome.

## v1.2.1181-tv-video-sem-capa — 2026-12-14
- TV da loja: antes do vídeo não aparece mais a foto do produto pai esticada; o vídeo entra quando começa a tocar.

## v1.2.1180-tv-aparelho-ajuste — 2026-12-14
- TV da loja (tela do aparelho): fundo claro na coluna do nome (a arte de Natal atrapalhava a leitura), preços abaixo do logo e centralizados, vídeo com link quebrado volta para a foto.

## v1.2.1179-tv-ficha-comparar — 2026-12-14
- TV da loja: tela do aparelho em 3 colunas (nome, cores e 4 números | vídeo ou foto | memórias e preços), igual à arte do dono.
- TV da loja: Ficha com todas as características do cadastro do modelo (template) em cards que cabem numa tela.
- TV da loja: destaque selecionável nos cards do catálogo (padrão NFC), cor da foto por aparelho e comparativo de 2 a 4 aparelhos.

## v1.2.1177-payjoy-fora — 2026-12-14
- Robô n8n: PayJoy fora do ar — qualquer resposta da PayJoy vira o aviso "fora do ar, assim que voltar avisamos"; na lista de formas de pagamento o boleto aparece fora do ar; sem lembrete da PayJoy. Reativar: PAYJOY_FORA_V1 = false.

## v1.2.1176-tv-ajuste-ficha — 2026-12-14
- TV da loja: foto do card grande maior (34% do card).
- TV da loja: ficha com até 5 itens curtos, sem vazar do quadro.

## v1.2.1175-tv-ficha-video — 2026-12-14
- TV da loja: card grande cresce pela largura (aparelho com 1 variação não fica perdido no branco).
- TV da loja: tela de Ficha (especificações) e de Vídeo do aparelho, com botões 📋 Ficha e 🎬 Vídeo em /admin/tv-loja.
- API /admin/tv/mostrar aceita exibir=aparelho|specs|video; catálogo da TV traz video e especificacoes.
# v1.2.1174-tv-previa

Data: 14/12/2026. Branch: `main`. Status: **publicada** (site).
TV: prévia ao vivo no painel; rotação pelo relógio; corrige "Mostrar na TV". Registro: `docs/versoes/2026-12-14-v1.2.1174-tv-previa.md`.

---

# v1.2.1173-tv-marcas

Data: 14/12/2026. Branch: `main`. Status: **publicada** (site).
TV: cores das marcas, contraste, parcelamento 22 px; menu TV da loja no topo de Loja Online & Marketing. Registro: `docs/versoes/2026-12-14-v1.2.1173-tv-marcas.md`.

---

# v1.2.1172-tv-paginas

Data: 14/12/2026. Branch: `main`. Status: **publicada** (site).
TV: páginas da marca divididas igual. Registro: `docs/versoes/2026-12-14-v1.2.1172-tv-paginas.md`.

---

# v1.2.1171-tv-fundo

Data: 14/12/2026. Branch: `main`. Status: **publicada** (site).
TV: páginas por marca no fundo que o dono escolheu. Registro: `docs/versoes/2026-12-14-v1.2.1171-tv-fundo.md`.

---

# v1.2.1170-tv-poucos

Data: 14/12/2026. Branch: `main`. Status: **publicada** (site).
TV: marca com poucos aparelhos ocupa a tela. Registro: `docs/versoes/2026-12-14-v1.2.1170-tv-poucos.md`.

---

# v1.2.1169-tv-cards

Data: 14/12/2026. Branch: `main`. Status: **publicada** (site).
TV: preço não corta mais nos cards grandes. Registro: `docs/versoes/2026-12-14-v1.2.1169-tv-cards.md`.

---

# v1.2.1168-tv-programacao

Data: 14/12/2026. Branch: `main`. Status: **publicada** (API + site).
TV: cards grandes (6 por tela), um aparelho por vez e programação no admin. Registro: `docs/versoes/2026-12-14-v1.2.1168-tv-programacao.md`.

---

# v1.2.1167-tv-sintaxe

Data: 14/12/2026. Branch: `main`. Status: **publicada** (API).
Corrige a sintaxe da v1.2.1166 (comentário cortava o .catch). Registro: `docs/versoes/2026-12-14-v1.2.1167-tv-sintaxe.md`.

---

# v1.2.1166-tv-collation

Data: 14/12/2026. Branch: `main`. Status: **publicada** (API).
Tabela tv_loja_status na mesma collation do pdv_displays. Registro: `docs/versoes/2026-12-14-v1.2.1166-tv-collation.md`.

---

# v1.2.1165-tv-displays

Data: 14/12/2026. Branch: `main`. Status: **publicada** (API + site).
TVs da loja como Displays Android (igual ao totem). Registro: `docs/versoes/2026-12-14-v1.2.1165-tv-displays.md`.

---

# v1.2.1164-app-lote-destino

Data: 14/12/2026. Branch: `main`. Status: **publicada** (app Android Gestão MDV 0.17.1).
Transferência em lote: confirmar sem destino não fica mais calado; caixa de origem pode ser o destino. Registro: `docs/versoes/2026-12-14-v1.2.1164-app-lote-destino.md`.

---

# v1.2.1163-tv-rota-nginx

Data: 14/12/2026. Branch: `main`. Status: **publicada** (Nginx).
Rotas /tv e /admin/tv-loja no Nginx. Registro: `docs/versoes/2026-12-14-v1.2.1163-tv-rota-nginx.md`.

---

# v1.2.1162-tv-pasta

Data: 14/12/2026. Branch: `main`. Status: **publicada** (site).
TV: pasta das artes tinha o mesmo nome da página /tv. Registro: `docs/versoes/2026-12-14-v1.2.1162-tv-pasta.md`.

---

# v1.2.1161-tv-escala

Data: 14/12/2026. Branch: `main`. Status: **publicada** (site).
TV: tela preta no WebView (escala 0). Registro: `docs/versoes/2026-12-14-v1.2.1161-tv-escala.md`.

---

# v1.2.1160-tv-loja

Data: 14/12/2026. Branch: `main`. Status: **publicada** (API + site).
TV da loja: página /tv, controle em Admin > TV da loja. Registro: `docs/versoes/2026-12-14-v1.2.1160-tv-loja.md`.

---

# v1.2.1159-cancelamento-via

Data: 14/12/2026. Branch: `main`. Status: **publicada** (API).
Aviso de cancelamento sai também quando só a via de separação saiu. Registro: `docs/versoes/2026-12-14-v1.2.1159-cancelamento-via.md`.

---

# v1.2.1158-marca-jbl

Data: 14/12/2026. Branch: `main`. Status: **publicada** (API).
JBL bloqueada nas plataformas (trava de marca). Registro: `docs/versoes/2026-12-14-v1.2.1158-marca-jbl.md`.

---

# v1.2.1157-pre-cadastro-descricao

Data: 13/12/2026. Branch: `main`. Status: **publicada** (API).
A Débora escreve a descrição do pré-cadastro no Bling. Registro: `docs/versoes/2026-12-13-v1.2.1157-pre-cadastro-descricao.md`.

---

# v1.2.1156-bling-midia

Data: 13/12/2026. Branch: `main`. Status: **publicada** (API).
PUT no Bling não apaga mais as fotos + reposição de fotos. Registro: `docs/versoes/2026-12-13-v1.2.1156-bling-midia.md`.

---

# v1.2.1155-pre-cadastro-completar

Data: 13/12/2026. Branch: `main`. Status: **publicada** (API).
Pré-cadastro completa produção, condição, mínimo, crossdocking e CEST. Registro: `docs/versoes/2026-12-13-v1.2.1155-pre-cadastro-completar.md`.

---

# v1.2.1154-shopee-sem-radio-3d

Data: 13/12/2026. Branch: `main`. Status: **publicada** (API).
Peças de impressora 3D sem rádio na Shopee. Registro: `docs/versoes/2026-12-13-v1.2.1154-shopee-sem-radio-3d.md`.

---

# v1.2.1153-visibilidade-familia

Data: 13/12/2026. Branch: `main`. Status: **publicada** (API).
Ocultar o produto pai oculta as variações. Registro: `docs/versoes/2026-12-13-v1.2.1153-visibilidade-familia.md`.

---

# v1.2.1152-pre-cadastro-bling

Data: 13/12/2026. Branch: `main`. Status: **publicada** (API).
Pré-cadastro no Bling (inativo, sem estoque) de produto novo de nota de compra. Registro: `docs/versoes/2026-12-13-v1.2.1152-pre-cadastro-bling.md`.

---

# v1.2.1151-ordem-marcas

Data: 13/12/2026. Branch: `main`. Status: **publicada** (API, n8n e site).
Ordem única das marcas nas listas para clientes. Registro: `docs/versoes/2026-12-13-v1.2.1151-ordem-marcas.md`.

---

# v1.2.1150-shopee-inmetro-balanca-cozinha

Data: 13/12/2026. Branch: `main`. Status: **publicada** (API).
Inmetro N/A só em balança de cozinha. Registro: `docs/versoes/2026-12-13-v1.2.1150-shopee-inmetro-balanca-cozinha.md`.

---

# v1.2.1149-shopee-categoria-folha

Data: 13/12/2026. Branch: `main`. Status: **publicada** (API).
Shopee só com categoria folha. Registro: `docs/versoes/2026-12-13-v1.2.1149-shopee-categoria-folha.md`.

---

# v1.2.1148-shopee-sem-radio-acendedor

Data: 13/12/2026. Branch: `main`. Status: **publicada** (API).
Acendedor/isqueiro/lanterna sem rádio na Shopee. Registro: `docs/versoes/2026-12-13-v1.2.1148-shopee-sem-radio-acendedor.md`.

---

# v1.2.1147-vendas-feed

Data: 13/12/2026. Branch: `main`. Status: **publicada** (API).
Feed de vendas para o Repor vendas da cotação. Registro: `docs/versoes/2026-12-13-v1.2.1147-vendas-feed.md`.

---

# v1.2.1146-n8n-ia-em-loop

Data: 13/12/2026. Branch: `main`. Status: **publicada** (n8n).
IA do bot sem loop e lista prometida vai junto. Registro: `docs/versoes/2026-12-13-v1.2.1146-n8n-ia-em-loop.md`.

---

# v1.2.1145-shopee-gtin-modelo

Data: 13/12/2026. Branch: `main`. Status: **publicada** (API).
Variações com SEM GTIN. Registro: `docs/versoes/2026-12-13-v1.2.1145-shopee-gtin-modelo.md`.

---

# v1.2.1144-shopee-familia-parecido

Data: 13/12/2026. Branch: `main`. Status: **publicada** (API).
Família/combo copiam categoria de um parecido. Registro: `docs/versoes/2026-12-13-v1.2.1144-shopee-familia-parecido.md`.

---

# v1.2.1143-shopee-medidas-usb

Data: 13/12/2026. Branch: `main`. Status: **publicada** (API).
Medidas de produto parecido e USB/cooler sem rádio. Registro: `docs/versoes/2026-12-13-v1.2.1143-shopee-medidas-usb.md`.

---

# v1.2.1142-marca-proibida-2

Data: 13/12/2026. Branch: `main`. Status: **publicada** (API).
Excluir anúncio com venda só com autorização do dono por item. Registro: `docs/versoes/2026-12-13-v1.2.1142-marca-proibida-2.md`.

---

# v1.2.1141-marca-proibida

Data: 12/12/2026. Branch: `main`. Status: **publicada** (API).
Marcas de receptor pirata travadas + limpeza sem venda. Registro: `docs/versoes/2026-12-12-v1.2.1141-marca-proibida.md`.

---

# v1.2.1140-shopee-familia-capa-2

Data: 12/12/2026. Branch: `main`. Status: **publicada** (API).
Shopee famílias: rádio = Não e descrição de reserva. Registro: `docs/versoes/2026-12-12-v1.2.1140-shopee-familia-capa-2.md`.

---

# v1.2.1139-shopee-familia-capa

Data: 12/12/2026. Branch: `main`. Status: **publicada** (API).
Shopee: famílias de capa com variação Cor. Registro: `docs/versoes/2026-12-12-v1.2.1139-shopee-familia-capa.md`.

---

# v1.2.1138-shopee-sem-radio-2

Data: 12/12/2026. Branch: `main`. Status: **publicada** (API).
Rádio = Não para termômetro e conversores. Registro: `docs/versoes/2026-12-12-v1.2.1138-shopee-sem-radio-2.md`.

---

# v1.2.1137-shopee-familia-cores

Data: 12/12/2026. Branch: `main`. Status: **publicada** (API).
Shopee: famílias de combo com foto por cor e cor nova no mesmo anúncio. Registro: `docs/versoes/2026-12-12-v1.2.1137-shopee-familia-cores.md`.

---

# v1.2.1136-abaixo-loja

Data: 12/12/2026. Branch: `main`. Status: **publicada** (API).
Shopee aceita preço abaixo da loja (margem é a trava). Registro: `docs/versoes/2026-12-12-v1.2.1136-abaixo-loja.md`.

---

# v1.2.1135-shopee-sem-radio

Data: 12/12/2026. Branch: `main`. Status: **publicada** (API).
Shopee: atributo de rádio = Não em acessório sem rádio. Registro: `docs/versoes/2026-12-12-v1.2.1135-shopee-sem-radio.md`.

---

# v1.2.1134-shopee-so-kits

Data: 12/12/2026. Branch: `main`. Status: **publicada** (API).
Shopee: só kits soltos (combos ficam de fora). Registro: `docs/versoes/2026-12-12-v1.2.1134-shopee-so-kits.md`.

---

# v1.2.1133-shopee-kit-sku

Data: 12/12/2026. Branch: `main`. Status: **publicada** (API).
Kit na Shopee confere o SKU na Shopee antes de criar. Registro: `docs/versoes/2026-12-12-v1.2.1133-shopee-kit-sku.md`.

---

# v1.2.1132-custo-bling

Data: 12/12/2026. Branch: `main`. Status: **publicada** (API).
Custo do Bling para o anúncio parado seguir. Registro: `docs/versoes/2026-12-12-v1.2.1132-custo-bling.md`.

---

# v1.2.1131-telegram-resposta

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
Recusa escrita no Telegram não se perde. Registro: `docs/versoes/2026-12-11-v1.2.1131-telegram-resposta.md`.

---

# v1.2.1130-telegram-fixar-chat

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
Chat do bot nunca fica vazio na limpeza. Registro: `docs/versoes/2026-12-11-v1.2.1130-telegram-fixar-chat.md`.

---

# v1.2.1129-telegram-fixadas

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
Fixadas no Telegram não são apagadas. Registro: `docs/versoes/2026-12-11-v1.2.1129-telegram-fixadas.md`.

---

# v1.2.1128-telegram-botoes

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
Botões de decisão no reenvio do Telegram. Registro: `docs/versoes/2026-12-11-v1.2.1128-telegram-botoes.md`.

---

# v1.2.1127-telegram-completo

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
Resposta de comando no Telegram com a proposta inteira. Registro: `docs/versoes/2026-12-11-v1.2.1127-telegram-completo.md`.

---

# v1.2.1126-telegram-limpar

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
/pendencias e /limpar no menu do bot. Registro: `docs/versoes/2026-12-11-v1.2.1126-telegram-limpar.md`.

---

# v1.2.1125-telegram-menu

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
Anúncios do ML em arquivo + menu /agentes no Telegram. Registro: `docs/versoes/2026-12-11-v1.2.1125-telegram-menu.md`.

---

# v1.2.1124-peso-plantao

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
Plantão do peso Bling → MdV. Registro: `docs/versoes/2026-12-11-v1.2.1124-peso-plantao.md`.

---

# v1.2.1123-telegram-resultados

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
Resultados no Telegram. Registro: `docs/versoes/2026-12-11-v1.2.1123-telegram-resultados.md`.

---

# v1.2.1122-telegram-limpo

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
Telegram limpo. Registro: `docs/versoes/2026-12-11-v1.2.1122-telegram-limpo.md`.

---

# v1.2.1121-telegram-atributos

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
Atributos em botão no Telegram. Registro: `docs/versoes/2026-12-11-v1.2.1121-telegram-atributos.md`.

---

# v1.2.1120-telegram-analisar

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
Botões Analisar e Pedir ajuste no Telegram. Registro: `docs/versoes/2026-12-11-v1.2.1120-telegram-analisar.md`.

---

# v1.2.1119-telegram-apagar

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
Decidida sai do Telegram. Registro: `docs/versoes/2026-12-11-v1.2.1119-telegram-apagar.md`.

---

# v1.2.1118-telegram-link-proposta

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
Botão 👁 do Telegram abre a proposta. Registro: `docs/versoes/2026-12-11-v1.2.1118-telegram-link-proposta.md`.

---

# v1.2.1117-telegram-pendencias

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
Pendências no Telegram; WhatsApp só com o aviso curto. Registro: `docs/versoes/2026-12-11-v1.2.1117-telegram-pendencias.md`.

---

# v1.2.1116-telegram-agentes

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API + site).
Avisos dos agentes no Telegram com botões. Registro: `docs/versoes/2026-12-11-v1.2.1116-telegram-agentes.md`.

---

# v1.2.1115-leitor-pc-tipo

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API + site).
EAN não entra mais no campo de IMEI. Registro: `docs/versoes/2026-12-11-v1.2.1115-leitor-pc-tipo.md`.

---

# v1.2.1114-leitor-pc-app

Data: 11/12/2026. Branch: `main`. Status: **publicada** (site; APK Gestão MDV 0.17.0 na pasta Mercado do Vale New).
Leitor do PC no app Gestão MDV. Registro: `docs/versoes/2026-12-11-v1.2.1114-leitor-pc-app.md`.

---

# v1.2.1113-leitor-pc-campos

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API + site).
Etiqueta do celular cai em cada campo da tela do MdV no PC; foto da galeria/PC. Registro: `docs/versoes/2026-12-11-v1.2.1113-leitor-pc-campos.md`.

---

# v1.2.1112-leitor-pc-unica

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API + site).
Corrige o Leitor MdV digitando a mesma leitura em loop. Registro: `docs/versoes/2026-12-11-v1.2.1112-leitor-pc-unica.md`.

---

# v1.2.1111-foto-etiqueta

Data: 11/12/2026. Branch: `main`. Status: **publicada** (site).
Foto da etiqueta com a câmera do celular (códigos + texto). Registro: `docs/versoes/2026-12-11-v1.2.1111-foto-etiqueta.md`.

---

# v1.2.1110-camera-perto

Data: 11/12/2026. Branch: `main`. Status: **publicada** (site).
Câmera dos leitores com foco, zoom e troca de lente. Registro: `docs/versoes/2026-12-11-v1.2.1110-camera-perto.md`.

---

# v1.2.1109-leitor-pc-qr

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API + site).
Leitor do PC com QR de pareamento e atualização automática. Registro: `docs/versoes/2026-12-11-v1.2.1109-leitor-pc-qr.md`.

---

# v1.2.1108-leitor-pc-site

Data: 11/12/2026. Branch: `main`. Status: **publicada** (site).
Site do Leitor do PC no ar (ajuste do conferidor do deploy). Registro: `docs/versoes/2026-12-11-v1.2.1108-leitor-pc-site.md`.

---

# v1.2.1107-leitor-pc

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API + site).
Celular vira leitor do PC + ler texto da etiqueta. Registro: `docs/versoes/2026-12-11-v1.2.1107-leitor-pc.md`.

---

# v1.2.1106-aniversario-resposta

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
Resposta própria ao "obrigado" dos parabéns de aniversário. Registro: `docs/versoes/2026-12-11-v1.2.1106-aniversario-resposta.md`.

---

# v1.2.1105-clara-citar

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
Responder a proposta citando, sem o número. Registro: `docs/versoes/2026-12-11-v1.2.1105-clara-citar.md`.

---

# v1.2.1104-email-gcode-previa

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
E-mail do G-Code com prévia, campos numerados, foto e editar. Registro: `docs/versoes/2026-12-11-v1.2.1104-email-gcode-previa.md`.

---

# v1.2.1103-email-gcode-limpo

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
Grupo 📧 Email GCode sem a linha divisória. Registro: `docs/versoes/2026-12-11-v1.2.1103-email-gcode-limpo.md`.

---

# v1.2.1102-email-gcode-novo

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
E-mail novo pelo grupo 📧 Email GCode ("Enviar para ..."). Registro: `docs/versoes/2026-12-11-v1.2.1102-email-gcode-novo.md`.

---

# v1.2.1101-email-gcode

Data: 11/12/2026. Branch: `main`. Status: **publicada** (API).
E-mail do G-Code no grupo 📧 Email GCode e resposta pelo WhatsApp. Registro: `docs/versoes/2026-12-11-v1.2.1101-email-gcode.md`.

---

# v1.2.1100-waha-saude

Data: 10/12/2026. Branch: `main`. Status: **publicada** (API).
WAHA no retrato do Doutor Davi (status + RAM, vigia a cada 5 min e reinício às 4h). Registro: `docs/versoes/2026-12-10-v1.2.1100-waha-saude.md`.

---

# v1.2.1099-plataformas-comunicados

Data: 10/12/2026. Branch: `main`. Status: **publicada** (API).
Comunicados do ML e da Shopee para a análise de mudanças de plataforma. Registro: `docs/versoes/2026-12-10-v1.2.1099-plataformas-comunicados.md`.

---

# v1.2.1098-shopee-sku-vivo

Data: 10/12/2026. Branch: `main`. Status: **publicada** (API).
Rota sku-vivo da Shopee para a Elisa conferir anúncio apagado. Registro: `docs/versoes/2026-12-10-v1.2.1098-shopee-sku-vivo.md`.

---

# v1.2.1097-msg-ok-numero

Data: 10/12/2026. Branch: `main`. Status: **publicada** (API).
Nº no privado + "ok" apaga o aviso do grupo. Registro: `docs/versoes/2026-12-10-v1.2.1097-msg-ok-numero.md`.

---

# v1.2.1096-ml-qualidade

Data: 10/12/2026. Branch: `main`. Status: **publicada** (API).
Nota de qualidade do anúncio no ML para os agentes. Registro: `docs/versoes/2026-12-10-v1.2.1096-ml-qualidade.md`.

---

# v1.2.1095-payjoy-quinzenal

Data: 10/12/2026. Branch: `main`. Status: **publicada** (robô n8n).
Robô diz que as parcelas da PayJoy são quinzenais (#554). Registro: `docs/versoes/2026-12-10-v1.2.1095-payjoy-quinzenal.md`.

---

# v1.2.1094-clara-lida

Data: 10/12/2026. Branch: `main`. Status: **publicada** (API).
Clara dos Comandos: "❓ Não entendi o que fazer" e o comando do dono saem do grupo 15 min depois. Registro: `docs/versoes/2026-12-10-v1.2.1094-clara-lida.md`.

---

# v1.2.1093-sino-notificacoes

Data: 10/12/2026. Branch: `main`. Status: **publicada** (API + site).
Sino de notificações do admin. Release `/var/www/mdv-site/releases/20261210-120641-v1093-sino`. Registro: `docs/versoes/2026-12-10-v1.2.1093-sino-notificacoes.md`.

---

# v1.2.1092-copiar-pedido

Data: 10/12/2026. Branch: `main`. Status: **publicada** (site).
Número do pedido copiável na lista de vendas. Release `/var/www/mdv-site/releases/20261210-115027-v1092-copiar-pedido`. Registro: `docs/versoes/2026-12-10-v1.2.1092-copiar-pedido.md`.

---

# v1.2.1091-nfe-cancel-feed

Data: 10/12/2026. Branch: `main`. Status: **publicada** (API).
NF-e com pedido cancelado para o agente de cancelamento. Registro: `docs/versoes/2026-12-10-v1.2.1091-nfe-cancel-feed.md`.

---

# v1.2.1090-seo-ficha-fix

Data: 10/12/2026. Branch: `main`. Status: **publicada** (API).
Correção da rota de produtos da equipe de SEO. Registro: `docs/versoes/2026-12-10-v1.2.1090-seo-ficha-fix.md`.

---

# v1.2.1089-seo-ficha-celular

Data: 10/12/2026. Branch: `main`. Status: **publicada** (API).
Ficha do celular para a equipe de SEO. Registro: `docs/versoes/2026-12-10-v1.2.1089-seo-ficha-celular.md`.

---

# v1.2.1088-seo-meta

Data: 10/12/2026. Branch: `main`. Status: **publicada** (API).
Rotas da equipe de SEO (título e descrição do Google). Registro: `docs/versoes/2026-12-10-v1.2.1088-seo-meta.md`.

---

# v1.2.1087-seo-gsc

Data: 10/12/2026. Branch: `main`. Status: **publicada** (API).
Search Console do MdV para o painel. Registro: `docs/versoes/2026-12-10-v1.2.1087-seo-gsc.md`.

---

# v1.2.1086-grupos-dois

Data: 10/12/2026. Branch: `main`. Status: **publicada** (API).
2 grupos dos agentes: Precisa de você e Resultados. Registro: `docs/versoes/2026-12-10-v1.2.1086-grupos-dois.md`.

---

# v1.2.1085-shopee-familia-conexao

Data: 10/12/2026. Branch: `main`. Status: **publicada** (API).
Tipo de Conexão completado na família da Shopee. Registro: `docs/versoes/2026-12-10-v1.2.1085-shopee-familia-conexao.md`.

---

# v1.2.1084-shopee-familia-preco

Data: 10/12/2026. Branch: `main`. Status: **publicada** (API).
Preço só da Shopee na família (combo Redmi A1 a R$ 20,90). Registro: `docs/versoes/2026-12-10-v1.2.1084-shopee-familia-preco.md`.

---

# v1.2.1083-shopee-familia-variacao

Data: 10/12/2026. Branch: `main`. Status: **publicada** (API).
Kit de cores = 1 anúncio comum com a variação Cor na Shopee. Registro: `docs/versoes/2026-12-10-v1.2.1083-shopee-familia-variacao.md`.

---

# v1.2.1082-combos-familia

Data: 10/12/2026. Branch: `main`. Status: **publicada** (API).
Cor nova do combo vira variação da família; peça do kit na Shopee pela cor certa. Registro: `docs/versoes/2026-12-10-v1.2.1082-combos-familia.md`.

---

# v1.2.1081-shopee-kit-principal

Data: 10/12/2026. Branch: `main`. Status: **publicada** (API).
Peça principal do kit de cores = a capa de cada cor. Registro: `docs/versoes/2026-12-10-v1.2.1081-shopee-kit-principal.md`.

---

# v1.2.1080-shopee-kit-familia

Data: 10/12/2026. Branch: `main`. Status: **publicada** (API).
Kit de cores = 1 anúncio na Shopee com a variação Cor. Registro: `docs/versoes/2026-12-10-v1.2.1080-shopee-kit-familia.md`.

---

# v1.2.1079-clara-opcao

Data: 10/12/2026. Branch: `main`. Status: **publicada** (API).
"#427 lâmina retrátil" respondendo a um aviso: a Clara manda o atributo para a fila dos agentes. Registro: `docs/versoes/2026-12-10-v1.2.1079-clara-opcao.md`.

---

# v1.2.1078-atributo-texto

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
"#322 coaxial": valor escrito do atributo. Registro: `docs/versoes/2026-12-09-v1.2.1078-atributo-texto.md`.

---

# v1.2.1077-atributo-opcao

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
"383 2": o dono escolhe pelo número o atributo que falta no anúncio. Registro: `docs/versoes/2026-12-09-v1.2.1077-atributo-opcao.md`.

---

# v1.2.1076-msg-numero

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
Número em cada mensagem dos grupos dos agentes. Registro: `docs/versoes/2026-12-09-v1.2.1076-msg-numero.md`.

---

# v1.2.1075-grupo-resolvido

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
Aviso de falha resolvida sai do grupo (rota grupo/resolver). Registro: `docs/versoes/2026-12-09-v1.2.1075-grupo-resolvido.md`.

---

# v1.2.1074-shopee-publicacoes

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
Rota com o que saiu na Shopee (o painel confere quando a publicação passa do tempo do Cloudflare). Registro: `docs/versoes/2026-12-09-v1.2.1074-shopee-publicacoes.md`.

---

# v1.2.1073-shopee-trava

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
Shopee não publica o mesmo produto duas vezes ao mesmo tempo. Registro: `docs/versoes/2026-12-09-v1.2.1073-shopee-trava.md`.

---

# v1.2.1072-shopee-kit-pecas

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
Kit nativo da Shopee funcionando; peça corrigida sozinha; candidatos de kit; peça de kit primeiro. Registro: `docs/versoes/2026-12-09-v1.2.1072-shopee-kit-pecas.md`.

---

# v1.2.1071-shopee-kit

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
Kit nativo da Shopee (add_kit_item) pela equipe de anúncios. Registro: `docs/versoes/2026-12-09-v1.2.1071-shopee-kit.md`.

---

# v1.2.1070-grupo-resultado-fica

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
Resultado com link do anúncio publicado fica no grupo; Shopee devolve o link. Registro: `docs/versoes/2026-12-09-v1.2.1070-grupo-resultado-fica.md`.

---

# v1.2.1069-shopee-sem-gtin

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
Shopee: sem EAN válido marca "SEM GTIN"; lote de vídeos nos anúncios existentes. Registro: `docs/versoes/2026-12-09-v1.2.1069-shopee-sem-gtin.md`.

---

# v1.2.1068-shopee-video

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
Anúncio da Shopee sai com o vídeo do produto; rota para pôr vídeo nos anúncios já publicados. Registro: `docs/versoes/2026-12-09-v1.2.1068-shopee-video.md`.

---

# v1.2.1067-shopee-atributo-unidade

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
Atributo da Shopee com unidade vai com número e unidade separados (#356 recusado). Registro: `docs/versoes/2026-12-09-v1.2.1067-shopee-atributo-unidade.md`.

---

# v1.2.1066-grupo-marketplaces

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
Setor "marketplaces" nos avisos do painel (grupo Vendas Marketplaces MdV); rascunhos da Shopee vão lá. Registro: `docs/versoes/2026-12-09-v1.2.1066-grupo-marketplaces.md`.

---

# v1.2.1065-shopee-equipe

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
Rotas da equipe de anúncios para a Shopee (as duas contas, produto simples, publicar só com aprovação). Registro: `docs/versoes/2026-12-09-v1.2.1065-shopee-equipe.md`.

---

# v1.2.1064-ncm-dono

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
NCM decidido pelo dono (trocar ou manter) pela API; decidido não volta. Registro: `docs/versoes/2026-12-09-v1.2.1064-ncm-dono.md`.

---

# v1.2.1063-ncm-auto-pausa

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API + painel 1.68.5).
NCM automático com pausa (limite do Bling); 48 peças corrigidas na 1ª rodada; a Cora segue corrigindo a cada 10 min. Registro: `docs/versoes/2026-12-09-v1.2.1063-ncm-auto-pausa.md`.

---

# v1.2.1062-ncm-auto

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
NCM de película/capa fora do tipo corrigido sozinho no Bling e no MdV (pai e variações); o que o nome não afirma fica para o dono. Registro: `docs/versoes/2026-12-09-v1.2.1062-ncm-auto.md`.

---

# v1.2.1061-deploy-trava

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
Deploy recusa opção desconhecida (incidente 11:31–11:52: server.js do git subiu no lugar do de produção; restaurado). Registro: `docs/versoes/2026-12-09-v1.2.1061-deploy-trava.md`.

---

# v1.2.1060-combos-ncm

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API + painel 1.68.3).
Combos: peça com NCM divergente fica fora e vira aviso diário para corrigir no Bling; nota desmembrada (ligar no Bling). Registro: `docs/versoes/2026-12-09-v1.2.1060-combos-ncm.md`.

---

# v1.2.1059-ml-teto

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
Teto do anúncio no ML: combos nascem com até 3 por cor; o envio de estoque do Bling e o Miguel respeitam. Registro: `docs/versoes/2026-12-09-v1.2.1059-ml-teto.md`.

---

# v1.2.1058-combos-divisao

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
Película dividida entre as cores (K kits = até K cores e K no ML); cor do nome; desconto < 3% fora. Registro: `docs/versoes/2026-12-09-v1.2.1058-combos-divisao.md`.

---

# v1.2.1057-combos-cores

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
Combos por celular: 3 películas + capa, todas as cores (cada cor um item no ML com o mesmo nome de família). Registro: `docs/versoes/2026-12-09-v1.2.1057-combos-cores.md`.

---

# v1.2.1056-combos-nome

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API + painel 1.68.0).
Nome do combo com o modelo em comum e a cor da capa; painel com a 🧩 Cora dos Combos (aprendizagem e troca da foto). Registro: `docs/versoes/2026-12-09-v1.2.1056-combos-nome.md`.

---

# v1.2.1055-combos-auto

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
Cora dos Combos: sugestões película + capa, foto principal montada ou do dono, composição no Bling; combo fixo pode virar anúncio no ML. Registro: `docs/versoes/2026-12-09-v1.2.1055-combos-auto.md`.

---

# v1.2.1054-grupo-fim-do-dia

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API).
Grupos dos agentes: proposta decidida sai; o resto sai às 23:50 e fica o 📋 Resumo do dia em cada grupo. Registro: `docs/versoes/2026-12-09-v1.2.1054-grupo-fim-do-dia.md`.

---

# v1.2.1053-grupo-kits

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API + painel 1.67.11).
Grupo 🎁 Kits e Combos MdV: propostas de kit e combo vão só nele; a Clara aprova/recusa por lá. LNB em Antenas Parabólicas. Registro: `docs/versoes/2026-12-09-v1.2.1053-grupo-kits.md`.

---

# v1.2.1052-categoria-fixa

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API + painel 1.67.9).
A rota de categoria aceita `categoriaId` (regra do painel): película vai sempre em Películas Protetoras (MLB12953). Registro: `docs/versoes/2026-12-09-v1.2.1052-categoria-fixa.md`.

---

# v1.2.1051-comprovante-organizado

Data: 09/12/2026. Branch: `main`. Status: **publicada** (agente de impressão do CCE: Comprovante e ZJ).
Comprovante de separação com uma informação por linha: cada local, estoque atual, vai ficar, SKU, variação e cada item da conferência. Registro: `docs/versoes/2026-12-09-v1.2.1051-comprovante-organizado.md`.

---

# v1.2.1050-estoque-vai-ficar

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API + agente de impressão do CCE).
"Estoque atual" e "Vai ficar" no comprovante de separação e nas mensagens do grupo de marketplaces (venda nova e etiqueta impressa). Registro: `docs/versoes/2026-12-09-v1.2.1050-estoque-vai-ficar.md`.

---

# v1.2.1049-etiqueta-pedido

Data: 09/12/2026. Branch: `main`. Status: **publicada** (agente de impressão do CCE).
Faixa da etiqueta (QR + código + logo) ligada em todas; agora com o número do pedido inteiro embaixo do código de separação. Registro: `docs/versoes/2026-12-09-v1.2.1049-etiqueta-pedido.md`.

---

# v1.2.1048-ml-certificacao-avisos

Data: 09/12/2026. Branch: `main`. Status: **publicada** (API + painel 1.67.0).
Só posta no ML o que não precisa de certificação (Anatel, Inmetro, Anvisa) ou já tem o número no cadastro (agent-ml-certificacao-v1); a Cida pesquisa o número e grava em `specs.certificacoes`; a Nina lê os anúncios que o ML parou (agent-ml-avisos-v1) e manda ao Gerson. Registro: `docs/versoes/2026-12-09-v1.2.1048-ml-certificacao-avisos.md`.

---

# v1.2.1047-ml-fotos-prontidao

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API + painel 1.66.0).
Fotos do cadastro no anúncio já publicado (agent-ml-fotos-v1): a Lia troca as fotos quando o dono sobe foto nova no MdV (nunca menos fotos; só o produto ligado; catálogo não). Painel 1.66.0: nota de prontidão (nota alta aprova sozinha; foto/vídeo viram aviso). A v1.2.1045 ficou sem uso. Registro: `docs/versoes/2026-12-08-v1.2.1047-ml-fotos-prontidao.md`.

---

# v1.2.1046-kits-sem-limite

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API + painel 1.65.0, 08/12).
Kits sem o limite de 5: criação no Bling só depois da aprovação de cada kit, com trava de segurança de 50 por dia; sempre 2 kits esperando aprovação. Registro: `docs/versoes/2026-12-08-v1.2.1046-kits-sem-limite.md`.

---

# v1.2.1045-ml-fotos-prontidao

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API + painel 1.65.0).
Fotos do cadastro no anúncio já publicado (agent-ml-fotos-v1): a Lia troca as fotos quando o dono sobe foto nova no MdV (nunca menos fotos; só o produto ligado; catálogo não). Painel 1.65.0: nota de prontidão (nota alta aprova sozinha). Registro: `docs/versoes/2026-12-08-v1.2.1045-ml-fotos-prontidao.md`.

---

# v1.2.1044-agente-taxas

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API + painel 1.63.1).
Tânia das Taxas: rotas do monitor para ler e gravar a tabela "Taxas por canal" com histórico e ler os repasses reais (agent-taxas-v1). No painel: Tânia (taxas 1×/dia), Gerson Gerente (tarefas de anúncios) e pesquisa diária do ML (base de conhecimento). Registro: `docs/versoes/2026-12-08-v1.2.1044-agente-taxas.md`.

---

# v1.2.1043-kit-um-produto-ml

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API, 08/12).
Equipe de anúncios do ML aceita kit de UM produto só (componente fixo, estoque = avulsas ÷ N); combo de vários produtos continua recusado. Kits continuam desligados. Registro: `docs/versoes/2026-12-08-v1.2.1043-kit-um-produto-ml.md`.

---

# v1.2.1042-kits-bling

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API + site + painel 1.62.0, 08/12). Fase 2 **DESLIGADA**.
Kit aprovado pelo dono vira produto com composição no Bling (formato E, componente = avulso × N) e combo no MdV (estoque derivado); no máximo 5 por dia; Bling recusou = a proposta volta com o motivo. Só ML por enquanto (kit que perde para a avulsa pelo frete do ML não vira proposta). Taxas por canal da Shopee na regra de 01/10/2026. Ligar no CCE: `node ~/painel-servidor/scripts/kits.js bling ligar`. Registro: `docs/versoes/2026-12-08-v1.2.1042-kits-bling.md`.

---

# v1.2.1041-ml-mensagem-real

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API + painel 1.61.0, 08/12). #245 versão 6 passou no validate, pendente para o dono.
Equipe de anúncios do ML (caso #245): a validação devolve a mensagem real do ML (code + message + tradução curta) e não só o código; categoria diz maxValores 1 em atributo sem multivalued; painel 1.61.0 manda compatibilidade com 1 valor (o primeiro modelo) e cita os outros na descrição. Registro: `docs/versoes/2026-12-08-v1.2.1041-ml-mensagem-real.md`.

---

# v1.2.1040-reajuste-precos

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API + painel 1.59.0), rotina **DESLIGADA**.
Reajuste de preços dos anúncios com prejuízo (Paulo do Preço): sobe sozinho para o menor preço que dá a margem mínima, com travas; liga com `node ~/painel-servidor/scripts/reajuste.js ligar`. Registro: `docs/versoes/2026-12-08-v1.2.1040-reajuste-precos.md`.

---

# v1.2.1039-codigo-no-aviso

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API + agente de impressão no CCE, 08/12).
Aviso de etiqueta no grupo de marketplaces traz "🏷️ Código: SM X0Y" (o mesmo da etiqueta e do comprovante) logo depois do Pedido; Shopee M/G, ML e TikTok, impressa e NÃO impressa. Registro: `docs/versoes/2026-12-08-v1.2.1039-codigo-no-aviso.md`.

---

# v1.2.1038-kits-auto

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API + painel 1.60.0, 08/12). Rotina **DESLIGADA**.
Kits automáticos: produtos com estoque acima de 5 viram sugestão de kit (combo do MdV, estoque = avulsas ÷ N), preço por unidade caindo com o tamanho e 20% sobre o custo total do kit. Ligar no CCE: `node ~/painel-servidor/scripts/kits.js ligar`. Registro: `docs/versoes/2026-12-08-v1.2.1038-kits-auto.md`.

---

# v1.2.1037-envelope-2-medidas

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API + site, 08/12).
Insumos e envio: envelope só com C × L (altura NULL); caixa automática com a regra do envelope plano (estica com a espessura, pode girar, espessura máxima configurável, padrão 4 cm) e escolha pela embalagem mais barata que cabe. Registro: `docs/versoes/2026-12-08-v1.2.1037-envelope-2-medidas.md`.

---

# v1.2.1036-robo-garantia-contexto

Data: 08/12/2026. Branch: `main`. Status: **publicada** (n8n, 08/12).
Robô: garantia da marca com duas garantias responde só uma, pelo contexto da conversa; sem contexto pergunta "celular ou acessório?" (até 2 vezes) e depois chama atendente. Registro: `docs/versoes/2026-12-08-v1.2.1036-robo-garantia-contexto.md`.

---

# v1.2.1035-robo-garantia-celular

Data: 08/12/2026. Branch: `main`. Status: **publicada** (n8n, 08/12).
Robô do WhatsApp usa a garantia de celular da marca (warranty_days_phone) para celulares e tablets, pela categoria do produto; acessórios seguem a padrão. Registro: `docs/versoes/2026-12-08-v1.2.1035-robo-garantia-celular.md`.

---

# v1.2.1034-insumos-layout

Data: 08/12/2026. Branch: `main`. Status: **publicada** (site, 08/12).
Admin > Insumos e envio: tabela de Insumos alinhada (colunas fixas, "Salvar" sempre no mesmo lugar, sem quebra de linha, medidas com 3 campos iguais). Só layout. Registro: `docs/versoes/2026-12-08-v1.2.1034-insumos-layout.md`.

---

# v1.2.1033-etiqueta-faixa-qr

Data: 08/12/2026. Branch: `main`. Status: **publicada** (agente de impressão do CCE, formato DESLIGADO).
Etiquetas de envio com faixa de 14 mm no topo (QR, código de separação, logo P&B) e a etiqueta original encolhida embaixo; liga com `~/impressao-mdv/scripts/etiqueta-faixa.json` `{"ligado": true}`. Registro: `docs/versoes/2026-12-08-v1.2.1033-etiqueta-faixa-qr.md`.

---

# v1.2.1032-devolucao-foto

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API + site, 08/12).
Devolução de pedido: cada item com foto (toque abre grande), nome com link do produto no site e "ver anúncio"; login admin volta para a página pedida (QR). Registro: `docs/versoes/2026-12-08-v1.2.1032-devolucao-foto.md`.

---

# v1.2.1031-garantia-celular-marca

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API + banco + site, 08/12).
Marcas com campo de pesquisa e garantia só para celulares e tablets (vazio = usa a padrão), aplicada no bot, ML, PDV/termo, carrinho e página do produto. Registro: `docs/versoes/2026-12-08-v1.2.1031-garantia-celular-marca.md`.

---

# v1.2.1030-conferencia-igual-admin

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API, 08/12).
Conferência de celulares da Estela = o mesmo "Relatório para conferência" do admin (paisagem, IMEI 1/2, serial), um por categoria. Registro: `docs/versoes/2026-12-08-v1.2.1030-conferencia-igual-admin.md`.

---

# v1.2.1029-conferencia-celulares

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API, 08/12).
Lista de conferência de celulares da Estela (rota só leitura, JSON/PDF A4) para o painel do CCE imprimir na Epson L395 toda segunda 08:00. Registro: `docs/versoes/2026-12-08-v1.2.1029-conferencia-celulares.md`.

---

# v1.2.1028-imagens-complementares

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API + site, 08/12).
Imagens complementares dos anúncios do ML (admin + rota dos agentes) e insumos com nome/medidas editáveis, Envelope e caixa automática pelo tamanho. Registro: `docs/versoes/2026-12-08-v1.2.1028-imagens-complementares.md`.

---

# v1.2.1027-preco-grupo-inativos

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API, 08/12).
Inativo fora da divergência de preço por configuração. Registro: `docs/versoes/2026-12-08-v1.2.1027-preco-grupo-inativos.md`.

---

# v1.2.1026-lucro-envio

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API + site, 08/12).
Lucro da venda com o custo de envio (insumos + imposto %) e status da baixa de insumos conferidos. Registro: `docs/versoes/2026-12-08-v1.2.1026-lucro-envio.md`.

---

# v1.2.1025-insumos-painel

Data: 08/12/2026. Branch: `main`. Status: **publicada** (painel do servidor 1.56.0, 08/12).
Painel lê os custos de envio do MdV; custos no painel só leitura. Registro: `docs/versoes/2026-12-08-v1.2.1025-insumos-painel.md`.

---

# v1.2.1024-catalogo-fora-debora

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API, 08/12).
Anúncio de catálogo do ML fora da Débora (descrição vem do catálogo; caso #238). Registro: `docs/versoes/2026-12-08-v1.2.1024-catalogo-fora-debora.md`.

---

# v1.2.1023-insumos-site

Data: 08/12/2026. Branch: `main`. Status: **publicada** (site + nginx, 08/12).
Admin: página Insumos e envio + bloco Envio no cadastro do produto. Registro: `docs/versoes/2026-12-08-v1.2.1023-insumos-site.md`.

---

# v1.2.1022-insumos-envio

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API, 08/12).
Insumos e custo de envio no MdV (tabelas, regras, padrão da categoria, estoque, rota do monitor). Registro: `docs/versoes/2026-12-08-v1.2.1022-insumos-envio.md`.

---

# v1.2.1021-aviso-devolucao-nome

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API, 08/12).
Aviso de cancelado depois de enviado com o nome completo do produto; app 0.16.0 assinado. Registro: `docs/versoes/2026-12-08-v1.2.1021-aviso-devolucao-nome.md`.

---

# v1.2.1020-gestao-devolucoes

Data: 08/12/2026. Branch: `main`. Status: **código no main; APK pendente de assinatura** (app Android).
App Gestão MDV 0.16.0: card Devoluções (QR da etiqueta → destinar itens). Registro: `docs/versoes/2026-12-08-v1.2.1020-gestao-devolucoes.md`.

---

# v1.2.1019-qr-mercadolivre

Data: 08/12/2026. Branch: `main`. Status: **publicada** (agente de impressão no CCE, 08/12).
Etiqueta do Mercado Livre: QR + código entre o 2º código de barras e o destinatário. Registro: `docs/versoes/2026-12-08-v1.2.1019-qr-mercadolivre.md`.

---

# v1.2.1018-qr-remetente

Data: 08/12/2026. Branch: `main`. Status: **publicada** (agente de impressão no CCE, 08/12).
Etiqueta da Shopee: QR + código ao lado do remetente; QR sem moldura (lido a 203 dpi). Registro: `docs/versoes/2026-12-08-v1.2.1018-qr-remetente.md`.

---

# v1.2.1017-atributos-escolha

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API, 08/12).
Categoria do ML diz se o atributo aceita vários valores e traz até 500 opções (card do painel 1.54.0 vira escolha; caso #245). Registro: `docs/versoes/2026-12-08-v1.2.1017-atributos-escolha.md`.

---

# v1.2.1016-saudacao-sobrenome

Data: 08/12/2026. Branch: `main`. Status: **publicada** (n8n, 08/12).
Robô: sobrenome não sobra mais sozinho depois da saudação. Registro: `docs/versoes/2026-12-08-v1.2.1016-saudacao-sobrenome.md`.

---

# v1.2.1015-devolucao-qr

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API, site, nginx e agente de impressão, 08/12).
Devolução pela etiqueta: QR no carimbo da etiqueta de envio abre o pedido no celular; página "Devolução de marketplace" no admin destina cada item (voltar ao estoque ou avariado). Registro: `docs/versoes/2026-12-08-v1.2.1015-devolucao-qr.md`.

---

# v1.2.1014-alerta-falhas-bot

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API, 08/12).
Alerta de falhas do bot no WhatsApp em linhas, com o que fazer quando o erro é conhecido. Registro: `docs/versoes/2026-12-08-v1.2.1014-alerta-falhas-bot.md`.

---

# v1.2.1013-n8n-guardiao

Data: 08/12/2026. Branch: `main`. Status: **publicada** (VPS, cron, 08/12).
n8n reinicia sozinho às 00:00 e em emergência (memória, lentidão, mensagens presas), sem cortar resposta em andamento. Registro: `docs/versoes/2026-12-08-v1.2.1013-n8n-guardiao.md`.

---

# v1.2.1012-grupo-limpeza

Data: 08/12/2026. Branch: `main`. Status: **publicada** (API, 08/12).
Grupo do WhatsApp: proposta decidida sai do grupo (aviso + divisor, comando do dono e respostas). Painel do servidor 1.53.0 chama a rota nova. Registro: `docs/versoes/2026-12-08-v1.2.1012-grupo-limpeza.md`.

---

# v1.2.1011-lia-catalogo

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API, 07/12).
Lia: descrição em anúncio de catálogo do ML é recusada com motivo claro (o ML não deixa mudar), em vez de 502 (caso #219). Registro: `docs/versoes/2026-12-07-v1.2.1011-lia-catalogo.md`.

---

# v1.2.1010-lia-family-name

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API, 07/12).
Lia: conta no modelo novo do ML publica com family_name no lugar do title (o #204 tinha sido recusado com body.required_fields; nada foi criado). Registro: `docs/versoes/2026-12-07-v1.2.1010-lia-family-name.md`.

---

# v1.2.1009-lia-publica-ml

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API, 07/12).
Mercado Livre, Parte B: rota da Lia publica o aprovado em clássico e premium (ativo, Mercado Envios), com travas de aprovação, duplicidade, celular/IMEI, preço da loja e estoque; liga ao produto e grava a descrição. Rota para as descrições aprovadas da Débora. Registro: `docs/versoes/2026-12-07-v1.2.1009-lia-publica-ml.md`.

---

# v1.2.1008-celular-bling-movimentacao

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API + .env + dados, 07/12).
Celulares: Bling igual ao MdV (acerto inicial de 34). Chave nova `MDV_PHONE_BLING_SYNC_RECONCILE` (off = só movimentação); o dono decidiu deixar `on`, porque a conferência não gasta token. C85 5G repetido juntado (CGXX0001-01/-02 arquivados). Registro: `docs/versoes/2026-12-07-v1.2.1008-celular-bling-movimentacao.md`.

---

# v1.2.1007-sku-entrada

Data: 07/12/2026. Branch: `main`. Status: **publicada** (site + API + dados, 07/12).
Poco C85: Verde 6/128 virou PC856128V; varredura trocou 4 SKUs automáticos (sem Bling/marketplace); PC858256V repetido arquivado; 6/128 a 949,00 nas três cores. Entrada: variação nova sem SKU segue o padrão da família. Registro: `docs/versoes/2026-12-07-v1.2.1007-sku-entrada.md`.

---

# v1.2.1006-sku-familia

Data: 07/12/2026. Branch: `main`. Status: **publicada** (site, 07/12).
Família do Poco C85: "Adicionar às cores selecionadas" não trava mais por duas variações antigas com o mesmo SKU (PC858256V ativa + inativa); a tela avisa com link. Configuração nova segue o padrão da família (Verde 6/128 → PC856128V). A Verde 6/128 já tinha entrado pela Entrada (SKU MODELO-...-01). Registro: `docs/versoes/2026-12-07-v1.2.1006-sku-familia.md`.

---

# v1.2.1005-produto-arquivado

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API + site + banco, 07/12).
Status "Arquivado" de produto: some do site, do robô e da lista padrão; filtro e botão Arquivar/Desarquivar no admin; arquivar não toca estoque, preço, Bling nem marketplaces. Registro: `docs/versoes/2026-12-07-v1.2.1005-produto-arquivado.md`.

---

# v1.2.1004-video-existe-azul

Data: 07/12/2026. Branch: `main`. Status: **publicada** (site + API + dados, 07/12).
POCO0002-02 virou Azul e ativa (família Verde/Azul/Preto 8/256). Botão "VÍDEO" do site só com o arquivo confirmado; a gravação só põe `<SKU>.mp4` se o arquivo existir (300 links quebrados contados, nada apagado). Entrada sem variação inativa no seletor da família. Registro: `docs/versoes/2026-12-07-v1.2.1004-video-existe-azul.md`.

---

# v1.2.1003-cor-variacao

Data: 07/12/2026. Branch: `main`. Status: **publicada** (site + API + dados, 07/12).
Trocar a cor de uma variação agora troca nome, link e foto da cor e não deixa duas variações iguais na família (caso POCO0002-03 Azul → Preto). Cadastro do Poco C95 Pro corrigido: uma Preto 8/256 (POCO0002-03) com o aparelho e foto preta; POCO0002-02 inativada. Registro: `docs/versoes/2026-12-07-v1.2.1003-cor-variacao.md`.

---

# v1.2.1002-entrada-familia

Data: 07/12/2026. Branch: `main`. Status: **publicada** (site, 07/12).
Entrada: com a variação de uma família, todas as variações (memória, cor, SKU, estoque) ficam logo abaixo e um toque troca sem sair da tela; a lista não se perde e cada item mostra a sua variação. Registro: `docs/versoes/2026-12-07-v1.2.1002-entrada-familia.md`.

---

# v1.2.1001-descricao-tipo-c

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API + dados, 07/12). Site sem mudança.
Descrição longa: "Type-C" vira "Tipo-C" (102 trocas em 40 produtos e 7 modelos; a gravação já sai assim). Slot para cartão do "Redmi 14c" sem a GPU. Cores ficam. Registro: `docs/versoes/2026-12-07-v1.2.1001-descricao-tipo-c.md`.

---

# v1.2.1000-ficha-ptbr

Data: 07/12/2026. Branch: `main`. Status: **publicada** (site + API + dados, 07/12).
Ficha do produto 100% em pt-BR: rótulos pelo mapa (Largura/Altura/Profundidade (cm), sem chave crua) e 54 termos em inglês traduzidos em 80 produtos e 34 modelos (dicionário fixo; a IA e a gravação já saem em pt-BR). Registro: `docs/versoes/2026-12-07-v1.2.1000-ficha-ptbr.md`.

---

# v1.2.999-videos-subir-nota-todos

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API, 07/12; painel do CCE 1.49.0).
Lista 🎬: a nota do anúncio (já tem vídeo no ML?) vale para todos os anúncios com vídeo (antes parava em 400). Registro: `docs/versoes/2026-12-07-v1.2.999-videos-subir-nota-todos.md`.

---

# v1.2.998-shopee-kit-estoque

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API, 07/12).
Alerta da Marta "Estoque do Bling não repassado": anúncio "Kit" da Shopee não aceita update_stock (o estoque vem do avulso); o envio do Bling pula kit e grava "pulado: kit (estoque vem do avulso <SKU>)". 39 avisos parados dos 3 kits viraram `ignored`, sem reenvio. Registro: `docs/versoes/2026-12-07-v1.2.998-shopee-kit-estoque.md`.

---

# v1.2.997-videos-subir-ml

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API, 07/12; painel do CCE 1.49.0).
Lista "🎬 Vídeos para subir no ML" (pedido do dono): rotas só de leitura `/agent/monitor/ml/videos` e `/agent/monitor/ml/clip`. O ML não deixa enviar clip por API; a conferência usa a nota do anúncio (`/item/{id}/performance`, `UP_SHORTS`). Registro: `docs/versoes/2026-12-07-v1.2.997-videos-subir-ml.md`.

---

# v1.2.996-fechamento-indicacao

Data: 07/12/2026. Branch: `main`. Status: **publicada** (robô n8n, 07/12).
Proposta #209 (pedido do dono): o card do "mais completo" fecha com "Qual cor você prefere? / Eu separo o seu 😊" quando há 2+ cores; com 1 cor continua a confirmação. Sem site e sem API. Registro: `docs/versoes/2026-12-07-v1.2.996-fechamento-indicacao.md`.

---

# v1.2.995-indicacao-ficha

Data: 07/12/2026. Branch: `main`. Status: **publicada** (robô n8n, 07/12; painel do CCE 1.48.0).
Proposta #209 (aprovada pelo dono; caso final 9159): a indicação do "mais completo" traz a ficha do cadastro (câmera/selfie, bateria/carregamento, tela, chip · 5G · NFC · IP) e sai numa mensagem só, com uma linha em branco entre os blocos (`[[BR]][[BR]]`). "Gb, câmera, bateria" / "No geral" junto do pedido também viram indicação. Sem site e sem API. Registro: `docs/versoes/2026-12-07-v1.2.995-indicacao-ficha.md`.

---

# v1.2.994-vitor-kit-bling

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API, 07/12; painel do CCE 1.47.0).
A Estela entende kit: composição do Bling confere a saída nas peças (caso SFKU3XK2P, 2x SFKU3XMVP; `is_combo = 1` também). Venda com problema passa pelo 🕵️ Vítor da Verificação antes do WhatsApp. Registro: `docs/versoes/2026-12-07-v1.2.994-vitor-kit-bling.md`.

---

# v1.2.993-video-anuncios-ml

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API, 07/12; painel do CCE 1.45.0).
Vídeo do produto nos rascunhos do ML (pedido do dono: "nos anúncios estou sentindo falta dos vídeos"): a rota `base` traz `video` (próprio, kit de um produto, variação ou `<SKU>.mp4`) e a `descricao` diz o que o anúncio já tem no ML e o vídeo do MdV para a Parte B. Só leitura; nada enviado ao ML. Registro: `docs/versoes/2026-12-07-v1.2.993-video-anuncios-ml.md`.

---

# v1.2.992-foco-externo

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API + robô n8n, 07/12; painel do CCE 1.44.1).
Oferta de UM aparelho por fora do fluxo do robô (Vera, card do coordenador, equipe à mão) vira o aparelho em foco no estado do robô; "Preto", "sim" e cor sem estoque respondem sobre ele, não sobre a lista antiga. Sem site. Registro: `docs/versoes/2026-12-07-v1.2.992-foco-externo.md`.

---

# v1.2.991-debora-descricao

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API, 07/12).
Rotas só de leitura para a Débora da Descrição (painel do CCE 1.43.0): `/agent/monitor/ml/publicados` e `/agent/monitor/ml/descricao` (descrição atual do anúncio do ML). Só GET; nada muda no ML. Registro: `docs/versoes/2026-12-07-v1.2.991-debora-descricao.md`.

---

# v1.2.990-indicacao-melhor-aparelho

Data: 07/12/2026. Branch: `main`. Status: **publicada** (robô n8n, 07/12).
"O melhor que vc tem" / "o mais completo" / "o mais top" / "o mais caro" indicam UM aparelho em estoque (o de maior preço à vista) no card do aparelho em foco, com foto e vídeo dele, em vez da lista geral (proposta #208). Sem site e sem API. Registro: `docs/versoes/2026-12-07-v1.2.990-indicacao-melhor-aparelho.md`.

---

# v1.2.989-manutencao-whatsapp

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API e robô n8n, 07/12).
"agentes manutencao n8n 10 deploy" / "agentes manutencao fim n8n" pelo WhatsApp (só admins) avisam o Doutor Davi; deploys esperam o sistema responder antes do fim; memory-recovery e pin do n8n também avisam. Registro: `docs/versoes/2026-12-07-v1.2.989-manutencao-whatsapp.md`.

---

# v1.2.988-aviso-manutencao

Data: 07/12/2026. Branch: `main`. Status: **publicada** (só scripts, 07/12).
Deploys avisam o Doutor Davi (painel do CCE 1.41.0) antes de reiniciar o n8n ou a API e mandam o fim depois (`scripts/lib/aviso-manutencao.cjs`); CCE fora não para o deploy. Regra no `publicar.md`. Sem site, sem API, sem n8n. Registro: `docs/versoes/2026-12-07-v1.2.988-aviso-manutencao.md`.

---

# v1.2.987-card-uma-cor

Data: 07/12/2026. Branch: `main`. Status: **publicada** (robô n8n, 07/12).
Card do aparelho só pergunta a cor com 2 ou mais cores em estoque; com 1 cor manda "Cor disponível", a foto dela e a chamada para separar. Sem site e sem API. Registro: `docs/versoes/2026-12-07-v1.2.987-card-uma-cor.md`.

---

# v1.2.986-recalculo-lucro-devolucao

Data: 07/12/2026. Branch: `main`. Status: **publicada** (site, 07/12).
"Atualizar Custos/Lucro" desconta as devoluções: margem da taxa estornada sai do lucro (completa → 0; parcial proporcional) e item devolvido mantém o custo gravado. API sem mudança. Registro: `docs/versoes/2026-12-07-v1.2.986-recalculo-lucro-devolucao.md`.

---

# v1.2.985-oferta-aceita-card

Data: 07/12/2026. Branch: `main`. Status: **publicada** (robô n8n, 07/12).
"Sim" para a oferta de 1 aparelho: card em lista com emoji + foto de cada cor + vídeo do aparelho + pergunta final, sem texto livre da IA. A mesma mensagem entregue 2x responde 1x. Caso do final 1939. Sem site e sem API. Registro: `docs/versoes/2026-12-07-v1.2.985-oferta-aceita-card.md`.

---

# v1.2.984-estorno-margem-taxa

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API, 07/12).
Devolução no cartão tira também a margem da taxa do lucro (estorno completo → lucro 0; parcial proporcional). Venda 61d062e9 com lucro 0. Sem build de site. Registro: `docs/versoes/2026-12-07-v1.2.984-estorno-margem-taxa.md`.

---

# v1.2.983-esgotado-lista-sem-reposicao

Data: 07/12/2026. Branch: `main`. Status: **publicada** (robô n8n, 07/12).
Modelo esgotado em lista com quebras de linha: "Esse modelo está esgotado no momento, Nome 😕" + 💰 Preço / 📸 Câmera / 💾 Armazenamento, sem prometer reposição (o robô não tem dado de reposição). Sem site e sem API. Registro: `docs/versoes/2026-12-07-v1.2.983-esgotado-lista-sem-reposicao.md`.

---

# v1.2.982-familia-raiz-celulares

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API, 07/12).
Família de modelo na raiz Celulares: o pai nasce na subcategoria das variações (antes a trava da v1.2.890 recusava). Famílias Redmi Note 15 4G e Note 15 Pró 4G organizadas, pais com marca, fotos, vídeo e medidas. Sem build de site. Registro: `docs/versoes/2026-12-07-v1.2.982-familia-raiz-celulares.md`.

---

# v1.2.981-cancelado-nao-enviar

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API + CCE, 07/12).
Pedido de marketplace cancelado depois da etiqueta impressa: aviso "CANCELADO — NÃO ENVIAR" na Comprovante e na ZJ, Marta no grupo (uma vez por pedido) e proposta da Estela se o estoque não voltar sozinho. Sem build de site. Registro: `docs/versoes/2026-12-07-v1.2.981-cancelado-nao-enviar.md`.

---

# v1.2.980-mural-ml

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API, 07/12).
Mural do Mercado Livre no escritório (painel 1.37.0): rota só leitura `/agent/monitor/ml/mural` com cache de 10 min (reputação, anúncios por status, perguntas sem resposta só em número). Sem build de site. Registro: `docs/versoes/2026-12-07-v1.2.980-mural-ml.md`.

---

# v1.2.979-preco-marca-ml

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API, 07/12).
Equipe de anúncios do ML: custos em lote com cache (o Paulo testa até 10 preços), atributos de compatibilidade na categoria e `original` na base. Sem build de site. Registro: `docs/versoes/2026-12-07-v1.2.979-preco-marca-ml.md`.

---

# v1.2.978-validate-family-name

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API, 07/12).
Validar da equipe de anúncios do ML com `family_name` na conta do modelo novo (antes: `body.required_fields`). Sem build de site. Registro: `docs/versoes/2026-12-07-v1.2.978-validate-family-name.md`.

---

# v1.2.977-referencia-ml

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API, 07/12).
Referência de mercado da equipe de anúncios do ML sem a busca pública (403): catálogo e mais vendidos; sem preço → 200 com aviso (antes 502). Sem build de site. Registro: `docs/versoes/2026-12-07-v1.2.977-referencia-ml.md`.

---

# v1.2.976-equipe-anuncios-ml

Data: 07/12/2026. Branch: `main`. Status: **publicada** (API, 07/12 ~08h20).
Equipe de anúncios do ML, Parte A (só rascunho): rotas do monitor `/agent/monitor/ml/*` (candidatos, base, categoria, referência, custos, validar). Só GET e `/items/validate`; nunca publica. Sem celular, tablet, IMEI e sem custo >= preço. Sem build de site. Registro: `docs/versoes/2026-12-07-v1.2.976-equipe-anuncios-ml.md`.

---

# v1.2.975-agentes-ajustar-parcelas

Data: 06/12/2026. Branch: `main`. Status: **publicada** (API + n8n, 06/12 ~19h40).
`agentes ajustar <n>: <pedido>` no grupo de admin: o agente do painel refaz a proposta com o pedido do dono (API + n8n agent-commands-v3). Rota de produtos do monitor com parcelas 1x a 12x pela tabela da maquininha (regra do PDV). Sem build de site. Registro: `docs/versoes/2026-12-06-v1.2.975-agentes-ajustar-parcelas.md`.

---

# v1.2.974-ficha-cadastral

Data: 06/12/2026. Branch: `main`. Status: **publicada** (site, 06/12 ~14h20).
Ficha cadastral da empresa no admin (Dados da empresa): escolha dos dados, financeiro sempre desmarcado, texto do WhatsApp e PDF com a logomarca. Só front; API não mudou. Registro: `docs/versoes/2026-12-06-v1.2.974-ficha-cadastral.md`.

---

# v1.2.973-lembrete-parcela-ligado

Data: 06/12/2026. Branch: `main`. Status: **publicada** (API, 06/12 ~11h30).
Envio de verdade do lembrete de parcela **LIGADO**: o cron-dispatcher passa `dryRun: false` (só 08h–19h59 de Recife). Rota manual continua simulando por padrão; nenhum outro cron mudou. Antes de ligar: 0 lembretes pendentes. Registro: `docs/versoes/2026-12-06-v1.2.973-lembrete-parcela-ligado.md`.

---

# v1.2.972-pix-parcela-sem-taxa

Data: 06/12/2026. Branch: `main`. Status: **publicada** (API + site, 06/12).
Pix da parcela do crediário sem taxa para o cliente (a loja absorve); cartão continua com a taxa do Mercado Pago. O lembrete não reaproveita checkout Pix com taxa. Portal do cliente com o texto novo. Registro: `docs/versoes/2026-12-06-v1.2.972-pix-parcela-sem-taxa.md`.

---

# v1.2.971-vendas-dia-lembrete-3x

Data: 06/12/2026. Branch: `main`. Status: **publicada** (API + site, 06/12).
Rota só de leitura `GET /agent/monitor/sales-today`: vendas pagas do dia por canal, sem dado de cliente (loja só à vista; `loja_parcelas` sem baixa manual). Lembrete de parcela em 3 avisos (3 dias antes, no dia, 3 dias depois), só 08h–19h59 de Recife, cancelado em todos os caminhos de pagamento, texto novo e link Pix. **Envio continua desligado (dryRun: true).** Registro: `docs/versoes/2026-12-06-v1.2.971-vendas-dia-lembrete-3x.md`.

---

# v1.2.970-codigo-separacao

Data: 05/12/2026. Branch: `main`. Status: **publicada** (agente de impressão no CCE, 05/12).
Código curto de separação por canal (SM/SG/ML/TK), grande no topo do comprovante de conferência e da via da ZJ, e carimbado na etiqueta de envio (30×9 ou 25×8 mm, só em espaço branco, fora da zona do destinatário). Registro em `scripts/codigos-separacao.json` (fora do git). Registro: `docs/versoes/2026-12-05-v1.2.970-codigo-separacao.md`.

---

# v1.2.969-divisor-separado

Data: 05/12/2026. Branch: `main`. Status: **publicada** (API, 05/12 ~10h50).
O divisor dos grupos vem numa mensagem só dele, ~1 s depois do aviso; o aviso não leva mais o divisor. Divisor só sai se o aviso foi enviado; se falhar, só log. Vale para Marta, Estela, Miguel, celulares→Bling e alertas do monitor. Clara continua guardando o aviso principal. Registro: `docs/versoes/2026-12-05-v1.2.969-divisor-separado.md`.

---

# v1.2.968-avisos-organizados

Data: 05/12/2026. Branch: `main`. Status: **publicada** (API, 05/12 ~10h05).
Avisos dos agentes nos grupos no layout aprovado: cabeçalho e linha em branco, um dado por linha, linha em branco entre blocos e itens; link do produto só na venda nova (a etiqueta não repete o link); prévia do link mantida. Registro: `docs/versoes/2026-12-05-v1.2.968-avisos-organizados.md`.

---

# v1.2.967-payjoy-link-separado

Data: 04/12/2026. Branch: `main`. Status: **publicada** (n8n ~17h47 + API ~18h, 04/12).
Link da PayJoy numa mensagem só dele, logo depois do 'Claro! 😊 / …pelo link abaixo: 👇', nos 3 caminhos (n8n, ~17h47 de 04/12). Lembretes da PayJoy (conferir a análise e nova análise em 15 dias) em linhas curtas (API). Registro: `docs/versoes/2026-12-04-v1.2.967-payjoy-link-separado.md`.

---

# v1.2.966-zj-ordem-pedacos

Data: 04/12/2026. Branch: `main`. Status: **publicada** (agente de impressão no CCE, 04/12).
ZJ-9200: com DIRECTION 1 (impressão girada), os pedaços de uma via longa passam a ser enviados do último para o primeiro, para a via sair na ordem certa no papel (na v1.2.963 a via do PDV 6193AFCD saiu invertida). Teste prova a ordem física nas duas direções. Registro: `docs/versoes/2026-12-04-v1.2.966-zj-ordem-pedacos.md`.

---

# v1.2.965-payjoy-sem-outra-loja

Data: 04/12/2026. Branch: `main`. Status: **publicada** (n8n, 04/12 ~17h14; registro ~17h25).
Texto do link da PayJoy sem 'Se a página mostrar outra loja, fale comigo antes de prosseguir.' (com o link novo a página não mostra a loja). Pedido do print e cálculo da entrada em linhas separadas. Aplicado no n8n em 04/12 ~17h14 locais, fluxo 27afc412…. Registro: `docs/versoes/2026-12-04-v1.2.965-payjoy-sem-outra-loja.md`.

---

# v1.2.964-bot-imagens

Data: 04/12/2026. Branch: `main`. Status: **publicada** (n8n, 04/12 ~15h48; registro ~16h).
O robô passa a analisar todas as imagens dos clientes (gpt-6-luna). Foto ou anúncio de celular ou produto vira busca normal (orçamento, equivalente, esgotado). Comprovante de pagamento recebe resposta curta, vai para atendente e gera aviso no grupo 💬 Atendimento com valor, data e nome, sem nunca confirmar o pagamento. Foto de defeito vai para atendente. Figurinha ou imagem sem relação recebe resposta curta. O print da PayJoy segue o fluxo atual. Se a visão falhar, volta a pergunta antiga. Custo ~US$ 0,0001 por imagem. Aplicado no n8n em 04/12 ~15h48 locais, fluxo 2e560c15…, gate 210/0. Registro: `docs/versoes/2026-12-04-v1.2.964-bot-imagens.md`.

---

# v1.2.963-comprovante-conferencia

Data: 04/12/2026. Branch: `main`. Status: **publicada** (agente de impressão no CCE, 04/12).
Comprovante de conferência dos marketplaces: letras maiores, QR de ~46 mm embaixo (lido a 203 dpi), 'Embalado por' + data/hora; contínuo na bobina de 80 mm da Comprovante, sem redução; mesmo modelo na via de marketplace da ZJ-9200 (QR ~42 mm), enviada em trabalhos pequenos um de cada vez porque a ZJ trava com trabalho grande. Testado nas duas em 04/12. Registro: `docs/versoes/2026-12-04-v1.2.963-comprovante-conferencia.md`.

---

# v1.2.962-payjoy-link-novo

Data: 04/12/2026. Branch: `main`. Status: **publicada** (API + site, 04/12 ~12h25).
PayJoy: link de análise trocado para o novo (www.payjoy.com/br/pfsh-valueprop…), no banco (configuração do robô, valendo desde 04/12 ~11h33) e no padrão da API e do admin. Regressão garante o link inteiro numa linha. Gate 205/205. Registro: `docs/versoes/2026-12-04-v1.2.962-payjoy-link-novo.md`.

---

# v1.2.961-estoque-anuncios-todas-lojas

Data: 04/12/2026. Branch: `main`. Status: **publicada** (API, 04/12 ~11h30; 1ª rodada com correção 11h39→12h16).
Estoque dos anúncios: o Miguel confere todas as lojas conectadas (novas entram sozinhas) e a correção automática reenvia o estoque dos anúncios ligados e baixa até o Bling os anúncios Shopee sem vínculo, a cada rodada (6 h), com travas. Corrigido o KA-1097 na Shopee da Gláucia (8→0). Registro: `docs/versoes/2026-12-04-v1.2.961-estoque-anuncios-todas-lojas.md`.

---

# v1.2.960-bot-modelo-equivalente

Data: 04/12/2026. Branch: `main`. Status: **publicada** (n8n, 04/12 ~11h04; registro ~11h20).
Robô: quem pede 'A17 Pro Max' (Hotwav) recebe o aviso de que não trabalhamos com ele e o orçamento do equivalente, o Oukitel C17 Plus; se esgotado, diz só que está esgotado e mostra o que temos. Tabela 'modelo pedido → modelo nosso' no topo do nó Vendas - Preparar Busca (MODEL_ALIASES_V1). Corrigido: 'tem o C17 Plus?' não achava o aparelho (Oukitel fora da lista de marcas). Aplicado no n8n em 04/12 ~11h04 locais, fluxo e1c881b4…, gate 204/204. Registro: `docs/versoes/2026-12-04-v1.2.960-bot-modelo-equivalente.md`.

---

# v1.2.959-bot-faixa-de-preco

Data: 03/12/2026. Branch: `main`. Status: **publicada** (n8n, 03/12 ~20h56; registro ~21h10).
Robô: pedido por faixa de preço ('até 750') sem nada disponível na faixa não chama mais atendente; avisa que nessa faixa não tem no momento e mostra os 3 celulares mais em conta em estoque, com Pix e cartão. Com celular na faixa, lista só os da faixa. Aplicado no n8n em 03/12 ~20h56 locais, fluxo 18adf392…, gate 201/201. Registro: `docs/versoes/2026-12-03-v1.2.959-bot-faixa-de-preco.md`.

---

# v1.2.958-lembrete-gostou

Data: 03/12/2026. Branch: `main`. Status: **publicada** (API, 03/12 ~20h40).
Lembrete de 10 min ao cliente: 'Gostou de algum dos modelos? Está procurando algum em especial? Me diz que eu te ajudo a escolher.' Registro: `docs/versoes/2026-12-03-v1.2.958-lembrete-gostou.md`.

---

# v1.2.957-shopee-refresh-safe

Data: 03/12/2026. Branch: `main`. Status: **publicada** (API, 03/12 ~19h15).
Shopee: a ação de renovar token não devolve mais o access_token; responde só sucesso e as datas de vencimento. Registro: `docs/versoes/2026-12-03-v1.2.957-shopee-refresh-safe.md`.

---

# v1.2.956-shopee-tokens

Data: 03/12/2026. Branch: `main`. Status: **publicada** (API + site, 03/12 ~18h20).
Shopee: tokens renovados sozinhos a cada ~3 h, com trava por loja (MV e Gláucia). Vencimentos (token, autorização da loja, Partner Key 17/03/2027) no admin e avisos da Marta no grupo 🛒 Marketplaces 30/7/1 dia antes e na hora se a renovação falhar. Chat da Shopee desligado (410), API fechada desde 2024. Registro: `docs/versoes/2026-12-03-v1.2.956-shopee-tokens.md`.

---

# v1.2.955-bot-produto-em-foco

Data: 03/12/2026. Branch: `main`. Status: **publicada** (n8n, 03/12 ~14h34; registro ~14h45).
Robô: 'esse modelo', garantia, versão e Anatel usam o último produto enviado, sem pedir marca e modelo de novo. Versão Global vem do cadastro. Anatel: 'todos os nossos celulares são homologados'. 'O cel é esse' herda a memória do produto. Pergunta repetida não fica mais sem resposta. Sem saudação dupla. Aplicado no n8n em 03/12 ~14h34 locais, fluxo 08a95260…, gate 199/199. Registro: `docs/versoes/2026-12-03-v1.2.955-bot-produto-em-foco.md`.

---

# v1.2.954-texto-curto

Data: 03/12/2026. Branch: `main`. Status: **publicada** (API, 03/12).
Clara mostra o sucesso na 1ª linha ('✅ Pronto: #N recusada/aprovada'), sem linhas que soam como erro; falha real começa com ⚠️ e diz o que fazer. Avisos ao grupo ficam guardados para o resumo da proposta. Avisos dos agentes (Clara, Estela, Miguel, Marta) e textos fixos ao cliente (lembrete de 10 min, handoff) com uma ideia por linha (texto-curto-v1). Registro: `docs/versoes/2026-12-03-v1.2.954-texto-curto.md`.

---

# v1.2.953-bot-esgotado-e-linhas-curtas

Data: 03/12/2026. Branch: `main`. Status: **publicada** (n8n, 03/12 ~13h11; registro ~13h20).
Robô: modelo esgotado em todas as variações aparece só como 'está esgotado' (ou 'não temos', se nem existe), sem memória, cor ou preço dele. 'C85 é o pro?' confere no catálogo se o Pro existe. Toda resposta sai com uma ideia por linha (o Dividir quebra parágrafos por frase sem mexer em orçamento, números e links; regra também nos prompts da IA). Aplicado no n8n em 03/12 ~13h11 locais, fluxo b8cc7aad…, gate 193/193. Registro: `docs/versoes/2026-12-03-v1.2.953-bot-esgotado-e-linhas-curtas.md`.

---

# v1.2.952-bot-variante-pro

Data: 03/12/2026. Branch: `main`. Status: **publicada** (n8n, 03/12 ~12h47; registro ~13h).
Robô: pergunta pela variante (Pro, Plus, Max…) não é mais respondida com o modelo comum. 'C85 é o pro?' com só o C85 5G em estoque responde que não temos o C85 Pro e mostra o C85 5G, sem 'Temos sim'. Busca pelo C85 Pro avisa que está esgotado antes do orçamento do C85 5G. Aplicado no n8n em 03/12 ~12h47 locais, fluxo df255cc8…, gate 188/188. Registro: `docs/versoes/2026-12-03-v1.2.952-bot-variante-pro.md`.

---

# v1.2.951-bot-espera-em-fatias

Data: 03/12/2026. Branch: `main`. Status: **publicada** (n8n, 03/12 ~11h28; registro ~12h).
Robô: a espera para não intercalar respostas agora é feita em 2 fatias de até 40 s (o nó Code tem limite de 60 s, e a espera de até 200 s derrubava a resposta: 'Task execution timed out', 5 execuções em 03/12). Saudação repetida não derruba mais a resposta inteira. 'Não precisa' ou 'pode parar' param a lista em andamento. Aplicado no n8n em 03/12 ~11h28 locais, fluxo b6c686b1…, gate 186/186. Registro: `docs/versoes/2026-12-03-v1.2.951-bot-espera-em-fatias.md`.

---

# v1.2.950-clara-explica

Data: 02/12/2026. Branch: `main`. Status: **publicada** (API, 02/12 ~18h48).
Clara dos Comandos explica o porquê (clara-explica-v1): toda resposta diz o que ela entendeu (com as palavras do dono), de onde tirou o número ou o cliente, um resumo de 1 linha da proposta e o efeito da ação. O motivo da recusa só é registrado quando o dono escreve um. Mensagem solta do número do robô não vira mais contexto. Clara ligada (saiu do ensaio) em 02/12 às 18:21. Registro: `docs/versoes/2026-12-02-v1.2.950-clara-explica.md`.

---

# v1.2.949-bot-termina-envio-e-responde

Data: 02/12/2026. Branch: `main`. Status: **publicada** (n8n, 02/12 ~17h50; registro ~17h58).
Robô: envio de lista ou indicação em andamento termina inteiro, com o vídeo da indicação; a pergunta que chegou no meio espera e é respondida em seguida. Modelo que não temos, pedido de novo logo depois da lista 'não encontrei', recebe resposta curta sem repetir a lista (antes a resposta repetida era descartada e a pergunta ficava sem resposta). Aplicado no n8n em 02/12 ~17h50 locais, fluxo a38e47d3…, gate 182/182. Registro: `docs/versoes/2026-12-02-v1.2.949-bot-termina-envio-e-responde.md`.

---

# v1.2.948-bot-familia-revenda-uma-conversa

Data: 02/12/2026. Branch: `main`. Status: **publicada** (n8n, 02/12 ~16h25 e ~17h06; registro ~17h20).
Robô: pedido de linha/família (redmi note, redimi, poco, realme…) lista toda a linha em estoque com preço à vista; 'todos os modelos' continua na família pedida; pedido genérico de modelos + valores manda a lista em vez de chamar atendente. 'Vou vender um agora' (revendedor) não recebe mais 'não compramos usados', que só sai quando o cliente oferece o aparelho dele. Uma conversa por vez: pergunta no meio da lista espera a lista acabar e não se mistura com indicação, fotos ou vídeo. Aplicado no n8n em 02/12 (~16h25 e ~17h06 locais). Gate 181/181. Observação: o source_node de 'Controle Bot - Registrar Saida' agora pode ter o sufixo ' [resto N lista L]'. Registro: `docs/versoes/2026-12-02-v1.2.948-bot-familia-revenda-uma-conversa.md`.

---

# v1.2.947-clara-comandos

Data: 02/12/2026. Branch: `main`. Status: **publicada** (API + Evolution, 02/12 ~16h50).
Clara dos Comandos (clara-comandos-v1), em modo ensaio: o dono pede nos grupos do MdV e a Clara diz o que faria (responder cliente, aprovar/recusar proposta, pausar/reativar robô, anotar pedido). Mensagens de grupo não vão mais ao n8n; Evolution entrega os grupos (groupsIgnore=false). Registro: `docs/versoes/2026-12-02-v1.2.947-clara-comandos.md`.

---

# v1.2.946-propostas-estoque

Data: 02/12/2026. Branch: `main`. Status: **publicada** (API, 02/12 ~16h23).
Estela e Miguel ligados ao Antônio: propostas de correção de estoque na aba Aprovar do painel; rota de aplicar só com aprovação registrada (lista fechada, idempotente, histórico com antes/depois; caixa pede confirmação a mais). Registro: `docs/versoes/2026-12-02-v1.2.946-propostas-estoque.md`.

---

# v1.2.945-agentes-identificados

Data: 02/12/2026. Branch: `main`. Status: **publicada** (API, 02/12 ~16h06).
Toda mensagem de agente nos grupos começa com o nome de quem manda (Marta, Estela, Miguel, Sincronização de celulares). Registro: `docs/versoes/2026-12-02-v1.2.945-agentes-identificados.md`.

---

# v1.2.944-admin-senha-preservada

Data: 02/12/2026. Branch: `main`. Status: **publicada** (API, 02/12 ~15h00).
Login do admin: a senha não volta mais para a do .env a cada reinício da API; o bootstrap só cria o login quando ele não existe. Registro: `docs/versoes/2026-12-02-v1.2.944-admin-senha-preservada.md`.

---

# v1.2.943-miguel-do-mercado

Data: 02/12/2026. Branch: `main`. Status: **publicada** (API + site, 02/12 ~14h30).
Miguel do Mercado: confere o estoque dos anúncios (Shopee MV, Shopee G, Mercado Livre, TikTok) contra o estoque certo e o Bling; mostra na aba Anúncios da Auditoria de estoque. Avisos no grupo desligados até o dono ligar. Fase 1: só lê e propõe. Registro: `docs/versoes/2026-12-02-v1.2.943-miguel-do-mercado.md`.

---

# v1.2.942-avisos-nos-grupos

Data: 02/12/2026. Branch: `main`. Status: **publicada** (API, 02/12 ~13h55).
agent-groups-v1: avisos dos agentes do servidor de casa nos grupos do setor (💬 Atendimento do robô MdV e 🛠️ Sistema MdV), segurança também no privado; grupo sem jid ou com falha cai no privado. Registro: `docs/versoes/2026-12-02-v1.2.942-avisos-nos-grupos.md`.

---

# v1.2.941-relatorio-agentes

Data: 02/12/2026. Branch: `main`. Status: **publicada** (API, 02/12 ~12h57).
Relatório diário dos agentes: rota só leitura /agent/monitor/agents-report (Marta: vendas por canal, etiquetas, Bling não repassado; Estela: números do dia do auditor). Registro: `docs/versoes/2026-12-02-v1.2.941-relatorio-agentes.md`.

---

# v1.2.940-estela-do-estoque

Data: 02/12/2026. Branch: `main`. Status: **publicada** (API + site + nginx, 02/12 ~12h50).
Estela do Estoque: auditor de estoque (vendas, saídas, aparelhos/IMEI e Bling) com divergências, prova e correção proposta na tela Auditoria de estoque e CSV de contagem dos celulares. Fase 1: só enxerga e propõe. Grupo do WhatsApp ainda não criado. Registro: `docs/versoes/2026-12-02-v1.2.940-estela-do-estoque.md`.

---

# v1.2.939-baixa-celular-mdv

Data: 02/12/2026. Branch: `main`. Status: **publicada** (API + site, 02/12 ~12h45).
Baixa administrativa de celular grava só no MdV (written_off, com quem fez e o motivo no histórico), sem Bling; produto comum continua indo primeiro ao Bling; devolução não manda mais entrada de celular ao Bling. Registro: `docs/versoes/2026-12-02-v1.2.939-baixa-celular-mdv.md`.

---

# v1.2.938-celular-bling-simulacao

Data: 02/12/2026. Branch: `main`. Status: **publicada** (API, 02/12 ~12h38; em simulação).
Celulares: o MdV passa a ser a fonte do saldo no Bling (balanço pelos aparelhos, fila com novas tentativas, conferência a cada hora); o webhook do Bling não mexe mais no estoque de celular do MdV. Em simulação; liga com MDV_PHONE_BLING_SYNC=live. Registro: `docs/versoes/2026-12-02-v1.2.938-celular-bling-simulacao.md`.

---

# v1.2.937-pdv-venda-duplicada

Data: 02/12/2026. Branch: `main`. Status: **publicada** (API + site, 02/12 ~12h30).
PDV não cria venda duplicada: trava do botão + chave por carrinho, API devolve a venda já criada, mesmo aparelho não entra em duas vendas pagas, aviso de venda parecida; celular não vai mais ao Bling pelo PDV. Registro: `docs/versoes/2026-12-02-v1.2.937-pdv-venda-duplicada.md`.

---

# v1.2.936-bot-lista-memoria-todas-marcas

Data: 02/12/2026. Branch: `main`. Status: **publicada** (n8n, 02/12 ~11h48).
Pedido de lista com memória e modelo traz também os outros celulares com a mesma memória (ex.: Realme 14 5G 12/512). Registro: `docs/versoes/2026-12-02-v1.2.936-bot-lista-memoria-todas-marcas.md`.

---

# v1.2.935-bot-print-com-legenda

Data: 01/12/2026. Branch: `main`. Status: **publicada** (n8n, 01/12 ~15h27).
Print da PayJoy com legenda numa rajada também chega ao leitor do print. Registro: `docs/versoes/2026-12-01-v1.2.935-bot-print-com-legenda.md`.

---

# v1.2.934-bot-memoria-boa

Data: 01/12/2026. Branch: `main`. Status: **publicada** (n8n, 01/12 ~15h21).
"Memória boa" lista só as versões com a maior RAM ou o maior armazenamento em estoque. Registro: `docs/versoes/2026-12-01-v1.2.934-bot-memoria-boa.md`.

---

# v1.2.933-bot-boleto-precos

Data: 01/12/2026. Branch: `main`. Status: **publicada** (n8n, 01/12 ~15h08).
"Esses preços são no boleto" → lista é PIX à vista/cartão 12x; boleto só pela PayJoy; oferece o link. Registro: `docs/versoes/2026-12-01-v1.2.933-bot-boleto-precos.md`.

---

# v1.2.932-bot-endereco-loja

Data: 01/12/2026. Branch: `main`. Status: **publicada** (n8n, 01/12 ~15h04).
Pergunta de onde fica a loja sempre recebe o endereço real e o link do Maps, mesmo misturada com outra. Registro: `docs/versoes/2026-12-01-v1.2.932-bot-endereco-loja.md`.

---

# v1.2.931-bot-marcar-pergunta

Data: 01/12/2026. Branch: `main`. Status: **publicada** (n8n, 01/12 ~14h59).
Na rajada o robô marca a primeira pergunta de verdade, nunca mensagem curta sem conteúdo. Registro: `docs/versoes/2026-12-01-v1.2.931-bot-marcar-pergunta.md`.

---

# v1.2.930-bot-print-uma-vez

Data: 01/12/2026. Branch: `main`. Status: **publicada** (n8n, 01/12 ~14h54).
Robô não pede o print da PayJoy de novo; imagem ilegível → avisa uma vez e pede os valores por texto. Registro: `docs/versoes/2026-12-01-v1.2.930-bot-print-uma-vez.md`.

---

# v1.2.929-bot-print-rajada

Data: 01/12/2026. Branch: `main`. Status: **publicada** (n8n, 01/12 ~14h47).
Print da PayJoy mandado junto com um texto (rajada) não se perde mais: a execução da imagem responde e junta os textos. Registro: `docs/versoes/2026-12-01-v1.2.929-bot-print-rajada.md`.

---

# v1.2.928-bot-video-variacao

Data: 01/12/2026. Branch: `main`. Status: **publicada** (n8n, 01/12 ~13h39).
Vídeo na foto de celular específico vem também de outra variação do mesmo modelo, como na página do produto (ex.: Redmi 15C). Registro: `docs/versoes/2026-12-01-v1.2.928-bot-video-variacao.md`.

---

# v1.2.927-bot-foto-video

Data: 01/12/2026. Branch: `main`. Status: **publicada** (n8n, 01/12 ~13h25).
Foto de um celular específico manda também o vídeo (se existir); ficha técnica/fotos sem repetir; fechamento pergunta se é aquele modelo ou outro da lista. Registro: `docs/versoes/2026-12-01-v1.2.927-bot-foto-video.md`.

---

# v1.2.926-bot-marcar-mensagem

Data: 01/12/2026. Branch: `main`. Status: **publicada** (n8n, 01/12 ~13h10).
Robô responde marcando a mensagem do cliente só quando precisa (mais de uma mensagem, ou escreveu no meio do envio). Registro: `docs/versoes/2026-12-01-v1.2.926-bot-marcar-mensagem.md`.

---

# v1.2.925-bot-orcamento

Data: 01/12/2026. Branch: `main`. Status: **publicada** (n8n, 01/12 ~12h43).
Robô entende teto de preço ("abaixo dos 1.000", "até 1.000") e lista os celulares do mais barato dentro do teto em vez de chamar atendente. Registro: `docs/versoes/2026-12-01-v1.2.925-bot-orcamento.md`.

---

# v1.2.924-zj-vias-extras

Data: 01/12/2026. Branch: `main`. Status: **publicada** (API + serviço no CCE).
ZJ-9200 complementar: via extra automática de cada venda (PDV, site, marketplaces) e abertura/fechamento de caixa; rota só de leitura `/print/receipt-feed`. Comprovante do Lenovo sem mudança. Registro: `docs/versoes/2026-12-01-v1.2.924-zj-vias-extras.md`.

---

# v1.2.923-zj9200-papel

Data: 01/12/2026. Branch: `main`. Status: **publicada** (agente de impressão no CCE).
ZJiang ZJ-9200 no CCE com driver próprio TSPL, papel ativo/perfis de papel e lista "o que sai em cada impressora"; comprovantes dos marketplaces saem nela. Registro: `docs/versoes/2026-12-01-v1.2.923-zj9200-papel.md`.

---

# v1.2.922-shopee-pular-marca

Data: 29/11/2026. Branch: `main`. Status: **publicada** (API + site, 29/11 ~15h20).
Shopee: "Pular este produto" no envio em massa e busca da marca do produto de volta; testes da Shopee 139/139. Registro: `docs/versoes/2026-11-29-v1.2.922-shopee-pular-marca.md`.

---

# v1.2.921-testes-shopee-velhos

Data: 29/11/2026. Branch: `main`. Status: **publicada** (só repositório).
Removidos 4 testes da Shopee que liam arquivos apagados na migração. Registro: `docs/versoes/2026-11-29-v1.2.921-testes-shopee-velhos.md`.

---

# v1.2.920-divisor-grupo

Data: 29/11/2026. Branch: `main`. Status: **publicada** (API, 29/11 ~14h40).
Mensagens do grupo de vendas terminam com o divisor ----------------------------. Registro: `docs/versoes/2026-11-29-v1.2.920-divisor-grupo.md`.

---

# v1.2.919-auto-link-ptbr

Data: 28/11/2026. Branch: `main`. Status: **publicada** (API, 28/11 ~15h50).
Aviso "Anúncios ligados ao estoque" sempre em português; espera e tenta de novo no limite de requisições da Shopee. Registro: `docs/versoes/2026-11-28-v1.2.919-auto-link-ptbr.md`.

---

# v1.2.918-baixa-estoque

Data: 26/11/2026. Branch: `main`. Status: **publicada** (API + site + nginx, 26/11 ~20h10).
Baixa de estoque com saída no Bling (motivo e responsável nas observações). Registro: `docs/versoes/2026-11-26-v1.2.918-baixa-estoque.md`.

---

# v1.2.917-separador-comprovante

Data: 26/11/2026. Branch: `main`. Status: **publicada** (site, 26/11 ~17h15).
Comprovantes térmicos terminam com o separador "----------------------------"; agente TikTok lista impressoras do CUPS no CCE. Registro: `docs/versoes/2026-11-26-v1.2.917-separador-comprovante.md`.

---

# v1.2.916-cartao-lista

Data: 26/11/2026. Branch: `main`. Status: **publicada** (robô n8n, 26/11 ~16h14).
Respostas de cartão do robô em lista com emojis, sem cartão virtual nem pagamento por link. Registro: `docs/versoes/2026-11-26-v1.2.916-cartao-lista.md`.

---

# v1.2.915-cartao-maquininha

Data: 26/11/2026. Branch: `main`. Status: **publicada** (robô n8n, 26/11 ~15h59).
Textos de cartão do robô: "na maquininha" e "não aceitamos cartão virtual". Registro: `docs/versoes/2026-11-26-v1.2.915-cartao-maquininha.md`.

---

# v1.2.914-robo-pergunta-do-aparelho

Data: 26/11/2026. Branch: `main`. Status: **publicada** (robô n8n, 26/11 ~15h50).
Robô responde RAM/versão do aparelho mostrado no card e juros do cartão, sem mandar a lista. Registro: `docs/versoes/2026-11-26-v1.2.914-robo-pergunta-do-aparelho.md`.

---

# v1.2.913-robo-video-leve

Data: 26/11/2026. Branch: `main`. Status: **publicada** (robô n8n, 26/11 ~15h35).
Robô volta a responder rápido depois de mandar vídeo e não repete lista/indicação em respostas paralelas. Registro: `docs/versoes/2026-11-26-v1.2.913-robo-video-leve.md`.

---

# v1.2.912-kit-herda-video

Data: 26/11/2026. Branch: `main`. Status: **publicada** (API, 26/11 ~15h05).
Kit de um produto só herda o vídeo do produto automaticamente. Registro: `docs/versoes/2026-11-26-v1.2.912-kit-herda-video.md`.

---

# v1.2.911-video-sku-minusculas

Data: 26/11/2026. Branch: `main`. Status: **publicada** (API, 26/11 ~14h45).
Vídeos de SKU com minúsculas voltam a ser encontrados; auditoria dos 576 produtos sem vídeo. Registro: `docs/versoes/2026-11-26-v1.2.911-video-sku-minusculas.md`.

---

# v1.2.910-robo-rajada-sem-repeticao

Data: 26/11/2026. Branch: `main`. Status: **publicada** (robô n8n, 26/11 ~14h24).
Robô não repete a lista de celulares quando o cliente manda duas mensagens seguidas; 1.079 produtos ganharam o vídeo no cadastro. Registro: `docs/versoes/2026-11-26-v1.2.910-robo-rajada-sem-repeticao.md`.

---

# v1.2.909-video-no-produto

Data: 26/11/2026. Branch: `main`. Status: **publicada** (API, 26/11 ~14h25).
O vídeo enviado pelo admin passa a ficar ligado ao produto (`video_url`); o robô manda o vídeo depois da foto no "celular em foco". Registro: `docs/versoes/2026-11-26-v1.2.909-video-no-produto.md`.

---

# v1.2.908-video-cdn-purge

Data: 26/11/2026. Branch: `main`. Status: **publicada** (site + API, 26/11 ~11h51). Limpeza do cache do Cloudflare ativa (token no `.env` da API).
Trocar vídeo agora limpa o cache do Cloudflare: o site mostra o vídeo novo em segundos, não 4h depois. Registro: `docs/versoes/2026-11-26-v1.2.908-video-cdn-purge.md`.

---

# v1.2.907-video-variacao-f5

Data: 26/11/2026. Branch: `main`. Status: **publicada** (site, 26/11 ~11h38).
Página do Produto: o vídeo enviado pela variação não some mais ao dar F5. Registro: `docs/versoes/2026-11-26-v1.2.907-video-variacao-f5.md`.

---

# v1.2.906-video-variacao

Data: 26/11/2026. Branch: `main`. Status: **publicada** (site, 26/11 ~11h27).
Página do Produto: cada variação ganhou o botão de vídeo (enviar, ver e trocar). O vídeo é sempre gravado como `<SKU>.mp4`, mesmo se o arquivo vier com outro nome. Registro: `docs/versoes/2026-11-26-v1.2.906-video-variacao.md`.

---

# v1.2.905-locais-familia

Data: 25/11/2026. Branch: `main`. Status: **publicada** (site `20261125-104641-v1-2-905-locais-familia`). API sem mudança.
Locais de estoque na família mostram cada variação; locais de 308 produtos acertados pelo Bling. Registro: `docs/versoes/2026-11-25-v1.2.905-locais-familia.md`.

---

# v1.2.904-layout-celular

Data: 24/11/2026. Branch: `main`. Status: **publicada** (site `20261124-154723-v1-2-904-layout-celular`). API e robô sem mudança nesta versão.
Painel no celular: tabelas rolam, títulos quebram linha, Config. do Catálogo não quebra. Registro: `docs/versoes/2026-11-24-v1.2.904-layout-celular.md`.

---

# v1.2.903-celular-em-foco

Data: 24/11/2026. Branch: `main`. Status: **publicada** (API + site `20261124-144701-v1-2-903-celular-em-foco` + robô).
Estrela no card escolhe o celular em foco; a lista do robô fecha indicando ele. Registro: `docs/versoes/2026-11-24-v1.2.903-celular-em-foco.md`.

---

# v1.2.902-vendas-celular

Data: 24/11/2026. Branch: `main`. Status: **publicada** (site, release `20261124-124831-v1-2-902-vendas-celular`). API e robô sem mudança nesta versão.
Página de vendas em cartões no celular. Registro: `docs/versoes/2026-11-24-v1.2.902-vendas-celular.md`.

---

# v1.2.901-medidas-fonte-unica

Data: 23/11/2026. Branch: `main`. Status: **publicada** (site, release `20261123-112305-v1-2-901-medidas-fonte-unica`; dados alinhados). Robô sem mudança.
Peso e medidas com uma fonte só (Especificações e seção de medidas gravam o mesmo lugar; modelo só preenche o que falta). Registro: `docs/versoes/2026-11-23-v1.2.901-medidas-fonte-unica.md`.

---

# v1.2.900-medidas-materiais

Data: 23/11/2026. Branch: `main`. Status: **publicada** (API + site, release `20261123-105143-v1-2-900-medidas-materiais`). Robô sem mudança.
Medidas da família valem para as variações; frete com peso/medida do próprio produto (kits); materiais do produto de volta. Registro: `docs/versoes/2026-11-23-v1.2.900-medidas-materiais.md`.

---

# v1.2.899-frete-tokens-servidor

Data: 23/11/2026. Branch: `main`. Status: **publicada** (API + site, release `20261123-102459-v1-2-899-frete-tokens`). Robô sem mudança.
Tokens do frete fora da leitura pública; cálculo com o token do servidor; etiqueta só admin. **Falta trocar os tokens nos painéis.** Registro: `docs/versoes/2026-11-23-v1.2.899-frete-tokens-servidor.md`.

---

# v1.2.898-frete-busca-produto

Data: 23/11/2026. Branch: `main`. Status: **publicada** (site, release `20261123-101359-v1-2-898-frete-busca`). API e robô sem mudança.
Calcular Frete acha produto por nome/SKU no servidor; transportadoras do Melhor Envio liberadas. Registro: `docs/versoes/2026-11-23-v1.2.898-frete-busca-produto.md`.

---

# v1.2.897-pix-taxa-certa

Data: 23/11/2026. Branch: `main`. Status: **publicada** (site, release `20261123-092734-v1-2-897-pix`). API e robô sem mudança.
PIX do orçamento compartilhado usava a taxa do crédito 1x (3,99%). Registro: `docs/versoes/2026-11-23-v1.2.897-pix-taxa-certa.md`.

---

# v1.2.896-modelo-esperando-emoji

Data: 22/11/2026. Branch: `main`. Status: **publicada** (robô n8n, 22/11 17h40). Site e API sem mudança.
Frase "Esse modelo acabou e estamos esperando chegar" com emojis (😕 💰 📸 💾 😊), pedido do dono. Prompt do Especialista - Vendas; backup `/root/n8n-backups/meta-attendance-2026-11-22T20-39-05-117Z-48638680.aes256gcm.json`.

---

# v1.2.895-modelo-esperando-chegar

Data: 22/11/2026. Branch: `main`. Status: **publicada** (robô n8n, 22/11 17h36). Site e API sem mudança.
Modelo fora da lista já enviada: "Esse modelo acabou e estamos esperando chegar…". Registro: `docs/versoes/2026-11-22-v1.2.895-modelo-esperando-chegar.md`.

---

# v1.2.894-cumprimento-meio-conversa

Data: 22/11/2026. Branch: `main`. Status: **publicada** (robô n8n, 22/11 17h15). Site e API sem mudança.
Cumprimento no meio da conversa vira resposta curta, sem repetir "Sou a Val". Registro: `docs/versoes/2026-11-22-v1.2.894-cumprimento-meio-conversa.md`.

---

# v1.2.893-entrega-hoje-motoboy

Data: 22/11/2026. Branch: `main`. Status: **publicada** (API + robô n8n, 22/11 17h10). Site sem mudança.
Entrega para hoje: robô avisa que vamos chamar um motoboy e o admin recebe aviso no WhatsApp. Registro: `docs/versoes/2026-11-22-v1.2.893-entrega-hoje-motoboy.md`.

---

# v1.2.892-horario-cidade-loja

Data: 22/11/2026. Branch: `main`. Status: **publicada** (robô n8n, 22/11 16h57). Site e API sem mudança.
Horário e cidade da loja respondidos sem repetir o endereço. Registro: `docs/versoes/2026-11-22-v1.2.892-horario-cidade-loja.md`.

---

# v1.2.891-codigo-modelo-lista-completa

Data: 22/11/2026. Branch: `main`. Status: **publicada** (robô n8n, 22/11 16h50). Site e API sem mudança.
Modelo achado pelo código ("redimi 80s" → Realme Note 80S); lista não é cortada por "?" no meio. Registro: `docs/versoes/2026-11-22-v1.2.891-codigo-modelo-lista-completa.md`.

---

# v1.2.890-trava-categoria-celulares

Data: 22/11/2026. Branch: `main`. Status: **publicada** (banco). Site, API e robô sem mudança.
Categoria principal Celulares não recebe produto (trigger). Registro: `docs/versoes/2026-11-22-v1.2.890-trava-categoria-celulares.md`.

---

# v1.2.889-comandos-curtos

Data: 22/11/2026. Branch: `main`. Status: **publicada** (API + robô n8n + painel do servidor 1.16.2). Site sem mudança.
Comandos curtos dos agentes ("17 aprovar") também pelo WhatsApp da loja; Redmi 15C 4/256 de volta à lista. Registro: `docs/versoes/2026-11-22-v1.2.889-comandos-curtos.md`.

---

# v1.2.888-loja-aberta-agora

Data: 22/11/2026. Branch: `main`. Status: **publicada** (robô n8n, 22/11 14h17). Site e API sem mudança.
Endereço avisa se a loja está fechada agora; "tô indo" não repete o endereço. Registro: `docs/versoes/2026-11-22-v1.2.888-loja-aberta-agora.md`.

---

# v1.2.887-payjoy-link-entregue

Data: 22/11/2026. Branch: `main`. Status: **publicada** (robô n8n, 22/11 13h29). Site e API sem mudança.
Link da PayJoy não entregue volta a ser reenviado; saudação sem nome grudado. Registro: `docs/versoes/2026-11-22-v1.2.887-payjoy-link-entregue.md`.

---

# v1.2.886-rajada-mensagens

Data: 22/11/2026. Branch: `main`. Status: **publicada** (robô n8n, 22/11 12h47). Site e API sem mudança.
Mensagens seguidas do cliente lidas juntas (espera 10 s). Registro: `docs/versoes/2026-11-22-v1.2.886-rajada-mensagens.md`.

---

# v1.2.885-saudacao-cortesia

Data: 22/11/2026. Branch: `main`. Status: **publicada** (robô n8n, 22/11 12h35). Site e API sem mudança.
Primeira resposta da conversa com "Bom dia/Boa tarde/Boa noite, Nome! Tudo bem? 😊". Registro: `docs/versoes/2026-11-22-v1.2.885-saudacao-cortesia.md`.

---

# v1.2.884-trava-emergencia

Data: 22/11/2026. Branch: `main`. Status: **publicada** (API). Site e robô sem mudança.
Trava de emergência dos agentes (destrava só com código no WhatsApp). Registro: `docs/versoes/2026-11-22-v1.2.884-trava-emergencia.md`.

---

# v1.2.883-monitor-variacao

Data: 22/11/2026. Branch: `main`. Status: **publicada** (API). Site e robô sem mudança.
Catálogo dos agentes com memória e cor de cada variação. Registro: `docs/versoes/2026-11-22-v1.2.883-monitor-variacao.md`.

---

# v1.2.882-biblioteca-erros

Data: 21/11/2026. Branch: `main`. Status: **publicada** (API). Site e robô sem mudança.
Biblioteca de erros do robô (erro + causa + correção) para os agentes do servidor de casa. Registro: `docs/versoes/2026-11-21-v1.2.882-biblioteca-erros.md`.

---

# v1.2.881-agentes-comandos-ia

Data: 21/11/2026. Branch: `main`. Status: **publicada** (API + robô n8n, 21/11 ~16h55). Site sem mudança.
Comandos "agentes ..." no WhatsApp do admin; rotas para os agentes de IA (conversa, catálogo), follow-up e fechamento aprovados. Registro: `docs/versoes/2026-11-21-v1.2.881-agentes-comandos-ia.md`.

---

# v1.2.880-bot-monitor-alertas

Data: 21/11/2026. Branch: `main`. Status: **publicada** (API). Site e robô sem mudança.
Alertas dos agentes do servidor de casa no WhatsApp dos admins, com freio. Registro: `docs/versoes/2026-11-21-v1.2.880-bot-monitor-alertas.md`.

---

# v1.2.879-bot-monitor-nomes

Data: 21/11/2026. Branch: `main`. Status: **publicada** (API). Site e robô sem mudança.
Monitor do robô: nome do perfil do WhatsApp para quem não tem cadastro; marcador de mídia não conta como repetição. Registro: `docs/versoes/2026-11-21-v1.2.879-bot-monitor-nomes.md`.

---

# v1.2.878-bot-monitor

Data: 21/11/2026. Branch: `main`. Status: **publicada** (API). Site e robô sem mudança.
API: rota só de leitura para os agentes de monitoramento do robô (painel do servidor de casa). Registro: `docs/versoes/2026-11-21-v1.2.878-bot-monitor.md`.

---

# v1.2.877-pdv-termo-garantia

Data: 21/11/2026. Branch: `main`. Status: **publicada** (site).
PDV: "Gerar Termo de Garantia" e o envio automático do termo no WhatsApp voltam a funcionar para celulares em "Smartphones"; sem termo, a tela avisa o motivo. Registro: `docs/versoes/2026-11-21-v1.2.877-pdv-termo-garantia.md`.

---

# v1.2.876-bot-garantia-handoff

Data: 21/11/2026. Branch: `main`. Status: **publicada** (robô n8n + API + dados, 21/11 ~11h10).
Robô: garantia/horário voltam a consultar a API, não fala por cima da equipe, lista não some com "bom dia". Marcas ligadas aos produtos. Registro: `docs/versoes/2026-11-21-v1.2.876-bot-garantia-handoff.md`.

---

# v1.2.875-sem-3dmv

Data: 19/11/2026. Branch: `main`. Status: **publicada** (site + API + nginx, 20/11 ~01h). Robô sem mudança.
Domínio antigo 3dmv fora do sistema; últimos restos do 3D; certificado do painel do servidor renovado. Registro: `docs/versoes/2026-11-19-v1.2.875-sem-3dmv.md`.

---

# v1.2.874-saida-3d-limpeza

Data: 19/11/2026. Branch: `main`. Status: **publicada** (repositório + limpeza na VPS, 20/11 ~01h). Site, API e robô sem mudança de comportamento.
Saída do 3D concluída (etapa 4 de 4). Registro: `docs/versoes/2026-11-19-v1.2.874-saida-3d-limpeza.md`.

---

# v1.2.873-saida-3d-dados

Data: 19/11/2026. Branch: `main`. Status: **publicada** (só banco, 20/11 00h40). Site, API e robô sem mudança de código.
Saída do 3D, etapa 3: tabelas `print3d_*` removidas com backup testado. Registro: `docs/versoes/2026-11-19-v1.2.873-saida-3d-dados.md`.

---

# v1.2.872-saida-3d-api

Data: 19/11/2026. Branch: `main`. Status: **publicada** (API + site, 19/11). Robô sem mudança.
Saída do 3D, etapa 2: a API do MdV não registra mais nada da loja 3D. Registro: `docs/versoes/2026-11-19-v1.2.872-saida-3d-api.md`.

---

# v1.2.871-saida-3d-site

Data: 19/11/2026. Branch: `main`. Status: **publicada** (site + nginx, 19/11). API e robô sem mudança.
Saída do 3D, etapa 1: no admin só os atalhos da G-CODE 3D; `/loja-3d` → 301 para gcode3d.com.br; cadastro sem 3D. Plano: `docs/planos/2026-11-19-saida-do-3d.md`. Registro: `docs/versoes/2026-11-19-v1.2.871-saida-3d-site.md`.

---

# v1.2.870-agente-custo-com-estoque

Data: 19/11/2026. Branch: `main`. Status: **publicada** (API, 19/11). Site e robô sem mudança.
Lista do agente de custo com `com_estoque=1` (só produtos com estoque). Registro: `docs/versoes/2026-11-19-v1.2.870-agente-custo-com-estoque.md`.

---

# v1.2.869-agente-custo-cascata

Data: 19/11/2026. Branch: `main`. Status: **publicada** (API, 19/11). Site e robô sem mudança.
Lista do agente de custo com cursor (`after`/`next`) para rodar em cascata sem repetir os pulados. Registro: `docs/versoes/2026-11-19-v1.2.869-agente-custo-cascata.md`.

---

# v1.2.868-agente-custo-bling

Data: 19/11/2026. Branch: `main`. Status: **publicada** (API, 19/11). Site e robô sem mudança.
Rotas do agente de custo do OpenBot: `GET /agent/cost/pending` e `POST /agent/cost/:id` (chave `MDV_AGENT_KEY`). Registro: `docs/versoes/2026-11-19-v1.2.868-agente-custo-bling.md`.

---

# v1.2.867-bot-retentativa-estado

Data: 18/11/2026. Branch: `main`. Status: **publicada** (robô n8n, 18/11). Site e API sem mudança.
Segunda mensagem do mesmo cliente não some mais sem resposta: a retentativa depois de conflito de estado grava contra a revisão nova. Registro: `docs/versoes/2026-11-18-v1.2.867-bot-retentativa-estado.md`.

---

# v1.2.866-aparelho-itens-de-fora

Data: 18/11/2026. Branch: `main`. Status: **publicada** (API, 18/11). Site segue a v1.2.865; robô segue a versão anterior.
Itens deixados de fora da 865: custo da entrada por foto uma vez só, venda antiga fechada conta como vendida e devolvida, transferência confere a empresa do produto. Registro: `docs/versoes/2026-11-18-v1.2.866-aparelho-itens-de-fora.md`.

---

# v1.2.865-ajustes-aparelho-devolucao

Data: 18/11/2026. Branch: `main`. Status: **publicada** (site + API, 18/11). Robô segue a versão anterior.
Ajustes pequenos da página do aparelho, do local do aparelho e da devolução de itens, deixados de lado nas versões 862 a 864. Registro: `docs/versoes/2026-11-18-v1.2.865-ajustes-aparelho-devolucao.md`.

---

# v1.2.864-devolucao-de-itens

Data: 18/11/2026. Branch: `main`. Status: **publicada** (site + API + nginx, 18/11). Robô segue a versão anterior.
Devolução de itens da venda (parcial ou total) com estorno documentado, recibo em PDF, comprovantes e recibo assinado para finalizar; caixa e lucro descontam o devolvido. Registro: `docs/versoes/2026-11-18-v1.2.864-devolucao-de-itens.md`.

---

# v1.2.863-local-do-aparelho

Data: 18/11/2026. Branch: `main`. Status: **publicada** (site + API + nginx, 18/11). Robô segue a versão anterior.
Aparelho com local de verdade: nasce no Depósito, volta para lá ao sair de venda, muda de lugar bipando o IMEI em "Transferir aparelhos"; saldo sem IMEI corrigido (Athomics zerado, Redmi 15 igual aos IMEIs). Registro: `docs/versoes/2026-11-18-v1.2.863-local-do-aparelho.md`.

---

# v1.2.862-pagina-do-aparelho

Data: 18/11/2026. Branch: `main`. Status: **publicada** (site + API + nginx, 18/11). Robô segue a versão anterior.
Página Aparelhos no admin: situação e linha do tempo de cada aparelho por IMEI/serial (entrada, vendas, cancelamentos, volta ao estoque, garantias), achando também IMEI antigo e aparelho apagado. Registro: `docs/versoes/2026-11-18-v1.2.862-pagina-do-aparelho.md`.

---

# v1.2.861-venda-cancelada-oculta-aparelho

Data: 18/11/2026. Branch: `main`. Status: **publicada** (API, 18/11). Site/robô seguem as versões anteriores.
Venda cancelada/estornada some dos dados de aparelho da cliente (IMEI mascarado, log e garantia ocultos); admin e diário do aparelho completos; caixa registra o cancelamento uma vez. Registro: `docs/versoes/2026-11-18-v1.2.861-venda-cancelada-oculta-aparelho.md`.

---

# v1.2.860-bling-nfe-baixa-automatica

Data: 17/11/2026. Branch: `main`. Status: **publicada** (API, 17/11 ~20:10 UTC). Site/robô seguem as versões anteriores.
NF-e autorizada que ficou sem estoque/contas no Bling (emissão automática falhou e a nota foi reenviada) recebe o lançamento automático, com aviso no WhatsApp dos admins. Registro: `docs/versoes/2026-11-17-v1.2.860-bling-nfe-baixa-automatica.md`.

---

# v1.2.859-bot-visita-mensagens-separadas

Data: 16/11/2026. Branch: `main`. Status: **publicada** (n8n, 16/11 23:37 UTC). Site/API seguem as versões anteriores.
Visita à loja / onde fica em mensagens separadas (endereço, localização, pergunta final). Registro: `docs/versoes/2026-11-16-v1.2.859-bot-visita-mensagens-separadas.md`.

---

# v1.2.858-api-historico-sem-emoji-partido

Data: 16/11/2026. Branch: `main`. Status: **publicada** (API, 16/11 ~19:36 UTC). Site/robô seguem as versões anteriores.
Histórico do bot sem emoji partido (a OpenAI rejeitava e o cliente recebia "Não consegui processar"). Registro: `docs/versoes/2026-11-16-v1.2.858-api-historico-sem-emoji-partido.md`.

---

# v1.2.857-deploy-reenvia-interrompidas

Data: 16/11/2026. Branch: `main`. Status: **publicada** (só script local de deploy). Robô/site/API seguem as versões anteriores.
Deploy do n8n reenvia sozinho as mensagens de cliente cortadas pelo restart. Registro: `docs/versoes/2026-11-16-v1.2.857-deploy-reenvia-interrompidas.md`.

---

# v1.2.856-bot-modelo-tablet-emoji

Data: 16/11/2026. Branch: `main`. Status: **publicada** (n8n, 16/11 12:08 UTC). Site/API seguem a versão anterior.
Pedido com "tablet"/"celular" no nome do modelo acha o produto; emoji solto logo depois não derruba a resposta nem gera outra. Registro: `docs/versoes/2026-11-16-v1.2.856-bot-modelo-tablet-emoji.md`.

---

# v1.2.855-bot-retirada-3-mensagens

Data: 14/11/2026. Branch: `main`. Status: **publicada** (n8n, 14/11 12:56 UTC). Site/API sem mudança.
Retirada na loja em 3 mensagens: combinado + horário; endereço; localização (pino nativo com address_lat/lng cadastrados, senão link do Maps — hoje sem coordenadas). Registro: `docs/versoes/2026-11-14-v1.2.855-bot-retirada-3-mensagens.md`.

---

# v1.2.854-status-sem-reenvio

Data: 13/11/2026. Branch: `main`. Escopo: API (Status do WhatsApp).
Conferência automática não reenvia Status aceito pelo WAHA (2xx) nem com leitura vazia; vira publicado sem confirmação/conferência manual. Caso: vídeo das 08:00 de 13/11 saiu 3x. Env `SOCIAL_STORY_WHATSAPP_MAX_ATTEMPTS=1` mantido. Registro: `docs/versoes/2026-11-13-v1.2.854-status-sem-reenvio.md`.

---

# v1.2.853-shopee-retry-ate-imprimir

Data: 13/11/2026. Branch: `main`. Escopo: agente de impressão Shopee no Lenovo; site/API sem mudança.
Erro em qualquer etapa (NF-e, envio, etiqueta, impressora, resumo) é tentado de novo a cada 5 min até imprimir; pedidos já preparados (PROCESSED) e não impressos voltam à fila; lista READY_TO_SHIP paginada. Caso: 2611136GM99E9B. Registro: `docs/versoes/2026-11-13-v1.2.853-shopee-retry-ate-imprimir.md`.

---

# v1.2.852-bot-card-de-venda

Data: 12/11/2026. Branch: `main`. Status: **publicada** (n8n, 12/11 20:20). Site/API seguem a v1.2.851.
Escolha de item da lista: foto com ficha (emojis) + chamada para venda 5 s depois; complemento após a escolha reenvia o card; "SIM" pergunta entrega grátis/retirada. Registro: `docs/versoes/2026-11-12-v1.2.852-bot-card-de-venda.md`.

---

# v1.2.851-status-id-collation

Data: 12/11/2026 (Brasília). Branch: `main`. Código: `922455f2`. Tag: `v1.2.851-status-id-collation`. API publicada seletivamente e reiniciada; site (manifesto): `/var/www/mdv-site/releases/20261112-140000-v1-2-851-status-id-collation`.

Envio e conferência passam a compartilhar a normalização de IDs WAHA/WPP, incluindo MsgKey aninhado e resultado bruto do engine. A tabela existente de conferência foi migrada para `utf8mb4_unicode_ci`, corrigindo o join. Entrega `8e768222…` e seu check marcados como publicados pela confirmação do operador, preservando duas tentativas e ID histórico nulo. Nenhum vídeo reenviado. Testes: 34/34, planejador aprovado e regressão reproduzida/corrigida no MySQL real. `.env` e credenciais preservados por hash. Registro: `docs/versoes/2026-11-12-v1.2.851-status-id-collation.md`.

---

# v1.2.850-bot-mais-em-conta

Data: 12/11/2026 (Brasília). Branch: `main`. Commit de código: `39fb17b`. Publicado no n8n; tag `v1.2.850-bot-mais-em-conta` enviada em `39fb17b2`. Escopo: robô do WhatsApp. Manifesto do site mantém esta versão principal.

"Qual celular mais em conta que você tem aí?" volta a listar os celulares do mais barato, no formato padrão. Gate 152/152; backup em `/root/n8n-backups/`. API e site da v1.2.849 publicados, conforme registro abaixo; workflow n8n preservado nesta entrega.

Registro: `docs/versoes/2026-11-12-v1.2.850-bot-mais-em-conta.md`.

---

# v1.2.849-status-conferir-reenviar

Data: 12/11/2026 (Brasília). Branch: `main`. Commit de código: `cf5aeeb`, contido em `ccb0d277`. Release VPS: `/var/www/mdv-site/releases/20261112-134000-v1-2-849-status-conferir-reenviar`. Escopo: API + frontend/admin + tabela nova + atualização isolada do WAHA de Status.

Status do WhatsApp: API completa publicada e reiniciada, tabela criada e rota protegida (401 sem token). Site publicado; WAHA atualizado de 2026.8.2 para 2026.10.1, mantendo WPP e sessão, sem QR; backup em `/root/backups/waha-status-2026-11-12T16-27-58-954Z/`. Testes 30/30. `.env` e credenciais preservados por hash. **Ressalvas:** reenvio (tentativa 2) teve HTTP 201, mas sem ID; leitura de Status retornou 200 e lista vazia, sem confirmação de publicação. A conferência automática encontrou `ER_CANT_AGGREGATE_2COLLATIONS`. Sem terceiro envio, edição de código ou schema nesta publicação.

Registro: `docs/versoes/2026-11-12-v1.2.849-status-conferir-reenviar.md`.

---

# v1.2.848-bot-payjoy-acima-aprovado

Data: 11/11/2026. Branch: `main`. Tag: `v1.2.848-bot-payjoy-acima-aprovado`. Código: `c3eaa196`. Site (manifesto): `/var/www/mdv-site/releases/20261111-173400-v1-2-848-payjoy-acima-aprovado`. API sem alteração.

Após aprovação PayJoy, pedir “mais caros” mostra apenas smartphones com total em 12x acima do aprovado. Cada item informa a entrada base acrescida da diferença; aprovado R$ 1.400/30% e total R$ 1.509,53 resulta em entrada R$ 529,53 (R$ 420 + R$ 109,53). A escolha mantém o fluxo atual e o cliente pode voltar aos aparelhos dentro da aprovação. Contexto vencido/incompleto pede confirmação. Testes: 22 focados e 152 do gate comercial. Registro: `docs/versoes/2026-11-11-v1.2.848-bot-payjoy-acima-aprovado.md`.

---

# v1.2.847-bot-payjoy-entrada-direta

Data: 11/11/2026. Branch: `main`. Tag: `v1.2.847-bot-payjoy-entrada-direta`. Código: `a55f33d3`. Workflow ativo `4f965fa0…`, backup criptografado e CAS; site (manifesto): `/var/www/mdv-site/releases/20261111-172000-v1-2-847-payjoy-entrada-direta`. API sem alteração.

A mensagem anterior à lista PayJoy termina em “Você precisa ter R$ 420,00 para a entrada.”. A pergunta antecipada foi removida; a pergunta depois da lista permanece. Testes: 15 focados e 145 do gate comercial. Registro: `docs/versoes/2026-11-11-v1.2.847-bot-payjoy-entrada-direta.md`.

---

# v1.2.846-bot-payjoy-lista-aprovado

Data: 11/11/2026. Branch: `main`. Tag: `v1.2.846-bot-payjoy-lista-aprovado`. Código: `e9e3ac38`, `3c94a97d` e `d0ae96b6`. Workflow publicado com marcador `payjoy-approved-list-v1`, hash `d15b0b4b…`, backup criptografado e CAS. Site: `/var/www/mdv-site/releases/20261111-165700-v1-2-846-payjoy-lista-aprovado` (manifesto); API sem alteração.

Após a entrada PayJoy, o bot lista os smartphones que cabem no valor aprovado pelo total da maquininha em 12x, em ordem decrescente. Mantém entrada fixa, preço efetivo atual, agrupamento canônico e escolha por número/nome. Nenhum elegível oferece lista completa; cálculo incompleto não consulta catálogo. WhatsApp e Meta compartilham o fluxo. Testes: 14 focados e 144 do gate comercial. Registro: `docs/versoes/2026-11-11-v1.2.846-bot-payjoy-lista-aprovado.md`.

---

# v1.2.845-bot-lista-tablets

Data: 11/11/2026. Branch: `main`. Tag: `v1.2.845-bot-lista-tablets` (`743ce845`). Status: **publicada** (n8n 2fc8c963…, backup `/root/n8n-backups/meta-attendance-2026-11-11T19-05-52-569Z-c16f2064.aes256gcm.json`). Site/API seguem a v1.2.844.
Pedido de tablet sai na lista de tablets no formato da lista de celulares; acessório de tablet não vira lista de celular. Registro: `docs/versoes/2026-11-11-v1.2.845-bot-lista-tablets.md`.

---

# v1.2.844-alerta-bot-por-incidente

Data: 11/11/2026. Branch: `main`. Tag: `v1.2.844-alerta-bot-por-incidente` (`8587b23c`). Status: **publicada** (API seletiva, backup `/var/www/mdv-api/backups/evolution-webhook-relay-1794405638723`; workflow de erros `mdvBotError2026a` 7fb811e4…). Site segue a v1.2.843.
Alerta de falha do bot: um por incidente, falhas iguais agrupadas e resumo quando param. Registro: `docs/versoes/2026-11-11-v1.2.844-alerta-bot-por-incidente.md`.

---

# v1.2.843-banner-promo-e-relay-webhook

Data: 11/11/2026. Branch: `main`. Tags/commits: `v1.2.843-banner-promo-e-relay-webhook` (`4babd1e0`) + `16aa1341`. Status: **publicada** (site `/var/www/mdv-site/releases/20261111-095335-v1-2-843-banner-relay`; API seletiva, backup `/var/www/mdv-api/backups/evolution-webhook-relay-1794402559758`; webhook da Evolution apontando para o relay da API).
Banner da promoção volta a aparecer na home; recibos de entrega/leitura do WhatsApp filtrados na API antes do n8n (travaram o bot em 10/11 21h e 11/11 09h39). Registro: `docs/versoes/2026-11-11-v1.2.843-banner-promo-e-relay-webhook.md`.

---

# v1.2.842-marketing-no-ar-agora

Data: 11/11/2026. Branch: `main`. Tag: `v1.2.842-marketing-no-ar-agora`. Status: **publicada** (site `/var/www/mdv-site/releases/20261111-092813-v1-2-842-marketing-no-ar-agora`, commit `5aad5cef`). API segue a v1.2.841; n8n a v1.2.839.
Central de Aprovações com o quadro "No ar agora" (stories agendados, promoções de produtos, campanhas automáticas) e falhas antigas arquivadas; vídeo da promoção no formato Stories. Registro: `docs/versoes/2026-11-11-v1.2.842-marketing-no-ar-agora.md`.

---

# v1.2.841-central-promocoes-produtos

Data: 11/11/2026. Branch: `main`. Tag: `v1.2.841-central-promocoes-produtos`. Status: **publicada** (site `/var/www/mdv-site/releases/20261111-091213-v1-2-841-central-promocoes`; API seletiva, backup `/var/www/mdv-api/backups/promo-campaign-1794399096083`). n8n segue a v1.2.839.
Central de Promoções lista as promoções de preço dos produtos (ativas/agendadas, por versão) com atalho Editar; banner da promoção grava as datas corretamente e sai do ar no fim. Registro: `docs/versoes/2026-11-11-v1.2.841-central-promocoes-produtos.md`.

---

# v1.2.840-prompt-midia-promocao

Data: 11/11/2026. Branch: `main`. Tag: `v1.2.840-prompt-midia-promocao`. Status: **publicada** (site `/var/www/mdv-site/releases/20261111-113954`, commit `e89f3744`). Só site/admin; API e n8n seguem a v1.2.839.
Mídia da promoção ganhou o "Prompt para a IA criar as imagens" com botão Copiar, montado a partir da promoção atual e com os tamanhos exatos (1080×1350, 1920×823, 1080×1920). Registro: `docs/versoes/2026-11-11-v1.2.840-prompt-midia-promocao.md`.

---

# v1.2.839-bot-nfc-na-lista

Data: 10/11/2026 (Brasília). Branch: `main`. Commit de código: `8d757b87`.

NFC confirmado na ficha do aparelho aparece antes das cores na lista de smartphones do bot. A linha é omitida se a informação não estiver confirmada ou se as variantes agrupadas divergirem.

WhatsApp de teste: execução `74593`. Testes: 3 focados e 130 do gate comercial. Release do manifesto no site: `/var/www/mdv-site/releases/20261111-001422-v1-2-839-bot-nfc-na-lista`. Registro: `docs/versoes/2026-11-10-v1.2.839-bot-nfc-na-lista.md`.

---

# v1.2.838-bot-parcelas-limpas

Workflow `SkrkB4vyKVDnQ68t` publicado em 10/11/2026 às 20:47:41 de Brasília. Commit de código `248e9dfb` na `main`.

Tabela de parcelamento com cabeçalho curto, sem chamada duplicada nem a palavra “total”, mantendo taxas, entrada, rascunho e a recotação.

Passaram 5 testes focados e 130 do gate comercial. Execuções do WhatsApp: `74517` (lista), `74552` (opção) e `74588` (parcelamento). Os hashes e o backup criptografado estão em `docs/versoes/2026-11-10-v1.2.838-bot-parcelas-limpas.md`.

---

# v1.2.837-bot-fotos-por-cor

Workflow `SkrkB4vyKVDnQ68t` publicado em 10/11/2026 às 20:09:47 de Brasília. Commit de código `08551d7e` na `main`.

O WhatsApp envia as fotos das cores disponíveis antes de perguntar a cor. O Redmi 15 8 GB / 256 GB manteve R$ 1.349,00 no rascunho. Passaram 7 testes focados e 130 do gate comercial.

Execuções `74448` (lista), `74480` (resumo → Preto, Titânio, Roxo → pergunta) e `74496` (cor). O hash ativo e o backup criptografado estão registrados em `docs/versoes/2026-11-10-v1.2.837-bot-fotos-por-cor.md`.

---

# v1.2.836-bot-preco-atual

Publicação do workflow `SkrkB4vyKVDnQ68t` em 10/11/2026 às 19:50:42 de Brasília, com código em `a37813d0`.

O bot confirma o preço vigente da configuração antes de reaproveitar uma cotação, um rascunho ou um parcelamento. O teste no WhatsApp manteve o Redmi 15 8 GB / 256 GB Preto em R$ 1.349,00 da lista ao rascunho. Os 7 testes focados e os 130 do gate comercial passaram.

SHA-256 anterior `d26f17a8141d891bab4cf81ab7cdc58df26124aecd3c27a11eea49eefcb6b94b` e ativo `0a7eee82b2e4a304a96e20bc2bd2a7c742a80a547bf107b2493f0e2c145fa943`. Backup AES-256-GCM em `/root/n8n-backups/meta-attendance-2026-11-10T22-50-28-120Z-70eebc09.aes256gcm.json`.

Execuções `74379` (lista), `74432` (opção), `74438` (parcelamento) e `74443` (cor). Nove grupos administrativos aguardam revisão de cadastro. A conferência de variantes ativas, visíveis, em estoque e sem promoção encontrou zero divergências por cor.

Registro em `docs/versoes/2026-11-10-v1.2.836-bot-preco-atual.md`.

---

# v1.2.835-taxas-faixa-programa-frete

Data: 10/11/2026 (Brasília). Branch: `main`. Commit de código: `a5cdefa`. Release VPS: `/var/www/mdv-site/releases/20261110-181910-taxas-faixa-programa-frete`. Escopo: frontend/admin.

Taxas por canal com comissão por faixa de preço, programa de frete com teto e tabela oficial do TikTok Shop. Publicada. Tabela oficial conferida no admin sem salvar: comissão geral 6%, até R$ 49,99 com R$ 4,00 e 10%, a partir de R$ 50 com R$ 6,00 e 6%, e programa de frete 6% com teto de R$ 50,00. Shopee M e G com comissão por faixa vazia. A Página do Produto redirecionou para o login durante a conferência de produção. O painel Preço e lucro por canal passou no teste focado, mas a verificação no navegador ficou pendente.

Registro: `docs/versoes/2026-11-10-v1.2.835-taxas-faixa-programa-frete.md`.

---

# v1.2.834-tiktok-frete-liquido

Data: 10/11/2026 (Brasília). Branch: `main`. Commit de código: `2f37eb6`. Release VPS: `/var/www/mdv-site/releases/20261110-181910-taxas-faixa-programa-frete`. Escopo: API + frontend/admin.

TikTok: frete pelo valor líquido do extrato na sugestão de taxas e no financeiro do pedido. Publicada. mdv-api reiniciado e online no PM2. /status HTTP 200 e MySQL saudável. O hash de marketplaceSaleFinancials.cjs coincidiu com o arquivo local. O log repetiu avisos de migração que já existiam. Sugestão de frete líquido de R$ 0,00 por pedido. O TikTok retornou 8 extratos de 10 pedidos e 2 erros 36009002 (limite de requisições).

Registro: `docs/versoes/2026-11-10-v1.2.834-tiktok-frete-liquido.md`.

---

# v1.2.833-atalho-taxas-tiktok

Data: 10/11/2026 (Brasília). Branch: `main`. Commit base: `652eb83`. Release VPS: `/var/www/mdv-site/releases/20261110-172052-atalho-taxas-tiktok`. Escopo: frontend/admin.

Atalhos para as taxas do TikTok Shop (página do TikTok Shop, Página do Produto e financeiro da venda). Site publicado. Em produção, o card no topo do TikTok Shop abriu Taxas por canal com a aba TikTok ativa. Na Página do Produto, foram confirmados os atalhos de Shopee M, Shopee G, Mercado Livre e TikTok Shop. Em Vendas, o pedido TikTok com financeiro Indisponível mostrou Configurar taxas do TikTok. Sem erros de console nas três telas e sem salvar taxas.

Registro: `docs/versoes/2026-11-10-v1.2.833-atalho-taxas-tiktok.md`.

---

# v1.2.832-custo-venda-calculadora-familia

Data: 10/11/2026 (Brasília). Branch: `main`. Commit base: `e90f76e`. Release VPS: `/var/www/mdv-site/releases/20261110-183022-custo-venda-calculadora-familia`. Escopo: frontend/admin + script operacional.

Alterar custo do item na venda do PDV, ajustar preço nos marketplaces pelo financeiro da venda, "Copiar calculadora" no carrinho e script para organizar a família de um modelo (Realme Note 70). Frontend publicado e manifesto público confirmado. Testes focados 13/13. PDV, carrinho e vínculo de anúncio conferidos. O painel por canal abriu sem erros de console, com preços do site e do Mercado Livre e limite de requisições na Shopee. TikTok retornou 5 extratos e 5 erros 36009002, sem 105005 na amostra. No pedido entregue, o financeiro ficou indisponível e o custo por item apareceu. Realme Note 70 organizado com 1 pai e 8 variações. A busca pública mostrou apenas a capa.

Registro: `docs/versoes/2026-11-10-v1.2.832-custo-venda-calculadora-familia.md`.

---

# v1.2.831-venda-prejuizo-vermelho

Data: 10/11/2026 (Brasília). Branch: `main`. Commit de código: `c64ee4c`. Release VPS: `/var/www/mdv-site/releases/20261110-153038-venda-prejuizo-vermelho`. Escopo: API + frontend/admin + tabela nova.

Vendas com lucro negativo em vermelho na lista (PDV e marketplaces), filtro "Só prejuízo" e verificação do lucro dos pedidos de marketplace. Testes focados verdes, build aprovado. Deploy seletivo da API via --sales-marketplaces-only. mdv-api reiniciado e online no PM2. Lookup sem token HTTP 401 e com token admin e keys vazio HTTP 200, sem itens. O log pós-deploy repetiu mensagens já existentes. Build concluído, home e manifesto público HTTP 200. Em /admin/sales, os controles “Só prejuízo” e “Verificar lucro dos marketplaces” apareceram sem erros de console.

Registro: `docs/versoes/2026-11-10-v1.2.831-venda-prejuizo-vermelho.md`.

---

# v1.2.830-financeiro-venda-ml-tiktok

Data: 10/11/2026 (Brasília). Branch: `main`. Commit de código: `13bc07b`. Release VPS: `/var/www/mdv-site/releases/20261110-151257-midia-promo-financeiro-marketplaces`. Escopo: API + frontend/admin.

Financeiro da venda para Mercado Livre (real pelo pedido e frete) e TikTok Shop (extrato; estimado pelas taxas configuradas enquanto o escopo de Finanças não responde). Testes 15/15, sem falhas novas na suíte relacionada, build aprovado. Deploy completo da API em 2026-11-10T15:16:03.058Z. mdv-api online no PM2, /status HTTP 200 com MySQL saudável, GET promo-media autenticado HTTP 200 e tabela product_promo_media confirmada por SHOW TABLES. Mercado Livre exibiu os valores reais com selo “Provisório”. Em dois pedidos do TikTok, o quadro retornou “Indisponível”: o marketplace ainda não disponibilizou o extrato e a API de configuração não retornou taxas cadastradas para TikTok. A validação do selo de estimativa em produção fica pendente dessa configuração. Console sem erros na conferência e nenhuma gravação de teste no admin.

Registro: `docs/versoes/2026-11-10-v1.2.830-financeiro-venda-ml-tiktok.md`.

---

# v1.2.829-midia-promocao-versao

Data: 10/11/2026 (Brasília). Branch: `main`. Commit de código: `215df51`. Release VPS: `/var/www/mdv-site/releases/20261110-151257-midia-promo-financeiro-marketplaces`. Escopo: API + frontend/admin + tabela nova.

Mídia da promoção por versão na Página do Produto: imagem, vídeo e banner da home (banner normal com as datas da promoção). Tabela `product_promo_media` criada pela API no primeiro uso. Testes 17/17 e 16/16, build aprovado. Deploy completo da API em 2026-11-10T15:16:03.058Z. mdv-api online no PM2, /status HTTP 200 com MySQL saudável, GET promo-media autenticado HTTP 200 e tabela product_promo_media confirmada por SHOW TABLES. Poco C81 Pro (4 GB/128 GB) exibiu “Mídia da promoção” com os tamanhos recomendados de imagem, vídeo e banner. Console sem erros na conferência e nenhuma gravação de teste no admin.

Registro: `docs/versoes/2026-11-10-v1.2.829-midia-promocao-versao.md`.

---

# v1.2.828-versao-link-promocao

Data: 10/11/2026 (Brasília). Branch: `main`. Commit de código: `b0a56ed`. Release VPS: `/var/www/mdv-site/releases/20261110-144740-versao-link-promocao`. Escopo: frontend/admin.

Página do Produto: nome da versão abre a página no site e cada versão mostra/edita a promoção por tempo limitado (mesmo campo do cadastro do produto e da campanha do Marketing). Testes focados 16/16 e build aprovado. Manifesto público HTTP 200. No admin, o Poco C81 Pro exibiu links /produto/ e o quadro “Promoção por tempo limitado” nos dois cartões (4 GB/128 GB e 4 GB/256 GB). Console sem erros na conferência em modo de leitura.

Registro: `docs/versoes/2026-11-10-v1.2.828-versao-link-promocao.md`.

---

# v1.2.827-financeiro-por-versao

Data: 10/11/2026 (Brasília). Branch: `main`. Commit de código: `35253f1`. Release VPS: `/var/www/mdv-site/releases/20261110-143310-financeiro-por-versao`. Escopo: frontend/admin.

Página do Produto: custo médio, preço praticado e lucro por versão (RAM + armazenamento), sem misturar versões no custo médio. Preços editáveis por versão pelo grupo de preço do celular (fonte única, com conferência de revisão). Lucro por canal usa o mesmo custo da versão. Testes focados 13/13 e build aprovado. Manifesto público HTTP 200. No admin, o Poco C81 Pro exibiu “Ver por versão ↓” e dois cartões (4 GB/128 GB e 4 GB/256 GB), com custo médio em estoque e móvel, valor em estoque, vendidos, preço praticado e preços/lucro por faixa. Console sem erros na conferência. Verificação em modo de leitura.

Registro: `docs/versoes/2026-11-10-v1.2.827-financeiro-por-versao.md`.

---

# v1.2.826-campanha-promocao

Data: 10/11/2026 (Brasília). Branch: `main`. Commit de código: `d02fbb12`. Release VPS: `/var/www/mdv-site/releases/20261110-132700-campanha-promocao`.

Campanhas de promoção no Marketing e preço efetivo por período no catálogo, nas listas e no bot.

API e frontend publicados. PM2 online, GET de produto com price_effective e promo_active, rota da campanha HTTP 200 com chave de sync e MySQL saudável. Homepage HTTP 200 e manifesto público confirmado. Publicação dos dois nós pendente. A trava aguardou execução ativa até expirar (execução 72923 em running). O workflow permanece na versão 3edc8f23-90f6-4012-aaf5-385eb3aa8934.

Registro: `docs/versoes/2026-11-10-v1.2.826-campanha-promocao.md`.

---

# v1.2.825-bling-kit-componentes

Data: 10/11/2026 (Brasília). Branch: `main`. Commit: `9f663998`. Release VPS: `/var/www/mdv-site/releases/20261110-125259-bling-kit-componentes`. Escopo: frontend/admin.

A importação de kits do Bling cria ofertas vinculadas aos componentes locais e deriva o estoque do kit desses componentes. Build aprovado, sem marcadores de runtime Supabase no bundle. Página inicial HTTP 200, catálogo renderizado sem erros de console na verificação e manifesto público confirmado.

Registro: `docs/versoes/2026-11-10-v1.2.825-bling-kit-componentes.md`.

---

# v1.2.824-bling-kit-nao-pai

Data: 10/11/2026 (Brasília). Branch: `main`. Commits: `c35783b0` e `e8048a80`. Release VPS: `/var/www/mdv-site/releases/20261110-123400-bling-kit-nao-pai`. Escopo: frontend/admin.

Importação Bling classifica o formato E como kit vendável e o formato V como pai de variações. A seleção de um kit importa só o próprio item. Build aprovado, sem marcadores de runtime Supabase no bundle. Homepage HTTP 200, catálogo renderizado sem erros de console na verificação e manifesto público confirmado.

Registro: `docs/versoes/2026-11-10-v1.2.824-bling-kit-nao-pai.md`.

---

# v1.2.823-trava-total-cupom

Data: 08/11/2026 (Brasília). Branch: `main`. Commit de código: `57fe7a67`. Release ativa confirmada: `/var/www/mdv-site/releases/20261109-005350-trava-total-cupom`.

Valida o total dos pedidos online no servidor e controla o uso de cupom uma vez por pedido, com liberação no cancelamento ou exclusão.

API e frontend publicados. PM2 mdv-api online; hashes dos módulos conferidos na VPS, sem erros relacionados nos logs consultados. API /health e GET público /products HTTP 200; MySQL ok. O endereço /api/health no domínio do site manteve o HTTP 404 conhecido. Página inicial HTTP 200, catálogo renderizado sem erros de console na verificação e VERSION.json público aponta para /var/www/mdv-site/releases/20261109-005350-trava-total-cupom. Nenhum pedido real foi criado.

Registro: `docs/versoes/2026-11-08-v1.2.823-trava-total-cupom.md`.

---

# v1.2.822-order-coin-redemption

Data: 08/11/2026 (Brasília). Branch: `main`. Tag: `v1.2.822-order-coin-redemption`. Commits: `2c125e0f` e `12e63fe6`. API publicada via `deploy-vps-server-only.cjs`; site sem novo deploy, release ativa: `/var/www/mdv-site/releases/20261108-211138-ml-billing-429-record`.

Pedidos com moedas debitam o saldo na criação e estornam no cancelamento ou exclusão. Dois componentes de catálogo sem uso foram removidos do repositório. 27 testes focados aprovados; Deploy oficial concluído, PM2 mdv-api online, módulo remoto com SHA-256 igual ao local e sem ocorrência nos logs inspecionados; API pública /health HTTP 200; /status com mysql.ok=true; www.mercadodovale.com.br/api/health HTTP 404 antes e depois do deploy. Registro: `docs/versoes/2026-11-08-v1.2.822-order-coin-redemption.md`.

---

# v1.2.821-ml-billing-429

Data: 08/11/2026. Status: **publicada**. Branch: `main`. Commit de código: `2bef3cf3`; tag: `v1.2.821-ml-billing-429`. API `mdv-api` reiniciada via deploy seletivo em `2026-11-08T21:08:20.272Z`, backup `/var/www/mdv-api/backups/mercado-livre-1794172100272`. Release do site com o manifesto final: `/var/www/mdv-site/releases/20261108-211138-ml-billing-429-record` (a release inicial foi `/var/www/mdv-site/releases/20261108-210520-ml-billing-429`). A rota read-only de faturamento preserva o HTTP 429 do Mercado Livre e orienta aguardar a próxima janela, com diagnóstico sanitizado. A causa upstream da tentativa anterior continua sem confirmação. Gates de escrita de estoque, preço e anúncio permanecem desligados. Validações: regressão focada 9/9, sintaxe dos servidores OK, build OK (aviso conhecido de configLoader nativo do Vite), API status HTTP 200/MySQL saudável e homepage HTTP 200.

---

# v1.2.820-n8n-lista-limpa

Data: 08/11/2026. Branch: `main`. Tag: `v1.2.820-n8n-lista-limpa`. Status: **publicada** (n8n 0c06d07a…, backup `/root/n8n-backups/meta-attendance-2026-11-08T19-16-20-933Z-78da7d22.aes256gcm.json`). Só o robô do WhatsApp (n8n); site/API seguem a v1.2.818.
Lista de celulares sem a linha de resumo ✨ (tela, bateria, câmera); linha do cartão sem a palavra "total": `12x de R$ 111,81 (R$ 1.341,68)`. A tabela de parcelamento 1x–12x mantém "total". Registro: `docs/versoes/2026-11-08-v1.2.820-n8n-lista-limpa.md`.

---

# v1.2.819-n8n-autoreply-guard

Data: 08/11/2026. Branch: `main`. Tag: `v1.2.819-n8n-autoreply-guard`. Publicada (n8n e56b04af…, backup `/root/n8n-backups/meta-attendance-2026-11-08T17-48-19-236Z-aa0222ec.aes256gcm.json`). Só o robô do WhatsApp (n8n).
Robô não responde mensagens automáticas de outras empresas (ausência, "mensagem automática", fora do horário); título "Celulares com 64GB" só quando a lista está filtrada por memória. Incidente 07–08/11: Evolution "surda" pelo bug da Baileys rc.9 com `<status>`; patch `mdv-status-ack-v1` na VPS e imagem `mdv/evolution-api:2.3.7-statusack`.

---

# v1.2.818-ml-billing-failure-log

Data: 08/11/2026. Status: **publicada**. Branch: `main`. Tag: `v1.2.818-ml-billing-failure-log`. API `mdv-api` reiniciada pelo deploy seletivo, backup `/var/www/mdv-api/backups/mercado-livre-1794157953905`; site em `/var/www/mdv-site/releases/20261108-171300-ml-billing-failure-log`. A rota read-only de faturamento agora registra erros técnicos seguros em JSON mesmo quando Fastify está configurado com `logger: false`, como na API de produção. O log não contém IDs de pedidos, tokens nem corpo da resposta. Gates de escrita de estoque, preço e anúncio seguem desligados. Validações locais: 8 testes focados, 128 testes Mercado Livre, sintaxe dos servidores e build passaram; API pública respondeu HTTP 200 com MySQL saudável. O build mostrou somente o aviso já conhecido de `configLoader` nativo do Vite.

---

# v1.2.817-ml-stock-zero-guard

Data: 07/11/2026. Status: **publicada**. Branch: main. Commit: 7e397117; tag: v1.2.817-ml-stock-zero-guard. A alteração prepara o GET de estoque do Mercado Livre para devolver condição e tipo do anúncio; o ERP/API bloqueiam saldo zero sem condition=new e tipo conhecido diferente de free. Os gates de escrita continuam desligados. Não houve chamadas de escrita nem mudança de saldos. Validações: 33 testes focados passaram, build passou sem referência operacional ao Supabase, API status HTTP 200 com MySQL saudável, e os três arquivos de servidor passaram em node --check.

---

# v1.2.816-entrada-imei-completo

Data: 06/11/2026. Status: **publicada** (só site). Branch: `main`. Commit de implementação: `5c6c1a2`. Tag: `v1.2.816-entrada-imei-completo`. Release: `/var/www/mdv-site/releases/20261106-191059-entrada-imei-completo`. Lista de entrada mostra Serial/IMEI 1/IMEI 2 completos e o SKU não duplica. API sem alteração ou reinício. Detalhes: `docs/versoes/2026-11-06-v1.2.816-entrada-imei-completo.md`.

---

# v1.2.815-entrada-aviso-sucesso

Data: 06/11/2026. Status: **publicada** (só site). Branch: `main`. Commit de implementação: `a4d1cb7`. Tag: `v1.2.815-entrada-aviso-sucesso`. Release: `/var/www/mdv-site/releases/20261106-185136-entrada-aviso-sucesso`. Bipar diz o que falta para liberar Serial/IMEI; confirmação mostra "Cadastrado com sucesso!". API sem alteração ou reinício. Detalhes: `docs/versoes/2026-11-06-v1.2.815-entrada-aviso-sucesso.md`.

---

# v1.2.814-complemento-titulo-rota

Data: 06/11/2026. Status: **publicada** (só API). Branch: `main`. Commit de implementação: `5102556`. Tag: `v1.2.814-complemento-titulo-rota`. Publicação via `--catalog-entry-only`, com reinício de `mdv-api`; PATCH autenticado como ADMIN para ID inexistente retornou **409** e `/status` retornou **200**, MySQL saudável. Hashes dos arquivos publicados conferidos. Site preservado em `/var/www/mdv-site/releases/20261106-130116-v1313-nomes-sem-entrega`. Detalhes: `docs/versoes/2026-11-06-v1.2.814-complemento-titulo-rota.md`.

---

# v1.2.813-nomes-sem-entrega

Data: 06/11/2026. Status: **publicada** (API + site `/var/www/mdv-site/releases/20261106-130116-v1313-nomes-sem-entrega`). Branch: `main`. Rota pública /public/spec-labels sem "Observações de Entrega". Detalhes: `docs/versoes/2026-11-06-v1.2.813-nomes-sem-entrega.md`.

---

# v1.2.812-nomes-sem-cliente

Data: 06/11/2026. Status: **publicada** (API + site `/var/www/mdv-site/releases/20261106-125349-v1312-nomes-sem-cliente`). Branch: `main`. Rota pública /public/spec-labels só com campos de ficha (spec/logistics); campos do cadastro de cliente saem. Detalhes: `docs/versoes/2026-11-06-v1.2.812-nomes-sem-cliente.md`.

---

# v1.2.811-ficha-nomes-publicos

Data: 06/11/2026. Status: **publicada** (site `/var/www/mdv-site/releases/20261106-124830-v1311-ficha-nomes-publicos` + API). Branch: `main`. Ficha técnica com uma fonte só de nomes: rota pública /public/spec-labels; o cliente vê "Resistência" como o admin. Detalhes: `docs/versoes/2026-11-06-v1.2.811-ficha-nomes-publicos.md`.

---

# v1.2.810-ficha-chave-underscore

Data: 06/11/2026. Status: **publicada** (site `/var/www/mdv-site/releases/20261106-124020-v1310-ficha-chave-underscore`; API sem mudança). Branch: `main`. Correção da v1.2.809: chave do specs com _ na frente (ex.: _price_group_network) também fica fora da ficha do cliente. Detalhes: `docs/versoes/2026-11-06-v1.2.810-ficha-chave-underscore.md`.

---

# v1.2.809-ficha-sem-internos

Data: 06/11/2026. Status: **publicada** (site `/var/www/mdv-site/releases/20261106-123754-v1309-ficha-sem-internos`; API sem mudança). Branch: `main`. Página do produto deixa de mostrar controles internos (unit, production, Mercado Livre, Shopee, grupo de preço) na ficha técnica. Detalhes: `docs/versoes/2026-11-06-v1.2.809-ficha-sem-internos.md`.

---

# v1.2.808-bipar-sequencia

Data: 06/11/2026. Status: **publicada** (site `/var/www/mdv-site/releases/20261106-120252-v1308-bipar-sequencia`; API sem mudança). Branch: `main`. Bipar em sequência Serial → IMEI 1 → IMEI 2 por aparelho, com + para tablet sem IMEI 2. Detalhes: `docs/versoes/2026-11-06-v1.2.808-bipar-sequencia.md`.

---

# v1.2.807-entrada-conferencia-ram

Data: 06/11/2026. Status: **publicada** (site `/var/www/mdv-site/releases/20261106-114553-v1307-entrada-conferencia-ram`; API sem mudança). Branch: `main`. Card da variação na Entrada mostra RAM, armazenamento e cor para conferência. Detalhes: `docs/versoes/2026-11-06-v1.2.807-entrada-conferencia-ram.md`.

---

# v1.2.806-local-por-deposito

Data: 06/11/2026. Status: **publicada** (site `/var/www/mdv-site/releases/20261106-113353-v1306-local-por-deposito`; API sem mudança). Branch: `main`. Local da Entrada agrupado por depósito (Manual, Bipar e Foto), local padrão no topo e ordem natural. Detalhes: `docs/versoes/2026-11-06-v1.2.806-local-por-deposito.md`.

---

# v1.2.805-tablet-como-celular

Data: 06/11/2026. Status: **publicada** (site `/var/www/mdv-site/releases/20261106-112523-v1305-tablet-como-celular` + API). Branch: `main`. Tablet segue o padrão do celular em todo o sistema (Serial, IMEI 1, IMEI 2 opcional, Entrada, preço por configuração, ficha no modelo). Detalhes: `docs/versoes/2026-11-06-v1.2.805-tablet-como-celular.md`.

---

# v1.2.804-entrada-ajustes

Data: 05/11/2026. Status: **publicada** (site `/var/www/mdv-site/releases/20261106-000000-v1304-entrada-ajustes` + API). Branch: `main`. Ajustes das pendências da Entrada única + estoque do Bling por nota fiscal.

---

# v1.2.803-entrada-estoque

Data: 05/11/2026. Status: **publicada** (site `/var/www/mdv-site/releases/20261105-210000-v1303-entrada-estoque` + API). Branch: `main`. Estoque e aparelhos só pela Entrada; Novo produto cadastra catálogo sem estoque.

---

# v1.2.802-entrada-atalhos

Data: 05/11/2026. Status: **publicada** (site `/var/www/mdv-site/releases/20261105-190000-v1302-entrada-atalhos` + API). Branch: `main`. Atalhos (+ peças, Adicionar Unidade, Nova variação) abrem a Entrada.

---

# v1.2.801-entrada-foto

Data: 05/11/2026. Status: **publicada** (site `/var/www/mdv-site/releases/20261105-170000-v1301-entrada-foto` + API). Branch: `main`. Aba Foto da Entrada (o aparelho da fila de foto vai para a Lista de entrada e é salvo pela porta única).

---

# v1.2.800-entrada-planilha

Data: 05/11/2026. Status: **publicada** (site `/var/www/mdv-site/releases/20261105-160000-v1300-entrada-planilha`). Branch: `main`. Aba Planilha da Entrada + leitura de .xlsx corrigida.

---

# v1.2.799-gestao-mdv-movimentar

Data: 05/11/2026. Status: **pendente de publicação** (APK 0.14.0 gerado; API aguarda OK). Branch: `main`. Gestão MDV: ler código de barras abre o produto com quantidade e destino; criar local de estoque pelo app.

---

# v1.2.798-entrada-unica-tela

Data: 05/11/2026. Status: **publicada** (site `/var/www/mdv-site/releases/20261105-122500-v1298-entrada-tela` + API). Branch: `main`. Tela Admin → Entrada (Manual e Bipar).

---

# v1.2.797-bling-token-text

Data: 05/11/2026. Status: **publicada**. Branch: `main`. Só API: tokens do Bling em TEXT (reconectar o Bling voltava erro de tamanho).

---

# v1.2.796-entrada-unica-servidor

Data: 05/11/2026. Status: **publicada** (API + serviço de impressão). Branch: `main`. Só API (etapa 1 da Entrada única; inclui a API da v1.2.795).

---

# v1.2.795-bling-desconectado-comprovante

Data: 05/11/2026. Status: **pendente de publicação** (API e agente de impressão aguardam OK). Branch: `main`.
Comprovante de intervenção sem sobreposição; falha de conexão do Bling instrui reconectar; API registra status da renovação do Bling.

---

# v1.2.794-pai-sem-imei

Data: 05/11/2026. Status: **publicada** (site `/var/www/mdv-site/releases/20261105-101500-v1294-pai-sem-imei`). Branch: `main`. Só site.
Pai de família de celular sem campos de IMEI/serial; aparelho entra pela variação.

---

# v1.2.793-familia-salva-sem-rascunho

Data: 05/11/2026. Status: **publicada** (site `/var/www/mdv-site/releases/20261105-095000-v1293-familia-sem-rascunho`). Branch: `main`. Só site (cadastro de família).

---

# v1.2.792-preco-familia-meta-lista

Data: 05/11/2026. Status: **publicada** (site `/var/www/mdv-site/releases/20261105-093300-v1292-preco-familia`, API). Branch: `main`.
Família salva com preço em texto da API; preço sem duplicar na página do produto; lista no Facebook/Instagram dividida só entre produtos.

---

# v1.2.791-lista-3-celulares-por-marca

Data: 05/11/2026. Branch: `main`. Publicada (n8n 3d0eb376…). Só o robô do WhatsApp (n8n); site/API/impressão seguem as versões anteriores (v1.2.790-etiqueta-pf-shopee-g).
Lista de celulares: até 3 aparelhos por mensagem, sem misturar marcas (voltou a funcionar).

---

# v1.2.790-etiqueta-pf-shopee-g

Data: 05/11/2026. Branch: `main`. Só agente de impressão (PC da loja); site/API seguem a v1.2.789-comprovante-qr-bot-seminovo.
Etiqueta da Shopee G (PF): só a 1a página vai para o recorte 10x15; o original fica salvo. Ajuste que existia só no PC da loja agora está no repositório.

---

# v1.2.789-comprovante-qr-bot-seminovo

Data: 04/11/2026. Status: **publicada** (site `/var/www/mdv-site/releases/20261104-225000-v1289-comprovante-qr`, API, n8n e PC da loja). Branch: `main`. Inclui a v1.2.788 (condição Seminovo/Usado).
Comprovante de separação com LOCAL (peças por local), ESTOQUE TOTAL (aviso de última peça) e QR do produto; robô do WhatsApp separa "Seminovos | Usados".

---

# v1.2.788-condicao-seminovo-usado

Data: 04/11/2026. Status: **pendente de publicação**. Branch: `main`.
Condição Novo / Seminovo / Usado / Caixa aberta com observação: cadastro, site (card próprio + selo + observação), admin e feed da Meta. WhatsApp (n8n) na etapa 2.

---

# v1.2.787-shopee-m-link

Data: 04/11/2026. Status: **publicada em 04/11/2026 20:51** (`/var/www/mdv-site/releases/20261104-205116-v1287-shopee-m-link`). Branch: `main`. Tag: `v1.2.787-shopee-m-link`.
Página do Produto: o badge Shopee M abre o anúncio (ID da loja principal vem dos dados da empresa).

---

# v1.2.786-financeiro-produto-custo-tiktok

Data: 04/11/2026. Status: **publicada em 04/11/2026 20:21** (`/var/www/mdv-site/releases/20261104-202145-v1286-financeiro`). Branch: `main`. Tag: `v1.2.786-financeiro-produto-custo-tiktok`. API publicada (backup `/var/www/mdv-api/backups/sales-marketplaces-1793834457138`). Pendente: escopo de Finanças no app do TikTok.
Página do Produto: custo e preço/lucro por canal no Resumo financeiro (custo pela fonte única), sem "Adicionar igual", aviso de grupo de preço e taxas reais do TikTok pelo extrato.

---

# v1.2.785-shopee-rotas-protegidas

Data: 04/11/2026. Status: **publicada em 04/11/2026 20:08** (`/var/www/mdv-site/releases/20261104-200803-v1285-shopee-auth`). Branch: `main`. Tag: `v1.2.785-shopee-rotas-protegidas`. API publicada (backup `/var/www/mdv-api/backups/sales-marketplaces-1793833709861`).
Segurança: `/api/shopee-catalog` e `/api/shopee-actions` passam a exigir login de admin ou `x-sync-key` (antes respondiam sem login, inclusive alteração de preço e estoque).

---

# v1.2.784-pagina-do-produto-canais-lucro

Data: 04/11/2026. Status: **publicada em 04/11/2026 19:56** (`/var/www/mdv-site/releases/20261104-195640-v1284-pagina-produto`). Branch: `main`. Tag: `v1.2.784-pagina-do-produto-canais-lucro`. API publicada (`--sales-marketplaces-only`, backup `/var/www/mdv-api/backups/sales-marketplaces-1793832936749`).
Página do Produto (antiga Página da família): canais de venda conectados, onde está no estoque, preço e lucro por canal com edição do valor de venda e tabela de taxas por canal. API: tabela `channel_fee_settings`, rotas `/channel-fee-settings` e preço no status do TikTok.

---

# v1.2.783-etiqueta-por-variacao

Data: 04/11/2026. Status: **publicada em 04/11/2026 11:36** (`/var/www/mdv-site/releases/20261104-113600-v1283-etiqueta`). Branch: `main`.
Etiqueta de preço em cada variação: card da família, Página da família e página do produto.

---

# v1.2.782-ml-billing-safe-log

Data: 04/11/2026. Status: publicada e validada. Branch: `main`. Tag: `v1.2.782-ml-billing-safe-log`.
Mercado Livre: falhas do GET de faturamento registram somente `scope`, status HTTP upstream e código/classe técnica allowlisted. O log não inclui ID do pedido, vendedor, mensagem livre nem payload externo.
Escopo somente leitura; preço, anúncios e estoque continuam desligados. Nenhuma captura de pedido foi realizada nesta versão.
API publicada a partir do commit `64b6b89b`; backup `/var/www/mdv-api/backups/mercado-livre-1793770726820`. Site publicado em `/var/www/mdv-site/releases/20261104-053810-ml-billing-safe-logs`. Validação pública: site e API HTTP 200, MySQL ativo, rota sem chave HTTP 401. A escrita de preço, estoque e anúncios continua desligada.

---

# v1.2.781-ml-billing-query-contract

Data: 04/11/2026. Status: publicada e validada. Branch: `main`. Tag: `v1.2.781-ml-billing-query-contract`.
Mercado Livre: remove parâmetro `seller_id` não documentado do GET de faturamento por 