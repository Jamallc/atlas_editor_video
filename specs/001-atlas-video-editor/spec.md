# Feature Specification: Atlas Video Editor — NLE desktop controlável por IA

**Feature Branch**: `001-atlas-video-editor`
**Created**: 2026-12-01
**Status**: MVP implementado e validado (ver ROADMAP.md)
**Input**: "Crie um editor de vídeo no estilo Adobe Premiere que Claude possa abrir em uma sessão e editar qualquer vídeo que eu pedir" (prompt completo do usuário: editor desktop profissional, timeline multi-faixa, preview, propriedades, exportação FFmpeg, integração Claude via MCP e CLI sobre o mesmo motor e o mesmo arquivo de projeto).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Claude edita um vídeo completo por ferramentas (Priority: P1) 🎯

O usuário pede a Claude "analise os vídeos desta pasta e monte uma edição de 60 s". Claude inspeciona as mídias
(duração, resolução, FPS, áudio), gera miniaturas/contact sheets, cria um projeto, insere e corta clipes,
adiciona música e texto, gera uma prévia, inspeciona frames e exporta um MP4.

**Why this priority**: é o motivo de existir do produto; funciona mesmo sem a interface gráfica.

**Independent Test**: via CLI/MCP apenas — criar projeto, importar 3 vídeos, posicionar, cortar, texto, música, exportar MP4 reproduzível (ffprobe confirma vídeo + áudio e duração esperada).

**Acceptance Scenarios**:
1. **Given** uma pasta com vídeos, **When** Claude chama `inspect_media`, **Then** recebe duração, resolução, fps, codecs e áudio.
2. **Given** um projeto vazio, **When** Claude chama `add_clip`, `split_clip`, `trim_clip`, `move_clip`, **Then** a timeline reflete exatamente as operações e `get_timeline` as retorna.
3. **Given** um projeto com vídeo, áudio e texto, **When** Claude chama `export_video`, **Then** um MP4 H.264/AAC é gerado e `get_export_status` informa progresso e conclusão.
4. **Given** qualquer operação, **When** Claude chama `undo`, **Then** o estado anterior é restaurado.

---

### User Story 2 - Usuário edita manualmente em uma timeline profissional (Priority: P1)

O usuário abre o app, importa mídias, arrasta para a timeline, corta (S / razor), move, redimensiona pelas bordas,
ajusta propriedades, assiste ao preview e exporta.

**Independent Test**: abrir o app, importar um vídeo, arrastar para a timeline, dividir, apagar, salvar, reabrir.

**Acceptance Scenarios**:
1. **Given** o app aberto, **When** o usuário importa mídias, **Then** elas aparecem no painel com miniatura, duração, resolução, FPS e tamanho.
2. **Given** clipes na timeline, **When** o usuário pressiona Espaço, **Then** o preview reproduz a composição das faixas, sincronizado ao playhead.
3. **Given** um clipe selecionado, **When** altera escala/opacidade/volume no painel de propriedades, **Then** o projeto e o preview atualizam imediatamente.
4. **Given** atalhos (Ctrl+Z/Ctrl+Shift+Z/S/Delete/Ctrl+C/Ctrl+V/Ctrl+S/+/-), **Then** cada um executa sua ação.

---

### User Story 3 - Trabalho compartilhado usuário ↔ Claude (Priority: P1)

Claude e o usuário trabalham no mesmo arquivo `.atlasproj`. Alterações de Claude aparecem na interface sem recarregar
manualmente; alterações manuais ficam disponíveis a Claude na próxima consulta.

**Independent Test**: com o app aberto, rodar `atlas-video clip move ...` na CLI e ver a timeline mudar; mover um clipe na GUI e ver `atlas-video timeline show` refletir.

**Acceptance Scenarios**:
1. **Given** o projeto aberto na GUI, **When** Claude modifica via MCP, **Then** a GUI recarrega em < 1 s.
2. **Given** uma alteração manual, **When** Claude chama `get_timeline`, **Then** vê a alteração (revisão incrementada, autor "user").
3. **Given** escritas concorrentes, **Then** nenhuma alteração é perdida (lock + rebase por revisão).

---

### User Story 4 - Exportação fiel e configurável (Priority: P2)

Presets 1080p30/60, 4K30/60, vertical 1080×1920; progresso, tempo decorrido, cancelamento, erros e histórico.

### User Story 5 - Recursos avançados (Priority: P3)

Keyframes (zoom gradual, posição, opacidade), correção de cor (brilho, contraste, saturação, temperatura, exposição),
legendas (exportação SRT), congelar frame, detecção de silêncio e de cenas.

### Edge Cases

- Mídia movida/apagada: projeto abre, mídia marcada como ausente, comando `relink` resolve.
- Crash durante edição: autosave/backup em `<projeto>.atlasproj.d/backups`, recuperação ao abrir.
- Codec não suportado pelo Chromium (ex.: HEVC/ProRes): gerar proxy H.264 para o preview; exportação usa o original.
- Velocidades fora de 0.5–2.0 no áudio: encadear `atempo`.
- Projetos com FPS diferentes das mídias: tempo sempre em frames do projeto.
- Texto com caracteres especiais/acentos: renderização via arquivo de texto (sem problemas de escape).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Importar vídeo, imagem e áudio com metadados via FFprobe; listar, buscar, filtrar por tipo, organizar em pastas.
- **FR-002**: Modelo de projeto com faixas de vídeo/áudio/texto, clipes, mídias, efeitos, transições, marcadores e keyframes; tempo em frames inteiros.
- **FR-003**: Operações: adicionar, remover, ripple delete, dividir, aparar (trim), mover, duplicar, velocidade, congelar frame, propriedades, texto, áudio, transição, efeito, marcador, faixas (adicionar, renomear, bloquear, ocultar, mutar).
- **FR-004**: Undo/redo persistente (compartilhado entre GUI, CLI e MCP) e histórico com autor.
- **FR-005**: Salvar, abrir, autosave, backups e recuperação; relink de mídias ausentes.
- **FR-006**: Preview em tempo real na GUI compondo faixas (vídeo, imagem, texto, áudio) sincronizado ao playhead.
- **FR-007**: Exportação FFmpeg MP4/H.264/AAC com presets, progresso, cancelamento e histórico; mesma matemática de transformação que o preview.
- **FR-008**: Prévias e frames renderizados por FFmpeg (`render_preview`, `get_preview_frame`), contact sheet, miniaturas, imagem da timeline.
- **FR-009**: Servidor MCP (stdio) expondo todas as ferramentas listadas no prompt, com schemas zod.
- **FR-010**: CLI `atlas-video` com comandos equivalentes e saída JSON (`--json`).
- **FR-011**: GUI Electron segura (contextIsolation, sem Node no renderer) com 5 regiões: mídia, monitor, propriedades, timeline, ferramentas.
- **FR-012**: Sincronização GUI ↔ arquivo por observação de arquivo e revisões.
- **FR-013**: Exportação de legendas SRT.

### Key Entities

- **Project**: id, nome, settings (largura, altura, fps, sampleRate), mídias, faixas, marcadores, revisão.
- **MediaAsset**: id, caminho, tipo, metadados probe, pasta/coleção, status (ok/missing).
- **Track**: id, tipo (video/audio), nome, locked, hidden, muted, ordem.
- **Clip**: id, trackId, kind (media/text/color), mediaId, start, sourceIn, duration, speed, volume, transform, color, fades, efeitos, keyframes, texto.
- **Transition**: tipo (crossDissolve, fadeIn, fadeOut), duração, ligada ao clipe.
- **Marker**: id, frame, nome, descrição, cor.
- **HistoryEntry**: revisão, rótulo, autor (user/claude/cli), snapshot.

## Success Criteria *(mandatory)*

- **SC-001**: O cenário de 10 passos do prompt (Claude cria/edita/exporta, usuário altera, Claude percebe) passa como teste automatizado.
- **SC-002**: MP4 exportado com vídeo + áudio + texto é reproduzível e tem duração igual à timeline (±1 frame).
- **SC-003**: Alterações externas aparecem na GUI em menos de 1 segundo.
- **SC-004**: Todas as operações de edição têm testes unitários verdes.

## Assumptions

- FFmpeg/FFprobe estão no PATH (ou configurados por `ATLAS_FFMPEG`/`ATLAS_FFPROBE`).
- Fonte padrão: Arial do Windows (`C:\Windows\Fonts\arial.ttf`), configurável.
- Preview da GUI usa decodificação do Chromium; exportação usa FFmpeg (fonte da verdade de renderização).
