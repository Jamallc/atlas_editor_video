# Roadmap

## Etapas

| Etapa | Status | Entregas |
|---|---|---|
| 1 — Fundação | ✅ | Monorepo, Electron seguro, React/TS/Vite, interface principal, sistema de projetos, FFmpeg/FFprobe |
| 2 — Editor básico | ✅ | Importação, preview real, timeline multi-faixa, cortes, divisão, movimentação, aparar, salvamento/recuperação |
| 3 — Renderização | ✅ | Exportação MP4 (H.264/H.265 + AAC), mixagem, textos, transições, testes de duração e cor dos frames |
| 4 — Integração Claude | ✅ | CLI, servidor MCP (65 ferramentas), análise, edição, preview com imagens, exportação, cenário E2E |
| 5 — Recursos avançados | 🟡 parcial | ✅ keyframes (x, y, escala, rotação, opacidade, volume), efeitos, correção de cor, legendas (texto + SRT), congelar frame, detecção de silêncio/cenas · ⏳ itens abaixo |

## Próximos passos

- [ ] Arrastar keyframes diretamente na timeline (hoje: painel de propriedades, CLI e MCP).
- [ ] Mais transições (wipe, slide, zoom) via `xfade`.
- [ ] Transcrição automática de fala para legendas (ex.: Whisper local) e importação de `.srt`.
- [ ] Janela de "Monitor de origem" (marcar entrada/saída na mídia antes de inserir).
- [ ] Modos de mesclagem e máscaras.
- [ ] Mixer de áudio com medidores de nível e ganho acima de 100% no preview (Web Audio).
- [ ] Renderização de preview em segundo plano para trechos pesados (cache de render).
- [ ] Instalador (`electron-builder`) com atalho no menu Iniciar.
- [ ] `get_project_screenshot` também da interface real quando o app estiver aberto (hoje: imagem gerada da timeline).

## Limitações conhecidas

- **Fidelidade de cor no preview**: brilho/contraste/saturação/temperatura no monitor usam filtros CSS do canvas
  (aproximação); a exportação usa os filtros do FFmpeg. Use `get_preview_frame` ou "Renderizar frame" para conferir
  o resultado exato. Efeitos `vinheta` e `redução de ruído` aparecem só na exportação.
- **Volume acima de 100%** é aplicado na exportação; no preview o volume é limitado a 100% (limite do elemento de mídia).
- **Texto**: rotação e animação de escala de textos não são aplicadas (o `drawtext` do FFmpeg não rotaciona);
  a escala estática é aplicada ao tamanho da fonte. A métrica de linha do preview e do FFmpeg pode diferir alguns pixels.
- **Cross dissolve** estende o clipe anterior por baixo do seguinte; se a mídia não tiver material além do ponto de
  saída, o último frame é congelado durante a transição.
- **Codecs**: o preview depende do Chromium (H.264, VP8/9, AV1 e, com hardware, HEVC). Para outros codecs é gerado um
  proxy H.264 automaticamente (pode levar alguns segundos na primeira reprodução). A exportação sempre usa o original.
- **Projetos muito longos**: a exportação abre um input do FFmpeg por clipe; centenas de clipes funcionam, mas
  milhares podem exigir renderização em blocos (planejado).
- **Plataforma**: testado no Windows 11; o código é portável, mas fontes e caminhos padrão assumem Windows.
