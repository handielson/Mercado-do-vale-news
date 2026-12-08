#!/bin/bash
# n8n-guardiao-v1 (08/12/2026, pedido do dono): "vamos criar uma rotina de reiniciar às 00:00 ... assim acaba com esse problema de memória?"
# Caso de 08/12: n8n ligado havia ~17 h com 4,3 GB e CPU em 240%; nós de milissegundos levando 60 s+, respostas de 2 a 4 min,
# mensagens presas em "new" e "Task request timed out". Reiniciar resolveu (0,9 GB, respostas de 10-15 s).
# Roda pelo cron a cada 5 min (sem IA, não gasta token):
#   1. Reinício diário entre 00:00 e 00:59 (Recife), uma vez por dia.
#   2. Reinício de emergência: memória acima de MEM_MB, OU mediana das respostas dos últimos 15 min acima de LENTO_S
#      (com pelo menos 3 execuções), OU 3+ mensagens presas em "new" há mais de 2 min. Intervalo mínimo de 30 min entre reinícios.
#   3. Antes de reiniciar espera não ter execução em andamento (noturno até 10 min; emergência até 2 min, depois reinicia mesmo
#      assim, porque travado ninguém é atendido). O reinício leva ~20 s: o Doutor Davi (painel de casa) só alerta depois de
#      conferir de novo (~78 s), então não dispara aviso (como em 08/12). A VPS não alcança o servidor de casa para avisar antes.
#   4. Registro: uma linha por rodada (memória, média, presas) em LOG_MEM e cada reinício em LOG; serve para achar a causa.
# Teste: MDV_N8N_GUARDIAO_SO_DECIDIR=1 com FAKE_* imprime só a decisão (tmp-tests/n8n-guardiao.test.cjs).
set -u
export TZ=America/Recife
WORKFLOW=${MDV_N8N_WORKFLOW:-SkrkB4vyKVDnQ68t}
MEM_MB=${MDV_N8N_MEM_MB:-3072}
LENTO_S=${MDV_N8N_LENTO_S:-90} # mediana normal ~32 s (rajada de 10 s + IA); 08/12 ruim: média 130 s
PRESAS_MIN=${MDV_N8N_PRESAS:-3}
INTERVALO_MIN_S=${MDV_N8N_INTERVALO_S:-1800}
ESTADO=${MDV_N8N_GUARDIAO_ESTADO:-/var/lib/mdv/n8n-guardiao.estado}
LOG=${MDV_N8N_GUARDIAO_LOG:-/var/log/mdv-n8n-guardiao.log}
LOG_MEM=${MDV_N8N_GUARDIAO_LOG_MEM:-/var/log/mdv-n8n-memoria.log}
SERVICO=${MDV_N8N_SERVICO:-n8n_n8n}
HEALTH=${MDV_N8N_HEALTH:-http://127.0.0.1:5678/healthz}

agora_s=${FAKE_AGORA_S:-$(date +%s)}
hora=${FAKE_HORA:-$(date +%H)}
hoje=${FAKE_HOJE:-$(date +%F)}

ultimo_reinicio=0; ultimo_noturno=""
if [ -f "$ESTADO" ]; then
  # shellcheck disable=SC1090
  ultimo_reinicio=$(sed -n 's/^ultimo_reinicio=\([0-9]*\)$/\1/p' "$ESTADO"); ultimo_noturno=$(sed -n 's/^ultimo_noturno=\([0-9-]*\)$/\1/p' "$ESTADO")
  ultimo_reinicio=${ultimo_reinicio:-0}
fi
[ -n "${FAKE_ULTIMO_REINICIO:-}" ] && ultimo_reinicio=$FAKE_ULTIMO_REINICIO
[ -n "${FAKE_ULTIMO_NOTURNO+x}" ] && ultimo_noturno=$FAKE_ULTIMO_NOTURNO

db() { docker ps -q -f name=n8n_n8n-db | head -1; }
sql() { docker exec "$(db)" sh -c 'psql -U "${POSTGRES_USER:-n8n}" -d "${POSTGRES_DB:-n8n}" -At -c "$0"' "$1" 2>/dev/null; }
mem_mb() {
  local c; c=$(docker ps -q -f "name=${SERVICO}\.1\." | head -1); [ -z "$c" ] && { echo 0; return; }
  docker stats --no-stream --format '{{.MemUsage}}' "$c" | awk '{v=$1; n=v+0; if (v ~ /GiB/) n*=1024; else if (v ~ /KiB/) n/=1024; printf "%d", n}'
}
# só execuções depois que o n8n atual subiu: as lentas de antes de um reinício (manual ou nosso) não contam de novo
subiu_em() { local c; c=$(docker ps -q -f "name=${SERVICO}\.1\." | head -1); [ -n "$c" ] && docker inspect -f '{{.State.StartedAt}}' "$c" | cut -c1-19 || echo 1970-01-01T00:00:00; }
media_s() { local s; s=$(subiu_em); sql "SELECT COALESCE(round(percentile_cont(0.5) within group (order by extract(epoch from (\"stoppedAt\"-\"startedAt\")))),0)||'|'||count(*) FROM execution_entity WHERE \"workflowId\"='$WORKFLOW' AND \"stoppedAt\" IS NOT NULL AND \"startedAt\" > GREATEST(now() - interval '15 minutes', '${s}Z'::timestamptz)"; }
presas() { sql "SELECT count(*) FROM execution_entity WHERE status='new' AND \"createdAt\" < now() - interval '2 minutes' AND \"createdAt\" > now() - interval '2 hours'"; }
andamento() { sql "SELECT count(*) FROM execution_entity WHERE status IN ('new','running') AND \"createdAt\" > now() - interval '2 hours'"; }

mem=${FAKE_MEM_MB:-$(mem_mb)}
if [ -n "${FAKE_MEDIA_S:-}" ]; then media=$FAKE_MEDIA_S; amostras=${FAKE_AMOSTRAS:-10}; else IFS='|' read -r media amostras <<<"$(media_s)"; fi
media=${media:-0}; amostras=${amostras:-0}
npresas=${FAKE_PRESAS:-$(presas)}; npresas=${npresas:-0}

motivo=""
desde=$((agora_s - ultimo_reinicio))
if [ "$hora" = "00" ] && [ "$ultimo_noturno" != "$hoje" ]; then motivo="noturno"
elif [ "$desde" -ge "$INTERVALO_MIN_S" ]; then
  if [ "$mem" -ge "$MEM_MB" ]; then motivo="memoria ${mem} MB (limite ${MEM_MB})"
  elif [ "$amostras" -ge 3 ] && [ "$media" -ge "$LENTO_S" ]; then motivo="lento: mediana ${media} s em ${amostras} respostas (limite ${LENTO_S})"
  elif [ "$npresas" -ge "$PRESAS_MIN" ]; then motivo="${npresas} mensagens presas sem comecar"
  fi
fi

if [ "${MDV_N8N_GUARDIAO_SO_DECIDIR:-}" = "1" ]; then echo "${motivo:-nada}"; exit 0; fi

mkdir -p "$(dirname "$ESTADO")"
exec 9>/run/n8n-guardiao.lock; flock -n 9 || exit 0
echo "$(date '+%F %T') mem=${mem}MB media=${media}s/${amostras} presas=${npresas}${motivo:+ -> reiniciar: $motivo}" >> "$LOG_MEM"
if [ "$(wc -c < "$LOG_MEM")" -gt 5000000 ]; then tail -n 20000 "$LOG_MEM" > "$LOG_MEM.tmp" && mv "$LOG_MEM.tmp" "$LOG_MEM"; fi
[ -z "$motivo" ] && exit 0

espera=120; [ "$motivo" = "noturno" ] && espera=600
inicio=$(date +%s); ocupadas=0
while :; do
  ocupadas=$(andamento); ocupadas=${ocupadas:-0}
  [ "$ocupadas" -eq 0 ] && break
  [ $(( $(date +%s) - inicio )) -ge "$espera" ] && break
  sleep 10
done
esperou=$(( $(date +%s) - inicio ))
docker service update --force --detach=false "$SERVICO" >/dev/null 2>&1; rc=$?
ok=0
for _ in $(seq 1 24); do
  if [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$HEALTH")" = "200" ]; then ok=1; break; fi
  sleep 5
done
sleep 20; depois=$(mem_mb)
noturno=$ultimo_noturno; [ "$motivo" = "noturno" ] && noturno=$hoje
printf 'ultimo_reinicio=%s\nultimo_noturno=%s\n' "$(date +%s)" "$noturno" > "$ESTADO"
echo "$(date '+%F %T') reinicio: $motivo | antes ${mem}MB media ${media}s presas ${npresas} | esperou ${esperou}s (${ocupadas} em andamento) | docker rc=$rc healthz=$([ $ok -eq 1 ] && echo ok || echo FALHOU) | depois ${depois}MB" >> "$LOG"
