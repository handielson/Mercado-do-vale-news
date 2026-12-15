# Entrada puxa o pré-cadastro do Bling (+ etiquetas automáticas + categoria sugerida)

Data: 15/12/2026 · Pedido do dono: "não quero fazer por aqui, temos que fazer por lá" (tela Entrada do MdV).

## Por quê
Produto de nota de compra entra no Bling INATIVO ("Aguardando conferência", pre-cadastro-v1, 13/12).
Hoje não existe o passo "conferi → aparece no MdV e ativa no Bling". 98 produtos parados (ex.: LEY-28, NF 1343).

## Fluxo (tela Entrada)
1. Bipar/digitar EAN da caixa ou SKU. Não existe no MdV → busca o pré-cadastro no Bling (SKU; variações viram linhas).
2. Tela já vem com nome, marca, NCM, foto, descrição (Débora). Dono completa: quantidade, preço, peso, EAN da caixa (ou "sem EAN").
3. Categoria sugerida (regras abaixo); dono confirma ou troca.
4. Confirmar: cria no MdV (mesmo SKU, bling_id), ativa no Bling (preço, peso, GTIN), entrada de estoque PELO Bling,
   imprime etiquetas na P50 (1 por unidade), avisa os agentes (ML, Shopee, kits, combos).
5. Produto que já existe (reposição): igual hoje + etiquetas automáticas.

## Categoria (dono, 15/12)
- Bling com categoria diferente da do MdV → o agente sugere uma (mostra as duas e a sugerida, com o porquê).
- Categoria que não existe no MdV → o agente sugere categoria + subcategoria NOVAS; dono aprova e ela é criada.
- Sugestão: pelo nome/NCM/marca e pelos produtos parecidos já categorizados no MdV.

## Regras
- EAN existente nunca muda (MdV/Bling); EAN repetido em outro produto → bloqueia.
- Bling falhou → nada fica pela metade.
- Etiqueta: P50 50×30 (nome, código de barras, preço), igual à página "Imprimir etiqueta"; sem EAN → código do MdV.
- Publicação pelo publicar.md (testes, aviso ao Davi, versão).

## Reposição (produto já cadastrado) — dono, 15/12: "precisamos também que siga esse ritmo"
- Bipar → quantidade → confirmar: estoque pelo Bling, etiquetas na P50 (1 por unidade), agentes avisados.
- Confere sozinho: categoria Bling × MdV (sugestão), EAN da caixa diferente (nunca troca; oferece EAN alternativo),
  produto inativo no Bling (ativa junto), sem custo (pede na tela).

## Criar categoria aprovada — dono, 15/12: "ensine o agente a criar a categoria ou subcategoria quando aprovada"
- Aprovou a sugestão nova (na Entrada ou pelo Telegram) → o agente cria a categoria/subcategoria no MdV
  e a mesma no Bling (mesmo nome e hierarquia), liga uma na outra e já põe o produto nela.
- Antes de criar, confere se já existe uma igual (nome sem acento/maiúscula, ou sinônimo); se existir, usa a existente.
- Recusou → não cria nada; o agente guarda a recusa para não sugerir a mesma de novo.

## Custo — dono, 15/12
- Custo NÃO vem da nota: vem do PEDIDO no site do fornecedor (cotação) + 10% de imposto + frete diluído.
- Frete diluído pelo VALOR de cada item no total do lote. Lote de 15/12: NF 1343 (Xnamai), NF 1647 (MX pedido 53990)
  e NF 1525 (99graus pedido 114894) = R$ 600,00 de frete no total ("esses 3, pode implantar tudo").
- custo = preço_site × 1,10 + preço_site × (frete_lote ÷ valor_total_lote).
- Reposição: custo médio ponderado (estoque atual × custo atual + entrada × custo novo) ÷ total.
- Sem pedido na cotação → a tela pede o preço do site e aplica a mesma conta.
- O dono dá entrada no Bling e só ativa os produtos depois que a Entrada nova estiver pronta.
