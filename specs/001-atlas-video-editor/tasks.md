# Tasks: Atlas Video Editor

**Input**: spec.md, plan.md
Formato: `[ID] [P?] [Story] Descrição` — `[P]` = paralelizável.

## Phase 1: Setup (Etapa 1 — Fundação)

- [x] T001 Monorepo npm workspaces, tsconfig base, Vitest, scripts (`build`, `typecheck`, `test`)
- [x] T002 [P] `packages/shared`: tipos do modelo, tempo (frames), presets de export, geometria/keyframes
- [x] T003 [P] Gerador de mídias de teste via FFmpeg `lavfi` (`demo/make-media.mjs`)

## Phase 2: Foundational

- [x] T004 `packages/render/ffmpeg`: localizar FFmpeg/FFprobe, executar com progresso e cancelamento
- [x] T005 `packages/render/probe`: inspect_media (duração, resolução, fps, codecs, áudio, tamanho, tags)
- [x] T006 `packages/core/model`: criação de projeto, faixas padrão, ids
- [x] T007 `packages/core/store`: ProjectStore (abrir/salvar atômico, lock, revisão, rebase, autosave, backups, recuperação)
- [x] T008 `packages/core/history`: undo/redo persistente com autor
- [x] T009 Testes de store/histórico

## Phase 3: US1 — Claude edita por ferramentas (Etapas 2–4)

- [x] T010 [US1] Comandos de mídia: importar (probe), remover, pastas, relink, mídias ausentes
- [x] T011 [US1] Comandos de timeline: add_clip, remove (ripple), split, trim, move, duplicate, speed, freeze frame
- [x] T012 [US1] Comandos: texto, áudio, transição, efeito, volume, marcador, propriedades, keyframes, faixas
- [x] T013 [US1] Testes unitários de todos os comandos
- [x] T014 [US1] Render: graph builder (vídeo, imagem, texto, áudio, transições, cor, keyframes, intervalo)
- [x] T015 [US1] Render: export jobs (progresso, cancelamento, histórico), render_preview, get_preview_frame
- [x] T016 [US1] Render: thumbnail, contact sheet, waveform peaks, extract_audio, detect_silence, detect_scenes, timeline image, SRT
- [x] T017 [US1] Testes de render com FFmpeg real (duração, streams, frame de cor conhecida)
- [x] T018 [US1] CLI `atlas-video` com todos os comandos e `--json`
- [x] T019 [US1] Servidor MCP stdio com todas as ferramentas (zod)
- [x] T020 [US1] Teste MCP via cliente do SDK (InMemory/stdio)

## Phase 4: US2/US3 — GUI e sincronização (Etapas 1–2)

- [x] T021 [US2] Electron main: janela segura, IPC para core, protocolo `atlas-media://`, diálogos, watcher
- [x] T022 [US2] Preload: API mínima tipada (`window.atlas`)
- [x] T023 [US2] Renderer: layout 5 regiões, tema escuro próprio, estado (store) sincronizado
- [x] T024 [US2] Painel de mídia (importar, buscar, filtrar, pastas, miniaturas, arrastar)
- [x] T025 [US2] Monitor (play/pause, frames, volume, escala, tempo) com compositor canvas
- [x] T026 [US2] Timeline (régua, playhead, zoom, scroll, miniaturas, waveforms, seleção múltipla, drag, trim pelas bordas, snap, razor, faixas lock/hide/mute/rename)
- [x] T027 [US2] Painel de propriedades (vídeo, texto, áudio, cor, keyframes)
- [x] T028 [US2] Barra de ferramentas, atalhos, diálogo de exportação com progresso/cancelar/histórico
- [x] T029 [US3] Sincronização externa (watch → reload) e indicador de autor/revisão

## Phase 5: Validação e polimento (Etapa 5)

- [x] T030 Teste E2E do cenário de 10 passos (tests/e2e)
- [x] T031 Projeto de demonstração (`demo/`)
- [x] T032 Executar o app e validar fluxo manual (screenshot)
- [x] T033 Documentação: README, ARCHITECTURE, ROADMAP, MCP_SETUP, USER_GUIDE, CLI_REFERENCE
- [x] T034 `.mcp.json` para Claude Code + exemplo Claude Desktop; CLAUDE.md com guia de edição para Claude

## Dependencies & Execution Order

Setup → Foundational → US1 (core/render/CLI/MCP) → US2/US3 (GUI) → Validação.
A GUI depende do core e do render; CLI e MCP dependem apenas de core e render.

## Validação executada (2026-12-01)

- `npm test`: 36 testes (motor, renderização com FFmpeg real, cenário de 10 passos via cliente MCP oficial).
- `npm run test:gui`: 11/11 verificações no Electron real (abrir, reproduzir, dividir, arrastar, edição externa do
  Claude refletida, Ctrl+Z, exportação pela interface).
- Servidor `dist/mcp.cjs` verificado via stdio (65 ferramentas, imagem em get_preview_frame).
