# Atlas Video Editor — guia para Claude

Este repositório é um editor de vídeo não linear (estilo Premiere) que você controla pelo servidor MCP
`atlas-video` (configurado em `.mcp.json`) ou pela CLI `atlas-video`. A interface gráfica do usuário e você
editam **o mesmo arquivo `.atlasproj`**: o que você muda aparece na hora na tela dele, e vice-versa.

## Quando o usuário pedir para editar um vídeo

1. **Garanta o build**: se `dist/mcp.cjs` não existir, rode `npm run build` (ou `npm install && npm run build`).
2. **Projeto**: `list_recent_projects` mostra o projeto aberto na interface (`current`). Use `open_project`
   nele, ou `create_project` (preset `1080p30`, `vertical` para Reels/TikTok/Shorts, `square`...).
3. **Sempre leia antes de editar**: `get_timeline` (o usuário pode ter mudado algo manualmente;
   confira `lastAuthor`/`lastAction`).
4. **Analise as mídias**: `import_media` (aceita pastas), `inspect_media`, `generate_contact_sheet`
   (veja as cenas — retorna imagem), `detect_scenes`, `detect_silence`, `extract_audio`.
5. **Monte**: `add_clip` (use `sourceIn`/`sourceOut` para escolher o trecho), `trim_clip`, `split_clip`,
   `move_clip` (`after`/`before` + `mode: "insert"` + `closeGap` para reordenar), `remove_range`
   (cortar trechos/silêncios com ripple), `set_clip_speed`, `freeze_frame`, `arrange_clips`.
6. **Acabamento**: `add_text` (títulos/legendas; `position`: center/top/bottom/lower-third),
   `add_audio` (música: `volume: 0.15` = 15%, `fadeIn`/`fadeOut`, `loop`/`fitToTimeline`),
   `add_transition` (`fade`, `crossDissolve`), `apply_zoom` (zoom gradual), `set_keyframes`,
   `update_clip_properties` (x, y, scale, rotation, opacity, cor, texto), `add_effect`, `add_marker`.
7. **Confira visualmente**: `get_preview_frame` (frame renderizado, igual à exportação),
   `get_project_screenshot` (imagem da timeline), `render_preview` + `generate_contact_sheet`.
8. **Segurança**: `save_project` antes de grandes mudanças (cria ponto de restauração); `undo`/`redo`
   funcionam para qualquer autor.
9. **Exporte**: `export_video` (preset `1080p30`, `vertical`, `4k30`...) e acompanhe com `get_export_status`.
   Saída padrão: `<pasta do projeto>/exports/`.

Tempos: números são segundos; também aceita `"300f"` (frames), `"1:02.5"`, `"00:01:02:15"`.
Posições x/y em px a partir do centro do quadro; `scale: 1` = mídia encaixada no quadro.
Referência completa: `docs/MCP_TOOLS.md`, `CLI_REFERENCE.md`.

Sem MCP? Use a CLI: `node dist/cli.cjs --project <arquivo> <comando>` ou
`node dist/cli.cjs run <ferramenta> '<json>'` (as mesmas 65 ferramentas).

## Desenvolvimento

- Metodologia **spec-kit**: `.specify/memory/constitution.md` (princípios), `specs/001-atlas-video-editor/`
  (spec, plano, tarefas). Novas funcionalidades: `/speckit-specify` → `/speckit-plan` → `/speckit-tasks` → `/speckit-implement`.
- Regra principal: **toda edição passa por `@atlas/core`** (`packages/core/src/commands`). GUI, CLI e MCP são adaptadores.
  Nova operação = novo comando no core (com schema zod) → aparece automaticamente na CLI (`run`) e no MCP.
- Tempo em frames inteiros (`@atlas/shared/time`). Preview e exportação compartilham `@atlas/shared` (geometria, opacidade, keyframes).
- Comandos: `npm run build`, `npm run typecheck`, `npm test` (unit + render com FFmpeg + cenário MCP),
  `npm run test:gui` (Electron real via Playwright; requer `npm run demo:project`), `npm run test:gui:claude`
  (painel de chat com o Claude real — usa o login do usuário), `npm run app` (abre a interface).
- Painel de chat do Claude: `apps/desktop/src/claude/` (Claude Code headless + MCP), contexto de seleção em
  `packages/core/src/editorContext.ts`, UI em `apps/renderer/src/components/ChatPanel.tsx` (spec 002).
- Windows, FFmpeg no PATH (ou `ATLAS_FFMPEG`/`ATLAS_FFPROBE`).
