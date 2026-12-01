# Conectar o Claude ao Atlas Video Editor

O servidor MCP é o arquivo `dist/mcp.cjs` (gerado por `npm run build`). Ele roda localmente via stdio,
sem rede, e usa o mesmo motor e o mesmo arquivo de projeto que a interface.

## Claude Code (recomendado)

Esta pasta já contém **`.mcp.json`**:

```json
{
  "mcpServers": {
    "atlas-video": {
      "type": "stdio",
      "command": "node",
      "args": ["D:/Editor de vídeo IA/dist/mcp.cjs"],
      "env": { "ATLAS_PROJECTS_DIR": "D:/Editor de vídeo IA/projects" }
    }
  }
}
```

1. `npm install` e `npm run build` (uma vez).
2. Abra o Claude Code nesta pasta (`D:\Editor de vídeo IA`). Na primeira vez ele pergunta se deve aprovar o servidor
   `atlas-video` do `.mcp.json` — aprove. Confira com `/mcp`.
3. Peça uma edição. O `CLAUDE.md` desta pasta já explica ao Claude o fluxo de trabalho.

Para registrar manualmente (em outra pasta), no PowerShell:

```powershell
claude mcp add atlas-video --scope user -- node "D:\Editor de vídeo IA\dist\mcp.cjs"
```

Se a pasta do editor mudar de lugar, atualize o caminho em `.mcp.json`.

## Claude Desktop

Edite `%APPDATA%\Claude\claude_desktop_config.json` (Claude Desktop → Configurações → Desenvolvedor → Editar config)
e adicione o conteúdo de [`docs/claude_desktop_config.example.json`](docs/claude_desktop_config.example.json):

```json
{
  "mcpServers": {
    "atlas-video": {
      "command": "node",
      "args": ["D:/Editor de vídeo IA/dist/mcp.cjs"],
      "env": { "ATLAS_PROJECTS_DIR": "D:/Editor de vídeo IA/projects" }
    }
  }
}
```

Reinicie o Claude Desktop.

## Opções do servidor

| Opção | Efeito |
|---|---|
| `--project <arquivo.atlasproj>` | Fixa o projeto inicial da sessão |
| `ATLAS_PROJECT` | Igual a `--project` |
| `ATLAS_PROJECTS_DIR` | Pasta padrão de `create_project` sem `path` (padrão: `./projects`) |
| `ATLAS_FFMPEG` / `ATLAS_FFPROBE` | Caminhos do FFmpeg/FFprobe se não estiverem no PATH |
| `ATLAS_STATE_DIR` | Onde guardar o "projeto atual" compartilhado (padrão `%APPDATA%\atlas-video`) |

Sem projeto explícito, o servidor usa o **projeto aberto por último na interface** (ou pela CLI), então o
Claude trabalha exatamente no que você está vendo.

## Exemplos de pedidos

- "Analise todos os vídeos de `D:\Gravações\viagem` e monte uma edição de 60 segundos para Instagram Reels, com música de fundo a 15% e um título de abertura."
- "Corte os primeiros 3 segundos." → `remove_range {start: 0, end: 3}`
- "Aumente a velocidade desse trecho para 1.5x." → `set_clip_speed`
- "Mova essa cena para depois da segunda." → `move_clip {after, mode: "insert", closeGap: true}`
- "Remova o silêncio entre essas duas falas." → `detect_silence {clipId}` + `remove_range`
- "Coloque uma música de fundo com volume de 15%." → `add_audio {volume: 0.15, loop: true}`
- "Adicione uma legenda nesse trecho." / "Aumente o texto da abertura." → `add_text` / `update_clip_properties {size}`
- "Faça um zoom gradual nessa cena." → `apply_zoom`
- "Reduza a duração total para 45 segundos." → `get_timeline` + `trim_clip`/`remove_range`

## Ferramentas

Lista completa com parâmetros: [docs/MCP_TOOLS.md](docs/MCP_TOOLS.md) (gerada do código com `npm run docs:tools`).
Resumo:

- **Projeto**: `create_project`, `open_project`, `list_recent_projects`, `get_project`, `set_project_settings`, `save_project`, `list_backups`, `restore_backup`
- **Mídia**: `import_media`, `list_media`, `inspect_media`, `generate_thumbnail`, `generate_contact_sheet`, `extract_audio`, `detect_silence`, `detect_scenes`, `relink_media`, `find_missing_media`, `organize_media`, `remove_media`
- **Timeline**: `get_timeline`, `get_clip`, `add_clip`, `remove_clip`, `remove_range`, `split_clip`, `trim_clip`, `move_clip`, `duplicate_clip`, `arrange_clips`, `close_gaps`, `set_clip_speed`, `freeze_frame`, `insert_clips`, `detach_audio`, `add_track`, `update_track`, `remove_track`, `add_text`, `add_color_clip`, `add_audio`, `update_clip_properties`, `set_clip_volume`, `set_keyframes`, `apply_zoom`, `add_transition`, `remove_transition`, `add_effect`, `update_effect`, `remove_effect`, `add_marker`, `update_marker`, `remove_marker`, `export_subtitles`
- **Histórico**: `undo`, `redo`, `get_history`
- **Preview**: `get_preview_frame` (imagem), `render_preview`, `get_project_screenshot` (imagem)
- **Exportação**: `export_video`, `get_export_status`, `cancel_export`, `list_exports`, `list_export_presets`

## Solução de problemas

- **`/mcp` mostra o servidor com erro**: rode `node "D:\Editor de vídeo IA\dist\mcp.cjs"` no terminal; deve aparecer
  "Atlas MCP server pronto". Se faltar `dist`, rode `npm run build`.
- **"FFmpeg/FFprobe não encontrados"**: `winget install Gyan.FFmpeg` e reabra o terminal, ou defina `ATLAS_FFMPEG`.
- **"Projeto ocupado (lock)"**: outra operação longa está gravando; se nada estiver rodando, apague o arquivo `.lock` indicado.
- **A interface não atualiza**: verifique se Claude está editando o mesmo arquivo (`get_project` mostra o caminho).
