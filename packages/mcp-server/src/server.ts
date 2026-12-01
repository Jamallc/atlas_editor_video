import { readFileSync } from 'node:fs';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { AtlasError } from '@atlas/core';
import { Session, TOOLS, runTool } from '@atlas/tools';

export const INSTRUCTIONS = `Atlas Video Editor — editor de vídeo não linear. Você edita o MESMO arquivo de projeto (.atlasproj) que o usuário vê na interface; tudo que você altera aparece na hora para ele, e vice-versa.

Fluxo recomendado:
1. list_recent_projects / open_project (ou create_project). get_timeline SEMPRE antes de editar (o usuário pode ter mudado algo).
2. Analise mídias: inspect_media, generate_contact_sheet (veja as cenas), detect_scenes, detect_silence, extract_audio.
3. import_media (aceita pastas) → add_clip (sourceIn/sourceOut escolhem o trecho) → trim_clip / split_clip / move_clip / remove_range / set_clip_speed.
4. add_text (títulos/legendas), add_audio (música; volume 0.15 = 15%, fadeIn/fadeOut, loop/fitToTimeline), add_transition (fade, crossDissolve), apply_zoom / set_keyframes, update_clip_properties (posição, escala, cor), add_effect.
5. Verifique: get_preview_frame (imagem do frame renderizado), get_project_screenshot (imagem da timeline), render_preview + generate_contact_sheet.
6. save_project (ponto de restauração) antes de grandes mudanças; undo desfaz.
7. export_video (preset 1080p30, vertical para Reels/TikTok etc.) e acompanhe com get_export_status.

Tempos: números são segundos; também aceita "300f" (frames), "1:02.5", "00:01:02:15". Posições x/y em px a partir do centro do quadro; scale 1 = mídia encaixada no quadro.`;

function toContent(data: unknown, images: string[] = []) {
  const content: any[] = [{ type: 'text', text: JSON.stringify(data, null, 2) }];
  for (const img of images) {
    try {
      const buf = readFileSync(img);
      const ext = path.extname(img).toLowerCase();
      content.push({ type: 'image', data: buf.toString('base64'), mimeType: ext === '.png' ? 'image/png' : 'image/jpeg' });
    } catch {}
  }
  return content;
}

export function createServer(opts: { project?: string; version?: string } = {}) {
  const session = new Session('claude', opts.project);
  const server = new McpServer({ name: 'atlas-video-editor', version: opts.version ?? '0.1.0' }, { instructions: INSTRUCTIONS });
  for (const t of TOOLS) {
    server.registerTool(
      t.name,
      {
        title: t.title,
        description: t.description,
        inputSchema: t.shape,
        annotations: { readOnlyHint: t.readOnly, destructiveHint: false, openWorldHint: false },
      },
      async (args: any) => {
        try {
          const a = t.name === 'export_video' && args.wait === undefined ? { ...args, wait: false } : args;
          const r = await runTool(session, t.name, a);
          return { content: toContent(r.data, r.images) };
        } catch (e: any) {
          const err = e instanceof AtlasError ? { error: e.message, code: e.code, hint: e.hint } : { error: e?.message ?? String(e) };
          return { content: [{ type: 'text', text: JSON.stringify(err, null, 2) }], isError: true };
        }
      },
    );
  }
  return { server, session };
}
