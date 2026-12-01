# Implementation Plan: Atlas Video Editor

**Branch**: `001-atlas-video-editor` | **Date**: 2026-12-01 | **Spec**: [spec.md](./spec.md)

## Summary

Monorepo TypeScript (npm workspaces). Um motor de edição puro (`@atlas/core`) opera sobre um modelo JSON
(`@atlas/shared`). Um módulo de renderização (`@atlas/render`) traduz a timeline em um grafo `filter_complex` do FFmpeg.
Três adaptadores usam o mesmo core: app desktop (Electron + React), CLI e servidor MCP. O arquivo `.atlasproj`
é a fonte da verdade compartilhada, com revisão, lock e undo persistente.

## Technical Context

**Language/Version**: TypeScript 5.9, Node 26 (dev), Electron 45 (runtime da GUI)
**Primary Dependencies**: React 19, Vite 8, @modelcontextprotocol/sdk 1.x, zod, commander, esbuild
**Storage**: arquivo JSON `.atlasproj` + pasta auxiliar `.atlasproj.d/` (history.json, backups/, cache/, exports/)
**Testing**: Vitest (unit + integração com FFmpeg real gerando mídias de teste via `lavfi`)
**Target Platform**: Windows 10/11
**Project Type**: desktop app + bibliotecas + CLI + servidor MCP
**Performance Goals**: GUI 60 fps na timeline; sincronização externa < 1 s
**Constraints**: local-only, contextIsolation, edição não destrutiva

## Constitution Check

| Princípio | Como o plano atende |
|---|---|
| I. Motor único | GUI chama core via IPC no processo principal; CLI/MCP importam o core diretamente |
| II. Não destrutivo | Somente referências a mídias; caches em `.atlasproj.d/cache` |
| III. Frames inteiros | `Frames` = inteiro; helpers `secToFrames`/`framesToSec` em shared |
| IV. Arquivo como verdade | `ProjectStore` com lock (`.lock`), revisão e rebase |
| V. Nada simulado | Preview real (HTMLVideo + canvas), export real (FFmpeg) |
| VI. Testado | Vitest em core/render/cli/mcp + teste E2E do cenário de 10 passos |
| VII. Contratos | zod em todas as ferramentas MCP; CLI com `--json` |

## Project Structure

### Documentation (this feature)

```text
specs/001-atlas-video-editor/
├── spec.md  plan.md  tasks.md
├── data-model.md
└── contracts/  (mcp-tools.md, cli.md)
```

### Source Code (repository root)

```text
packages/
  shared/      tipos, tempo, presets, transformações (usadas por preview e export)
  core/        comandos de edição, histórico, ProjectStore (lock/revisão/autosave/backup), mídia
  render/      ffprobe, thumbnails, contact sheet, waveform, silêncio, cenas, graph builder, export jobs
  cli/         atlas-video (commander)
  mcp-server/  servidor MCP stdio (SDK oficial)
apps/
  desktop/     Electron main + preload (IPC, protocolo atlas-media://, file watcher)
  renderer/    React + Vite (MediaPanel, Monitor, Properties, Timeline, Toolbar, ExportDialog)
tests/e2e/     cenário completo Claude ↔ usuário
demo/          gerador de mídias de teste + projeto de demonstração
```

**Structure Decision**: workspaces separados por responsabilidade, conforme módulos pedidos
(`desktop`, `renderer`, `core`, `render`, `mcp-server`, `cli`, `shared`). Build: esbuild para main/preload/CLI/MCP,
Vite para o renderer, `tsc --noEmit` para typecheck.

## Decisões-chave

1. **Tempo**: frames inteiros na taxa do projeto. `sourceIn` também em frames do projeto (convertido para segundos na borda).
2. **Transform**: posição (px a partir do centro), escala (1 = encaixe "contain" no quadro), rotação (graus), opacidade.
   A mesma função `computeClipGeometry` é usada pelo preview (canvas) e pelo export (expressões FFmpeg).
3. **Keyframes**: por propriedade (x, y, scale, rotation, opacity, volume), interpolação linear/ease; no export viram
   expressões `if(lt(t,..),..)` avaliadas por frame.
4. **Transições**: `crossDissolve` no início do clipe B: B entra com alfa 0→1 e o clipe anterior A é estendido
   (handles da mídia, ou congelamento do último frame). Áudio faz crossfade equivalente. `fadeIn`/`fadeOut` = de/para preto.
5. **Export**: um input FFmpeg por clipe (`-ss`/`-t` exatos), cadeia por clipe (trim → setpts/velocidade → eq/temperatura →
   escala → rotação → alfa) e `overlay` em ordem das faixas sobre fundo preto; texto via `drawtext` com `textfile`;
   áudio via `atempo` + `volume` + `afade` + `adelay` + `amix(normalize=0)`.
6. **Concorrência**: `ProjectStore.mutate(fn)` = lock → ler → aplicar comando → revisão+1 → gravação atômica (tmp+rename)
   → histórico → unlock. GUI observa o arquivo (`fs.watch` + debounce) e recarrega se a revisão mudou.
7. **Undo**: pilhas undo/redo de snapshots em `history.json` (limite 100), compartilhadas por todos os adaptadores.
8. **Preview GUI**: pool de `<video>`/`<audio>` por clipe ativo, desenhados em `<canvas>` com `ctx.filter` para cor;
   relógio próprio (rAF) com correção de drift. Proxy H.264 automático para codecs não suportados.

## Complexity Tracking

| Item | Por quê | Alternativa rejeitada |
|---|---|---|
| Undo baseado em snapshots | Simples e robusto entre processos; projetos são pequenos (KB) | Patches inversos: mais frágeis |
| Um input FFmpeg por clipe | Corte exato e independência de filtros | `trim` sobre input único: decodifica tudo desde o início |
