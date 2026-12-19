# MdV Bancada — design

Data: 19/12/2026 · Dono: Handielson · Status: aguardando aprovação

## Para que serve
Ter **prova em vídeo** de cada pacote que sai (envio) e de cada pacote que volta (devolução) dos marketplaces, contra comprador fraudulento.
Na mesma tela, as tarefas da bancada: lista do que embalar, movimentar estoque e imprimir etiqueta.

## Objetivos
- Bipar a etiqueta do pacote começa a gravar; bipar de novo o mesmo código termina. Confirmação clara de "vídeo salvo".
- O vídeo fica ligado ao pedido (número do marketplace e do Bling), com data, hora e se foi envio ou devolução.
- Monitor dividido: câmera ao vivo de um lado, funções do outro.
- Lista dos pedidos a embalar com foto, local no depósito, estoque agora e depois da venda, aviso de última peça.
- Etiqueta de produto: bipa o produto, diz quantas, imprime.
- Movimentar estoque como no app de estoque que já existe.

## Fora do escopo agora
- Número do pedido escrito dentro da imagem (exigiria reprocessar o vídeo; fica no nome do arquivo e no MdV).
- Reconhecimento automático do que entrou no pacote.
- Vários postos de embalagem (o desenho permite, mas começa com um).

## Anti-objetivos (seria fracasso mesmo funcionando)
- Pacote fechado sem vídeo e sem ninguém perceber.
- Vídeo salvo que não abre ou não acha o pedido na hora da reclamação.
- A bancada travar o trabalho quando a internet cair.

## Equipamento
- **TV Box Android** ligada no monitor pelo HDMI (dispensa tablet com saída de vídeo). Modelo, Android e memória: a conferir com o dono.
- **Câmera**: uma das câmeras do gravador XMEye (NVR), na mesma rede. Imagem pelo RTSP do gravador.
- **Leitor de código** USB (funciona como teclado). Mouse/teclado USB para o resto.
- **Impressora de etiqueta**: a Marklife P50 (Bluetooth), como no app de estoque.

## Abordagens consideradas
1. **TV Box grava** a imagem do gravador (RTSP), copiando o vídeo sem reprocessar. ✅ escolhida pelo dono ("podemos até gravar no TV Box").
   Confirmação real na hora, não depende do gravador estar gravando, funciona sem internet (sobe depois).
2. Gravador grava e a gente só marca início/fim e baixa o trecho depois. Descartada: sem confirmação na hora, depende do disco do gravador e baixar trecho do XMEye é trabalhoso.

## Como funciona

### Tela (monitor deitado)
- Esquerda (~60%): câmera ao vivo; escolhe a câmera numa lista (fica gravado). Durante a gravação: moldura vermelha, "🔴 Gravando pedido 2612…" e cronômetro.
- Direita: abas **Embalar**, **Estoque**, **Etiqueta**.

### Embalar (envio e devolução)
- O leitor está sempre "ouvindo". Bipou a etiqueta → o app pergunta ao MdV que pedido é (código de rastreio, número do pedido Shopee/ML/TikTok ou QR da etiqueta).
- O MdV responde: pedido, canal, envio ou devolução (devolução = pedido com devolução aberta no MdV), itens.
- Começa a gravar. Mostra o pedido e os itens com foto.
- Bipar o mesmo código → para. Também tem o botão "Finalizar".
- Bipar **outro** código com um gravando → finaliza o atual e começa o novo (fluxo contínuo).
- Código que o MdV não reconhece → grava assim mesmo como "pedido não identificado", com o código lido, para não perder a prova; aparece em amarelo para conferir depois.
- Ao parar: confere que o arquivo existe e tem duração > 0 → "✅ Vídeo salvo (2 min 14 s)". Se falhar: alerta vermelho e som, e o pacote não sai da lista.
- Arquivo: `AAAA-MM-DD_HHMMSS_<canal>_<pedido>_<envio|devolucao>.mp4`.
- Limite de segurança: grava no máximo 15 min por pedido (configurável); passou disso, finaliza sozinho e avisa.

### Guardar e subir
- Grava primeiro na TV Box. Uma fila sobe para o NAS (Synology) e registra no MdV: pedido, canal, tipo, início, fim, duração, tamanho, onde está.
- Sem internet: fica na fila e sobe depois; a tela mostra "3 vídeos esperando subir".
- Só apaga da TV Box depois que o MdV confirmar o upload; se o espaço da TV Box ficar baixo, avisa.
- Guarda por 120 dias no NAS (configurável); pedido com reclamação/devolução aberta não apaga.
- No MdV, a venda/pedido ganha "🎥 Vídeo da embalagem" (e "da devolução") para abrir e baixar.

### Lista do dia
- Pedidos dos marketplaces prontos para embalar, na ordem de envio.
- Cada um: foto do produto, nome, quantidade, local no depósito, estoque agora → depois da venda.
- Última peça: "⚠️ Última peça — conferir estoque e preparar compra"; o produto entra na Lista de Compras.
- Pedido filmado vai para "Embalados hoje"; o que falta fica em cima.

### Etiqueta
- Bipa o produto (EAN/QR/SKU), digita a quantidade, imprime na P50. Mesmo formato e regras do app de estoque (inclui conferir se o rolo tem etiquetas).

### Estoque
- As mesmas telas de movimentação do app "MDV Admin Estoque" (leitura, origem, destino, quantidade).

## O que o dono decidiu
- Câmera do gravador XMEye.
- TV Box no lugar do tablet, ligada no monitor.
- Gravar na TV Box (abordagem 1).
- Bipar o mesmo código para começar e para terminar (e também aceitar outro código para trocar de pedido).

## Chamadas minhas (o dono pode mudar)
- Vídeos no NAS da Synology, 120 dias, nome com data/canal/pedido/tipo.
- Número do pedido fora da imagem.
- Pedido não reconhecido também é gravado.
- Limite de 15 min por gravação.
- App novo "MdV Bancada", nativo Kotlin, reaproveitando o código do app de estoque (login, leitura, P50, movimentação).

## Fica para quem construir
- Como ler o RTSP no Android e salvar MP4 sem reprocessar (Media3/ExoPlayer para exibir; gravação por cópia do H.264).
- Rotas novas na API do MdV: identificar pedido pelo código lido, registrar vídeo, lista do dia, confirmação de upload.
- Como o arquivo chega ao NAS (upload pela API do MdV ou direto no NAS).
- Login e tela "modo quiosque" na TV Box (abre sozinha ao ligar).

## A conferir com o dono antes de construir
- Modelo da TV Box (Android, RAM, armazenamento).
- Se a TV Box e o gravador ficam na mesma rede.
- Usuário/senha do gravador para o RTSP (ele digita no app, não no chat).
