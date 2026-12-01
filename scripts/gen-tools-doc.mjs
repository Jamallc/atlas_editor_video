#!/usr/bin/env node
/** Gera docs/MCP_TOOLS.md a partir do registro real de ferramentas (node dist/cli.cjs tools --json). */
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tools = JSON.parse(execFileSync(process.execPath, [path.join(root, 'dist', 'cli.cjs'), 'tools', '--json'], { encoding: 'utf8' }));
const cats = [...new Set(tools.map((t) => t.category))];
let md = `# Ferramentas MCP do Atlas Video Editor\n\n> Gerado automaticamente por \`npm run docs:tools\` a partir do código. ${tools.length} ferramentas.\n> Todas também estão disponíveis na CLI: \`atlas-video run <ferramenta> '<json>'\`.\n\n`;
for (const c of cats) {
  md += `## ${c[0].toUpperCase() + c.slice(1)}\n\n`;
  for (const t of tools.filter((x) => x.category === c)) {
    md += `### \`${t.name}\`${t.readOnly ? ' _(somente leitura)_' : ''}\n\n${t.description}\n\n`;
    const ps = Object.entries(t.params);
    if (ps.length) {
      md += `| Parâmetro | Obrigatório | Descrição |\n|---|---|---|\n`;
      for (const [k, v] of ps) md += `| \`${k}\` | ${v.optional ? '' : 'sim'} | ${(v.description ?? '').replace(/\|/g, '\|')} |\n`;
      md += '\n';
    }
  }
}
mkdirSync(path.join(root, 'docs'), { recursive: true });
writeFileSync(path.join(root, 'docs', 'MCP_TOOLS.md'), md);
console.log(`docs/MCP_TOOLS.md (${tools.length} ferramentas)`);
