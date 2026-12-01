// Simula o Claude Code em modo `-p --input-format stream-json --output-format stream-json` (sem rede).
const fs = require('node:fs');
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
if (process.env.FAKE_CLAUDE_ARGS) fs.appendFileSync(process.env.FAKE_CLAUDE_ARGS, JSON.stringify(process.argv.slice(2)) + '\n');
const sid = process.argv.includes('--resume') ? process.argv[process.argv.indexOf('--resume') + 1] : 'sess-1';
out({ type: 'system', subtype: 'init', session_id: sid, model: 'fake', tools: ['mcp__atlas-video__get_timeline'], mcp_servers: [{ name: 'atlas-video', status: 'connected' }] });
let buf = '';
let n = 0;
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    const msg = JSON.parse(line).message.content;
    if (msg.includes('demore')) continue; // fica "pensando" até ser interrompido
    n++;
    const id = `msg_${n}`;
    out({ type: 'assistant', message: { id: `${id}a`, content: [{ type: 'tool_use', id: `tu_${n}`, name: 'mcp__atlas-video__get_timeline', input: {} }] } });
    out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: `tu_${n}`, content: [{ type: 'text', text: '{"clips":1}' }] }] } });
    out({ type: 'stream_event', event: { type: 'message_start', message: { id } } });
    out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Recebi: ' } } });
    out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: msg.slice(-20) } } });
    out({ type: 'assistant', message: { id, content: [{ type: 'text', text: 'Recebi: ' + msg.slice(-20) }] } });
    out({ type: 'result', subtype: 'success', is_error: false, session_id: sid, total_cost_usd: 0.01, duration_ms: 5 });
  }
});
process.stdin.on('end', () => process.exit(0));
