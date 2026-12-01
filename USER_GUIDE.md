# Guia do usuário

## Abrir o editor

Dê dois cliques em **`Atlas Video Editor.cmd`** (ou `npm run app`). Na tela inicial: crie um projeto (nome e
formato: 1080p, 4K, vertical 9:16 para Reels/TikTok, quadrado) ou abra um recente/existente (`.atlasproj`).

O projeto é **salvo automaticamente a cada alteração**. `Ctrl+S` cria um ponto de restauração (backup) extra.
Backups automáticos também são feitos a cada 5 minutos em `<projeto>.atlasproj.d\backups`.

## A tela

| Região | Para que serve |
|---|---|
| **Mídias** (esquerda, acima) | Importar (botão, `Ctrl+I` ou arrastar arquivos do Explorer), buscar, filtrar por tipo, pastas, ver duração/resolução/FPS/tamanho. Duplo clique insere no playhead; arraste para uma faixa. |
| **Monitor** (centro) | Preview real da composição. Reproduzir/pausar, frame a frame, pontos de edição, volume e escala do preview. |
| **Propriedades** (direita) | Com um clipe selecionado: tempo, velocidade, texto, transformação (com keyframes ◆), cor, efeitos, transições, áudio. Sem seleção: configurações do projeto, marcadores e histórico (mostra o que **você** e o **Claude** fizeram). |
| **Ferramentas** (barra vertical) | Seleção (V), Corte/razor (C), Mão (H), Texto (T), Zoom (Z), Marcador (M), Ajuste de duração (R). |
| **Timeline** (abaixo) | Faixas de vídeo (V2 fica sobre V1) e áudio. Zoom com `+`/`-`, `Ctrl+roda` ou o controle deslizante; ímã liga/desliga o snap. |

## Editar

- **Inserir**: arraste uma mídia para a faixa desejada (vídeo em faixa de vídeo, áudio em faixa de áudio).
- **Mover**: arraste o clipe (inclusive para outra faixa). O destino é sobrescrito, como no modo "overwrite" de NLEs.
- **Aparar**: arraste as bordas esquerda/direita do clipe. Não é possível passar do início/fim da mídia.
- **Dividir**: `S` divide os clipes selecionados (ou todos) no playhead; a ferramenta Corte divide onde você clicar
  (`Shift+clique` corta todas as faixas).
- **Excluir**: `Delete`; `Shift+Delete` = ripple delete (fecha o espaço). O menu do botão direito também tem
  duplicar, congelar frame, separar áudio, ativar/desativar.
- **Copiar/colar**: `Ctrl+C` / `Ctrl+V` cola no playhead. `Ctrl+D` duplica.
- **Velocidade**: campo Velocidade nas propriedades, ou ferramenta Ajuste de duração (R) arrastando a borda direita.
- **Texto**: ferramenta Texto (T) e clique numa faixa de vídeo; edite conteúdo, fonte, tamanho, cor, contorno, caixa,
  sombra e animação de entrada/saída nas propriedades.
- **Música**: arraste o áudio para uma faixa de áudio; ajuste Volume (%), Ganho (dB), Fade in/out.
- **Transições**: em Propriedades → Transições: *Fade* (de/para preto e silêncio) ou *Dissolve cruzado* (com o clipe anterior encostado).
- **Animação (keyframes)**: posicione o playhead dentro do clipe e clique em ◆ ao lado de Posição/Escala/Rotação/
  Opacidade/Volume. Mova o playhead e altere o valor: um novo keyframe é criado. "Zoom gradual" cria um Ken Burns automático.
- **Cor e efeitos**: Brilho, Contraste, Saturação, Temperatura, Exposição; efeitos Desfoque, Nitidez, P&B, Sépia, Vinheta, Inverter, Redução de ruído.
- **Faixas**: renomeie com duplo clique no nome; cadeado bloqueia, olho oculta (vídeo), alto-falante silencia; `+ Vídeo`/`+ Áudio` cria faixas.
- **Marcadores**: ferramenta Marcador (M) ou `Shift+M` no playhead. Clique no marcador para editar nome/descrição/cor; botão direito remove.
- **Desfazer/Refazer**: `Ctrl+Z` / `Ctrl+Shift+Z` (ou `Ctrl+Y`) — vale também para alterações feitas pelo Claude.

## Trabalhar junto com o Claude

Com o projeto aberto, peça ao Claude (Claude Code nesta pasta) o que quiser editar. As alterações aparecem na hora
na timeline, e o selo no topo mostra "Claude: <ação>". Você pode continuar editando manualmente; o Claude sempre lê
o estado atual antes de editar.

## Exportar

`Ctrl+E` ou **Exportar**: escolha uma predefinição (1080p 30/60, 4K 30/60, vertical, horizontal, quadrado) ou
personalize resolução, FPS, codec (H.264 ou H.265), qualidade (CRF) ou bitrate, velocidade de codificação e arquivo
de saída. Acompanhe progresso e tempo decorrido, cancele se quiser e veja o histórico. A exportação continua em
segundo plano se você fechar a janela de diálogo.

## Atalhos

| Atalho | Ação |
|---|---|
| Espaço | Reproduzir/pausar |
| ← / → (Shift: 1 s) | Frame anterior/próximo |
| ↑ / ↓ | Ponto de edição anterior/próximo |
| Home / End | Início/fim |
| S | Dividir no playhead |
| Delete / Shift+Delete | Excluir / ripple delete |
| Ctrl+C / Ctrl+V / Ctrl+D | Copiar / colar / duplicar |
| Ctrl+A | Selecionar todos |
| Ctrl+Z / Ctrl+Shift+Z | Desfazer / refazer |
| Ctrl+S / Ctrl+I / Ctrl+E | Salvar ponto de restauração / importar / exportar |
| + / − | Zoom da timeline |
| V C H T Z M R | Ferramentas |
| Esc | Limpar seleção |

## Problemas comuns

| Sintoma | Solução |
|---|---|
| Mídia aparece em vermelho "Ausente" | O arquivo foi movido: clique em "Ausente — relincar" e aponte o novo local. Se você mover a pasta inteira junto com o projeto, o relink é automático. |
| Vídeo não aparece no monitor | Codecs não suportados geram um proxy automático (aguarde alguns segundos). Se persistir, verifique o arquivo com `atlas-video inspect`. |
| Cor no monitor difere um pouco da exportação | O monitor usa uma aproximação; use "Exportar" ou `atlas-video frame --at <s>` para ver o resultado exato. |
| "FFmpeg não encontrado" | `winget install Gyan.FFmpeg` e reinicie o editor. |
| O projeto não abre após uma falha | O Atlas recupera automaticamente do último estado salvo ou backup; o arquivo danificado é preservado como `.corrupt-*`. |
