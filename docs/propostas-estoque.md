# Propostas de correção de estoque (formato único)

Vale para a **Estela do Estoque** e o **Miguel do Mercado** (e qualquer agente de estoque novo).
Código: `services/stockProposalsCore.cjs` (formato, lista de ações e validação) e `services/stockProposalsServer.cjs` (rotas).
Teste: `node --test tmp-tests/stock-proposals.test.cjs`.

## Regra de ouro
- O agente só **propõe**. Nada é corrigido sem o dono aprovar na aba **Aprovar** do painel do servidor de casa.
- Só existem as ações da lista fechada abaixo. Qualquer outra coisa vira **aviso** (sem botão).
- Cada ação usa o caminho oficial que já existe no MdV. Nada de atalho direto no banco.

## Formato (versão 1)
```js
{
  formato: 1,
  id: 'estela:<hash>' | 'miguel:<hash>',   // estável: o mesmo problema dá sempre o mesmo id
  agente: 'estela' | 'miguel',
  tipo: 'venda_sem_saida_bling',             // tipo do achado do agente
  severidade: 'erro' | 'atencao' | 'conferir',
  produto: { id, sku, nome } | null,
  resumo: 'texto simples para o dono',
  prova: { ... },                            // números e referências que provam o problema
  acao: { tipo: '<ação da lista>', texto: 'o que vai ser feito', parametros: { ... } } | null,
  aviso: 'texto' | null,                     // quando não há ação permitida: só aviso
  desfazer: { possivel: true|false, como: 'texto' },
  risco: { nivel: 'baixo'|'medio'|'alto', texto: '...' },
  dinheiro: true|false,                      // mexe em caixa/estorno: o painel pede confirmação a mais
  confirmar_com: '#AB12CD34' | null,         // o que o dono digita na confirmação a mais
  assinatura: '<hash>',                      // hash da ação + parâmetros (a rota calcula)
  desde: 'AAAA-MM-DD HH:MM:SS' | null,
}
```
- `assinatura` muda quando muda a ação ou os parâmetros. Recusar grava `id + assinatura`: a mesma proposta **não volta igual**;
  se os números mudarem, ela volta como proposta nova.
- O Miguel pode mandar `acao.tipo` + `acao.parametros`, `desfazivel` (bool) e `risco` (texto): a rota converte para este formato.

## Ações permitidas (lista fechada)
| Ação | Agente | O que faz (caminho oficial) | Dinheiro | Desfazer |
|---|---|---|---|---|
| `encerrar_revisao_venda` | estela | fecha a venda em revisão com a evidência do Bling (`saleStockReconciliation.reconcileStock`) | não | não (o registro fica no log da venda) |
| `lancar_saida_bling` | estela | lança no Bling a saída do acessório da venda do PDV (`/api/bling?resource=stock-sync`, a mesma do PDV), observação `Venda #XXXXXXXX — PDV Mercado do Vale (lançamento corretivo)`, depois de conferir os avisos do Bling | não | sim: entrada (E) da mesma quantidade no Bling |
| `cancelar_venda_duplicada` | estela | cancela a venda repetida pelo fluxo do PDV (status, devolução por local, Bling E, créditos de entrega) sem devolver aparelho que continua vendido na outra venda | **sim** (estorno no caixa aberto) | não |
| `ajustar_bling_celular` | estela | sincronização de celulares (`phoneBlingStockSync.syncProduct`, balanço). Em simulação nada vai ao Bling | não | sim: novo balanço com o número antigo |
| `reenviar_estoque_anuncio` | miguel | reenvia o estoque do anúncio pelo envio normal (`syncMarketplaceStockAfterLocalMutationVps`) | não | não (o número antigo fica na prova) |
| `baixa_aparelho` | estela | baixa administrativa do aparelho (`stockWriteOffs.create`, grava só no MdV) | não | não automático |
| `devolver_estoque_cancelamento` | estela | pedido de marketplace cancelado depois da etiqueta impressa e o estoque não voltou sozinho (`marketplaceCancelAfterPrint.cjs`, fonte `cancelamentos`): confere de novo; acessório = entrada (E) no Bling (`/api/bling?resource=stock-sync`, observação `Devolução do pedido <canal> <pedido> cancelado (pacote não enviado)`); celular = aparelho volta a disponível (`PUT /units/:id`); registra `proposta_devolvida` para o cancel-stock não cancelar de novo | não | sim: saída (S) no Bling ou aparelho vendido de novo |

## Rotas (chave do monitor, `x-agent-key`)
- `GET /agent/monitor/stock-proposals` — só leitura: propostas abertas e avisos.
- `POST /agent/monitor/stock-proposals/aplicar` — `{ id, assinatura, aprovacao: { admin: { nome, id? }, aprovado_em }, confirmacao_dinheiro? }`.
  Sem aprovação registrada (quem e quando, nos últimos 15 min) é recusado. Executa uma ação; aplicar de novo não repete
  (devolve o resultado anterior). Tudo vai para o histórico `stock_proposal_log` (antes, depois, resultado).
- `POST /agent/monitor/stock-proposals/recusar` — `{ id, assinatura, recusado_por, motivo? }`.
- `GET /agent/monitor/stock-proposals/historico` — últimas aplicações e recusas.

Aplicada ou falhou: aviso no grupo do agente (Estela → 📦 Estoque MdV; Miguel → 🛒 Marketplaces MdV).
