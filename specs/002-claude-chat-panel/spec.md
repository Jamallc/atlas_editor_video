# Feature Specification: Painel de chat do Claude dentro do editor

**Feature Branch**: `002-claude-chat-panel`
**Created**: 2026-12-01
**Status**: Implementado e validado no app real (ver tasks.md)
**Input**: "Quero digitar pedidos dentro do editor para o Claude editar o projeto aberto, e poder selecionar/marcar
trechos ou clipes na timeline e pedir mudanças só nesse escopo (a seleção/intervalo vai como contexto)."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Pedir edições ao Claude sem sair do editor (Priority: P1) 🎯

O usuário abre o painel "Claude" (botão na barra superior ou Ctrl+L), escreve "adicione um título no início com fade"
e o Claude edita o projeto aberto. A resposta chega em tempo real no painel, com a lista das ferramentas usadas, e a
timeline/preview mudam na hora.

**Why this priority**: é o pedido central — hoje o usuário precisa de uma sessão separada do Claude Code.

**Independent Test**: com o projeto de demonstração aberto, enviar um pedido simples e ver a alteração na timeline
(autor "claude") sem recarregar.

**Acceptance Scenarios**:
1. **Given** um projeto aberto, **When** o usuário envia um pedido, **Then** o texto do Claude aparece aos poucos e cada ferramenta usada é listada (rodando/concluída/erro).
2. **Given** o Claude alterou o projeto, **Then** a interface mostra a alteração em < 1 s e Ctrl+Z a desfaz.
3. **Given** uma conversa em andamento, **When** o usuário envia outro pedido, **Then** o Claude lembra do contexto anterior.
4. **Given** um pedido demorado, **When** o usuário clica "Parar", **Then** o pedido é interrompido e a conversa continua no próximo envio.
5. **Given** "Nova conversa", **Then** o histórico é limpo e o Claude começa do zero.

---

### User Story 2 - Limitar o pedido a um trecho ou a clipes (Priority: P1)

O usuário marca um intervalo (I/O, X ou Shift + arrastar na régua) e/ou seleciona clipes; o painel mostra chips
("Intervalo 00:00:05:00 → 00:00:07:15", "Clipe: …") e envia esse escopo como contexto. O Claude altera só aquele trecho.

**Independent Test**: marcar 5 s–7,5 s e pedir "um marcador no meio do intervalo" → marcador em ≈ 6,25 s; selecionar um
clipe de texto e pedir para trocar o texto → só aquele clipe muda.

**Acceptance Scenarios**:
1. **Given** um intervalo marcado, **Then** ele aparece na régua (faixa amarela) e sobre as faixas, e como chip no painel.
2. **Given** clipes selecionados/intervalo/marcador, **When** o usuário envia, **Then** o contexto descreve tempos (s, frames, timecode), faixas, mídias e trechos de origem, e pede para limitar o escopo.
3. **Given** a caixa "Limitar a" desmarcada, **Then** só o playhead vai como contexto.
4. **Given** Ctrl+Shift+X (ou Alt+X), **Then** o intervalo é limpo.

---

### User Story 3 - Usar o login do Claude que o usuário já tem (Priority: P1)

O Atlas não pede chave de API: usa o Claude Code instalado (CLI, instalador nativo, npm ou o embutido no Claude Desktop)
com o login existente.

**Acceptance Scenarios**:
1. **Given** o Claude Desktop instalado, **Then** o Atlas encontra o Claude Code embutido (maior versão).
2. **Given** nenhum Claude Code, **Then** o painel explica como instalar e permite `ATLAS_CLAUDE=<caminho>`.
3. **Given** sessão sem login/erro do Claude, **Then** o erro aparece no painel (sem travar o app).

### Edge Cases

- Projeto trocado na interface → a próxima mensagem inicia uma conversa nova apontando para o novo projeto.
- Troca de modelo (padrão/Sonnet/Opus/Haiku) → reinicia o processo e retoma a mesma conversa (`--resume`).
- Processo do Claude encerra sozinho → pedido marcado como erro com as últimas linhas do stderr; próximo envio retoma.
- Atalhos do editor não disparam enquanto o usuário digita no painel.

## Requirements *(mandatory)*

- **FR-001**: Painel lateral "Claude" abrível pelo botão da barra superior, menu Exibir e Ctrl+L; estado lembrado entre aberturas.
- **FR-002**: O processo principal executa o Claude Code em modo headless (`-p`, stream-json de entrada e saída) com o servidor MCP `atlas-video` apontado para o projeto aberto (`--project`).
- **FR-003**: Somente as ferramentas do `atlas-video` ficam disponíveis e pré-aprovadas (`--tools ""`, `--allowedTools mcp__atlas-video`, `--permission-mode dontAsk`, `--strict-mcp-config`, `--setting-sources ""`). Nenhum shell/arquivo.
- **FR-004**: Respostas transmitidas em tempo real (deltas de texto), com ferramentas e resultados, custo e erros.
- **FR-005**: Intervalo In/Out na timeline (I, O, X, Shift + arrastar na régua; Ctrl+Shift+X/Alt+X limpa), desenhado na régua e nas faixas.
- **FR-006**: Contexto do editor (`describeEditorContext` em `@atlas/core`) com intervalo, clipes no intervalo, clipes selecionados, marcador e playhead; enviado num bloco `<contexto_do_editor>`; visível em "ver contexto".
- **FR-007**: Edições do Claude passam pelo core (autor "claude") e chegam à interface pelo observador de arquivo existente; undo funciona.
- **FR-008**: Parar, Nova conversa, seletor de modelo; uma solicitação por vez.
- **FR-009**: `contextIsolation`/`sandbox` mantidos; o renderer só acessa o chat por 5 funções novas no preload.

## Success Criteria

- **SC-001**: Teste real `npm run test:gui:claude` passa (Electron + Claude Code do usuário + MCP).
- **SC-002**: Testes automatizados sem rede para contexto, parser stream-json e ciclo de vida do processo (`tests/claude`).
- **SC-003**: Testes existentes (`npm test`, `npm run test:gui`, typecheck) continuam verdes.

## Assumptions

- O usuário já fez login no Claude Code (ou Claude Desktop) neste computador; o uso consome a cota da conta dele.
- Esta é a única função que depende de rede (emenda 1.1.0 da constituição).
