# Página API — chaves de acesso para IAs externas (Muse e outras)

Data: 15/12/2026 · Aprovado pelo dono no chat ("está").

## Por quê
O dono quer que o Muse (agente da Meta) e outras IAs usem o MdV com uma chave própria,
escolhendo o que cada chave pode fazer, quanto tempo vale, e conferindo tudo o que ela fez.

## O que o dono decidiu
- Página **API** no admin, onde ele cria as chaves e escolhe o acesso.
- Formato: **API REST com token** (`Authorization: Bearer <chave>`).
- Acesso por área: Ler / Criar / Editar / Excluir.
- Validade: Sem prazo / Vence em (data e hora) / Uso único (1 chamada).
- Log de uso de cada chave, para conferir o que foi feito.

## Minhas escolhas (aprovadas junto do desenho)
- Áreas: Produtos, Estoque, Vendas (só pagas), Clientes, Financeiro (custo/margem).
  Clientes e Financeiro vêm desmarcados (dados saem para a empresa da IA).
- Modo de gravação por chave: **Vira proposta** (padrão, cai na aba Aprovar/Telegram) ou **Direto**.
- Travas que valem sempre: excluir = arquivar; estoque só pelo caminho normal (Bling);
  produto com venda não arquiva; venda paga não muda; toda gravação guarda antes/depois com Desfazer.
- A chave aparece uma vez só; no banco fica só o sha256.
- Status: Ativa, Vencida, Usada, Revogada. Aviso no Telegram 1 dia antes de vencer.
- Limite de chamadas por minuto por chave.
- Log: data/hora, ação, área, item, resultado (ok/proposta/sem acesso/travado/erro), IP, antes/depois.
  Filtros; log geral; aviso no Telegram com várias recusas seguidas.
  Guarda 1 ano para leituras; gravações ficam para sempre. Nunca guarda a chave.
- Botão "Copiar instruções para o Muse" (endereço, cabeçalho, rotas).

## Abordagens consideradas
1. **REST com token na mdv-api, módulo novo + 1 linha no server.js** (escolhida: mesmo padrão do leitor-pc-v1,
   deploy com `--api-externa-only`, não toca no resto do server.js).
2. Servidor MCP: o dono escolheu REST.
3. Serviço separado (outro processo PM2): mais um sistema para o Davi vigiar, sem ganho.

## Entrega
1. Parte 1: página, chaves, validade, log, rotas de **leitura**.
2. Parte 2: criar/editar/excluir com modo proposta/direto e as travas.

## Fica com quem constrói
Nomes de rotas, colunas exatas de cada área, layout da página seguindo o admin atual.
