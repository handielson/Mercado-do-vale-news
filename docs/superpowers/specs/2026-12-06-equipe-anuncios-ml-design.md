# Equipe de Anúncios do Mercado Livre — desenho

Data: 06/12/2026 · Dono: Handielson

## 1. Para que serve
- Publicar no Mercado Livre os produtos do MdV que ainda não estão lá, sem infringir as regras do ML.
- Cuidar dos anúncios que já estão publicados.
- Tudo passa pelo dono antes de ir ao ar.

## 2. Decisões do dono
- Conta: a **principal**, a que já recebe as vendas do ML no MdV.
- **Celulares não são publicados.** Ficam fora também tablets e qualquer item com IMEI. Só acessórios e outros produtos.
- Margem mínima padrão de **20% sobre o custo**, editável. **Todo anúncio passa pelo dono antes de publicar**, mesmo acima da margem.
- Anúncio barrado: a Sofia traz as soluções.
  - Correção simples: "corrige e anuncia" (decisão de 19/11). Ainda assim, a republicação de um anúncio novo só acontece se ele já foi aprovado uma vez pelo dono.
- Usar os anúncios que já estão no ar no ML como referência.
- Um agente revisa os anúncios já publicados (Vitória). Ele só propõe; nunca altera sozinho.

## 3. Agentes (setor 📣 Anúncios, no painel do CCE e no escritório)

| Agente | Função | Sistemas |
|---|---|---|
| Sabrina da Seleção | Acha os produtos do MdV sem anúncio no ML que têm estoque, foto, preço e custo. Prioriza pelos mais vendidos na loja e pelo estoque | api |
| Caio da Categoria | Prevê a categoria no ML e preenche os atributos obrigatórios (marca, modelo, GTIN, ficha técnica) | ml |
| Renata da Referência | Busca anúncios parecidos já no ar (título, atributos, faixa de preço). Tenta o produto de catálogo do ML | ml |
| Tito do Título | Escreve o título (dentro do limite do ML), a descrição em linhas curtas e a ordem das fotos | ml |
| Paulo do Preço | Preço = custo + comissão + frete + taxa, com a margem mínima de 20%. Avisa quando o preço de mercado fica abaixo da margem | ml, api |
| Regina das Regras | Confere as políticas do ML antes de chegar ao dono: palavras e marcas proibidas, foto com texto ou logo, garantia, Anatel quando a categoria pedir, e `/items/validate` sem erro. Devolve para quem errou | ml |
| Lia do Lançamento | Depois da aprovação, publica pelo serviço que já existe (`services/mercadoLivrePublication.cjs`) e liga o anúncio ao SKU, para o Miguel cuidar do estoque | ml, api |
| Sofia da Solução | Lê os anúncios recusados, pausados ou com problema e traz as soluções. Correção simples, corrige e republica | ml |
| Vitória da Vitrine | Revisa os anúncios ativos: nota de qualidade, atributos faltando, fotos, título, preço comparado com o mercado e com a margem, avisos e penalidades, estoque diferente do MdV, SKU sem ligação, anúncio parado sem vender. Cada melhoria vira uma proposta | ml, api |

## 4. Fluxo de um anúncio novo
1. Sabrina escolhe o produto.
2. Caio, Renata, Tito e Paulo montam o rascunho.
3. Regina confere. Se encontra problema, o rascunho volta para o agente certo, no máximo 2 voltas. Se ainda falhar, vai ao dono como "precisa de ajuda".
4. O rascunho chega no 📥 como proposta do tipo **anúncio**:
   - fotos, título, categoria, atributos;
   - preço, custo, comissão, frete e margem em R$ e em %;
   - a referência de mercado;
   - o resultado do validate.
5. O dono decide: Aprovar, Pedir ajuste, Conversar, Editar eu mesmo ou Recusar (tudo isso já existe no painel 1.34).
6. Com a aprovação, a Lia publica e liga o anúncio ao SKU. O link do anúncio aparece no card.
7. Se o ML recusar depois, a Sofia entra.

## 5. Ritmo e limites
- A Sabrina manda **no máximo 5 rascunhos por dia** para o dono (configurável), para não lotar o 📥.
- A Vitória revisa uns 30 anúncios por dia, em rodízio, e manda no máximo 5 propostas por dia.
- O uso de IA conta no custo de cada agente.
- Freio e emergência valem como para os outros agentes.

## 6. Arquitetura
- Agentes: novas `DEFINICOES` no Motor do painel (CCE), setor `anuncios`, com os mapas de sistemas da Etapa 1.
- Dados e ações no MdV, por **rotas novas do monitor na API** (VPS), protegidas pela mesma chave do monitor:
  - candidatos a anúncio;
  - preparação do rascunho, usando `mercadoLivrePreparation.ts` / `mercadoLivreServer.cjs`;
  - predição de categoria e atributos;
  - busca de referência;
  - cálculo de comissão e frete;
  - `/items/validate`;
  - publicar, só com o token de aprovação da proposta;
  - lista e detalhe dos anúncios ativos, com qualidade e avisos;
  - ações de correção da Sofia.
- O MdV continua sendo a fonte do produto. O estoque de acessórios passa pelo Bling, como hoje, e o Miguel sincroniza.
- A publicação é sempre feita pela API, com o token da conta principal que o MdV já guarda. Nada de navegador.

## 7. O que não é meta
- Não publica celular, tablet nem item com IMEI.
- Não muda preço de anúncio já publicado sem aprovação.
- Não publica na Shopee ou no TikTok nesta etapa. A estrutura serve para depois.
- Não usa a segunda conta do ML nesta etapa.

## 8. Anti-metas
- Anúncio publicado sem a aprovação do dono.
- Anúncio com margem abaixo da mínima sem o aviso claro no card.
- Anúncio que leve a uma penalidade na conta.
  - A Regina e o validate são obrigatórios. Na dúvida, não publica.

## 9. Entrega em etapas
- **A**: Sabrina, Caio, Renata, Tito, Paulo e Regina geram rascunhos que chegam ao dono, ainda sem publicar.
- **B**: Lia publica depois da aprovação; Sofia trata os barrados.
- **C**: Vitória revisa os publicados.

## 10. A critério de quem constrói
- Os prompts de cada agente.
- O formato exato do rascunho.
- Como estimar o frete.
- Os acessórios de cada boneco no escritório.
