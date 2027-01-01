## v1.2.1341-ligacao-com-variacao — 2027-01-01 (API)
- Shopee: anúncio novo de capa (família), cor nova e kit já nasce ligado à variação certa; se a Shopee demora a listar, lê de novo. Antes a ligação só acertava na rodada da Marta (até 6 h). Só API; site e n8n iguais.

## v1.2.1340-marta-ligacoes — 2027-01-01 (API)
- Aviso da Marta "Anúncios ligados ao estoque": diz o produto, a loja e o link, e vai para Resultados no Telegram, não para o grupo das vendas. Só API; site e n8n iguais.

## v1.2.1339-custo-medio-minuto — 2027-01-01 (API)
- Custo médio automático: entradas iguais no mesmo minuto usam cada uma o estoque de antes dela. Só API; site e n8n iguais.

## v1.2.1338-custo-medio-auto — 2027-01-01 (API)
- Custo médio automático: entrada lançada direto no Bling (preço de compra + 10% + frete do lote) recalcula a média do MdV em até 20 minutos; sem preço por 24 h ou com valor estranho vai para Pendências. Só API; site e n8n iguais.

## v1.2.1337-avisos-estoque — 2027-01-01 (API)
- Avisos de estoque: a Estela volta a avisar (pelo Telegram, só venda com problema, sem travar as outras); a Marta diz o produto, o link e o que fazer quando ele ainda não está no MdV, sem repetir; o Miguel diz qual anúncio acertou, de quanto para quanto. Só API; site e n8n iguais.

## v1.2.1336-compra-tela-pai — 2026-12-31 (API)
- Entrada: o preço de compra pela tela do Bling não é procurado no produto pai (só nas variações), para a tela abrir mais rápido. Só API; site e n8n iguais.

## v1.2.1335-compra-tela-bling — 2026-12-31 (API)
- Entrada e cor nova automática leem o preço de compra também do lançamento de estoque do Bling (saldo inicial), que a API do Bling não mostra. Só API; site e n8n iguais.

## v1.2.1334-pausa-prejuizo — 2026-12-31 (API)
- Anúncio no prejuízo com cadastro duvidoso sai do ar e volta sozinho, com o preço certo, quando a pessoa corrige em Pendências. Pendências mostra todos os produtos com medida padrão (20 × 14 × 7). Só API; site e n8n iguais.

## v1.2.1333-reajuste-cadastro — 2026-12-31 (API)
- Reajuste de preços: com o cadastro confiável o preço sobe até +200% de uma vez (duvidoso continua em +60%) e até 200 por hora. Erro do TikTok chega à equipe com o motivo. Só API; site e n8n iguais.

## v1.2.1332-pendencias-contagem — 2026-12-31 (site)
- Pendências: o que é para contar na prateleira aparece mesmo com o estoque zerado. Só site; API e n8n iguais.

## v1.2.1331-pendencias — 2026-12-31 (site e API)
- Página Pendências (tipo planilha): uma linha por produto com custo, preço, peso, medidas, foto, vídeo e NCM que faltam; ao preencher grava no MdV e o agente de correção leva ao Bling e aos anúncios; aba Corrigidos e link para quem vai preencher. Site e API; n8n igual.

## v1.2.1330-ml-lista-inteira — 2026-12-30 (API)
- Mercado Livre: a lista de anúncios da Débora e a de vídeos passam de 1.000 anúncios (a conta tem 1.057 ativos e 57 ficavam de fora). Só API; site e n8n iguais.

## v1.2.1329-ml-um-por-um — 2026-12-30 (API)
- Mercado Livre: a lista de anúncios da Débora e a de vídeos leem um por um (o ML desligou a consulta em lote). Bling: atualizar um produto não zera mais o estoque mínimo nem a localização. Só API; site e n8n iguais.

## v1.2.1328-kit-peso-auto — 2026-12-30 (API)
- Kits: mudou o peso de uma peça, o kit e os anúncios dele na Shopee e no TikTok acompanham sozinhos, com ou sem venda. Só API; site e n8n iguais.

## v1.2.1327-tv-video-leve — 2026-12-30 (API)
- TV da loja: vídeo grande demais para o chip da TV (720x1280) ganha sozinho uma cópia leve só para ela; o vídeo do cadastro não muda. Só API; site e n8n iguais.

## v1.2.1326-tv-clima — 2026-12-30 (site e API)
- TV da loja: cards com a temperatura e a sensação térmica de Petrolina e Juazeiro no canto superior esquerdo; o vídeo de um aparelho só abre depois que a TV solta o anterior (antes o programa de vídeo da TV quebrava na troca). Site e API; n8n igual.

## v1.2.1325-bot-regex-memoria — 2026-12-30 (n8n)
- Robô (WhatsApp, Messenger e Instagram): a memória que o cliente cita (128 gb, 8/256, o de 256) leva à opção certa da lista. Regras que nunca rodavam foram corrigidas e o deploy agora para se isso se repetir. Só n8n; site e API iguais.

## v1.2.1324-marca-unica — 2026-12-30 (site)
- Marcas: importação do Bling e cadastro corrigem a marca sozinhos (Genérico, Importado, Diversos e escrita errada viram Genérica; Poco, Redmi e Mi viram Xiaomi; Iphone em acessório vira Genérica). Só site; API e n8n iguais.

## v1.2.1323-marca-do-cadastro — 2026-12-30 (API e n8n)
- Robô (WhatsApp, Messenger e Instagram): a marca do celular vem do cadastro. Marca nova cadastrada já entra sozinha na pergunta, na lista e no aviso das outras marcas; filtro vale para a marca inteira. API e n8n; site igual.

## v1.2.1322-bot-marca-completa — 2026-12-30 (n8n)
- Robô (WhatsApp, Messenger e Instagram): perguntou só da marca, recebe todos os aparelhos dela em estoque (antes no máximo 6) e o aviso das outras marcas. Xiaomi, Redmi e POCO/Pocophone andam sempre juntos. Só n8n; site e API iguais.

## v1.2.1321-bot-outras-marcas — 2026-12-30 (n8n)
- Robô (WhatsApp, Messenger e Instagram): depois da lista de uma marca, avisa uma vez que há celulares de outras marcas; "sim" traz só as outras marcas, com a numeração seguindo, e "lista completa" traz todas. Só n8n; site e API iguais.

## v1.2.1320-clique-meio — 2026-12-30 (site e API)
- Loja: o botão do meio do mouse no card do produto abre a página em outra aba (antes ligava a rolagem do navegador). Cores novas: aceita o preço de compra dito pelo dono numa rodada, quando o Bling está vazio. Site e API; n8n igual.

## v1.2.1319-entrada-cor-auto — 2026-12-30 (site e API)
- Entrada: cor nova de família que já está no MdV entra sozinha quando tem estoque e preço de compra no Bling (preço de venda das outras cores; custo = compra + 10% + frete do lote). As etiquetas ficam prontas na tela da Entrada. Produto totalmente novo continua na conferência. Site e API; n8n igual.

## v1.2.1318-cores-novas — 2026-12-30 (site e API)
- Cores novas: a Entrada mostra só as cores que faltam de uma família que já existe; importar não apaga mais fotos, ficha, custo e vídeo do cadastro; a cor nova entra sozinha no anúncio da família na Shopee (a promoção leve N sai e volta), no Mercado Livre e no TikTok. Site e API; n8n igual.

## v1.2.1317-ia-olha-sempre — 2026-12-28 (API)
- Fotos do Canva: a IA da Vivi olha as fotos em toda importação e a cor fica só como reserva (a cor perdia fotos com fundo de madeira). Bloco duplicado no Canva sem trocar as fotos vira aviso com as páginas. Só API; site e n8n iguais.

## v1.2.1316-fotos-sem-mistura — 2026-12-28 (site e API)
- Loja: a foto de uma variação não aparece mais na outra. Sem foto própria, mostra só a capa do produto. A Vivi procura sozinha as variações com estoque e sem foto e separa pelo Canva. Site e API; n8n igual.

## v1.2.1315-fotos-por-variacao — 2026-12-28 (API)
- Fotos do Canva: quando a cor não separa as variações (conector, kit, tamanho ou foto da família no meio), a IA da Vivi olha as fotos e cada variação fica só com as dela. Só API; site e n8n iguais.

## v1.2.1314-link-variacao — 2026-12-28 (site)
- Loja: o link de uma variação continua nela ao abrir ou recarregar a página (antes voltava para o link da família e abria outra). Só site; API e n8n iguais.

## v1.2.1313-variacao-atributo — 2026-12-28 (site)
- Loja: a página do produto mostra as variações que mudam por conector, kit, tamanho, chip ou memória (antes só uma aparecia). Carrinho e pedido dizem qual foi escolhida. Só site; API e n8n iguais.

## v1.2.1312-descricao-ficha-celular — 2026-12-28 (API)
- Descrição automática: o celular usa a ficha técnica que é igual em todas as variações (antes o texto saía sem ficha). Só API; site e n8n iguais.

## v1.2.1311-descricao-automatica — 2026-12-28 (API)
- Produtos: a descrição curta ou do fornecedor se ajusta sozinha em todos os produtos ativos (kits montados das peças; o resto na fila da Débora). Só API; site e n8n iguais.

## v1.2.1310-kit-custo-pecas — 2026-12-27 (API)
- Kits: o custo passa a ser sempre a soma das peças (custo × quantidade) e acompanha sozinho quando o custo da peça muda. Só API; site e n8n iguais.

## v1.2.1309-tiktok-preco-completo — 2026-12-27 (API)
- TikTok: o preço dos anúncios novos passa a contar imposto e embalagem, e o ajuste automático de preço enxerga os anúncios com cores. Só API; site e n8n iguais.

## v1.2.1308-tiktok-fila-inteira — 2026-12-27 (API)
- Anúncios do TikTok: a equipe passa a receber a fila inteira de produtos (antes só os primeiros, quase todos travados, e centenas de liberados nunca eram vistos). Só API; site e n8n iguais.

## v1.2.1307-robo-calendario-loja — 2026-12-26 (API)
- Robô (WhatsApp, Facebook e Instagram): segue o calendário da loja (feriados, feriados em que a loja abre e dias em que fecha) para entrega, horário, retirada e visita. Só API; site e n8n iguais.

## v1.2.1306-entrega-imediata — 2026-12-26 (API e n8n)
- Robô (WhatsApp, Facebook e Instagram): responde na hora que a entrega é grátis e imediata, mostra entrega e retirada, entende o bairro com interrogação e pergunta o aparelho; promessa de consultar a equipe avisa no Telegram. API e n8n; site igual.

## v1.2.1305-orcamento-sem-sku — 2026-12-26 (site)
- Loja: o orçamento e a simulação de pagamento copiados do carrinho saem sem o SKU no nome do aparelho ("A07" em vez de "A07 - AXXX0002"), no texto e no link. Só site; API igual.

## v1.2.1304-bling-saida-429 — 2026-12-26 (API)
- Estoque: a baixa da venda do PDV no Bling tenta de novo quando o Bling recusa por excesso de chamadas (antes a saída se perdia e o Bling ficava com saldo maior). API; site igual.

## v1.2.1303-resultados-so-telegram — 2026-12-26 (API)
- Agentes: o grupo 📊 Resultados também saiu do WhatsApp; tudo vai só para o bot do Telegram. Vendas e etiquetas, Preços e Email GCode continuam no WhatsApp.

## v1.2.1302-precisa-so-telegram — 2026-12-26 (API)
- Agentes: o grupo 📥 Precisa de você saiu do WhatsApp; tudo vai só para o bot do Telegram (nem o aviso curto sai mais). Telegram fora do ar → privado do dono. No bot, "ok" respondendo um aviso apaga o aviso, e falha resolvida some sozinha.

## v1.2.1301-bot-escolha-entrega — 2026-12-26 (n8n)
- Robô (WhatsApp, Facebook e Instagram): pergunta quando "a 17" pode ser o A17 ou o nº 17; "não, um A17" já mostra o A17; "S" vale como sim; "receber" / "em casa" é entrega; "S" + "N 40" confirma o endereço e guarda o número; "Azul" + "Essa" não repete o card. Só n8n; API e site iguais.

## v1.2.1300-bancada-nota-pendente — 2026-12-26 (API)
- Bancada: pedido que ainda não tem nota fiscal aparece em primeiro, com a faixa "PENDENTE DE NOTA FISCAL" (Shopee, Mercado Livre e TikTok). Antes ficava no fim, como "Erro na etiqueta". API e app da TV Box (0.2.63); site igual.

## v1.2.1299-aviso-abre-no-admin — 2026-12-25
- Admin: clicar no aviso do sino abre o aviso ali mesmo, com o que falta para corrigir; na Fila de postagem, os contadores viraram botões que mostram os itens. Pilhas e baterias (e kits) não vão para os marketplaces, inclusive as novas. O número da Anatel vai para o ML só com dígitos. API e site (e painel dos agentes 1.144.0).

## v1.2.1298-bot-parecidos — 2026-12-24 (n8n)
- Robô (WhatsApp, Facebook e Instagram): modelo esgotado → oferece até 3 parecidos em estoque, com preço; "note 17" e "8/256" agora são reconhecidos. Só n8n; API e site iguais.

## v1.2.1297-pedido-imei — 2026-12-24
- Pedidos do site: o IMEI vira vendido no Concluído e fica reservado assim que o Mercado Pago confirma; pagamento na entrega baixa o estoque mesmo passando por Em Separação e Enviado. API e site.

## v1.2.1296-n8n-2.50.20 — 2026-12-24 (n8n)
- n8n atualizado de 2.43.8 para 2.50.20 (segurança), com 1 min 14 s de pausa e nenhuma mensagem direta de cliente perdida. API e site iguais.

## v1.2.1295-bot-lista-completa — 2026-12-24 (n8n)
- Robô (WhatsApp, Facebook e Instagram): quem pede a lista e também pergunta de uma marca recebe a lista completa; o robô não fica mais preso sem responder depois da lista. Só n8n; API e site iguais.

## v1.2.1294-compra-sem-conta — 2026-12-23
- Loja: dá para pagar com Pix ou cartão só com nome e WhatsApp, sem criar conta. O cliente vê o QR Code e acompanha o pedido. No primeiro acesso, o cliente cria uma senha nova. API e site.

## v1.2.1293-carrinho-pix — 2026-12-23
- Loja: "Pagar com Pix" é a primeira opção do carrinho; o carrinho não some mais quando o navegador enche; o card diz "no Pix"; os detalhes do produto têm "Adicionar ao carrinho" e não mostram campo interno; texto do login simplificado. Só site.

## v1.2.1292-peso-kit — 2026-12-23
- Peso dos kits com película: cada película conta 23 g e a embalagem conta uma vez só (3 películas + capa: de 1,036 kg para 205 g). 175 películas e 121 kits acertados no MdV. Só API e dados; site igual.

## v1.2.1291-pedido-pago — 2026-12-23
- Pedidos do site: marcar como "Pago" ou "Concluído" não dá mais erro. "Pago" registra o pagamento e baixa o estoque.

## v1.2.1290-bot-pedidos-juntos — 2026-12-23 (n8n)
- Robô (WhatsApp, Facebook e Instagram): quando o cliente pede foto, preço, garantia ou parcelas de uma vez, a resposta traz tudo o que ele pediu. Só n8n; API e site iguais.

## v1.2.1289-bot-parcelas-em-foco — 2026-12-23 (n8n)
- Robô (WhatsApp, Facebook e Instagram): "cartão em 10", "10x" e "10x cartão de crédito" mandam a tabela de parcelas do último aparelho da conversa, mesmo sem lista aberta. Sem saber o aparelho, pergunta qual é. Só n8n; API e site iguais.

## v1.2.1288-shopee-envio — 2026-12-22
- Shopee: pedido de Entrega Direta aparece com "🛵 ENTREGA DIRETA" no grupo (venda e etiqueta) e com faixa preta no comprovante. Correios fica como antes. Só API e servidor de impressão; site sem mudança.

## v1.2.1287-video-do-pai — 2026-12-22
- Loja: a página abre numa cor; se ela não tem vídeo, aparece o do produto pai (antes, sem botão VÍDEO). Só API; o site segue na release da v1.2.1285.

## v1.2.1286-loja-unica — 2026-12-22
- Estoque: a Loja Principal repetida foi juntada na certa (75 produtos, 787 peças, totais iguais) e excluída. A API não cria mais cópia por empresa. Só API e dados; o site segue na release da v1.2.1285.
- MdV Bancada 0.2.53: ao bipar, cards pequenos de cada caixa, pesquisa de caixa e campo do EAN sempre no topo.

## v1.2.1285-origem-bancada — 2026-12-22
- Locais de Estoque > Histórico de movimentações: a coluna Origem mostra "Bancada" no que sai da TV Box (tela e Baixar TXT/Copiar log), inclusive nas movimentações antigas da Bancada. Celular e Computador seguem iguais.
- MdV Bancada 0.2.52 (instalado na BTV): moldura amarela grossa no item em foco em Estoque, Etiquetas e Devoluções; caixas antes da loja; depósito escrito em cada local; saindo da loja, a loja não aparece como destino.

## v1.2.1284-card-canva — 2026-12-21
- Produtos (Admin): botão "Atualizar do Canva" no card (galeria e menu do celular). A Vivi busca o design com o SKU no fim do nome, troca as fotos do produto e das variações e o vídeo, mesmo quando já existia vídeo. Sem design, nada muda e o card diz o SKU que falta no título. Variação sem design próprio usa o do pai.
- Painel 1.139.0: o vídeo do Canva sai em 720×1280, dentro do limite da Shopee.

## v1.2.1283-canva-paginas — 2026-12-21
- Fotos do Canva nas variações: as páginas de variação depois da 15ª também sobem (KA-611 tem 17 páginas e o cinza ficava com 2 fotos em vez de 4). O pai continua com no máximo 15 fotos; limite de 40 páginas por design.

## v1.2.1282-canva-variacoes — 2026-12-21
- Fotos do Canva nas variações (canva-variacoes-v1): a Entrada manda à Vivi as variações ativas com a cor do cadastro; o painel (1.138.0) lê a cor de cada página e devolve as páginas de cada variação. A página 1 do design fica só no pai; cada variação recebe as páginas dela, a 1ª como principal. Sem certeza (cor que não é cor, páginas iguais), as variações não mudam e o dono recebe o aviso com as páginas.
- A vigia do Canva também confere, de hora em hora por 3 dias, produto cadastrado/conferido sem fotos do Canva ou com variação sem foto (caso KA-611: design pronto antes do cadastro). Até 5 por rodada; achando o design, não reexporta.

## v1.2.1281-status-agente — 2026-12-21
- Status do WhatsApp: com `STORY_WHATSAPP_VIA=agente` no .env da API, cada Story do WhatsApp vira tarefa na fila `whatsapp_status_agent_jobs` e o agente do servidor de casa posta pelo celular POCO (WhatsApp Business vinculado ao número da loja). Só fica "publicado" quando o agente confere em "Meu status"; se falhar, não repete (para não duplicar). Se o agente não pegar em 3 min, nada foi postado e a entrega tenta de novo. Rotas `/agent/monitor/status-wpp/fila` e `/resultado` (chave do monitor). Sem a variável, segue pelo WAHA.

## v1.2.1280-zj-avisos — 2026-12-21 (impressao-mdv no CCE; publicado em 20/12)
- ZJ-9200: a via extra dos marketplaces foi desligada (conferência na MdV Bancada), mas o aviso "CANCELADO — NÃO ENVIAR" e o aviso "INTERVENÇÃO NECESSÁRIA" da Shopee (erro na NF-e do Bling, com o erro e o que fazer) continuam saindo nela. A Comprovante do Lenovo não mudou.

## v1.2.1279-stories-layout — 2026-12-21
- Marketing > Instagram (Agendamento de Stories): o formulário volta à largura normal (a lista de agendamentos com erros longos do WAHA espremia abas, título e horário). Erro de cada agendamento em linha própria (até 2 linhas) e "Status do WhatsApp sem confirmação" mostra 3 por lote com "Ver todos".

## v1.2.1278-ordem-etiquetas — 2026-12-20
- A consulta da Bancada informa a data e a hora da confirmação da impressão, separadas da data da venda.

## v1.2.1277-bancada-impressoes — 2026-12-20
- A Bancada consulta a impressão de etiquetas por pedido. A notificação de venda do TikTok atualiza o cache após consultar o pedido no canal.

## v1.2.1276-bancada-locais — 2026-12-20
- Quando há baixas simultâneas, a Bancada exibe todos os locais da última saída.

## v1.2.1275-bancada-local — 2026-12-20
- A Bancada pode consultar a origem da última saída de estoque quando não há saldo disponível. A distribuição padrão permanece inalterada.

## v1.2.1274-bancada-etiqueta — 2026-12-20
- A consulta administrativa de vendas aceita packing_codes=1 para retornar o código de conferência registrado na impressão. A consulta padrão permanece inalterada.

## v1.2.1273-avisos-limpar-todas — 2026-12-19
- Avisos de "Nova venda" no Admin: com 2 ou mais avisos aparece o botão "Limpar todas (N)" no topo, que fecha todos de uma vez.

## v1.2.1272-bot-estado-timeout-lista — 2026-12-19 (n8n)
- Robô (cliente +55 87 9186-4929): pediu "a lista de celulares atualizada", o robô montou a lista, mas a gravação do estado da conversa na API demorou mais de 30 s e a lista foi descartada. Agora timeout da API não derruba a lista de celulares (pedido, PayJoy e atendimento humano seguem como antes). WhatsApp e Facebook/Instagram usam o mesmo nó.

## v1.2.1271-bot-rajada-poco71 — 2026-12-19 (n8n + API; painel 1.135.0)
- Robô (conversa do Natan, +55 64 9269-9672): "poco 71" agora acha o Poco C71 (marca + número sem a letra procura o código da marca). E "O poco c71 / Pode me mandar foto, / ?" voltou a mandar as fotos: o "?" no fim da rajada derrubava a resposta inteira.
- Acompanhamento de preços: AliExpress em modo devagar (última tentativa) — 1 anúncio a cada 15 min, itens de 6 em 6 h, pausa de 12 h depois de captcha.

## v1.2.1272-bling-links-todas-rotas — 2026-12-19
- As rotas fiscal e de dimensões e o plantão de peso passam pelo preservador de mídia do Bling. A expansão de uma família de combos preserva a mídia própria do pai.

## v1.2.1271-bling-links — 2026-12-19
- Atualizações de produtos e variações do Bling preservam as imagens externas no campo gravável imagensURL.
- Links duplicados são removidos, mantendo vídeo e imagens internas existentes.

## v1.2.1270-precos-por-site-ml — 2026-12-19 (site + API + painel 1.134.1)
- Itens em acompanhamento separados por site (Mercado Livre, Shopee, Amazon, AliExpress, outras), cada bloco com o número de itens e o menor valor final.
- Mercado Livre: link de catálogo sem vencedor agora tenta o anúncio do link; o ML não libera para o sistema o preço de anúncio de outro vendedor (403), então o card mostra isso claramente, com foto e nome do catálogo.
- A pausa do AliExpress (captcha) fica gravada: reiniciar o painel não faz a Pietra tentar de novo nem repetir o aviso.

## v1.2.1269-precos-pesquise-aqui — 2026-12-19 (site + API + painel 1.133.0/1.134.0)
- "Pesquise aqui": uma pesquisa procura em todos os sites ligados e mostra o resultado separado por site (com o motivo quando um site não respondeu). Começa com AliExpress e Amazon. "Sites cadastrados / cadastrar mais": liga/desliga, tira e cadastra site novo com o link de busca usando {termo}.
- Amazon: a busca já traz o frete ("Entrega GRÁTIS"/"Entrega R$ X"), então o valor final aparece na hora, sem abrir anúncio. Sites cadastrados por você usam leitura automática (pode precisar de ajuste por site). Mercado Livre e Shopee explicam que pedem verificação/login.
- Grupo do WhatsApp 💲 MdV · Preços: todos os avisos da Pietra vão só nele, cada um numa mensagem, em blocos com quebra de linha.

## v1.2.1268-precos-acompanhados-cards — 2026-12-19
- Itens em acompanhamento: mesmo cartão da pesquisa (foto quadrada grande, valor final = preço + frete + impostos, conta embaixo, variação, alvo, botões). "Ordenar: Menor preço" já vem ligado (também Maior preço e Mudou por último).
- Fotos: item que veio da pesquisa leva a foto e o título do cartão; enquanto a Pietra não lê o anúncio (o AliExpress está pedindo captcha), a lista usa a foto da pesquisa. Os 12 itens sem foto passaram a ter.

## v1.2.1267-precos-itens-acompanhados — 2026-12-19
- Página própria "Itens em acompanhamento" (Admin > Produtos & Estoque, /admin/precos/acompanhando): lista, filtros, histórico. A página "Acompanhamento de preços" (/admin/precos) fica com a pesquisa; abas no topo para trocar entre as duas, com o número de itens acompanhados.
- Pesquisa no AliExpress: uma por vez. Enquanto uma roda, o botão Pesquisar fica travado (a API recusa outra) e a Pietra pega 1 pesquisa por rodada. A tela mostra só a pesquisa atual; as anteriores ficam em "Pesquisas anteriores".

## v1.2.1266-precos-captcha-aliexpress — 2026-12-19 (site + painel 1.132.1)
- AliExpress passou a pedir captcha (reCAPTCHA "punish") ao abrir anúncios depois de muitas aberturas seguidas (pesquisa + 10 anúncios acompanhados + 5 por minuto). A 💲 Pietra não tenta passar o captcha: ao ver o pedido, fica 3 h sem abrir páginas do AliExpress, avisa uma vez no 📥 Precisa de você e não grava erro. O cálculo de frete/impostos dos cards caiu para 1 anúncio por minuto. Texto do aviso na página ajustado.

## v1.2.1265-precos-valor-final — 2026-12-19
- Pesquisa no AliExpress: cada card mostra o "Valor final" (preço + frete + impostos) e a conta embaixo. A busca do AliExpress não mostra imposto, então a 💲 Pietra abre cada anúncio (5 por minuto) e lê o frete e o imposto estimado. Enquanto isso aparece "calculando frete e impostos…". Os cards ficam do menor para o maior valor final.

## v1.2.1264-precos-cards-maiores — 2026-12-19
- Pesquisa no AliExpress: cartões maiores, em pé, com a foto quadrada ocupando a largura do cartão (2 por linha no celular, 3 no notebook, 4 em tela grande).

## v1.2.1263-precos-foto-aliexpress — 2026-12-19 (API + painel 1.131.2)
- Pesquisa no AliExpress: a foto vinha como o selo "Choice"/"Marcas+" ou vazia. Agora a Pietra passa cartão por cartão para a foto carregar e pega a foto do produto (ignora selos), e a API não grava selo como foto e limpa os que ficaram. Teste real: 40 de 40 anúncios com foto.

## v1.2.1262-precos-pesquisa-aliexpress — 2026-12-19
- Acompanhamento de preços: campo "Pesquisar no AliExpress" (nome do produto e, se quiser, nosso SKU). A 💲 Pietra pesquisa no servidor de casa em até 1 min e a página mostra os anúncios do mais barato para o mais caro, com foto, preço, vendidos e nota.
- Cada anúncio tem "Acompanhar" (entra no monitor com frete e impostos) e "Excluir (não é o mesmo)". Excluído não volta quando pesquisa de novo; dá para ver e "Voltar".
- Cada pesquisa tem o campo "Colar link de anúncio semelhante" (qualquer site): entra no monitor e aparece na pesquisa marcado "semelhante".

## v1.2.1261-precos-historico — 2026-12-19
- Acompanhamento de preços: botão "Histórico" (e clicar no preço ou no gráfico pequeno) abre uma janela com menor/maior total, gráfico de preço e total e a tabela de cada mudança (preço, frete, impostos, total, quanto mudou).
- O histórico agora guarda também frete e impostos, e entra uma linha nova quando o frete ou o imposto mudam, mesmo com o preço igual.

## v1.2.1260-precos-foto-frete-impostos — 2026-12-19
- Acompanhamento de preços: cada item mostra a foto do anúncio, o frete, os impostos estimados e o total (preço + frete + impostos).
- AliExpress: lê "Padrão: R$ X · Do China" e "R$ X+ em impostos estimados". Amazon/lojas nacionais: "Frete grátis"/"Entrega R$ X". Mercado Livre: foto e frete grátis pela API, sem imposto; frete pago depende do CEP e fica "frete pago (depende do CEP)".
- Os avisos da 💲 Pietra trazem "Frete · Impostos · Total". Painel 1.130.0.

## v1.2.1259-precos-collation — 2026-12-19 (só API)
- Acompanhamento de preços: a lista dava erro de "collation" ao juntar com products (preco_monitor_itens em utf8mb4_0900_ai_ci, products em utf8mb4_unicode_ci), então a página ficava vazia depois de colar o link. JOIN com COLLATE utf8mb4_unicode_ci nos dois lados. O link do dono (AliExpress) já tinha sido salvo e lido (R$ 58,49).

## v1.2.1258-acompanhamento-precos — 2026-12-19
- Nova página Admin > Acompanhamento de preços (/admin/precos): cola o link (Mercado Livre, Shopee, Amazon, AliExpress, fornecedor ou outra loja), apelido, nosso SKU e "avisar abaixo de R$". Mostra preço atual, anterior, % de mudança, alvo, nosso preço, histórico (30 dias) e "Conferir agora", "Pausar", "Tirar".
- 💲 Pietra dos Preços (painel 1.129.0, servidor de casa): ML pela API oficial a cada 5 min; Amazon, AliExpress e outras lojas abrindo a página num navegador a cada 30 min. Mudou ou ficou abaixo do alvo → aviso no 📊 Resultados; 6 leituras seguidas sem preço → 📥 Precisa de você.
- Shopee pede login para abrir produto: hoje aparece "Sem leitura".

## v1.2.1257-volta-fotos-por-sku — 2026-12-18
- Desfeita a v1.2.1256: cada cor volta a mostrar só as fotos do próprio SKU (dono: "agora mostra todas as fotos independe do sku").

## v1.2.1256-variacao-fotos-do-pai — 2026-12-18
- Site (página do produto): cor escolhida que só tem a foto do fornecedor (veio do Bling) mostra essa foto e depois as fotos do produto pai (Canva). Antes a LB-TWS33 preta/branca ficava só com 2 fotos do Bling e as 10 do Canva não apareciam. Cor com foto própria continua só com a dela.

## v1.2.1255-entrada-qtd-zero — 2026-12-18
- Entrada: quantidade 0 é aceita (ex.: variação que ainda não chegou). O produto fica cadastrado e ativo, sem imprimir etiqueta; quando chegar, entra pela reposição. Campo vazio continua pedindo a quantidade.

## v1.2.1254-ean-do-bling — 2026-12-18
- Etiqueta (tela de imprimir etiqueta do produto): botão "Conferir EAN no Bling". Se o EAN do Bling for diferente e válido, aparece "Usar o do Bling no MdV": o MdV troca o EAN principal e a etiqueta já sai com ele. O EAN antigo continua na lista do produto (a etiqueta já colada ainda passa no PDV).
- Só troca quando você clica. EAN inválido no Bling não entra.

## v1.2.1253-lista-pelo-robo — 2026-12-18
- Site (Compartilhar Categoria → "Enviar ao cliente pelo bot"): em celulares e tablets o botão pede a lista ao robô, que manda o mesmo "📱 Orçamento" do WhatsApp (uma fonte só para a lista). Marca e preço máximo dos filtros vão no pedido. O robô fica sabendo da lista e entende o "quero o 2" depois.
- Cliente com atendente (robô pausado) ou bloqueado: o botão avisa e não manda.
- Outras categorias continuam como antes.

## v1.2.1252-shopee-diplex-sem-radio — 2026-12-18
- Shopee (kits automáticos): chave diplex, misturador/divisor de sinal, splitter, conector F e cabo/plug coaxial respondem "Não" em "Contém Bluetooth, Wi-fi e/ou Tecnologia de Rádio Frequência?" sozinhos. Antes o Kit 5 Chave Diplex (peça CDC) travou nas 2 contas (Nº 2990).

## v1.2.1251-celular-teto-classificador — 2026-12-18
- Robô (WhatsApp e Facebook/Instagram, nó compartilhado): pedido de celular com teto de preço que o classificador entendeu ("celulares até R$ 900") lista os celulares do mais barato dentro do teto, mesmo com erro de digitação ("Queria célula") ou palavras soltas ("a mim", "ae", "me manda modelos"). Antes buscava o texto, achava 0 e chamava atendente (Diego, +55 87 8815-8681, 18/12 10:18).

## v1.2.1250-shopee-entrega-direta-etiqueta — 2026-12-18
- Impressão automática da Shopee: pedido da Entrega Direta imprime só a etiqueta (1ª página), sem declaração, com o cabeçalho de sempre (QR, código de separação, pedido e logomarca).

## v1.2.1249-shopee-entrega-direta — 2026-12-18
- Shopee: pedido da Entrega Direta passa na automação de impressão. "Preparar envio" usa o modo que a Shopee pede: Correios continua levando ao ponto (dropoff); Entrega Direta é coleta na loja (pickup), com o endereço de coleta e o horário recomendado. Depois a etiqueta e o resumo saem como nos outros.
- Antes o pedido 26121873C8BS25 ficou parado ("This order does not support ship with dropoff").

## v1.2.1248-meta-video-auto — 2026-12-18
- Facebook/Instagram: o vídeo da "Nossa indicação" vai como vídeo. Antes ia como imagem, o envio recusava e a lista de celulares parava no meio (4 conversas de 15 a 17/12).
- Foto ou vídeo recusado não para mais o resto da resposta.
- A resposta automática do Meta ("Olá, X! Gostaríamos de fazer um acompanhamento...") no mesmo instante do cliente não pausa mais o robô nem faz a mensagem do cliente ser descartada (4 clientes sem resposta em 17-18/12).

## v1.2.1247-ml-anuncio-apagado — 2026-12-18
- Mercado Livre: anúncio que o próprio ML apagou (ou que não existe mais) perde o vínculo sozinho na hora de mandar o estoque. Antes cada mudança no Bling tentava 40x e virava aviso (Nº 2853, kit película + capa Redmi 15C MLB5696984721).
- O vínculo removido fica guardado em mercado_livre_vinculos_removidos. Anúncio só pausado ou esperando correção continua como antes.

## v1.2.1246-paridade-canais — 2026-12-17
- Robô: WhatsApp e Facebook/Instagram com as mesmas regras; só muda o nome da plataforma no texto.
- Facebook/Instagram passa a transcrever áudio, ler imagem com a IA (celular, produto, comprovante, defeito, PayJoy), esperar a rajada de 10 s e mandar o lembrete de 10 min depois da lista de celulares.
- Regra nova: todo deploy do bot confere os 2 caminhos. Regra só num canal ou "pelo WhatsApp" fixo para o deploy (scripts/lib/n8n-paridade-canais.cjs).

## v1.2.1245-ultimo-custo-variacao — 2026-12-17
- Entrada (Bipar celular): "Último custo de compra" diz de qual variação veio (ex.: "· da variação Roxo"). O valor continua sendo o da configuração (RAM + armazenamento).
- Vai junto no site a v1.2.1244 (Admin > Produtos mais rápido).

## v1.2.1244-produtos-rapido — 2026-12-17
- Admin > Produtos abre mais rápido: as páginas de produtos vêm de 3 em 3 (antes uma por uma, ~7 s) e a tabela da Shopee é lida uma vez só (antes 3x, 42 leituras).

## v1.2.1243-entrada-buscar-canva — 2026-12-17
- Entrada: botão "Buscar fotos e vídeo no Canva" para produto que já está no MdV (foto ou vídeo colocado no Canva depois do cadastro). Variação busca o design do pai.

## v1.2.1242-marca-sandisk — 2026-12-17
- Marketplaces: SanDisk entra nas marcas bloqueadas (como a JBL). Cartão, pen drive e kit com SanDisk no nome ou na marca não vão para Mercado Livre, Shopee e TikTok.

## v1.2.1241-ml-modelo-sku — 2026-12-17
- Mercado Livre: produto ou kit sem Modelo no cadastro vai com o código (SKU) no atributo Modelo, em vez de travar pedindo ao dono (#975 kit 2 balanças SL0363DK2).

## v1.2.1240-vitrine-leve-celulares — 2026-12-17
- Loja: Celulares é a primeira categoria, logo depois de TODOS.
- Loja: a lista de produtos veio mais leve (sem a descrição repetida catalog_description), carrega mais rápido.
- Entrada: quando o Bling pede para esperar, a API responde "espere" (429) e a tela tenta de novo, em vez de erro 500.

## v1.2.1239-vitrine-entrada-bling — 2026-12-17
- Loja: a lista de produtos espera até 15 s (antes 3,5 s). Com a VPS ocupada a lista vinha vazia ao filtrar e pesquisar. Se não responder, mostra erro em vez de "nenhum produto".
- Entrada: a busca no Bling espera o limite de pedidos e tenta de novo; a família das variações tenta 3x (LEY-1564 tinha parado com erro 500).

## v1.2.1238-ml-trava-kit-pelicula-capa — 2026-12-17
- Mercado Livre: kit película + capa parado (não vira anúncio novo) até a correção do Modelo ser conferida. O ML marcou "produto falsificado" em 12 anúncios desses kits (15–17/12).
- Painel 1.126.0: título sem nome de serviço (Netflix, Amazon, YouTube…) e Modelo = SKU quando tem marca/aparelho/texto longo.

## v1.2.1237-fila-ocultar — 2026-12-17
- Fila de postagem (🚀): produto da lista "não postar" some da fila (erros, na vez e esperando). Ex.: KP-BT9V, baterias #956/#957/#967.
- Erro de um SKU que depois foi publicado também sai da fila (painel 1.124.0).

## v1.2.1236-entrada-log — 2026-12-17
- Entrada: log copiável (botão "Copiar log") com cada passo, o que voltou do Bling, a importação e o erro completo.
- Entrada de produto com variações: a importação leva as variações do Bling junto com o pai (LEY-180 tinha entrado sem LEY-180PRE/BRA e parava em "Gravando o custo").

## v1.2.1235-nao-postar — 2026-12-17
- Lista do dono "não postar nos marketplaces": produto na lista (e os kits feitos com ele) não é mais escolhido nem publicado no Mercado Livre, na Shopee e no TikTok, nem vira kit novo.
- Primeiro da lista: Bateria 9V KP-BT9V (propostas #1014, #1017, #1020, #1024 e #1027).

## v1.2.1234-shopee-trava-fone-apple — 2026-12-17
- Shopee: fone de ouvido com Lightning/iPhone/Apple não é mais postado (avulso, kit e família). A Shopee removeu os 2 anúncios do kit FOIPBRAK3 por suspeita de irregularidade.
- Excluir um anúncio que é peça de um kit da Shopee (a Shopee não deixa) passa a ocultar o anúncio.

## v1.2.1233-novos-primeiro — 2026-12-16
- Filas de postagem: produto que entrou pela Entrada nos últimos 7 dias, e os kits feitos com ele, passam na frente na Shopee, no TikTok e no Mercado Livre (antes ia pelos mais vendidos e o novo ficava no fim).
- Kits na Shopee: os mais novos antes dos antigos.

## v1.2.1232-card-kit-estoque — 2026-12-16
- Card do produto: o kit conta o estoque pelo produto avulso (ex.: 6 mouses LEY-28 = 2 kits LEY-28K3); some o falso "sem estoque".
- No Mercado Livre do kit, o card diz o que está esperando (ex.: a IA estava no limite; tenta de novo na próxima tentativa do dia).

## v1.2.1231-entrada-variacao-dados — 2026-12-16
- Entrada: produto com variações (ex.: LEY-180) traz em cada variação a quantidade que está no Bling, o EAN, o peso e o preço de venda.
- O preço de compra acha o item do pedido mesmo quando o pedido só tem o SKU do pai ("LEY-180 - Mouse…").

## v1.2.1230-ultima-compra-data — 2026-12-16
- Correção: o "Último preço comprado" aparecia "—" porque a lista de aparelhos traz a data como "created"; agora lê esse campo.

## v1.2.1229-ultima-compra — 2026-12-16
- Página do modelo (celular): cada versão mostra o "Último preço comprado", o custo do aparelho que entrou por último (vendido ou não), com a data de entrada.
- Popup 🚀 da fila: cada linha traz o SKU e o nome do produto.

## v1.2.1228-fora-mdv-pai — 2026-12-16
- Entrada: na lista dos ativos no Bling fora do MdV, a variação (ex.: LEY-180PRE) aparece pelo produto pai, com o número de variações; o clique abre a família inteira para conferir.

## v1.2.1227-fila-marketplaces — 2026-12-16
- Admin: botão 🚀 embaixo do sino com a fila de postagem nos marketplaces em tempo real (atualiza a cada 10 s com o popup aberto).
- Por plataforma: publicados hoje, na vez, precisa de você, erros, fora por trava e os últimos publicados com link; em cima, quem da equipe está trabalhando agora.

## v1.2.1226-app-como-ficou — 2026-12-16
- App Gestão MDV 0.18.3 › Repartir nos locais: ao confirmar, abre a janela "✅ Movimentação concluída" com o que foi para cada local e como o produto ficou em cada local; botão Fechar volta para a leitura.

## v1.2.1225-app-repartir-facil — 2026-12-16
- App Gestão MDV 0.18.2 › Repartir nos locais: tocar num local da lista o coloca em "Para onde vai" já com o que falta repartir (ex.: 4 na Loja, toca na Caixa 01 → entra com 1).
- O botão Confirmar mostra "X em N locais" e fica logo abaixo da lista; os cards dos locais ficam embaixo dele.

## v1.2.1224-vivi-canva-antes — 2026-12-16
- Vídeos: antes de gerar o vídeo econômico, a Vivi procura o vídeo no Canva pelo SKU; se tiver, usa o do Canva.
- Produto que chegou pela Entrada e ainda não tem vídeo no Canva fica esperando (não gera o econômico); quando o vídeo entra no Canva, ele é puxado.

## v1.2.1223-app-cards-depositos — 2026-12-16
- App Gestão MDV 0.18.1 › Repartir nos locais: cards dos depósitos (Todos, Loja Principal, Depósito…) e, embaixo, cards pequenos de todos os locais; tocar adiciona com quantidade.

## v1.2.1222-app-repartir-locais — 2026-12-16
- App Gestão MDV 0.18.0 › Movimentar estoque: ler o código de barras abre "Repartir nos locais".
- A origem já vem marcada na Entrada / Conferência; a Loja e as caixas onde o produto já está aparecem como sugestão.
- Dá para mandar X para um local e X para outro de uma vez; cards pequenos, com pesquisa e QR do local sempre à mão.

## v1.2.1221-etiqueta-direta — 2026-12-16
- Entrada: as etiquetas saem direto na P50, sem abrir a janela; a tela já volta para o próximo produto.
- Rolo sem etiqueta suficiente: aviso e botão "Imprimir agora"; "Troquei o rolo" já manda as que estavam esperando.
- A contagem do rolo é a do Edu das Etiquetas (painel), a mesma que já estava ativa.
- Débora: nas Dúvidas comuns, pergunta numa linha e a resposta embaixo começando com "- ".

## v1.2.1220-entrada-inativo — 2026-12-16
- Entrada: produto inativo no Bling que ainda não está no MdV é conferido mesmo sem a marca de pré-cadastro.
- A observação que já existia no Bling não é apagada (só a do pré-cadastro é trocada).
- Lote do pedido Capas25 #42380 gravado com o frete próprio (PAC, 12,49%).

## v1.2.1219-entrada-preco-lote — 2026-12-16
- Entrada: o preço de compra vem dos pedidos gravados nos lotes (Xnamai, 99graus, MX…) mesmo quando o produto não tem nota no Bling.
- Trocar o lote recalcula o preço de compra.

## v1.2.1218-entrada-layout — 2026-12-16
- Entrada: "Preço de compra" e "Preço de venda" com rótulo curto (o longo desalinhava a linha).

## v1.2.1217-entrada-precos — 2026-12-16
- Entrada: nomes claros dos preços (compra no site do fornecedor × venda no MdV); sem o preço de compra a tela avisa antes de tentar.
- Preço de compra preenchido pelo fornecedor do produto no Bling quando o lote não tem (nunca o preço de custo).

## v1.2.1216-entrada-bling-ativo — 2026-12-16
- Entrada: produto ativo no Bling que ainda não está no MdV abre a conferência ali mesmo; Concluir traz para o MdV (sem ir à página do Bling).
- Lista dos ativos no Bling fora do MdV (estoque mexido no Bling), com clique para conferir.

## v1.2.1215-entrada-ean — 2026-12-16
- Entrada › Conferência da chegada: bipar o EAN da caixa acha o produto no MdV (também EAN alternativo) e no Bling (produto e variações).
- EAN que ainda não está em cadastro: aviso, e o EAN bipado já vai preenchido quando achar o produto pelo SKU.

## v1.2.1214-cert-caixa-digitos — 2026-12-16
- Anatel e Inmetro da caixa reconhecidos com ou sem "-" e "/" (só os números também), e com o número na linha de baixo.

## v1.2.1213-cert-caixa — 2026-12-16
- Inmetro e Anatel da caixa: o dono escreve na descrição do Bling ("Inmetro: 012345/2022", "Anatel: 12345-20-01234").
- A Cida lê, confere a Anatel na base oficial de homologados da Anatel e grava no cadastro; aí vai para ML, Shopee e TikTok.
- Número que não existe, suspenso ou de outro produto = aviso para corrigir; Inmetro que não dá para confirmar = pergunta ao dono.
- A descrição que os agentes escrevem no Bling nunca apaga essa linha.

## v1.2.1212-enviar-video — 2026-12-16
- Janela de progresso: botão "enviar o vídeo" na Shopee M, Shopee G e TikTok quando o anúncio está sem vídeo e o cadastro tem.
- TikTok: o vídeo do cadastro vai para o anúncio que já existe (o TikTok analisa de novo). Os anúncios novos já saem com o vídeo.
- Mercado Livre: continua pelo link (o ML não aceita vídeo pela API); sem anúncio no ML, a linha avisa que o link aparece quando ele sair.
- Kit de um produto usa o vídeo do produto (card, Shopee, TikTok); a Vivi não monta vídeo separado para ele.
- TikTok: reprovados por Anatel vão para a Cida pesquisar o número (painel 1.118.0).

## v1.2.1211-video-plataformas — 2026-12-16
- Janela de progresso do produto: linha 🎬 vídeo embaixo de Shopee M, Shopee G, Mercado Livre e TikTok (tem, sem, recusado, vai junto).
- Mercado Livre: link "postar o vídeo no ML" (abre o envio do clip do anúncio) e "baixar o vídeo" do cadastro.

## v1.2.1210-motivo-plataforma — 2026-12-16
- Card do produto: cada plataforma diz por que ainda não postou (proposta esperando você, erro na publicação, fora por margem/Anatel, ou ainda não chegou a vez na fila).
- Vídeo: sem vídeo fica azul (a Vivi monta sozinha); amarelo só quando faltam fotos para ela.
- Shopee: publicação aprovada que deu erro volta para a fila depois de 1 h (LEY-28 entrou na G).

## v1.2.1209-video-economico — 2026-12-16
- Vídeo de 20 s com as fotos reais para os produtos sem vídeo (Vivi, servidor de casa), sem o nome da loja e sem crédito.
- Vivi do Canva: vídeo novo não troca as fotos; grava o link do vídeo no cadastro; não perde SKUs acima de 20 por rodada.

## v1.2.1208-seo-nota — 2026-12-16
- Nota de SEO (0 a 100) em cada anúncio: selo no card e nota + problemas na janela de progresso; a Ana manda as notas 1×/dia e a Rafa corrige primeiro as mais baixas.

## v1.2.1207-ficha-indicacao — 2026-12-16
- Robô: ficha técnica na ⭐ indicação da lista (antes das fotos e do vídeo) e no card do aparelho escolhido (depois da foto com o preço).

## v1.2.1206-foto-modelos — 2026-12-16
- Robô: pedido de foto de um modelo em várias versões (ex.: Redmi 17 4G e 5G) manda as fotos; a trava de 3 conta modelos.
- Shopee (Nº 2421): 16 anúncios com GTIN errado ou repetido passaram para SEM GTIN.

## v1.2.1205-tiktok-equipe — 2026-12-16
- Equipe de anúncios no TikTok Shop: rotas agent-tiktok-v1 (candidatos, base, categoria, publicar, acompanhar) usadas pelo painel 1.113.0.
- Rascunho parado/apagado no TikTok é refeito; reprovado volta com o motivo; Anatel/Inmetro sem número fica fora.
- Card: TikTok sem anúncio mostra quem vai postar (Sabrina escolhe, Lia publica).

## v1.2.1204-venda-link — 2026-12-16
- 'Ver no sistema' do aviso de venda abre a venda (PDV, Shopee, TikTok, loja online).

## v1.2.1203-shopee-foto-radio — 2026-12-16
- Família na Shopee: foto em todas as cores ou em nenhuma; cor nova sem foto espera (Nº 2415).
- Kit: rádio = Não para 3D, ferramenta manual, adaptador de tomada; 'compatível com Echo' não conta (Nº 2376).

## v1.2.1202-seo-h1 — 2026-12-16
- H1 no HTML: genérico no index.html (dentro do #root) e nome do produto na página de produto (seo-h1-v1 em /api/seo-produto; server.js de produção com o mesmo patch).

## v1.2.1201-flex-custo-suspeito — 2026-12-16
- Flávio do Flex não mexe em anúncio com custo >= preço (custo errado no cadastro) e lista no resumo; 94 religados.

## v1.2.1200-ml-flex-conta — 2026-12-16
- 🛵 Flávio do Flex: conta do Flex no ML (R$ 5 da entrega, sobra mínima 20%), liga/desliga anúncio a anúncio; kit paga a entrega 1 vez.
- Rota POST /agent/monitor/ml/flex/rodar (aplicar:false simula). 1ª rodada: 182 desligados. Painel 1.111.0 roda 1×/dia às 4h.
- Dados (sem código): 15 pausados com estoque reativados com Flex; 7 "a combinar" republicados com Mercado Envios.

## v1.2.1199-kit-card-agentes — 2026-12-15
- Kits e combos: descrição montada da descrição atual de cada produto; refeita sozinha quando a Débora grava o produto (218 de 219 kits atualizados, backup em /var/www/mdv-api/backups/kits-descricao-antes-*.tsv).
- Kit sem foto própria usa as fotos dos produtos (kit de 1 produto = todas; combo = 3 de cada).
- Card: plataformas sem anúncio = azul com quem vai postar; inativo/sem estoque/sem custo = amarelo com o motivo. Amarelo ganha de azul.
- Vídeo faltando: "a Vivi da Vitrine confere o Canva a cada 30 min e coloca sozinha".
- Vigia da Vivi (30 min) + painel 1.110.0 (/api/vivi/recentes).

## v1.2.1198-produto-status — 2026-12-15
- Card do produto: ícone de progresso (🟢 completo, 🟡 falta alguma coisa, 🔴 erro, 🔵 em andamento) para todos os produtos.
- Clique abre a janela: Bling, cadastro, custo, fotos, vídeo, descrição (Débora), Shopee M, Shopee G, Mercado Livre e TikTok com ✅/⚠️/❌/⏳, o porquê e log copiável.
- Botões: Ajustar descrição (a Débora refaz), Puxar fotos e vídeo do Canva, Postar na Shopee, Mercado Livre, TikTok, Copiar resumo.
- Os ícones da Shopee e do TikTok saíram do card (ficam na janela).
- Selos M/G: uma rota só (/admin/produtos/lojas) com vínculos, vínculos extras e variações somadas no pai.

