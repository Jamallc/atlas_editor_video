# Tasks: Atlas Video Editor

**Input**: spec.md, plan.md
Formato: `[ID] [P?] [Story] Descrição` — `[P]` = paralelizável.

## Phase 1: Setup (Etapa 1 — Fundação)

- [ ] T001 Monorepo npm workspaces, tsconfig base, Vitest, scripts (`build`, `typecheck`, `test`)
- [ ] T002 [P] `packages/shared`: tipos do modelo, tempo (frames), presets de export, geometria/keyframes
- [ ] T003 [P] Gerador de mídias de teste via FFmpeg `lavfi` (`demo/make-media.mjs`)

## Phase 2: Foundational

- [ ] T004 `packages/render/ffmpeg`: localizar FFmpeg/FFprobe, executar com progresso e cancelamento
- [ ] T005 `packages/render/probe`: inspect_media (duração, resolução, fps, codecs, áudio, tamanho, tags)
- [ ] T006 `packages/core/model`: criação de projeto, faixas padrão, ids
- [ ] T007 `packages/core/store`: ProjectStore (abrir/salvar atômico, lock, revisão, rebase, autosave, backups, recuperação)
- [ ] T008 `packages/core/history`: undo/redo persistente com autor
- [ ] T009 Testes de store/histórico

## Phase 3: US1 — Claude edita por ferramentas (Etapas 2–4)

- [ ] T010 [US1] Comandos de mídia: importar (probe), remover, pastas, relink, mídias ausentes
- [ ] T011 [US1] Comandos de timeline: add_clip, remove (ripple), split, trim, move, duplicate, speed, freeze frame
- [ ] T012 [US1] Comandos: texto, áudio, transição, efeito, volume, marcador, propriedades, keyframes, faixas
- [ ] T013 [US1] Testes unitários de todos os comandos
- [ ] T014 [US1] Render: graph builder (vídeo, imagem, texto, áudio, transições, cor, keyframes, intervalo)
- [ ] T015 [US1] Render: export jobs (progresso, cancelamento, histórico), render_preview, get_preview_frame
- [ ] T016 [US1] Render: thumbnail, contact sheet, waveform peaks, extract_audio, detect_silence, detect_scenes, timeline image, SRT
- [ ] T017 [US1] Testes de render com FFmpeg real (duração, streams, frame de cor conhecida)
- [ ] T018 [US1] CLI `atlas-video` com todos os comandos e `--json`
- [ ] T019 [US1] Servidor MCP stdio com todas as ferramentas (zod)
- [ ] T020 [US1] Teste MCP via cliente do SDK (InMemory/stdio)

## Phase 4: US2/US3 — GUI e sincronização (Etapas 1–2)

- [ ] T021 [US2] Electron main: janela segura, IPC para core, protocolo `atlas-media://`, diálogos, watcher
- [ ] T022 [US2] Preload: API mínima tipada (`window.atlas`)
- [ ] T023 [US2] Renderer: layout 5 regiões, tema escuro próprio, estado (store) sincronizado
- [ ] T024 [US2] Painel de mídia (importar, buscar, filtrar, pastas, miniaturas, arrastar)
- [ ] T025 [US2] Monitor (play/pause, frames, volume, escala, tempo) com compositor canvas
- [ ] T026 [US2] Timeline (régua, playhead, zoom, scroll, miniaturas, waveforms, seleção múltipla, drag, trim pelas bordas, snap, razor, faixas lock/hide/mute/rename)
- [ ] T027 [US2] Painel de propriedades (vídeo, texto, áudio, cor, keyframes)
- [ ] T028 [US2] Barra de ferramentas, atalhos, diálogo de exportação com progresso/cancelar/histórico
- [ ] T029 [US3] Sincronização externa (watch → reload) e indicador de autor/revisão

## Phase 5: Validação e polimento (Etapa 5)

- [ ] T030 Teste E2E do cenário de 10 passos (tests/e2e)
- [ ] T031 Projeto de demonstração (`demo/`)
- [ ] T032 Executar o app e validar fluxo manual (screenshot)
- [ ] T033 Documentação: README, ARCHITECTURE, ROADMAP, MCP_SETUP, USER_GUIDE, CLI_REFERENCE
- [ ] T034 `.mcp.json` para Claude Code + exemplo Claude Desktop; CLAUDE.md com guia de edição para Claude

## Dependencies & Execution Order

Setup → Foundational → US1 (core/render/CLI/MCP) → US2/US3 (GUI) → Validação.
A GUI depende do core e do render; CLI e MCP dependem apenas de core e render.
