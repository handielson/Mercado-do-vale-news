# MdV TV (app da TV da loja)

App Android TV mínimo: WebView deitada, tela cheia, que abre `https://www.mercadodovale.com.br/tv` (ou a URL do extra `url`, ex.: `?tela=<id>`), vira tela inicial e volta sozinho se a internet cair.

- Instalação e atualização nas TVs: automáticas pela Telma (servidor da loja), a partir do cadastro em Admin → TV da loja.
- APK publicado em `public/downloads/mdv-tv.apk` (versão em `public/downloads/mdv-tv.json`).
- Assinatura: `keystore.properties` + `mdv-tv-assinatura.keystore` ficam FORA do git, na pasta de chaves do PC (`mdv-claude-ssh`). Copie os dois para esta pasta antes de compilar. Sem a mesma chave, a TV recusa a atualização por cima.
- Compilar: `gradle assembleRelease` (AGP 8.6.1, compileSdk 35). Saída: `app/build/outputs/apk/release/app-release.apk`.
