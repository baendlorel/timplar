import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

interface Diag {
  start: { line: number; offset: number };
  end: { line: number; offset: number };
  text: string;
  code: number;
  category: string;
}

interface QuickInfo {
  displayString: string;
  kind: string;
}

const projectRoot = path.resolve(import.meta.dirname, '..');
const tsserverPath = path.join(projectRoot, 'node_modules', 'typescript', 'lib', 'tsserver.js');
const pluginDist = path.join(projectRoot, 'dist', 'index.cjs');

let tmpDir: string;
let tsserver: ReturnType<typeof spawn> | null = null;
let seq = 0;

function send(command: string, args: Record<string, unknown>): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const proc = tsserver;
    if (!proc) return reject(new Error('tsserver not running'));
    const id = ++seq;
    let buffer = '';
    const onData = (chunk: Buffer) => {
      buffer += chunk.toString();
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        let msg: { type?: string; request_seq?: number; body?: unknown; success?: boolean; message?: string };
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.type === 'response' && msg.request_seq === id) {
          proc.stdout!.off('data', onData);
          if (msg.success === false) reject(new Error(msg.message ?? 'tsserver error'));
          else resolve(msg.body);
        }
      }
    };
    proc.stdout!.on('data', onData);
    proc.stdin!.write(JSON.stringify({ seq: id, type: 'request', command, arguments: args }) + '\n');
  });
}

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'timplar-tsplugin-'));
  fs.mkdirSync(path.join(tmpDir, 'node_modules', 'timplar', 'dist'), { recursive: true });
  // Link the built plugin under its package name so tsserver can resolve it.
  fs.mkdirSync(path.join(tmpDir, 'node_modules', 'timplar-tsplugin'), { recursive: true });
  fs.copyFileSync(pluginDist, path.join(tmpDir, 'node_modules', 'timplar-tsplugin', 'index.cjs'));
  fs.writeFileSync(
    path.join(tmpDir, 'node_modules', 'timplar-tsplugin', 'package.json'),
    JSON.stringify({ name: 'timplar-tsplugin', version: '0.1.0', main: 'index.cjs' }),
  );
  // Use the real, built `timplar` package so ref types match production.
  const coreDist = path.resolve(projectRoot, '..', 'core', 'dist');
  fs.mkdirSync(path.join(tmpDir, 'node_modules', 'timplar', 'dist'), { recursive: true });
  for (const file of fs.readdirSync(coreDist)) {
    fs.copyFileSync(path.join(coreDist, file), path.join(tmpDir, 'node_modules', 'timplar', 'dist', file));
  }
  fs.writeFileSync(
    path.join(tmpDir, 'node_modules', 'timplar', 'package.json'),
    JSON.stringify({
      name: 'timplar',
      version: '0.0.0',
      type: 'module',
      types: './dist/index.d.mts',
      exports: { '.': { types: './dist/index.d.mts', import: './dist/index.mjs' } },
    }),
  );
  fs.writeFileSync(
    path.join(tmpDir, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        noEmit: true,
        target: 'ES2022',
        lib: ['DOM', 'DOM.Iterable', 'ES2022'],
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        plugins: [{ name: 'timplar-tsplugin' }],
      },
      include: ['index.ts'],
    }),
  );
  fs.writeFileSync(
    path.join(tmpDir, 'index.ts'),
    `import { html } from 'timplar';

const { overlay, closer } = html\`<div ref="overlay"><button ref="closer">x</button></div>\`;
overlay.classList.add('a');
closer.disabled = true;
`,
  );
  tsserver = spawn(process.execPath, [tsserverPath, '--allowLocalPluginLoads'], { cwd: tmpDir });
  tsserver.stdout!.setEncoding('utf8');
});

afterAll(() => {
  tsserver?.kill();
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('tsserver integration', () => {
  it('infers precise ref element types in tagged html templates', async () => {
    await send('open', { file: path.join(tmpDir, 'index.ts') });
    const diags = (await send('semanticDiagnosticsSync', { file: path.join(tmpDir, 'index.ts') })) as Diag[];
    expect(diags).toEqual([]);
  }, 15000);

  it('reports hover type HTMLDivElement for the ref (via call conversion)', async () => {
    const info = (await send('quickinfo', {
      file: path.join(tmpDir, 'index.ts'),
      line: 3,
      offset: 10,
    })) as QuickInfo;
    expect(info.displayString).toContain('HTMLDivElement');
  }, 15000);

  it('reports an error when accessing a missing property on a ref', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'index.ts'),
      `import { html } from 'timplar';
const { overlay } = html\`<div ref="overlay"></div>\`;
overlay.doesNotExist;
`,
    );
    await send('reload', { file: path.join(tmpDir, 'index.ts') });
    const diags = (await send('semanticDiagnosticsSync', { file: path.join(tmpDir, 'index.ts') })) as Diag[];
    expect(diags.some((d) => d.text.includes('doesNotExist') && d.text.includes('HTMLDivElement'))).toBe(true);
  }, 15000);
});
