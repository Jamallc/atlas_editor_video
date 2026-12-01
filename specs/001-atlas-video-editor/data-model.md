# Data Model

Fonte canônica: `packages/shared/src/types.ts` (tipos TypeScript comentados) e `ARCHITECTURE.md` (seção "Modelo de dados").
Exemplo real de arquivo: `demo/Demo.atlasproj` (gerado por `npm run demo:project`).

Entidades: Project, ProjectSettings, MediaAsset, Track, Clip (MediaClip | TextClip | ColorClip), Transform,
ColorAdjust, Effect, Transition, Keyframe, TextStyle, Marker, HistoryEntry, ExportSettings, ExportJob.

Invariantes validadas antes de toda gravação (`packages/core/src/validate.ts`):
- ids de clipes únicos; cada clipe aponta para faixa e mídia existentes;
- `start`/`duration` inteiros (frames), `start >= 0`, `duration > 0`;
- nenhum clipe sobreposto na mesma faixa.
