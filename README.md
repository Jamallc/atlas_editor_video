# Atlas Video Editor

Editor de vídeo desktop não linear (NLE), inspirado no fluxo do Adobe Premiere Pro, com identidade visual própria,
**controlável por você (interface gráfica) e pelo Claude (MCP/CLI) ao mesmo tempo**, sobre o mesmo motor de
edição e o mesmo arquivo de projeto.

![Interface do Atlas Video Editor](docs/img/interface.png)

## O que já funciona

- **Interface** (Electron + React): painel de mídias (importar, buscar, filtrar, pastas, miniaturas, arrastar),
  monitor com preview real e sincronizado, painel de propriedades (transformação com keyframes, cor, efeitos,
  transições, áudio, texto), timeline multi-faixa (régua, playhead, zoom, snap, miniaturas, waveforms,
  arrastar, aparar pelas bordas, razor, seleção múltipla, copiar/colar, ripple delete, bloquear/ocultar/silenciar
  e renomear faixas, marcadores), barra de ferramentas e atalhos, exportação com progresso/cancelamento/histórico.
- **Motor** (`@atlas/core`): edição não destrutiva, tempo em frames inteiros (24/25/30/50/60 fps), undo/redo
  persistente e compartilhado, autosave a cada operação, backups, recuperação após falha, relink de mídias.
- **Renderização** (`@atlas/render`, FFmpeg): MP4 H.264/H.265 + AAC, presets 1080p/4K/vertical, vídeo + imagens +
  textos + mixagem de áudio + transições + keyframes + correção de cor + efeitos.
- **Claude**: servidor MCP com 65 ferramentas (análise, edição, preview com imagens, exportação) e CLI `atlas-video`
  equivalente.

## Instalação (Windows 10/11)

Pré-requisitos: [Node.js 20+](https://nodejs.org) e FFmpeg (`winget install Gyan.FFmpeg`).

```powershell
cd "D:\Editor de vídeo IA"
npm install
npm run build
```

## Executar

```powershell
npm run app
```

ou dê dois cliques em **`Atlas Video Editor.cmd`**. Para abrir já com o projeto de demonstração:

```powershell
npm run demo:project
.\"Atlas Video Editor.cmd" demo\Demo.atlasproj
```

## Usar com Claude

O arquivo `.mcp.json` já registra o servidor `atlas-video` para o Claude Code nesta pasta. Abra uma sessão do
Claude Code aqui e peça, por exemplo: *"Analise todos os vídeos da pasta X e monte uma edição de 60 segundos para
Instagram Reels."* Detalhes em [MCP_SETUP.md](MCP_SETUP.md).

## Documentação

| Documento | Conteúdo |
|---|---|
| [USER_GUIDE.md](USER_GUIDE.md) | Como usar a interface: importar, editar, exportar, atalhos, problemas comuns |
| [MCP_SETUP.md](MCP_SETUP.md) | Conectar o Claude Code / Claude Desktop ao editor |
| [CLI_REFERENCE.md](CLI_REFERENCE.md) | Todos os comandos `atlas-video` |
| [docs/MCP_TOOLS.md](docs/MCP_TOOLS.md) | Referência gerada das 65 ferramentas |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Módulos, modelo de dados, sincronização, renderização |
| [ROADMAP.md](ROADMAP.md) | Etapas, o que falta e limitações conhecidas |
| [specs/001-atlas-video-editor](specs/001-atlas-video-editor) | Spec, plano e tarefas (spec-kit) |

## Testes

```powershell
npm test            # 36 testes: motor, renderização com FFmpeg real e cenário completo via MCP
npm run test:gui    # 11 verificações na interface Electron real (Playwright)
npm run typecheck
```
