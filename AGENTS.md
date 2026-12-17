# Instruções para Agentes

## Gerenciador de Pacotes
Use **npm**: `npm install`, `npm run dev`, `npm run build`

## Comandos por Arquivo
| Tarefa | Comando |
|--------|---------|
| Verificação de Tipos | `npx tsc --noEmit caminho/para/arquivo.ts` |
| Lint | Nenhum linter configurado |
| Teste | Nenhum executor de testes configurado |

## Atribuição de Commit
Commits de IA DEVEM incluir:
```
Co-Authored-By: (o nome do modelo do agente e linha de atribuição)
```
Exemplo: `Co-Authored-By: Claude Sonnet 4 <noreply@example.com>`

## Robô do WhatsApp e do Facebook/Instagram: sempre os dois (paridade-canais-v1)
Regra do dono (17/12/2026): "quando alterar um fluxo, que seja alterado nas 2".
- WhatsApp e Meta (Messenger/Instagram) são o MESMO fluxo do n8n. Regra de atendimento nova entra num nó compartilhado, nunca só num caminho.
- Só pode ser diferente: o transporte de cada canal e os desvios de canal, cada um com o motivo em `scripts/lib/n8n-paridade-canais.cjs`, e o nome da plataforma no texto (use `canalNomeV1`, nunca "pelo WhatsApp" fixo).
- Regra que depende da API do Meta (`services/metaAttendance*.cjs`) vai junto, no mesmo trabalho.
- A trava roda em todo deploy do bot (`casSql` em `scripts/deploy-n8n-meta-attendance.cjs`): fluxo com os canais diferentes não é gravado.
