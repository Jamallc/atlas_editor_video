# Atlas Video Editor Constitution

## Core Principles

### I. Um único motor de edição (NON-NEGOTIABLE)
Toda alteração de projeto passa pelo pacote `@atlas/core`. A interface gráfica (Electron/React),
a CLI (`atlas-video`) e o servidor MCP são apenas *adaptadores* que chamam os mesmos comandos do core.
É proibido implementar lógica de edição duplicada em qualquer adaptador.

### II. Edição não destrutiva
Arquivos de mídia originais nunca são modificados. O projeto (`.atlasproj`, JSON) guarda apenas
referências às mídias e instruções de edição. Caches (miniaturas, waveforms, prévias) ficam na pasta
auxiliar `<projeto>.atlasproj.d/` e podem ser apagados a qualquer momento.

### III. Tempo exato em frames inteiros
Todas as posições e durações da timeline são inteiros em frames na taxa do projeto (24, 25, 30, 50, 60…).
Segundos só existem nas bordas (entrada de usuário, FFmpeg). Conversões usam funções centrais de `@atlas/shared`.

### IV. Arquivo de projeto como fonte da verdade compartilhada
O estado vive no arquivo `.atlasproj`, com número de revisão monotônico. Toda escrita usa lock e
verificação de revisão; em conflito, o comando é reaplicado sobre a revisão mais recente (rebase).
Interface e agentes enxergam sempre o mesmo estado; nada fica "preso" na memória de um processo.

### V. Nada simulado
Reprodução, exportação e processamento são reais (FFmpeg/HTML media). Funcionalidade que não existe
não aparece como botão funcional: ou é implementada, ou é rotulada como "em breve" e registrada no ROADMAP.

### VI. Testado antes de declarado
Cada funcionalidade do core e do render tem teste automatizado (Vitest). O fluxo ponta a ponta
"Claude cria → edita → exporta → usuário altera → Claude percebe" é um teste obrigatório do MVP.

### VII. Contratos claros para IA
Ferramentas MCP e comandos CLI têm schemas validados (zod), mensagens de erro acionáveis e respostas
JSON estruturadas. Um agente deve conseguir editar sem conhecer a implementação interna.

## Restrições técnicas e de segurança

- Plataforma alvo: Windows 10/11 (código portável quando possível).
- Stack: Electron + React + TypeScript + Vite; FFmpeg/FFprobe externos; MCP via SDK oficial.
- Electron com `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`; o renderer só fala
  com o processo principal por uma API mínima exposta no preload.
- Mídias locais servidas ao renderer apenas por protocolo próprio somente-leitura (`atlas-media://`).
- Funcionamento 100% local, sem serviços na nuvem. Única exceção (opcional, emenda 1.1.0): o painel de chat do
  Claude, que executa o Claude Code já instalado e logado pelo usuário; o Atlas não guarda credenciais e o Claude
  só recebe as ferramentas do servidor `atlas-video` (sem shell ou acesso a arquivos).

## Fluxo de desenvolvimento

- Metodologia spec-kit: constituição → spec → plano → tarefas → implementação.
- Etapas incrementais (Fundação, Editor básico, Renderização, Integração Claude, Avançado); cada etapa
  entrega funcionalidade real e testável.
- Gates: `npm run typecheck` e `npm test` verdes antes de concluir uma etapa.
- Módulos pequenos e coesos; nenhum "arquivo gigante".

## Governance

Esta constituição prevalece sobre outras práticas do projeto. Emendas exigem atualização deste arquivo,
justificativa e incremento de versão. Revisões de código verificam conformidade com os princípios I–VII.

**Version**: 1.1.0 | **Ratified**: 2026-12-01 | **Last Amended**: 2026-12-01 (1.1.0: exceção do painel Claude)
