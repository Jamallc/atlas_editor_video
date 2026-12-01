# Referência da CLI `atlas-video`

Executável: `node dist/cli.cjs` ou o atalho **`atlas-video.cmd`** na raiz (`.\atlas-video ...` no PowerShell).
Para usar em qualquer pasta: `npm link` (cria o comando global `atlas-video`).

## Opções globais

| Opção | Descrição |
|---|---|
| `-p, --project <arquivo>` | Projeto a usar (padrão: projeto atual — o último aberto na interface, CLI ou MCP; ou `ATLAS_PROJECT`) |
| `--json` | Saída JSON (para scripts e agentes) |
| `--author <autor>` | Autor registrado no histórico (padrão `cli`) |

**Tempo**: `12.5` (segundos), `"12.5s"`, `"300f"` (frames), `"1:02.5"`, `"00:01:02:15"` (timecode).

## Projeto

```powershell
atlas-video project create "Meu vídeo" [--path arquivo.atlasproj] [--preset 1080p30|1080p60|4k30|vertical|square] [--fps 30]
atlas-video project open <arquivo.atlasproj>
atlas-video project info
atlas-video project recent
atlas-video project settings [--name] [--width] [--height] [--fps] [--background #000000]
atlas-video project save [rótulo]          # ponto de restauração
atlas-video project backups
```

## Mídia e análise

```powershell
atlas-video inspect ./video.mp4                       # FFprobe: duração, resolução, fps, codecs, áudio...
atlas-video media import <arquivos ou pastas...> [--folder Cenas] [-r]
atlas-video media list [--kind video|audio|image] [--search texto]
atlas-video media relink <mediaId> <novo-arquivo>
atlas-video media missing [pasta-de-busca]
atlas-video media remove <mediaId> [--remove-clips]
atlas-video thumbnail <arquivo|mediaId> [--time 3] [--width 480] [--out thumb.jpg]
atlas-video contact-sheet <arquivo|mediaId> [--cols 4] [--rows 3] [--start s] [--end s] [--out folha.jpg]
atlas-video silence <arquivo|mediaId> | --clip <clipId> [--noise -35] [--min 0.4]
atlas-video scenes <arquivo|mediaId> [--threshold 0.3]
atlas-video extract-audio <arquivo|mediaId> [--out audio.wav]
```

## Timeline

```powershell
atlas-video timeline show                    # resumo legível (ou --json)
atlas-video timeline image [--out tl.png]    # imagem da timeline
atlas-video clip add <mídia> [--track v1] [--start 0] [--in 2] [--out 6] [--duration 4] [--speed 1.5] [--volume 0.8] [--mode overwrite|insert]
atlas-video clip remove <clipIds...> [--ripple]
atlas-video clip split [--id clip_x] --at 12.5          # sem --id: corta todas as faixas
atlas-video clip trim --id clip_x [--start-by 1] [--end-by 2] [--new-start 3] [--new-end 9] [--source-in 4] [--ripple]
atlas-video clip move --id clip_x [--to 10 | --by 2 | --after clip_y | --before clip_y] [--track v2] [--mode insert] [--close-gap]
atlas-video clip duplicate --id clip_x [--to 20] [--track v2]
atlas-video clip speed --id clip_x --speed 1.5 [--no-ripple]
atlas-video clip freeze --id clip_x --at 5 --duration 2
atlas-video clip set clip_x scale=1.2 opacity=0.8 brightness=0.1 "content=Novo texto" size=90
atlas-video clip volume --id clip_x [--percent 15] [--gain 3] [--fade-in 1] [--fade-out 2]
atlas-video clip zoom --id clip_x [--from 1] [--to 1.3] [--pan-x 100]
atlas-video clip info <clipId>
atlas-video clip detach-audio <clipId>
atlas-video range --start 0 --end 3 [--tracks v1,a1] [--no-ripple]     # corta um trecho de todas as faixas
atlas-video arrange <clipIds...> [--track v1] [--start 0] [--gap 0]
atlas-video close-gaps [--track v1]
atlas-video text "Título" --start 0 [--duration 3] [--position center|top|bottom|lower-third] [--size 90] [--color amarelo] [--box 0.5]
atlas-video audio musica.mp3 [--volume 0.15] [--fade-in 1] [--fade-out 2] [--fit] [--loop]
atlas-video transition --id clip_x --type fade|crossDissolve [--edge in|out] [--duration 0.5]
atlas-video effect --id clip_x --type blur|sharpen|grayscale|sepia|vignette|invert|denoise [--param radius=6]
atlas-video keyframes --id clip_x --prop scale 0:1 3:1.3:easeInOut
atlas-video marker add --at 12 [--name Cena] [--description ...] [--color yellow]
atlas-video marker remove <markerId>
atlas-video track add video|audio [--name ...]
atlas-video track set v2 [--name ...] [--lock|--unlock] [--hide|--show] [--mute|--unmute] [--volume 0.8]
atlas-video track remove a2 [--force]
```

## Histórico, preview e exportação

```powershell
atlas-video undo
atlas-video redo
atlas-video history [--limit 20]
atlas-video frame --at 12.5 [--width 960] [--out frame.png]    # frame renderizado pelo FFmpeg
atlas-video preview [--start 0] [--end 10] [--width 640] [--out previa.mp4]
atlas-video export [-o final.mp4] [--preset 1080p30|1080p60|4k30|4k60|vertical|horizontal|square|draft] [--width --height --fps] [--crf 20 | --bitrate 12000] [--codec libx264|libx265] [--speed-preset medium] [--start s --end s]
atlas-video exports list
atlas-video exports status [jobId]
atlas-video subtitles legendas.srt [--track v2]
```

## Genérico (todas as 65 ferramentas do MCP)

```powershell
atlas-video tools                                   # lista
atlas-video run add_clip '{"mediaId":"med_1a2b3c","start":5}'
atlas-video --json run get_timeline
```

## Exemplo completo

```powershell
atlas-video project create "Reels Viagem" --preset vertical
atlas-video media import D:\Gravações\viagem
atlas-video clip add praia.mp4 --in 3 --out 9
atlas-video clip add trilha.mp4 --in 10 --out 16
atlas-video text "Férias 2026" --start 0 --duration 2.5 --size 120
atlas-video audio musica.mp3 --volume 0.15 --fade-out 2 --fit
atlas-video export --preset vertical -o D:\Exports\reels.mp4
```
