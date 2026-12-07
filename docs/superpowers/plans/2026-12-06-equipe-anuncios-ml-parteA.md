# Equipe de Anúncios ML — Parte A · Plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** os agentes Sabrina, Caio, Renata, Tito, Paulo e Regina montam rascunhos de anúncio do ML que chegam ao dono como proposta do tipo `anuncio`. **Nada é publicado nesta parte.**

**Architecture:**
- Na API do MdV (VPS), rotas novas do monitor, só de leitura e validação, com a mesma chave `x-agent-key`. Elas reaproveitam os serviços do ML que já existem (`services/mercadoLivre*.cjs/ts`).
- No painel do CCE:
  - os 6 agentes novos no Motor (setor `anuncios`);
  - um "pipeline de rascunho";
  - a proposta `tipo:'anuncio'` no 📥, no escritório e na aba Equipe.

**Spec:** `2026-12-06-equipe-anuncios-ml-design.md` (mesma pasta; copiar para `docs/superpowers/specs/` do painel e do repo MdV).

## Global Constraints
- Conta do ML: a **principal**, a que o MdV já usa nas vendas.
- **Excluir** celulares, tablets e qualquer produto com IMEI ou unidade serializada.
  - Use a mesma regra que o sistema já usa para separar celular e acessório.
  - Por segurança, exclua também pela categoria e pelo nome ("celular", "smartphone", "tablet", "iphone", "redmi", "poco", "galaxy").
  - Em caso de dúvida, exclui.
- Margem mínima padrão: **20% sobre o custo**, configurável em `data/escritorio-config.json → anuncios.margemMinima`.
- No máximo **5 rascunhos por dia** chegando ao dono (`anuncios.rascunhosPorDia`).
- A Regina devolve no máximo 2 vezes. Na 3ª, o rascunho vai como "precisa de ajuda".
- Nenhuma rota desta parte chama `POST /items`. Só GET e `/items/validate`. Isso é provado com um teste.
- As rotas do monitor ficam sem dados de cliente.
- Textos em linhas curtas. A proposta traz a correção e o porquê. Nos anúncios: "O que vai ser publicado" e "Por quê este preço e categoria".
- A publicação do MdV é feita pelo Pedro (publicar.md). O painel é publicado pelo SERVIDOR.md, com `touch data/publicando` antes de copiar e cache-bust no import de módulos JS (`?v=`).

## Contrato das rotas (API MdV)
Todas sob `/agent/monitor/ml/`, com auth `x-agent-key`:
- `GET candidatos?limite=20` → `[{productId, sku, nome, marca, modelo, gtin?, preco, custo, estoque, fotos:[url], vendas30d, categoriaMdv}]`
  - Só produtos com estoque > 0, pelo menos 1 foto, preço e custo.
  - Sem anúncio no ML ligado ao SKU.
  - Sem celular, tablet ou IMEI.
  - Ordem: `vendas30d` desc, depois estoque desc.
- `GET base?productId=` → o rascunho base que o MdV já sabe montar (`mercadoLivrePreparation`): título sugerido, descrição, fotos, atributos conhecidos e GTIN.
- `POST categoria {titulo, atributos?}` → `{sugestoes:[{id, nome, caminho}], obrigatorios:[{id, nome, tipo, valores?}]}`. Usa o predictor de domínio/categoria do ML e os atributos da categoria.
- `GET referencia?q=&categoria=` → `[{itemId, titulo, preco, vendidos, catalogoProductId?}]`, no máximo 10. Usa a busca pública do ML.
- `POST custos {categoria, preco, listingType?, dimensoes?, peso?}` → `{comissao, taxaFixa, frete, liquido}`. Usa a rota de taxas e frete do ML que o MdV já usa, se houver; se não houver, a API pública (`listing_prices` e frete).
- `POST validar {payload}` → `{ok, erros:[{code, message}]}`, via `/items/validate`.

---

### Task 1 (repo MdV): rotas do monitor ML
**Files:** `services/agentMercadoLivreDraft.cjs` (novo); registro junto do `botMonitorApi` por âncora; script de deploy `scripts/deploy-agent-ml-draft.cjs` (padrão `--check` e `--only`); teste `tmp-tests/agent-ml-draft.test.cjs`.
- [ ] **Teste falhando:**
  - sem chave → 401;
  - candidatos excluem celular, tablet, IMEI e produto já anunciado;
  - a ordem;
  - `validar` chama `/items/validate` (mock) e nunca `/items` com POST (espião);
  - a resposta sem dado de cliente.
- [ ] **Implementar** reaproveitando `mercadoLivreServer.cjs` (`mlRequest`/token da conta principal), `mercadoLivrePreparation` e `mercadoLivreListingPrice`.
- [ ] **Rodar os testes e os vizinhos** (bot-monitor-api, agent-monitor-parcelas, mercado-livre-*). Só as falhas antigas.
- [ ] **Conferir com a VPS, só leitura:** `--check` e uma chamada real a `candidatos` e `categoria`, numa cópia local que aponte para o token, sem imprimir o token. Ou só o check. Relatar.
- [ ] **Entregar ao coordenador** os arquivos, a âncora e os testes. **Não publicar.**

### Task 2 (painel CCE): agentes e pipeline de rascunho
**Files:** `src/anuncios.js` (novo: pipeline e cliente das rotas); `src/agentes.js` (6 `DEFINICOES`, setor `anuncios`, sistemas `ml`/`api`); `src/sistemas-agentes.js`, se precisar; `src/escritorio.js`; teste `test/anuncios.test.js`.
- **Interfaces:**
  - `async montarRascunho(motor, candidato) -> Rascunho`, com `Rascunho = {productId, sku, titulo, descricao, fotos, categoria:{id, nome}, atributos:[{id, valor}], preco, custo, comissao, frete, liquido, margemPct, referencia:[...], validate:{ok, erros}, voltas, problemas:[...]}`.
  - Passos, cada um um agente com evento e passo próprios:
    - Sabrina escolhe;
    - Caio, pela categoria e pelos atributos;
    - Renata, pela referência;
    - Tito, pelo título e pela descrição (IA, com o limite de caracteres da categoria);
    - Paulo calcula o preço = o menor valor que dá `margemMinima` sobre o custo, depois de comissão + frete + taxa. Ele compara com a mediana da referência. Se o mercado estiver abaixo do preço mínimo, marca `alertaMargem`;
    - Regina confere (regras + `validar`) e devolve para o agente certo, até 2 vezes.
  - O rascunho final vira uma proposta `{tipo:'anuncio', agenteId:'regina'|'sabrina', rascunho, correcao:"O que vai ser publicado", porque:"Por quê"}`.
- **Rotina:** a Sabrina roda 1 vez a cada 2 h, das 08h às 20h, e respeita os 5 rascunhos por dia. Não repete produto que tem proposta pendente ou que foi recusado há menos de 30 dias.
- [ ] **Teste falhando** (rotas fake):
  - candidato celular nunca vira rascunho;
  - o preço calculado dá ≥ 20%;
  - mercado abaixo → `alertaMargem`;
  - validate com erro → volta ao Caio; na 3ª → "precisa de ajuda";
  - 6º rascunho do dia não sai;
  - nenhum caminho chama "publicar".
- [ ] **Implementar.** Rodar a suíte (só as 2 falhas antigas).

### Task 3 (painel CCE): card da proposta de anúncio e sala de Anúncios
**Files:** `public/escritorio.html`, `public/agentes.html`, `public/escritorio-regras.js`; testes de tela.
- **Card "Anúncio para o ML":**
  - fotos em carrossel, título, categoria (caminho), atributos;
  - quadro de preço (preço, custo, comissão, frete, líquido, margem R$ e %, com selo vermelho se `alertaMargem`);
  - a referência de mercado (3 a 5 itens, com preço);
  - o validate (✅ ou erros).
  - Botões: Aprovar ("Aprovado — publica na Parte B"), Pedir ajuste, Conversar, Editar eu mesmo (título, descrição, preço) e Recusar.
  - Na Parte A, aprovar só marca `aprovada`, e o card mostra "aguardando publicação (Parte B)".
- **Sala 📣 Anúncios:** os 6 bonecos novos com acessórios. Lia, Sofia e Vitória ficam como vagas "chegando".
- [ ] **Testes de tela:**
  - o card mostra a margem e o selo de alerta;
  - Editar preço recalcula a margem;
  - celular 390 px sem rolagem lateral.
- [ ] **Prints** desktop e iPhone 13 do card.

### Task 4: publicação
- [ ] MdV: o Pedro publica a Task 1 (publicar.md).
- [ ] Painel: versão 1.35.0, pelo SERVIDOR.md, com `touch data/publicando`, cache-bust no import e reiniciar só o painel.
- [ ] Conferir:
  - a Sabrina roda 1 vez manualmente (`agentes rodar sabrina`) e gera no máximo 1 rascunho real no 📥;
  - nada publicado no ML (conferir a lista de anúncios: igual antes/depois).
- [ ] SERVIDOR.md e o lixo.
