# feat: dark mode and social link preview

**Data:** 2026-06-19
**Commit:** a6d3050
**Branch:** main
**Arquivos alterados:** public/theme.js (novo), public/styles.css, public/index.html, public/admin.html, public/og-image.png (novo), assets/og-card.html (novo), README.md

## O que foi feito
- **Dark mode** com detecção da preferência do sistema, toggle manual na topbar
  (persistido em localStorage) e aplicação antecipada no `<head>` para evitar
  flash. Vale para o app e para a área do organizador.
- **Preview de link**: card Open Graph/Twitter 1200×630 (`public/og-image.png`)
  + meta tags no `index.html`. Fonte do card em `assets/og-card.html`.
- README com o texto de divulgação e a ressalva da tailnet.

## Por que
Dark mode virou requisito; e ao compartilhar o link da plataforma queremos um
card visual + um descritivo pronto.

## Decisões técnicas
- Tema via `data-theme` no `<html>` + variáveis CSS já existentes; só um bloco
  `[data-theme="dark"]` de override. `theme.js` carregado no head (bloqueante)
  aplica antes do paint.
- OG `og:image` relativo: o preview automático exige que o crawler acesse a URL.
  Como a tailnet é privada, o caminho é anexar a imagem + texto manualmente ou
  usar `tailscale funnel`. Documentado no README.
- Card gerado renderizando `assets/og-card.html` no Chromium (1200×630) — fácil
  de regerar se a marca mudar.

## Impacto
- Sem breaking changes. Sem novas dependências.
