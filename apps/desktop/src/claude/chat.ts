/**
 * Sessão de chat com o Claude dentro do editor.
 *
 * Roda o Claude Code em modo headless (`-p` com entrada/saída stream-json) usando o login
 * que o usuário já tem, com o servidor MCP `atlas-video` apontado para o projeto aberto.
 * As edições do Claude gravam o mesmo `.atlasproj` (autor "claude") e chegam à interface
 * pelo observador de arquivo que já existe — o chat não altera o projeto por conta própria.
 *
 * Segurança: nenhuma ferramenta nativa do Claude Code (Bash, Edit, Read…) é habilitada;
 * apenas as ferramentas do servidor atlas-video, pré-aprovadas, em modo `dontAsk`.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import { locateClaude, type ClaudeExecutable } from './locate';
import { newStreamState, parseStreamLine, type ChatEvent, type StreamState } from './stream';

export interface ChatOptions {
  /** Caminho de dist/mcp.cjs. */
  mcpScript: string;
  emit: (e: ChatEvent) => void;
  /** Para testes: executável explícito. */
  executable?: ClaudeExecutable | null;
}

export interface SendRequest {
  text: string;
  projectPath: string;
  /** Contexto do editor já descrito em texto (seleção, intervalo In/Out…). */
  context?: string | null;
  model?: string | null;
}

export function systemPrompt(projectPath: string): string {
  return [
    'Você é o Claude dentro do painel de chat do Atlas Video Editor (editor de vídeo não linear).',
    `O projeto aberto na interface é: ${projectPath}`,
    'Ele já está carregado no servidor MCP atlas-video; não chame open_project nem create_project a menos que o usuário peça.',
    'Tudo o que você altera pelas ferramentas aparece na hora na tela do usuário.',
    'Regras: chame get_timeline antes de editar (o usuário pode ter mudado algo); faça só o que foi pedido;',
    'quando a mensagem trouxer um bloco <contexto_do_editor>, ele descreve os clipes selecionados e/ou o intervalo marcado (In/Out) —',
    'limite as alterações a esse escopo, salvo pedido explícito em contrário;',
    'não exporte o vídeo sem pedido explícito; use get_preview_frame para conferir resultados visuais quando fizer sentido.',
    'Responda em português do Brasil, de forma curta e direta, dizendo o que mudou (com tempos em segundos).',
  ].join(' ');
}

export function composeMessage(text: string, context?: string | null): string {
  if (!context) return text;
  return `<contexto_do_editor>\n${context}\n</contexto_do_editor>\n\n${text}`;
}

export class ClaudeChat {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private exe: ClaudeExecutable | null | undefined;
  private st: StreamState = newStreamState();
  private buf = '';
  private projectPath: string | null = null;
  private model: string | null = null;
  private sessionId: string | null = null;
  private resumeId: string | null = null;
  private busy = false;
  private stderr = '';

  constructor(private opts: ChatOptions) {
    this.exe = opts.executable;
  }

  executable(): ClaudeExecutable | null {
    if (this.exe === undefined) this.exe = locateClaude();
    return this.exe;
  }

  status() {
    const exe = this.executable();
    return {
      available: !!exe,
      executable: exe?.command ?? null,
      source: exe?.source ?? null,
      busy: this.busy,
      running: !!this.proc,
      sessionId: this.sessionId ?? this.resumeId,
      projectPath: this.projectPath,
    };
  }

  private emit(e: ChatEvent) {
    this.opts.emit(e);
  }

  private start(projectPath: string, model: string | null) {
    const exe = this.executable();
    if (!exe) throw new Error('Claude Code não encontrado neste computador. Instale o Claude Code (ou o app Claude Desktop) e faça login.');
    const nodeEnv = { ELECTRON_RUN_AS_NODE: '1' };
    const mcp = {
      mcpServers: {
        'atlas-video': { type: 'stdio', command: process.execPath, args: [this.opts.mcpScript, '--project', projectPath], env: nodeEnv },
      },
    };
    const args = [
      ...exe.prefixArgs,
      '-p',
      '--input-format', 'stream-json',
      '--output-format', 'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--mcp-config', JSON.stringify(mcp),
      '--strict-mcp-config',
      '--tools', '',
      '--allowedTools', 'mcp__atlas-video',
      '--permission-mode', 'dontAsk',
      '--setting-sources', '',
      '--append-system-prompt', systemPrompt(projectPath),
    ];
    if (model) args.push('--model', model);
    if (this.resumeId) args.push('--resume', this.resumeId);

    const env: NodeJS.ProcessEnv = { ...process.env };
    if (exe.viaNode) env.ELECTRON_RUN_AS_NODE = '1';
    else delete env.ELECTRON_RUN_AS_NODE;

    this.emit({ type: 'status', state: 'starting' });
    const proc = spawn(exe.command, args, { cwd: path.dirname(projectPath), env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.proc = proc;
    this.projectPath = projectPath;
    this.model = model;
    this.st = newStreamState();
    this.buf = '';
    this.stderr = '';
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (d: string) => this.onData(d));
    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', (d: string) => {
      this.stderr = (this.stderr + d).slice(-4000);
    });
    proc.stdin.on('error', () => {});
    proc.on('error', (err) => {
      if (this.proc !== proc) return;
      this.proc = null;
      this.busy = false;
      this.emit({ type: 'error', message: `Falha ao iniciar o Claude Code: ${err.message}` });
      this.emit({ type: 'status', state: 'stopped' });
    });
    proc.on('exit', (code) => {
      if (this.proc !== proc) return;
      this.proc = null;
      if (this.sessionId) this.resumeId = this.sessionId;
      if (this.busy) {
        this.busy = false;
        const detail = this.stderr.trim().split('\n').slice(-3).join(' ');
        this.emit({ type: 'done', ok: false, error: `O Claude Code encerrou (código ${code}).${detail ? ` ${detail}` : ''}` });
      }
      this.emit({ type: 'status', state: 'stopped' });
    });
  }

  private onData(d: string) {
    this.buf += d;
    let i: number;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i);
      this.buf = this.buf.slice(i + 1);
      for (const e of parseStreamLine(line, this.st)) {
        if (e.type === 'init') {
          this.sessionId = e.sessionId || this.sessionId;
          if (!e.mcpOk) this.emit({ type: 'error', message: 'O servidor de ferramentas atlas-video não conectou. Rode "npm run build" e tente de novo.' });
        }
        if (e.type === 'done') {
          this.busy = false;
          if (e.sessionId) this.sessionId = e.sessionId;
          this.emit(e);
          this.emit({ type: 'status', state: 'idle' });
          continue;
        }
        this.emit(e);
      }
    }
  }

  send(req: SendRequest) {
    if (this.busy) throw new Error('O Claude ainda está trabalhando no pedido anterior.');
    const model = req.model || null;
    if (this.proc && (this.projectPath !== req.projectPath || this.model !== model)) this.stop(this.projectPath === req.projectPath);
    if (this.projectPath && this.projectPath !== req.projectPath) {
      // Outro projeto: nova conversa.
      this.sessionId = null;
      this.resumeId = null;
    }
    if (!this.proc) this.start(req.projectPath, model);
    this.busy = true;
    this.emit({ type: 'status', state: 'busy' });
    const line = JSON.stringify({ type: 'user', message: { role: 'user', content: composeMessage(req.text, req.context) } });
    this.proc!.stdin.write(line + '\n');
  }

  /** Interrompe o pedido em andamento (a conversa continua no próximo envio). */
  cancel() {
    if (!this.proc) return false;
    const wasBusy = this.busy;
    this.stop(true);
    if (wasBusy) this.emit({ type: 'done', ok: false, error: 'Interrompido pelo usuário.' });
    this.emit({ type: 'status', state: 'stopped' });
    return true;
  }

  /** Começa uma conversa nova. */
  reset() {
    this.stop(false);
    this.sessionId = null;
    this.resumeId = null;
    this.emit({ type: 'status', state: 'stopped' });
  }

  private stop(keepConversation: boolean) {
    const p = this.proc;
    this.proc = null;
    this.busy = false;
    if (keepConversation && this.sessionId) this.resumeId = this.sessionId;
    if (p) {
      try {
        p.stdin.end();
      } catch {}
      if (process.platform === 'win32' && p.pid) spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }).on('error', () => {});
      else p.kill();
    }
  }

  dispose() {
    this.stop(false);
  }
}
