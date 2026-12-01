# Arquitetura

```
                 ┌──────────────────────────┐
  Usuário  ───▶  │ apps/renderer (React)    │  timeline, monitor, propriedades, mídia
                 └────────────┬─────────────┘
                     IPC seguro (preload, contextIsolation)
                 ┌────────────▼─────────────┐
                 │ apps/desktop (Electron)  │  janela, protocolo atlas-media://, watcher do arquivo
                 └────────────┬─────────────┘
  Claude ──MCP──▶ packages/mcp-server ┐      │
  Terminal ─────▶ packages/cli ───────┤      │
                                      ▼      ▼
                 ┌──────────────────────────────────┐
                 │ packages/tools (registro único)   │  65 ferramentas = comandos do core + análise/preview/export
                 └───────┬───────────────────┬──────┘
                 ┌───────▼───────┐   ┌───────▼────────┐
                 │ packages/core │   │ packages/render │  FFprobe/FFmpeg: probe, thumbnails, contact sheet,
                 │ motor único   │   │                 │  waveform, silêncio, cenas, grafo de exportação
                 └───────┬───────┘   └────────────────┘
                 ┌───────▼───────┐
                 │ packages/shared│  tipos, tempo, geometria, keyframes, opacidade (preview = export)
                 └───────────────┘
                         │
                 arquivo .atlasproj (fonte da verdade) + pasta .atlasproj.d/
```

## Módulos

| Módulo | Responsabilidade |
|---|---|
| `packages/shared` | Modelo de dados (`Project`, `Track`, `Clip`, `MediaAsset`, `Keyframe`...), tempo em frames, presets, geometria e animação usadas igualmente pelo preview e pela exportação. Sem dependências de Node (roda no renderer). |
| `packages/core` | Motor de edição. `ProjectStore` (lock, revisão, gravação atômica, histórico, backups, recuperação) e **comandos** (`commands/*.ts`) com schema zod. Único lugar onde o projeto é alterado. |
| `packages/render` | Integração FFmpeg/FFprobe: `probeMedia`, `buildGraph` (timeline → `filter_complex`), `ExportManager` (jobs com progresso/cancelamento/histórico), `renderFrame`, `renderPreview`, análise (thumbnail, contact sheet, waveform, silêncio, cenas, extração de áudio, proxy), imagem da timeline. |
| `packages/tools` | Registro único de ferramentas e `Session` (projeto atual, exportações). Expõe os comandos do core + ferramentas de projeto/histórico/análise/preview/exportação. |
| `packages/mcp-server` | Servidor MCP (stdio, SDK oficial) que publica o registro de ferramentas, com instruções de fluxo para o Claude e imagens nas respostas. |
| `packages/cli` | CLI `atlas-video` (commander) com subcomandos amigáveis e `run <ferramenta> <json>`. |
| `apps/desktop` | Processo principal do Electron: janela segura, IPC → core, protocolo `atlas-media://` (somente mídias do projeto e caches, com suporte a Range), observação do arquivo, menus, backup automático. |
| `apps/renderer` | Interface React: `MediaPanel`, `Monitor` (+ `preview/compositor.ts`), `Properties`, `Timeline` (+ `ClipCanvas`), `ExportDialog`, barra de ferramentas e atalhos. |

## Modelo de dados

O formato `.atlasproj` é JSON (exemplo em `demo/Demo.atlasproj`):

- `settings`: largura, altura, fps, taxa de áudio, cor de fundo.
- `media[]`: id, caminho absoluto + relativo (relink automático), tipo, duração, resolução, fps, codecs, áudio, pasta.
- `tracks[]`: vídeo (de baixo para cima: V1, V2...) e áudio (A1, A2...); `locked`, `hidden`, `muted`, `volume`.
- `clips[]` (lista plana com `trackId`): `kind` = `media` | `text` | `color`; `start`/`duration` em **frames**;
  mídia: `sourceIn` (frames), `speed`, `freezeFrame`, `audioMuted`; todos: `transform` (x, y, scale, rotation,
  opacity), `color` (brilho, contraste, saturação, temperatura, exposição), `effects[]`, `keyframes{prop: [...]}`,
  `transitionIn`/`transitionOut` (`fade`, `crossDissolve`), `volume`, `gainDb`; texto: `text` (conteúdo, fonte,
  tamanho, cor, contorno, caixa, sombra, alinhamento, animações).
- `markers[]`: frame, nome, descrição, cor.
- `revision`, `lastAuthor` (`user`/`claude`/`cli`), `lastAction`.

Pasta auxiliar `<projeto>.atlasproj.d/`: `history.json` (undo/redo), `backups/`, `cache/` (miniaturas, filmstrips,
waveforms, proxies), `exports/` (estado e histórico das exportações), `frames/`, `previews/`, `analysis/`.

## Tempo

Tudo na timeline é inteiro em frames na taxa do projeto. Entradas aceitam segundos, `"300f"`, `"1:02.5"` ou
timecode, convertidos por `parseTime`. Mudar o FPS do projeto converte todas as posições. Isso elimina erros de
arredondamento acumulados entre cortes.

## Sincronização GUI ↔ Claude

1. Toda alteração (de qualquer adaptador) chama `ProjectStore.mutate()`: **lock** (`.atlasproj.lock`) → relê o
   arquivo → aplica o comando no estado mais recente → valida → `revision+1` → grava atomicamente (tmp + rename)
   → registra o estado anterior no histórico.
2. Como o comando é reaplicado sobre o estado mais novo, alterações simultâneas do usuário e do Claude não se
   sobrescrevem (testado com 10 escritas concorrentes).
3. O processo do Electron observa o arquivo (`fs.watch` + verificação a cada 700 ms) e, quando a revisão muda,
   envia o projeto novo para a interface, que mostra quem alterou ("Claude: Adicionar texto").
4. O histórico de undo/redo fica no disco, então Ctrl+Z na interface desfaz também uma alteração do Claude, e vice-versa.
5. O "projeto atual" é gravado em `%APPDATA%\atlas-video\state.json`, para o Claude encontrar o que o usuário abriu.

## Preview × exportação

- **Preview** (`apps/renderer/src/preview/compositor.ts`): elementos `<video>`/`<audio>`/`<img>` reais
  (decodificação do Chromium) desenhados num `<canvas>`, sincronizados a um relógio próprio com correção de drift.
  Usa as mesmas funções de `@atlas/shared` para posição, escala, rotação, opacidade, transições, keyframes e
  animações de texto. Codecs não suportados pelo Chromium geram um proxy H.264 automaticamente.
- **Exportação** (`packages/render/src/graph.ts`): um input FFmpeg por clipe (`-ss`/`-t` exatos) e uma cadeia
  por clipe: velocidade (`setpts`) → `fps` → `tpad` → `trim` exato → cor (`eq`, `exposure`, `colortemperature`)
  → efeitos → alfa (`colorchannelmixer` + `sendcmd` para animações/fades) → `rotate` → `scale` (expressões por
  frame para zoom) → deslocamento no tempo → `overlay` posicionado. Textos com `drawtext` (arquivo de texto,
  sem problemas de escape/acentos). Áudio: `atempo` → `volume` (expressão com keyframes e fades) → `adelay` →
  `amix`. `get_preview_frame` usa o mesmo grafo, então o que Claude inspeciona é o que será exportado.

## Segurança

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`; preload expõe apenas uma API mínima.
- `atlas-media://` serve somente arquivos que são mídias do projeto aberto ou estão na pasta auxiliar dele.
- CSP restritiva no `index.html`; navegação externa bloqueada; links abrem no navegador do sistema.
- Servidor MCP local via stdio (sem porta de rede).
