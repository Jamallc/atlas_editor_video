# Tasks: Painel de chat do Claude

**Input**: [spec.md](spec.md), [plan.md](plan.md)

## Phase 1: Fundação

- [x] T001 Verificar o Claude Code instalado (Claude Desktop 2.1.330) em modo `-p` stream-json com `--mcp-config` do atlas-video e login existente
- [x] T002 Emenda 1.1.0 da constituição (painel Claude como exceção opcional ao "100% local")

## Phase 2: US2 — Contexto de seleção / intervalo

- [x] T003 [US2] `packages/core/src/editorContext.ts`: `describeEditorContext` (intervalo, clipes no intervalo, selecionados, marcador, playhead)
- [x] T004 [US2] Estado `inPoint`/`outPoint`; atalhos I, O, X, Ctrl+Shift+X, Alt+X; Shift + arrastar na régua
- [x] T005 [US2] Faixa do intervalo na régua e sobre as faixas (`RangeBand`)
- [x] T006 [US2] Testes do contexto (`tests/claude/chat.test.ts`)

## Phase 3: US1/US3 — Ponte com o Claude Code

- [x] T007 [US3] `locate.ts`: ATLAS_CLAUDE, PATH, ~/.local/bin, npm global, Claude Desktop (maior versão)
- [x] T008 [US1] `stream.ts`: parser stream-json → eventos (texto sem duplicar, ferramentas, resultados, fim/erro)
- [x] T009 [US1] `chat.ts`: processo persistente, envio, Parar (taskkill /T), Nova conversa, `--resume`, troca de projeto/modelo
- [x] T010 [US1] IPC no main + preload (5 funções), item no menu Exibir
- [x] T011 [US1] Testes do parser e do ciclo de vida com Claude simulado (`fake-claude.cjs`)

## Phase 4: US1 — Painel

- [x] T012 [US1] `ChatPanel.tsx`: mensagens em streaming, ferramentas, chips de escopo, "ver contexto", modelo, Parar, Nova conversa, sugestões, aviso sem Claude Code
- [x] T013 [US1] Botão "Claude" na barra superior, Ctrl+L, 4ª coluna do layout, estilos
- [x] T014 Atalhos novos no diálogo de atalhos

## Phase 5: Validação

- [x] T015 `tests/gui/chat-smoke.mjs` (`npm run test:gui:claude`): Electron real + Claude real (Haiku)
- [x] T016 Typecheck, `npm test`, `npm run test:gui` verdes; corrigido roubo de foco do painel na inicialização
- [x] T017 Docs: USER_GUIDE, CLAUDE.md

## Validação executada (2026-12-01)

- `npm run typecheck` ✓ · `npm test` 45/45 ✓ · `npm run test:gui` 11/11 ✓
- `npm run test:gui:claude` 13/13 ✓ — Claude Code do Claude Desktop localizado; Shift+arrastar marcou 5 s–7,5 s;
  Claude criou o marcador "meio" no frame 188 (esperado ≈ 187,5) com autor "claude"; interface atualizou sem recarregar;
  com um clipe de texto selecionado, só esse clipe mudou; Ctrl+Z desfez a edição do chat.
