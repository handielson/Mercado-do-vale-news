# 🎬 Vivi da Vitrine — fotos e vídeos do Canva para o MdV e as plataformas (15/12/2026)

## Por quê
A foto do Bling é do fornecedor: serve para o Bling, não para o MdV nem para as plataformas.
O dono monta as fotos e os vídeos dos produtos no Canva e não quer exportar, renomear nem subir nada à mão.

## O que o dono faz
- Cria o design no Canva com o **SKU no fim do nome** (ex.: "Mouse com Fio Óptico USB 1200dpi Lehmox LEY-28").
- SKU da variação (ex.: LEY-180-PT) = fotos/vídeo daquela cor. SKU do pai (LEY-180) = vale para todas as cores.
- Foto: cada página é uma foto; **página 1 = principal**; as outras na ordem.
- Vídeo: design de vídeo (exporta MP4). Áudio como está no Canva (mudo sai mudo).
- Design sem SKU conhecido no fim do nome é ignorado.

## O que a Vivi faz (agente do painel do servidor de casa, a cada 30 min)
1. Lista os designs do Canva (Connect API, integração própria "Vivi MdV", OAuth uma vez pelo painel) e pega os novos ou alterados (`updated_at`).
2. Acha o SKU pelo último pedaço do título e confere no MdV. Sem SKU → ignora (sem aviso).
3. **Foto**: exporta PNG de todas as páginas → tira o fundo da página 1 de cada SKU (no servidor; foto de ambiente fica como está) →
   - site: WebP com fundo transparente, nome bom para o Google (`nome-marca-modelo-cor-N.webp`) e alt "Nome Marca Modelo cor – foto N";
   - plataformas: JPG fundo branco puro;
   - grava as fotos no produto/variação do MdV (rota de upload de imagem do produto) e troca as fotos dos anúncios da Shopee e do ML.
4. **Vídeo**: exporta MP4 → confere a trilha de áudio contra o design → sobe em `videos` do Synology como `SKU.mp4` (padrão atual) →
   vídeo do produto no MdV → Shopee (1 por anúncio: o do pai; sem ele, o da variação principal) → ML não aceita por API: entra na lista 🎬 e aviso no Telegram.
5. Backup: original do Canva no Synology, pasta por SKU.
6. Anúncio que ainda não existe: guarda e aplica quando ele for publicado.
7. Design editado depois: troca a mídia antiga pela nova.

## Regras
- **Vídeo e foto nunca travam** Entrada, publicação ou qualquer outro agente.
- Bling continua com 1 foto do fornecedor por produto/variação (não é vitrine).
- Página/anúncio com vendas: a troca de foto/vídeo é permitida (não muda título, preço nem variação).
- Avisos: 📊 Resultados só quando postou ("🎬 Vídeo do LEY-28 postado: MdV ✅ Shopee ✅ ML aguardando você"); problema (fundo ruim, áudio divergente, SKU duplicado) no Telegram com número. Nada enquanto processa.
- Segredos do Canva (client secret, tokens) só no servidor, digitados pelo dono no painel; nunca no chat, no git ou em log.

## Abordagens consideradas
- Pasta no Synology onde o dono joga o que baixou do Canva — mais simples de ligar, mas exige baixar e jogar à mão. Fica como reserva.
- Conector do Canva deste chat — funciona só aqui, não no servidor.
- **Escolhida: Connect API com integração própria** (pública em rascunho, só a conta do dono, sem revisão do Canva; exige MFA).

## Etapas
1. Conexão: campo da chave + botão "Conectar Canva" no painel, OAuth, lista de designs com SKU (só leitura).
2. Vídeos (MdV + Shopee + lista do ML).
3. Fotos (tirar fundo, WebP/JPG, MdV, Shopee, ML).
4. Ligar a rotina de 30 min.
