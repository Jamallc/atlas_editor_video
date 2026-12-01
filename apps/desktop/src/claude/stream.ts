/**
 * Tradução das linhas `--output-format stream-json` do Claude Code em eventos simples
 * para o painel de chat. Função pura (testada em tests/claude-stream.test.ts).
 */

export type ChatEvent =
  | { type: 'init'; sessionId: string; model?: string; tools: number; mcpOk: boolean }
  | { type: 'text'; text: string }
  | { type: 'tool'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; id: string; ok: boolean; summary: string }
  | { type: 'done'; ok: boolean; error?: string; costUsd?: number; durationMs?: number; sessionId?: string }
  | { type: 'status'; state: 'starting' | 'busy' | 'idle' | 'stopped' | 'unavailable'; detail?: string }
  | { type: 'error'; message: string };

export const MCP_PREFIX = 'mcp__atlas-video__';

/** Estado necessário para não duplicar texto (deltas parciais + mensagem completa). */
export interface StreamState {
  streamedMessages: Set<string>;
  currentMessage: string | null;
}

export function newStreamState(): StreamState {
  return { streamedMessages: new Set(), currentMessage: null };
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((b: any) => (b?.type === 'text' ? b.text : b?.type === 'image' ? '[imagem]' : '')).filter(Boolean).join(' ');
  return '';
}

function summarize(s: string, max = 220): string {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max)}…` : one;
}

export function parseStreamLine(line: string, st: StreamState): ChatEvent[] {
  const trimmed = line.trim();
  if (!trimmed) return [];
  let j: any;
  try {
    j = JSON.parse(trimmed);
  } catch {
    return [];
  }
  const out: ChatEvent[] = [];
  switch (j.type) {
    case 'system':
      if (j.subtype === 'init') {
        const servers: any[] = Array.isArray(j.mcp_servers) ? j.mcp_servers : [];
        const atlas = servers.find((s) => s?.name === 'atlas-video');
        out.push({
          type: 'init',
          sessionId: String(j.session_id ?? ''),
          model: j.model,
          tools: Array.isArray(j.tools) ? j.tools.filter((t: string) => t.startsWith(MCP_PREFIX)).length : 0,
          mcpOk: atlas ? atlas.status === 'connected' : false,
        });
      }
      break;
    case 'stream_event': {
      const e = j.event;
      if (e?.type === 'message_start') st.currentMessage = e.message?.id ?? null;
      if (e?.type === 'content_block_delta' && e.delta?.type === 'text_delta' && e.delta.text) {
        if (st.currentMessage) st.streamedMessages.add(st.currentMessage);
        out.push({ type: 'text', text: e.delta.text });
      }
      break;
    }
    case 'assistant': {
      const msg = j.message ?? {};
      const streamed = msg.id && st.streamedMessages.has(msg.id);
      for (const b of Array.isArray(msg.content) ? msg.content : []) {
        if (b?.type === 'text' && !streamed && b.text) out.push({ type: 'text', text: b.text });
        if (b?.type === 'tool_use') out.push({ type: 'tool', id: String(b.id), name: String(b.name ?? '').replace(MCP_PREFIX, ''), input: b.input ?? {} });
      }
      break;
    }
    case 'user': {
      const content = j.message?.content;
      for (const b of Array.isArray(content) ? content : []) {
        if (b?.type === 'tool_result') {
          let summary = textOf(b.content);
          try {
            const parsed = JSON.parse(summary.split(' [imagem]')[0]);
            if (parsed && typeof parsed === 'object') summary = parsed.error ? `${parsed.error}${parsed.hint ? ` — ${parsed.hint}` : ''}` : summary;
          } catch {}
          out.push({ type: 'tool_result', id: String(b.tool_use_id), ok: !b.is_error, summary: summarize(summary) });
        }
      }
      break;
    }
    case 'result': {
      const ok = !j.is_error && j.subtype === 'success';
      out.push({
        type: 'done',
        ok,
        error: ok ? undefined : String(j.result ?? j.subtype ?? 'erro desconhecido'),
        costUsd: typeof j.total_cost_usd === 'number' ? j.total_cost_usd : undefined,
        durationMs: typeof j.duration_ms === 'number' ? j.duration_ms : undefined,
        sessionId: j.session_id,
      });
      break;
    }
  }
  return out;
}
