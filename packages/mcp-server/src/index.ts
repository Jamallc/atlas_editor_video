#!/usr/bin/env node
/**
 * Servidor MCP do Atlas Video Editor (stdio).
 *   node dist/mcp.cjs [--project caminho.atlasproj]
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from './server';

async function main() {
  const i = process.argv.indexOf('--project');
  const project = i > 0 ? process.argv[i + 1] : undefined;
  const { server } = createServer({ project });
  await server.connect(new StdioServerTransport());
  process.stderr.write('Atlas MCP server pronto (stdio)\n');
}

main().catch((e) => {
  process.stderr.write(`Falha ao iniciar o servidor MCP: ${e?.stack ?? e}\n`);
  process.exit(1);
});
