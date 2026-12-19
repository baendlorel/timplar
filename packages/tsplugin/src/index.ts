/**
 * timplar tsserver language service plugin.
 *
 * Gives tagged template syntax `html\`...\`` the same precise ref types as the
 * call form `html(\`...\`)`. TypeScript does not infer literal template
 * arguments for tag calls, so without this plugin refs in tagged templates
 * degrade to `HTMLElement`. The plugin intercepts the script snapshots
 * tsserver reads and rewrites `html\`...\`` into an equivalent call through a
 * local alias, whose argument is a plain template literal that TypeScript does
 * infer precisely. The rewrite is offset-preserving, so diagnostics, hovers,
 * completions, go-to-definition and rename all keep working.
 *
 * Enable it in tsconfig.json:
 *
 *   {
 *     "compilerOptions": {
 *       "plugins": [{ "name": "timplar-tsplugin" }]
 *     }
 *   }
 *
 * This is a TypeScript 5.x (tsserver) plugin: it works in editors backed by
 * the classic tsserver language service (e.g. VS Code with TypeScript 5.x).
 * TypeScript 7's native LSP does not load tsconfig `plugins`, and `tsc` never
 * loads them, so on the command line use the call form `html(\`...\`)`.
 */
import { rewriteTaggedHtml } from './rewrite.js';

/** Minimal structural shape of a TypeScript `IScriptSnapshot`. */
interface ScriptSnapshot {
  getText(start: number, length: number): string;
  getLength(): number;
  getChangeRange?(oldSnapshot: ScriptSnapshot): unknown;
}

/** The slice of `ts.LanguageServiceHost` the plugin relies on. */
interface LanguageServiceHost {
  getScriptSnapshot(fileName: string): ScriptSnapshot | undefined;
}

interface PluginCreateInfo {
  languageService: unknown;
  languageServiceHost: LanguageServiceHost;
  config?: Record<string, unknown>;
}

interface PluginModule {
  create(info: PluginCreateInfo): unknown;
}

interface TypeScriptModules {
  typescript: unknown;
}

type FileFilter = (fileName: string) => boolean;

const DEFAULT_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts'];

function makeExtensionFilter(extensions: string[]): FileFilter {
  const normalized = extensions.map((ext) =>
    (ext.startsWith('.') ? ext : `.${ext}`).toLowerCase(),
  );
  return (fileName) => {
    const lower = fileName.replace(/\\/g, '/').toLowerCase();
    if (lower.includes('/node_modules/')) return false;
    if (lower.endsWith('.d.ts') || lower.endsWith('.d.mts') || lower.endsWith('.d.cts')) {
      return false;
    }
    return normalized.some((ext) => lower.endsWith(ext));
  };
}

/**
 * Wraps a script snapshot so tsserver sees rewritten tagged templates while
 * the editor keeps showing the original source. The virtual snapshot's length
 * is only slightly larger (the helper import is appended at the end), and all
 * original offsets are unchanged.
 */
function createVirtualSnapshot(virtual: string): ScriptSnapshot {
  return {
    getText: (start: number, length: number) => virtual.substr(start, length),
    getLength: () => virtual.length,
    // The original changes come from the editor; report no incremental change
    // range so tsserver re-parses the virtual text instead of trying to reuse
    // unchanged original text (which would not contain the rewrite).
    getChangeRange: () => undefined,
  };
}

/**
 * Wraps `host.getScriptSnapshot` so tsserver receives the rewritten virtual
 * source for matching files. Everything else on the host is untouched;
 * `ts` is not needed because snapshots only expose text.
 */
function installRewrite(host: LanguageServiceHost, shouldRewrite: FileFilter): void {
  const originalGetScriptSnapshot = host.getScriptSnapshot.bind(host);
  host.getScriptSnapshot = (fileName: string): ScriptSnapshot | undefined => {
    const snapshot = originalGetScriptSnapshot(fileName);
    if (!snapshot || !shouldRewrite(fileName)) return snapshot;

    const length = snapshot.getLength();
    const text = snapshot.getText(0, length);
    const result = rewriteTaggedHtml(text);
    if (!result.changed) return snapshot;
    return createVirtualSnapshot(result.text);
  };
}

/** tsserver language service plugin factory. */
export default function init(_modules: TypeScriptModules): PluginModule {
  return {
    create(info: PluginCreateInfo): unknown {
      const configured = info.config?.extensions;
      const filter =
        Array.isArray(configured) && configured.length > 0
          ? makeExtensionFilter(configured.filter((ext): ext is string => typeof ext === 'string'))
          : makeExtensionFilter(DEFAULT_EXTENSIONS);
      installRewrite(info.languageServiceHost, filter);
      return info.languageService;
    },
  };
}
