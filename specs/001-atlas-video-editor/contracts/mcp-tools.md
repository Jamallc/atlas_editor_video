# Ferramentas MCP do Atlas Video Editor

> Gerado automaticamente por `npm run docs:tools` a partir do código. 65 ferramentas.
> Todas também estão disponíveis na CLI: `atlas-video run <ferramenta> '<json>'`.

## Projeto

### `create_project`

Cria um novo projeto .atlasproj e o torna o projeto atual. preset: 1080p30, 1080p60, 1080p25, 1080p24, 4k30, 4k60, vertical/reels (1080x1920), square. Sem "path", cria em ./projects/<nome>.atlasproj.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `name` | sim |  |
| `path` |  |  |
| `preset` |  |  |
| `width` |  |  |
| `height` |  |  |
| `fps` |  |  |
| `overwrite` |  |  |

### `open_project`

Abre um projeto .atlasproj existente e o torna o projeto atual (também o que estiver aberto na interface).

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `path` | sim |  |

### `list_recent_projects` _(somente leitura)_

Lista os projetos abertos recentemente (pela interface, CLI ou MCP) e qual é o projeto atual.

### `save_project`

Todas as alterações já são gravadas automaticamente no arquivo. save_project cria um ponto de restauração (backup) — recomendado antes de grandes modificações.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `label` |  |  |

### `list_backups` _(somente leitura)_

Lista os pontos de restauração do projeto.

### `restore_backup`

Restaura um backup (a restauração pode ser desfeita com undo).

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `file` | sim |  |

### `get_project` _(somente leitura)_

Retorna nome, configurações (resolução, fps), duração, revisão atual, último autor e mídias ausentes.

### `set_project_settings`

Altera nome, resolução, FPS (converte todas as posições) ou cor de fundo do projeto.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `name` |  |  |
| `width` |  |  |
| `height` |  |  |
| `fps` |  |  |
| `background` |  | Cor hex, ex.: #000000 |

## Histórico

### `undo`

Desfaz a última alteração do projeto (de qualquer autor: usuário ou Claude).

### `redo`

Refaz a última alteração desfeita.

### `get_history` _(somente leitura)_

Lista o histórico de alterações (rótulo, autor, horário) disponível para desfazer/refazer.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `limit` |  |  |

## Mídia

### `inspect_media` _(somente leitura)_

Analisa um arquivo com FFprobe: duração, resolução, FPS, codecs, áudio (canais, taxa), tamanho, bitrate e metadados. Aceita caminho ou id de mídia do projeto.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `path` | sim | Caminho do arquivo ou id da mídia |

### `generate_thumbnail` _(somente leitura)_

Gera uma miniatura (JPG) de um vídeo/imagem num instante e a retorna como imagem.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `path` | sim |  |
| `time` |  |  |
| `width` |  |  |
| `output` |  |  |

### `generate_contact_sheet` _(somente leitura)_

Gera uma grade de frames espaçados uniformemente de um vídeo (com rótulos de tempo) para analisar visualmente as cenas. Use start/end para focar num trecho.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `path` | sim |  |
| `columns` |  |  |
| `rows` |  |  |
| `width` |  |  |
| `start` |  |  |
| `end` |  |  |
| `output` |  |  |

### `extract_audio` _(somente leitura)_

Extrai o áudio de uma mídia (wav/mp3/m4a) e retorna codec, canais, taxa e volume médio/pico (dB).

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `path` | sim |  |
| `output` |  |  |
| `start` |  |  |
| `end` |  |  |

### `detect_silence` _(somente leitura)_

Detecta trechos de silêncio. Com clipId, retorna também os tempos correspondentes na TIMELINE (prontos para remove_range). noiseDb padrão -35, minDuration padrão 0.4s.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `path` |  |  |
| `clipId` |  |  |
| `noiseDb` |  |  |
| `minDuration` |  |  |

### `detect_scenes` _(somente leitura)_

Detecta cortes de cena em um vídeo (tempos em segundos da mídia). threshold 0..1 (padrão 0.3; maior = menos sensível).

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `path` | sim |  |
| `threshold` |  |  |

### `list_media` _(somente leitura)_

Lista as mídias importadas no projeto (id, tipo, duração, resolução, fps, áudio, pasta, ausente).

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `kind` |  | Filtrar por tipo |
| `search` |  | Filtrar por nome |
| `folder` |  |  |

### `import_media`

Importa arquivos de vídeo, áudio ou imagem para o projeto (analisados com FFprobe). Aceita arquivos e pastas. Mídias já importadas não são duplicadas. Retorna os ids para usar em add_clip.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `paths` | sim | Caminhos de arquivos ou pastas |
| `folder` |  | Pasta/coleção no painel de mídia |
| `recursive` |  | Ao importar pastas, incluir subpastas |

### `remove_media`

Remove uma mídia do projeto (o arquivo original não é apagado). Falha se houver clipes usando-a, a menos que removeClips=true.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `mediaId` | sim |  |
| `removeClips` |  |  |

### `relink_media`

Aponta uma mídia (ex.: ausente/movida) para um novo caminho de arquivo.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `mediaId` | sim |  |
| `path` | sim |  |

### `find_missing_media`

Lista mídias cujo arquivo não existe mais. Se searchDir for informado, tenta relincar automaticamente por nome de arquivo.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `searchDir` |  |  |

### `organize_media`

Cria uma pasta/coleção e/ou move mídias para ela. folder="" move para a raiz.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `folder` | sim |  |
| `mediaIds` |  |  |

## Timeline

### `get_timeline` _(somente leitura)_

Retorna todas as faixas, clipes (com ids, posições em segundos, pontos de entrada/saída, propriedades, efeitos, transições, keyframes) e marcadores. Sempre consulte antes de editar: o usuário pode ter alterado o projeto manualmente.

### `get_clip` _(somente leitura)_

Retorna todas as propriedades de um clipe.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `clipId` | sim |  |

### `add_track`

Cria uma nova faixa de vídeo (fica acima das existentes) ou de áudio.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `kind` | sim |  |
| `name` |  |  |

### `update_track`

Renomeia, bloqueia/desbloqueia, oculta/mostra, silencia ou ajusta o volume de uma faixa.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `trackId` | sim | Id da faixa (v1, v2, a1...) ou nome. |
| `name` |  |  |
| `locked` |  |  |
| `hidden` |  |  |
| `muted` |  |  |
| `volume` |  | Volume linear da faixa (1 = 100%) |

### `remove_track`

Remove uma faixa. Se tiver clipes, exige force=true (os clipes são removidos).

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `trackId` | sim | Id da faixa (v1, v2, a1...) ou nome. |
| `force` |  |  |

### `add_marker`

Adiciona um marcador na timeline com nome e descrição (para organizar cenas e momentos).

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `time` | sim | Tempo em segundos (número) ou texto: "12.5s", "300f" (frames), "1:02.5", "00:01:02:15" |
| `name` |  |  |
| `description` |  |  |
| `color` |  | Cor hex ou nome (ex.: yellow) |

### `update_marker`

Altera posição, nome, descrição ou cor de um marcador.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `markerId` | sim |  |
| `time` |  |  |
| `name` |  |  |
| `description` |  |  |
| `color` |  |  |

### `remove_marker`

Remove um marcador.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `markerId` | sim |  |

### `add_clip`

Adiciona uma mídia (vídeo, imagem ou áudio) à timeline. Sem "start", o clipe é colocado no fim da faixa. Sem "trackId", usa a primeira faixa compatível livre (ou cria uma). Use sourceIn/sourceOut para escolher o trecho da mídia. Aceita o caminho de um arquivo ainda não importado (importa automaticamente).

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `mediaId` | sim | Id da mídia, nome ou caminho do arquivo |
| `trackId` |  |  |
| `start` |  | Posição na timeline |
| `sourceIn` |  | Ponto de entrada dentro da mídia (padrão 0) |
| `sourceOut` |  | Ponto de saída dentro da mídia |
| `duration` |  | Duração na timeline (alternativa a sourceOut). Imagens: padrão 5s |
| `speed` |  |  |
| `volume` |  | Volume linear (1 = 100%, 0.15 = 15%) |
| `mode` |  |  |

### `remove_clip`

Remove um ou mais clipes. ripple=true fecha o espaço deixado (ripple delete), puxando os clipes seguintes da mesma faixa.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `clipIds` | sim |  |
| `ripple` |  |  |

### `remove_range`

Remove um intervalo de tempo da timeline (ex.: "corte os primeiros 3 segundos" = start 0, end 3). Por padrão afeta todas as faixas desbloqueadas e fecha o espaço (ripple), mantendo a sincronia. Útil para remover silêncios.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `start` | sim | Tempo em segundos (número) ou texto: "12.5s", "300f" (frames), "1:02.5", "00:01:02:15" |
| `end` | sim | Tempo em segundos (número) ou texto: "12.5s", "300f" (frames), "1:02.5", "00:01:02:15" |
| `trackIds` |  | Limitar a estas faixas (padrão: todas desbloqueadas) |
| `ripple` |  | Fechar o espaço (padrão true) |

### `split_clip`

Divide um clipe em um instante da timeline (razor). Sem clipId, divide todos os clipes que cruzam o instante nas faixas desbloqueadas.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `clipId` |  |  |
| `at` | sim | Instante da timeline (não relativo ao clipe) |

### `trim_clip`

Ajusta os pontos de entrada/saída de um clipe. trimStart/trimEnd removem segundos do começo/fim (negativo estende). newStart/newEnd definem a nova borda na timeline. sourceIn redefine o ponto de entrada na mídia sem mover o clipe (slip). ripple=true mantém o clipe encostado e desloca os seguintes.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `clipId` | sim | Id do clipe (ex.: clip_a1b2c3). Veja get_timeline. |
| `trimStart` |  |  |
| `trimEnd` |  |  |
| `newStart` |  |  |
| `newEnd` |  |  |
| `sourceIn` |  | Novo ponto de entrada na mídia (slip edit) |
| `ripple` |  |  |

### `move_clip`

Move um ou mais clipes no tempo e/ou para outra faixa. Use start (posição absoluta), offset (deslocamento), after/before (encostar depois/antes de outro clipe). mode=insert empurra os clipes do destino; closeGap=true fecha o buraco deixado na origem. Ex.: "mova essa cena para depois da segunda" = {clipId, after: idDaSegunda, mode: "insert", closeGap: true}.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `clipId` |  |  |
| `clipIds` |  |  |
| `start` |  |  |
| `offset` |  |  |
| `after` |  |  |
| `before` |  |  |
| `trackId` |  |  |
| `mode` |  |  |
| `closeGap` |  |  |

### `duplicate_clip`

Duplica um clipe. Padrão: logo após o original na mesma faixa (modo insert).

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `clipId` | sim | Id do clipe (ex.: clip_a1b2c3). Veja get_timeline. |
| `start` |  |  |
| `trackId` |  |  |
| `mode` |  |  |

### `arrange_clips`

Coloca os clipes informados em sequência, na ordem dada, a partir de "start" (padrão: início do primeiro), numa faixa, sem buracos (gap opcional entre eles).

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `clipIds` | sim |  |
| `trackId` |  |  |
| `start` |  |  |
| `gap` |  |  |

### `close_gaps`

Remove buracos entre clipes, encostando-os em sequência. Padrão: todas as faixas desbloqueadas.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `trackId` |  |  |

### `set_clip_speed`

Altera a velocidade (ex.: 1.5 = 150%, 0.5 = câmera lenta). O trecho da mídia é mantido e a duração na timeline muda. ripple=true (padrão) desloca os clipes seguintes.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `clipId` | sim | Id do clipe (ex.: clip_a1b2c3). Veja get_timeline. |
| `speed` | sim |  |
| `ripple` |  |  |

### `freeze_frame`

Congela o frame de um clipe de vídeo no instante "at" (timeline) por "duration" segundos, inserindo o congelamento e empurrando o restante.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `clipId` | sim | Id do clipe (ex.: clip_a1b2c3). Veja get_timeline. |
| `at` | sim | Tempo em segundos (número) ou texto: "12.5s", "300f" (frames), "1:02.5", "00:01:02:15" |
| `duration` | sim | Tempo em segundos (número) ou texto: "12.5s", "300f" (frames), "1:02.5", "00:01:02:15" |

### `insert_clips`

Insere cópias de clipes (JSON bruto, ex.: copiados de get_clip.raw) a partir do instante "at", preservando o espaçamento relativo. Usado pelo colar (Ctrl+V).

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `clips` | sim |  |
| `at` | sim | Tempo em segundos (número) ou texto: "12.5s", "300f" (frames), "1:02.5", "00:01:02:15" |
| `trackId` |  |  |
| `mode` |  |  |

### `detach_audio`

Cria um clipe de áudio independente (faixa de áudio) a partir do áudio de um clipe de vídeo e silencia o áudio embutido do vídeo.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `clipId` | sim | Id do clipe (ex.: clip_a1b2c3). Veja get_timeline. |
| `trackId` |  |  |

### `add_text`

Adiciona um texto/título/legenda à timeline (faixa de vídeo). position: center | top | bottom | lower-third (ou x/y em px a partir do centro). Sem trackId, usa a faixa de vídeo mais alta livre no intervalo (ou cria uma).

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `content` | sim |  |
| `font` |  | Arial, Segoe UI, Verdana, Impact, Georgia... |
| `fontFile` |  | Caminho de .ttf/.otf personalizado |
| `size` |  | Tamanho em px na resolução do projeto |
| `textColor` |  | Cor do texto (hex ou nome) |
| `bold` |  |  |
| `italic` |  |  |
| `align` |  |  |
| `strokeColor` |  |  |
| `strokeWidth` |  |  |
| `boxColor` |  |  |
| `boxOpacity` |  | 0 = sem caixa de fundo |
| `boxPadding` |  |  |
| `shadow` |  |  |
| `animationIn` |  |  |
| `animationOut` |  |  |
| `animationDuration` |  |  |
| `start` | sim | Tempo em segundos (número) ou texto: "12.5s", "300f" (frames), "1:02.5", "00:01:02:15" |
| `duration` |  | Padrão 3s |
| `trackId` |  |  |
| `position` |  |  |
| `x` |  |  |
| `y` |  |  |

### `add_color_clip`

Adiciona um clipe de cor sólida (fundo para títulos, tela preta, etc.) numa faixa de vídeo.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `color` | sim |  |
| `start` | sim | Tempo em segundos (número) ou texto: "12.5s", "300f" (frames), "1:02.5", "00:01:02:15" |
| `duration` | sim | Tempo em segundos (número) ou texto: "12.5s", "300f" (frames), "1:02.5", "00:01:02:15" |
| `trackId` |  |  |

### `add_audio`

Adiciona um áudio (ex.: música de fundo) numa faixa de áudio, com volume e fades. fitToTimeline=true corta a música no fim do vídeo; loop=true repete até cobrir a timeline. Ex.: música a 15% = volume 0.15.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `mediaId` | sim | Id, nome ou caminho do arquivo de áudio |
| `start` |  | Padrão 0 |
| `trackId` |  |  |
| `volume` |  |  |
| `fadeIn` |  |  |
| `fadeOut` |  |  |
| `sourceIn` |  |  |
| `duration` |  |  |
| `fitToTimeline` |  |  |
| `loop` |  |  |

### `update_clip_properties`

Altera propriedades de um ou mais clipes: transformação (x, y em px a partir do centro; scale 1 = encaixado; rotation em graus; opacity 0..1), áudio (volume linear, gainDb), cor (brightness -1..1, contrast, saturation, temperature em K, exposure em stops), texto (content, size, textColor, font, ...), fill (cor sólida), name, enabled, audioMuted.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `clipId` |  |  |
| `clipIds` |  |  |
| `name` |  |  |
| `enabled` |  |  |
| `x` |  |  |
| `y` |  |  |
| `scale` |  |  |
| `rotation` |  |  |
| `opacity` |  |  |
| `volume` |  |  |
| `gainDb` |  |  |
| `audioMuted` |  |  |
| `brightness` |  |  |
| `contrast` |  |  |
| `saturation` |  |  |
| `temperature` |  |  |
| `exposure` |  |  |
| `fill` |  |  |
| `content` |  |  |
| `font` |  | Arial, Segoe UI, Verdana, Impact, Georgia... |
| `fontFile` |  | Caminho de .ttf/.otf personalizado |
| `size` |  | Tamanho em px na resolução do projeto |
| `textColor` |  | Cor do texto (hex ou nome) |
| `bold` |  |  |
| `italic` |  |  |
| `align` |  |  |
| `strokeColor` |  |  |
| `strokeWidth` |  |  |
| `boxColor` |  |  |
| `boxOpacity` |  | 0 = sem caixa de fundo |
| `boxPadding` |  |  |
| `shadow` |  |  |
| `animationIn` |  |  |
| `animationOut` |  |  |
| `animationDuration` |  |  |

### `set_clip_volume`

Define o volume de clipes. Use volume linear (1 = 100%, 0.15 = 15%) ou percent (15). gainDb soma ganho em dB. fadeIn/fadeOut em segundos.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `clipIds` | sim |  |
| `volume` |  |  |
| `percent` |  |  |
| `gainDb` |  |  |
| `fadeIn` |  |  |
| `fadeOut` |  |  |

### `set_keyframes`

Define keyframes de uma propriedade animável (x, y, scale, rotation, opacity, volume). "time" é relativo ao início do clipe. easing: linear | easeIn | easeOut | easeInOut | hold. Lista vazia remove a animação.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `clipId` | sim | Id do clipe (ex.: clip_a1b2c3). Veja get_timeline. |
| `property` | sim |  |
| `keyframes` | sim |  |

### `apply_zoom`

Atalho para um zoom gradual (Ken Burns) ao longo do clipe: anima scale de "from" para "to". Opcionalmente desloca o centro (panX/panY em px).

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `clipId` | sim | Id do clipe (ex.: clip_a1b2c3). Veja get_timeline. |
| `from` |  | Padrão: escala atual |
| `to` |  | Padrão: 1.2× a escala inicial |
| `panX` |  |  |
| `panY` |  |  |
| `easing` |  |  |

### `add_transition`

Adiciona uma transição a um clipe. type=fade: fade in (edge=in) ou fade out (edge=out) — de/para preto no vídeo e de/para silêncio no áudio. type=crossDissolve (edge=in): dissolve cruzado com o clipe anterior encostado na mesma faixa (vídeo e áudio).

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `clipId` | sim | Id do clipe (ex.: clip_a1b2c3). Veja get_timeline. |
| `type` | sim |  |
| `edge` |  | Padrão: in |
| `duration` |  | Padrão 0.5s |

### `remove_transition`

Remove a transição de entrada e/ou saída de um clipe.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `clipId` | sim | Id do clipe (ex.: clip_a1b2c3). Veja get_timeline. |
| `edge` |  |  |

### `add_effect`

Aplica um efeito visual a um clipe: blur {radius}, sharpen {amount}, grayscale, sepia, vignette {strength 0..1}, invert, denoise {strength}.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `clipId` | sim | Id do clipe (ex.: clip_a1b2c3). Veja get_timeline. |
| `type` | sim |  |
| `params` |  |  |

### `update_effect`

Altera parâmetros ou ativa/desativa um efeito.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `clipId` | sim | Id do clipe (ex.: clip_a1b2c3). Veja get_timeline. |
| `effectId` | sim |  |
| `enabled` |  |  |
| `params` |  |  |

### `remove_effect`

Remove um efeito de um clipe.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `clipId` | sim | Id do clipe (ex.: clip_a1b2c3). Veja get_timeline. |
| `effectId` | sim |  |

### `export_subtitles` _(somente leitura)_

Exporta os clipes de texto como arquivo de legendas .srt (opcionalmente só de uma faixa).

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `output` | sim |  |
| `trackId` |  |  |

## Preview

### `get_preview_frame` _(somente leitura)_

Renderiza (FFmpeg, igual à exportação) o frame da composição num instante da timeline e o retorna como imagem para inspeção visual.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `time` | sim | Segundos (número) ou "12.5s", "300f", "1:02.5" |
| `width` |  | Largura (padrão 960) |
| `output` |  |  |

### `render_preview` _(somente leitura)_

Renderiza uma prévia rápida (baixa resolução) de um trecho ou da edição inteira em MP4. Para inspecionar, use generate_contact_sheet no arquivo gerado.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `start` |  |  |
| `end` |  |  |
| `width` |  |  |
| `output` |  |  |

### `get_project_screenshot` _(somente leitura)_

Gera uma imagem da timeline (faixas, clipes com ids e tempos, marcadores) para inspecionar a estrutura da edição.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `width` |  |  |
| `playhead` |  |  |
| `output` |  |  |

## Exportação

### `list_export_presets` _(somente leitura)_

Lista os presets de exportação disponíveis.

### `export_video` _(somente leitura)_

Exporta a edição para MP4 (H.264 + AAC) com FFmpeg. preset: 1080p30, 1080p60, 4k30, 4k60, vertical, horizontal, square, draft. wait=true espera terminar; wait=false (padrão no MCP) retorna o jobId para acompanhar com get_export_status.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `output` |  | Arquivo de saída .mp4 (padrão: <pasta do projeto>/exports/<nome>_<data>.mp4) |
| `preset` |  |  |
| `width` |  |  |
| `height` |  |  |
| `fps` |  |  |
| `crf` |  | Qualidade (menor = melhor; padrão 20) |
| `videoBitrate` |  | kbps (substitui crf) |
| `audioBitrate` |  |  |
| `codec` |  |  |
| `speedPreset` |  |  |
| `start` |  |  |
| `end` |  |  |
| `wait` |  |  |

### `get_export_status` _(somente leitura)_

Retorna estado (running, done, failed, cancelled), progresso (0..1), tempo decorrido e erros de uma exportação. Sem jobId, retorna a mais recente.

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `jobId` |  |  |

### `cancel_export`

Cancela uma exportação em andamento (iniciada por esta sessão).

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `jobId` | sim |  |

### `list_exports` _(somente leitura)_

Lista as exportações do projeto (mais recentes primeiro).

| Parâmetro | Obrigatório | Descrição |
|---|---|---|
| `limit` |  |  |

