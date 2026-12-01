#!/usr/bin/env node
/**
 * atlas-video — CLI do Atlas Video Editor.
 * Todos os comandos usam o mesmo registro de ferramentas do servidor MCP (@atlas/tools).
 */
import { Command, Option } from 'commander';
import { AtlasError, timelineText } from '@atlas/core';
import { Session, TOOLS, getTool, runTool } from '@atlas/tools';
import { ExportManager } from '@atlas/render';

const program = new Command();
program
  .name('atlas-video')
  .description('Atlas Video Editor — edição de vídeo pela linha de comando (mesmo motor da interface e do MCP).')
  .version('0.1.0')
  .option('-p, --project <arquivo>', 'projeto .atlasproj (padrão: projeto atual / ATLAS_PROJECT)')
  .option('--json', 'saída em JSON')
  .option('--author <autor>', 'autor registrado no histórico', 'cli');

let session: Session;
const g = () => program.opts() as { project?: string; json?: boolean; author?: string };
const getSession = () => (session ??= new Session((g().author as any) ?? 'cli', g().project));

function print(data: unknown) {
  if (typeof data === 'string' && !g().json) console.log(data);
  else console.log(JSON.stringify(data, null, 2));
}

async function call(tool: string, args: Record<string, unknown>, human?: (data: any) => string | void) {
  const clean = Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined));
  const r = await runTool(getSession(), tool, clean);
  if (!g().json && human) {
    const d: any = r.data;
    const h = human(d && d.ok === true && 'revision' in d && 'result' in d ? d.result : d);
    if (h !== undefined) return console.log(h);
  }
  print(r.data);
  if (r.images?.length && !g().json) console.error(`Imagem: ${r.images.join(', ')}`);
}

/** Converte "12.5" → 12.5 mantendo formatos como "300f" e "1:02". */
const t = (v?: string) => (v === undefined ? undefined : /^-?\d+(\.\d+)?$/.test(v) ? parseFloat(v) : v);
const n = (v?: string) => (v === undefined ? undefined : parseFloat(v));
const kv = (v: string, prev: Record<string, unknown> = {}) => {
  const i = v.indexOf('=');
  if (i < 0) throw new AtlasError(`Use chave=valor (recebido "${v}")`);
  const k = v.slice(0, i);
  const raw = v.slice(i + 1);
  prev[k] = raw === 'true' ? true : raw === 'false' ? false : /^-?\d+(\.\d+)?$/.test(raw) ? parseFloat(raw) : raw;
  return prev;
};

// ---------- projeto ----------
const project = program.command('project').description('criar, abrir e configurar projetos');
project
  .command('create <nome>')
  .option('--path <arquivo>', 'caminho do .atlasproj')
  .option('--preset <preset>', '1080p30 | 1080p60 | 4k30 | vertical | square ...')
  .option('--width <n>')
  .option('--height <n>')
  .option('--fps <n>')
  .option('--overwrite')
  .action((name, o) => call('create_project', { name, path: o.path, preset: o.preset, width: n(o.width), height: n(o.height), fps: n(o.fps), overwrite: o.overwrite }));
project.command('open <arquivo>').action((path) => call('open_project', { path }));
project.command('info').action(() => call('get_project', {}));
project.command('recent').action(() => call('list_recent_projects', {}));
project
  .command('settings')
  .option('--name <nome>')
  .option('--width <n>')
  .option('--height <n>')
  .option('--fps <n>')
  .option('--background <cor>')
  .action((o) => call('set_project_settings', { name: o.name, width: n(o.width), height: n(o.height), fps: n(o.fps), background: o.background }));
project.command('save [rotulo]').description('cria um ponto de restauração').action((label) => call('save_project', { label }));
project.command('backups').action(() => call('list_backups', {}));

// ---------- mídia ----------
program.command('inspect <arquivo>').description('analisa um arquivo com FFprobe').action((path) => call('inspect_media', { path }));
const media = program.command('media').description('mídias do projeto');
media
  .command('import <caminhos...>')
  .option('--folder <pasta>')
  .option('-r, --recursive')
  .action((paths, o) =>
    call('import_media', { paths, folder: o.folder, recursive: o.recursive }, (d) =>
      [...d.imported.map((m: any) => `${m.id}  ${m.kind.padEnd(5)} ${m.duration ?? '-'}s ${m.resolution ?? ''}  ${m.name}`), ...(d.errors ?? []).map((e: any) => `ERRO ${e.path}: ${e.error}`)].join('\n'),
    ),
  );
media
  .command('list')
  .option('--kind <tipo>')
  .option('--search <texto>')
  .action((o) => call('list_media', { kind: o.kind, search: o.search }, (d) => d.map((m: any) => `${m.id}  ${m.kind.padEnd(5)} ${String(m.duration ?? '-').padStart(7)}s ${(m.resolution ?? '').padEnd(10)} ${m.missing ? '[AUSENTE] ' : ''}${m.name}`).join('\n') || '(sem mídias)'));
media.command('relink <mediaId> <arquivo>').action((mediaId, path) => call('relink_media', { mediaId, path }));
media.command('missing [pastaDeBusca]').action((searchDir) => call('find_missing_media', { searchDir }));
media.command('remove <mediaId>').option('--remove-clips').action((mediaId, o) => call('remove_media', { mediaId, removeClips: o.removeClips }));
program
  .command('thumbnail <midia>')
  .option('--time <s>')
  .option('--width <n>')
  .option('--out <arquivo>')
  .action((path, o) => call('generate_thumbnail', { path, time: n(o.time), width: n(o.width), output: o.out }));
program
  .command('contact-sheet <midia>')
  .option('--cols <n>')
  .option('--rows <n>')
  .option('--start <s>')
  .option('--end <s>')
  .option('--out <arquivo>')
  .action((path, o) => call('generate_contact_sheet', { path, columns: n(o.cols), rows: n(o.rows), start: n(o.start), end: n(o.end), output: o.out }));
program
  .command('silence [midia]')
  .option('--clip <clipId>', 'mapear para tempos da timeline')
  .option('--noise <dB>')
  .option('--min <s>')
  .action((path, o) => call('detect_silence', { path, clipId: o.clip, noiseDb: n(o.noise), minDuration: n(o.min) }));
program.command('scenes <midia>').option('--threshold <n>').action((path, o) => call('detect_scenes', { path, threshold: n(o.threshold) }));
program.command('extract-audio <midia>').option('--out <arquivo>').action((path, o) => call('extract_audio', { path, output: o.out }));

// ---------- timeline ----------
const timeline = program.command('timeline').description('ver a timeline');
timeline.command('show').action(async () => {
  const s = getSession();
  const store = await s.requireStore();
  const p = await store.refresh();
  if (g().json) return call('get_timeline', {});
  console.log(timelineText(p));
});
timeline
  .command('image')
  .option('--out <arquivo>')
  .option('--width <n>')
  .action((o) => call('get_project_screenshot', { output: o.out, width: n(o.width) }));
program
  .command('range')
  .description('remove um trecho da timeline (ripple): range --start 0 --end 3')
  .requiredOption('--start <t>')
  .requiredOption('--end <t>')
  .option('--tracks <ids>', 'ex.: v1,a1')
  .option('--no-ripple', 'não fechar o espaço')
  .action((o) => call('remove_range', { start: t(o.start), end: t(o.end), trackIds: o.tracks?.split(','), ripple: o.ripple }));

const clip = program.command('clip').description('operações em clipes');
clip
  .command('add <midia>')
  .option('--track <id>')
  .option('--start <t>')
  .option('--in <t>', 'ponto de entrada na mídia')
  .option('--out <t>', 'ponto de saída na mídia')
  .option('--duration <t>')
  .option('--speed <n>')
  .option('--volume <n>')
  .addOption(new Option('--mode <modo>').choices(['overwrite', 'insert']))
  .action((mediaId, o) =>
    call('add_clip', { mediaId, trackId: o.track, start: t(o.start), sourceIn: t(o.in), sourceOut: t(o.out), duration: t(o.duration), speed: n(o.speed), volume: n(o.volume), mode: o.mode }),
  );
clip.command('remove <ids...>').option('--ripple').action((clipIds, o) => call('remove_clip', { clipIds, ripple: o.ripple }));
clip
  .command('split')
  .option('--id <clipId>')
  .requiredOption('--at <t>', 'instante da timeline')
  .action((o) => call('split_clip', { clipId: o.id, at: t(o.at) }));
clip
  .command('trim')
  .requiredOption('--id <clipId>')
  .option('--start-by <t>', 'remove do início (negativo estende)')
  .option('--end-by <t>', 'remove do fim')
  .option('--new-start <t>')
  .option('--new-end <t>')
  .option('--source-in <t>')
  .option('--ripple')
  .action((o) => call('trim_clip', { clipId: o.id, trimStart: t(o.startBy), trimEnd: t(o.endBy), newStart: t(o.newStart), newEnd: t(o.newEnd), sourceIn: t(o.sourceIn), ripple: o.ripple }));
clip
  .command('move')
  .requiredOption('--id <clipId...>')
  .option('--to <t>', 'nova posição')
  .option('--by <t>', 'deslocamento')
  .option('--after <clipId>')
  .option('--before <clipId>')
  .option('--track <id>')
  .addOption(new Option('--mode <modo>').choices(['overwrite', 'insert']))
  .option('--close-gap')
  .action((o) => call('move_clip', { clipIds: o.id, start: t(o.to), offset: t(o.by), after: o.after, before: o.before, trackId: o.track, mode: o.mode, closeGap: o.closeGap }));
clip.command('duplicate').requiredOption('--id <clipId>').option('--to <t>').option('--track <id>').action((o) => call('duplicate_clip', { clipId: o.id, start: t(o.to), trackId: o.track }));
clip.command('speed').requiredOption('--id <clipId>').requiredOption('--speed <n>').option('--no-ripple').action((o) => call('set_clip_speed', { clipId: o.id, speed: n(o.speed), ripple: o.ripple }));
clip.command('freeze').requiredOption('--id <clipId>').requiredOption('--at <t>').requiredOption('--duration <t>').action((o) => call('freeze_frame', { clipId: o.id, at: t(o.at), duration: t(o.duration) }));
clip
  .command('set <clipId> <props...>')
  .description('altera propriedades: clip set clip_x scale=1.2 opacity=0.8 brightness=0.1 "content=Olá"')
  .action((clipId: string, props: string[]) => call('update_clip_properties', { clipIds: clipId.split(','), ...props.reduce((acc, p) => kv(p, acc), {} as Record<string, unknown>) }));
clip
  .command('volume')
  .requiredOption('--id <clipId...>')
  .option('--percent <n>')
  .option('--volume <n>')
  .option('--gain <dB>')
  .option('--fade-in <t>')
  .option('--fade-out <t>')
  .action((o) => call('set_clip_volume', { clipIds: o.id, percent: n(o.percent), volume: n(o.volume), gainDb: n(o.gain), fadeIn: t(o.fadeIn), fadeOut: t(o.fadeOut) }));
clip
  .command('zoom')
  .requiredOption('--id <clipId>')
  .option('--from <n>')
  .option('--to <n>')
  .option('--pan-x <px>')
  .option('--pan-y <px>')
  .action((o) => call('apply_zoom', { clipId: o.id, from: n(o.from), to: n(o.to), panX: n(o.panX), panY: n(o.panY) }));
clip.command('info <clipId>').action((clipId) => call('get_clip', { clipId }));
clip.command('detach-audio <clipId>').action((clipId) => call('detach_audio', { clipId }));
program.command('arrange <clipIds...>').option('--track <id>').option('--start <t>').option('--gap <t>').action((clipIds, o) => call('arrange_clips', { clipIds, trackId: o.track, start: t(o.start), gap: t(o.gap) }));
program.command('close-gaps').option('--track <id>').action((o) => call('close_gaps', { trackId: o.track }));

program
  .command('text')
  .description('adiciona texto: text "Olá" --start 1 --duration 3 --position bottom')
  .argument('<conteudo>')
  .requiredOption('--start <t>')
  .option('--duration <t>')
  .option('--track <id>')
  .addOption(new Option('--position <pos>').choices(['center', 'top', 'bottom', 'lower-third']))
  .option('--size <n>')
  .option('--color <cor>')
  .option('--font <fonte>')
  .option('--box <opacidade>')
  .option('--x <px>')
  .option('--y <px>')
  .action((content, o) =>
    call('add_text', { content, start: t(o.start), duration: t(o.duration), trackId: o.track, position: o.position, size: n(o.size), textColor: o.color, font: o.font, boxOpacity: n(o.box), x: n(o.x), y: n(o.y) }),
  );
program
  .command('audio <midia>')
  .description('adiciona áudio/música: audio musica.mp3 --volume 0.15 --fade-out 2 --fit')
  .option('--start <t>')
  .option('--track <id>')
  .option('--volume <n>')
  .option('--fade-in <t>')
  .option('--fade-out <t>')
  .option('--fit', 'cortar no fim da timeline')
  .option('--loop', 'repetir até o fim da timeline')
  .action((mediaId, o) => call('add_audio', { mediaId, start: t(o.start), trackId: o.track, volume: n(o.volume), fadeIn: t(o.fadeIn), fadeOut: t(o.fadeOut), fitToTimeline: o.fit, loop: o.loop }));
program
  .command('transition')
  .requiredOption('--id <clipId>')
  .addOption(new Option('--type <tipo>').choices(['fade', 'crossDissolve']).makeOptionMandatory())
  .addOption(new Option('--edge <borda>').choices(['in', 'out']))
  .option('--duration <t>')
  .action((o) => call('add_transition', { clipId: o.id, type: o.type, edge: o.edge, duration: t(o.duration) }));
program
  .command('effect')
  .requiredOption('--id <clipId>')
  .requiredOption('--type <tipo>', 'blur | sharpen | grayscale | sepia | vignette | invert | denoise')
  .option('--param <k=v>', 'parâmetro', kv, {})
  .action((o) => call('add_effect', { clipId: o.id, type: o.type, params: o.param }));
program
  .command('keyframes')
  .description('keyframes --id X --prop scale 0:1 3:1.3')
  .requiredOption('--id <clipId>')
  .requiredOption('--prop <propriedade>')
  .argument('<pontos...>', 'tempo:valor[:easing]')
  .action((pts: string[], o) =>
    call('set_keyframes', {
      clipId: o.id,
      property: o.prop,
      keyframes: pts.map((p) => {
        const [time, value, easing] = p.split(':');
        return { time: t(time), value: parseFloat(value), easing };
      }),
    }),
  );

const marker = program.command('marker').description('marcadores');
marker.command('add').requiredOption('--at <t>').option('--name <nome>').option('--description <texto>').option('--color <cor>').action((o) => call('add_marker', { time: t(o.at), name: o.name, description: o.description, color: o.color }));
marker.command('remove <markerId>').action((markerId) => call('remove_marker', { markerId }));

const track = program.command('track').description('faixas');
track.command('add <tipo>').option('--name <nome>').action((kind, o) => call('add_track', { kind, name: o.name }));
track
  .command('set <trackId>')
  .option('--name <nome>')
  .option('--lock')
  .option('--unlock')
  .option('--hide')
  .option('--show')
  .option('--mute')
  .option('--unmute')
  .option('--volume <n>')
  .action((trackId, o) =>
    call('update_track', {
      trackId,
      name: o.name,
      locked: o.lock ? true : o.unlock ? false : undefined,
      hidden: o.hide ? true : o.show ? false : undefined,
      muted: o.mute ? true : o.unmute ? false : undefined,
      volume: n(o.volume),
    }),
  );
track.command('remove <trackId>').option('--force').action((trackId, o) => call('remove_track', { trackId, force: o.force }));

// ---------- histórico ----------
program.command('undo').action(() => call('undo', {}));
program.command('redo').action(() => call('redo', {}));
program.command('history').option('--limit <n>').action((o) => call('get_history', { limit: n(o.limit) }));

// ---------- preview e exportação ----------
program.command('frame').requiredOption('--at <t>').option('--width <n>').option('--out <arquivo>').action((o) => call('get_preview_frame', { time: t(o.at), width: n(o.width), output: o.out }));
program.command('preview').option('--start <t>').option('--end <t>').option('--width <n>').option('--out <arquivo>').action((o) => call('render_preview', { start: t(o.start), end: t(o.end), width: n(o.width), output: o.out }));
program
  .command('export')
  .description('exporta MP4: export --output final.mp4 --preset 1080p30')
  .option('-o, --output <arquivo>')
  .option('--preset <preset>', '1080p30 | 1080p60 | 4k30 | 4k60 | vertical | horizontal | square | draft')
  .option('--width <n>')
  .option('--height <n>')
  .option('--fps <n>')
  .option('--crf <n>')
  .option('--bitrate <kbps>')
  .option('--codec <codec>')
  .option('--speed-preset <p>')
  .option('--start <t>')
  .option('--end <t>')
  .action(async (o) => {
    const s = getSession();
    let last = -1;
    const off = s.exports.onUpdate((j) => {
      const pct = Math.floor(j.progress * 100);
      if (!g().json && pct !== last && j.state === 'running') {
        last = pct;
        process.stderr.write(`\rExportando... ${String(pct).padStart(3)}%  (${j.elapsedSec.toFixed(1)}s)`);
      }
    });
    process.on('SIGINT', () => {
      for (const j of ExportManager.history((s.store?.path ?? '')).filter((x) => x.state === 'running')) s.exports.cancel(j.id);
    });
    await call('export_video', {
      output: o.output,
      preset: o.preset,
      width: n(o.width),
      height: n(o.height),
      fps: n(o.fps),
      crf: n(o.crf),
      videoBitrate: n(o.bitrate),
      codec: o.codec,
      speedPreset: o.speedPreset,
      start: t(o.start),
      end: t(o.end),
      wait: true,
    }, (d) => `\nExportado: ${d.output}\nDuração ${d.result.duration.toFixed(2)}s · ${d.result.width}x${d.result.height} · ${d.result.sizeMB} MB · ${d.elapsedSec.toFixed(1)}s`);
    off();
  });
const exps = program.command('exports').description('histórico de exportações');
exps.command('list').action(() => call('list_exports', {}));
exps.command('status [jobId]').action((jobId) => call('get_export_status', { jobId }));
program.command('subtitles <saida.srt>').option('--track <id>').action((output, o) => call('export_subtitles', { output, trackId: o.track }));

// ---------- genérico ----------
program
  .command('tools')
  .description('lista todas as ferramentas (as mesmas do servidor MCP)')
  .action(() => {
    if (g().json) return print(TOOLS.map((x) => ({ name: x.name, category: x.category, readOnly: x.readOnly, description: x.description, params: Object.fromEntries(Object.entries(x.shape).map(([k, v]: [string, any]) => [k, { optional: v.isOptional?.() ?? false, description: v.description }])) })));
    let cat = '';
    for (const x of [...TOOLS].sort((a, b) => a.category.localeCompare(b.category))) {
      if (x.category !== cat) console.log(`\n${(cat = x.category).toUpperCase()}`);
      console.log(`  ${x.name.padEnd(24)} ${x.description.split('. ')[0]}`);
    }
  });
program
  .command('run <ferramenta> [argsJson]')
  .description('executa qualquer ferramenta com argumentos JSON: run add_clip \'{"mediaId":"med_x"}\'')
  .action((tool, json) => {
    getTool(tool);
    return call(tool, json ? JSON.parse(json) : {});
  });

program.parseAsync(process.argv).catch((e: any) => {
  if (e instanceof AtlasError) {
    console.error(`Erro: ${e.message}${e.hint ? `\nDica: ${e.hint}` : ''}`);
    if (g().json) console.log(JSON.stringify({ error: e.message, code: e.code, hint: e.hint }));
  } else console.error(`Erro: ${e?.message ?? e}`);
  process.exitCode = 1;
});
