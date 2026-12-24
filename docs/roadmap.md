# Roadmap

Ideias aceitas, ainda sem data. Cada uma passa por um plano aprovado antes do código (ver `CLAUDE.md`); ao ser entregue,
sai daqui e entra em `docs/features.md`.

## Legendas ASS com o estilo original

Mostrar letreiros, posições, fontes e karaokê como no arquivo, com o JASSUB, e deixar escolher entre `original` e
`simplified` (o texto simples de hoje).

- Validar o JASSUB dentro do app Tauri real, não só no navegador.
- A CSP precisa de `'wasm-unsafe-eval'` e `connect-src 'self'`: revisar a seção Segurança do `CLAUDE.md`.
- Extrair do vídeo as fontes anexadas, no Rust, pelo índice do stream (o ffmpeg recusa nomes com espaços).
- Limitar a resolução do desenho em máquinas lentas.
