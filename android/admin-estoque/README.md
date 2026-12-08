# MDV Admin Estoque

Aplicativo Android nativo para consulta e movimentacao de estoque e impressao de etiquetas.

## Fontes oficiais

- Produtos e estoque: API VPS/MySQL existente.
- Sessao: `POST /auth/login`, com token bearer da VPS.
- Etiquetas: `GET/PATCH /admin/label-templates` como fonte central de formatos.

O aplicativo nunca incorpora `x-sync-key`, `VITE_VPS_SYNC_KEY`, Supabase ou credenciais de banco.

## Recursos implementados

- Login restrito a contas administrativas, com sessao persistida no aparelho.
- Versao instalada visivel nas telas de login e painel.
- Consulta por nome, SKU, EAN, QR e codigo de barras.
- Movimentar estoque pela leitura do codigo de barras: o produto abre direto com quantidade e destino.
- Criacao de novo local de estoque (nome, codigo opcional e deposito) pela tela inicial ou na escolha do destino.
- Transferencia em lote com pesquisa de varios produtos, origem independente por item, quantidade editavel e destino unico.
- Listas de caixas e destinos recolhidas por padrao, com abertura pela seta e filtros por faixa.
- Foto, preco em centavos, estoque e link publico do produto.
- Pre-visualizacao da mesma imagem monocromatica enviada a impressora.
- Formato inicial 30 x 20 mm e arte alinhada a guia direita do papel.
- Zonas independentes para nome/SKU, preco e barras, sem sobreposicao.
- Preco reduzido automaticamente apenas quando duas linhas de nome diminuem o espaco central.
- Barras do codigo de barras reduzidas em 2 mm, mantendo o EAN na linha inferior.
- Intervalo de 2,5 segundos entre copias para o sensor concluir o avanco da etiqueta.
- Página física enviada em 30 × 20 mm, sem acrescentar a lacuna do rolo à imagem.
- Nenhum campo de espaço ou botão de calibração separado: ambos foram removidos para não alterar o estado da conexão.
- Impressão Bluetooth replica o trabalho RAW capturado do driver USB P50: raster girado, sensor, form-feed até o próximo intervalo e encerramento.
- Conexao BLE com Marklife P50/P50S pelo servico FF00 e escrita FF02.
- Perfil separado para impressoras térmicas genéricas Bluetooth clássico com protocolo ESC/POS.
- Lista de dispositivos já pareados e memória da impressora genérica escolhida.
- Impressao bitmap pelo protocolo nativo 0x1F, com ZLIB de 1 KB compativel com o firmware.
- Envio BLE confirmado em pacotes de 200 bytes e finalizacao em duas fases.
- Tela explicativa para permissoes de camera e dispositivos proximos.
- Central de atendimento Shopee com leitura e resposta de conversas de compradores.
- Avaliacoes de produtos Shopee com estrelas, comentario e resposta oficial da loja.
- Atalho nas vendas Shopee concluidas para salvar/copiar um texto padrao e abrir os pedidos concluidos para avaliar o comprador.
- Painel nativo de campanhas do Instagram com períodos comparáveis, indicadores de vendas, WhatsApp, investimento, entrega, cliques, interação e explicação de cada métrica.
- Central de Aprovações de marketing no próprio aplicativo, com impacto financeiro, critério de sucesso, reversão, aprovação, rejeição justificada e falhas recentes.
- Layout em cards (0.15.0): tela inicial em grade por seção, listas em cards com chips de status, formulários em blocos e modo claro/escuro com as cores da marca.
- Transferir entre locais (0.15.0): origem, destino e itens numa tela só; leitura de EAN/SKU soma 1, IMEI move o aparelho certo, carrinho com saldo da origem e do destino, resultado por item, repetir falhas e histórico local das últimas transferências.
- Devoluções (0.16.0): card na tela inicial com os pedidos a caminho; ler o QR do carimbo da etiqueta (ou digitar código, pedido ou rastreio), ver os itens e destinar cada um: voltar ao estoque ou não volta (avariado), com confirmação. Celular fica para a tela de aparelhos (IMEI). API `/admin/devolucoes` (token admin).

## Validacao fisica

O app mostra estados separados de conexao, envio e erro. A validacao fisica confirma, alem do recebimento BLE, o alinhamento e a qualidade da etiqueta em cada lote de papel.

## Compilacao

Requer JDK 17 e Android SDK Platform 35. Defina `VPS_BASE_URL` em `~/.gradle/gradle.properties` ou passe `-PVPS_BASE_URL=https://...` para apontar a API VPS autorizada. O valor padrao acompanha o painel web atual.
