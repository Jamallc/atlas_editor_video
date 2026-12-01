# Implementation Plan: Painel de chat do Claude

**Branch**: `002-claude-chat-panel` | **Date**: 2026-12-01 | **Spec**: [spec.md](spec.md)

## Summary

O processo principal do Electron mantém um processo do Claude Code em modo headless (stream-json) com o servidor MCP
`atlas-video` do próprio app apontado para o projeto aberto. O renderer envia o texto e o estado da seleção; o main
monta o contexto com `@atlas/core` e repassa os eventos do stream ao painel. As edições chegam à interface pelo
mesmo observador de arquivo usado para o MCP/CLI externos — nenhum caminho novo de edição.

## Technical Context

- Claude Code ≥ 2.1 (`claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages`).
- Login: o do Claude Code do usuário (OAuth claude.ai ou chave configurada nele). O Atlas não guarda credenciais.
- MCP: `dist/mcp.cjs --project <arquivo>`, executado com o próprio Electron (`ELECTRON_RUN_AS_NODE=1`), sem depender de `node` no PATH.
- Processo longo: um processo por conversa; `--resume <session_id>` após Parar, troca de modelo ou queda.

## Constitution Check

| Princípio | Como é atendido |
|---|---|
| I. Um motor | O chat não edita nada: o Claude usa as ferramentas MCP → `@atlas/core`. `describeEditorContext` é consulta pura no core. |
| II. Não destrutivo | Inalterado. |
| III. Frames inteiros | In/Out guardados em frames; o contexto mostra s, frames e timecode. |
| IV. Arquivo como verdade | Edições do Claude chegam pelo watcher do `.atlasproj`. |
| V. Nada simulado | Claude real; botão só funciona quando o Claude Code é encontrado (senão, instrução clara). |
| VI. Testado | Vitest (contexto, parser, processo com Claude simulado) + teste real em Electron. |
| VII. Contratos | Contexto em texto estruturado e estável; mesmas ferramentas MCP. |
| Restrição "100% local" | **Emenda 1.1.0**: o painel Claude é a exceção opcional; usa a conta do usuário. O resto do app segue offline. |
| Segurança Electron | `contextIsolation`, `sandbox`, sem Node no renderer; Claude sem Bash/Edit/Read (só `mcp__atlas-video`). |

## Project Structure

```text
packages/core/src/editorContext.ts      describeEditorContext(project, {clipIds, inPoint, outPoint, playhead, markerId})
apps/desktop/src/claude/locate.ts       localiza o Claude Code (ATLAS_CLAUDE, PATH, ~/.local/bin, npm, Claude Desktop)
apps/desktop/src/claude/stream.ts       stream-json → ChatEvent (puro)
apps/desktop/src/claude/chat.ts         ClaudeChat: spawn, envio, Parar, Nova conversa, --resume
apps/desktop/src/main.ts                IPC claude:status/send/cancel/reset + evento claude:event; menu Exibir
apps/desktop/src/preload.ts             claudeStatus/claudeSend/claudeCancel/claudeReset/onClaudeEvent
apps/renderer/src/components/ChatPanel.tsx   painel (mensagens, ferramentas, chips de escopo, modelo)
apps/renderer/src/components/Timeline.tsx    faixa In/Out na régua e nas faixas; Shift+arrastar
apps/renderer/src/App.tsx               atalhos I/O/X, Ctrl+Shift+X, Alt+X, Ctrl+L; layout com 4ª coluna
tests/claude/chat.test.ts (+ fake-claude.cjs)   testes sem rede
tests/gui/chat-smoke.mjs                teste real (npm run test:gui:claude)
```

## Decisões-chave

- **CLI headless em vez do Agent SDK**: reaproveita o Claude Code já instalado e logado (inclusive o do Claude Desktop), sem nova dependência npm nem binário extra no bundle; o protocolo stream-json é o mesmo que o SDK usa.
- **Processo persistente por conversa**: evita reiniciar o MCP a cada mensagem; interrupção = encerrar a árvore de processos e retomar com `--resume`.
- **Contexto no main, não no renderer**: o main relê o projeto do disco (`refresh`) antes de descrever, garantindo o estado mais recente.
- **Escopo como instrução + dados**: o bloco `<contexto_do_editor>` lista tempos/ids exatos e o prompt de sistema manda respeitar o escopo; o usuário pode desligar com "Limitar a".
- **Foco**: o painel só foca a caixa de texto quando aberto pelo usuário, para não roubar atalhos (Espaço, S) ao restaurar na inicialização.

## Complexity Tracking

Nenhuma violação além da emenda documentada da restrição "100% local".
