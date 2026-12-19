/** Characters that may separate HTML attributes. */
type Whitespace = ' ' | '\t' | '\n' | '\r';

/** Whether `C` terminates an HTML tag name. */
type IsTagNameEnd<C extends string> = C extends Whitespace | '>' | '/' ? true : false;

/**
 * The text after the last `<` in `S`.
 * Resolution is linear in the number of `<` characters and tail-recursive.
 */
type AfterLastLt<S extends string> = S extends `${string}<${infer Rest}`
  ? Rest extends `${string}<${string}`
    ? AfterLastLt<Rest>
    : Rest
  : never;

/** Reads a tag name from the start of `S`, stopping at whitespace, `>` or `/`. */
type ReadTagName<S extends string, Acc extends string = ''> = S extends `${infer C}${infer R}`
  ? IsTagNameEnd<C> extends true
    ? Acc
    : ReadTagName<R, `${Acc}${C}`>
  : Acc;

/** Maps a tag name to its element type, falling back to `HTMLElement`. */
export type ElementOfTag<Tag extends string> =
  Lowercase<Tag> extends keyof HTMLElementTagNameMap
    ? HTMLElementTagNameMap[Lowercase<Tag>]
    : Lowercase<Tag> extends keyof SVGElementTagNameMap
      ? SVGElementTagNameMap[Lowercase<Tag>]
      : Lowercase<Tag> extends keyof MathMLElementTagNameMap
        ? MathMLElementTagNameMap[Lowercase<Tag>]
        : HTMLElement;

/**
 * Whether `AfterLt` (the text after the last `<`) looks like an element's
 * opening tag rather than text content or a comment.
 */
type IsTagContext<AfterLt extends string> = AfterLt extends `!${string}`
  ? false
  : AfterLt extends `${string}>${string}`
    ? false
    : true;

/**
 * Handles one ` ref="name"` occurrence:
 * skips it when the preceding text is not inside an opening tag,
 * otherwise records the ref with the resolved element type.
 */
type RefAt<Before extends string, Name extends string, After extends string, Acc extends object> =
  [AfterLastLt<Before>] extends [never]
    ? ScanRefs<After, Acc>
    : AfterLastLt<Before> extends infer AfterLt extends string
      ? IsTagContext<AfterLt> extends true
        ? ScanRefs<After, Acc & { [K in Name]: ElementOfTag<ReadTagName<AfterLt>> }>
        : ScanRefs<After, Acc>
      : never;

/** Scans a literal HTML string type for every `ref="name"` (or `ref='name'`). */
type ScanRefs<S extends string, Acc extends object> = S extends `${infer Before}${Whitespace}ref="${infer Name}"${infer After}`
  ? RefAt<Before, Name, After, Acc>
  : S extends `${infer Before}${Whitespace}ref='${infer Name}'${infer After}`
    ? RefAt<Before, Name, After, Acc>
    : Acc;

/**
 * Resolves the ref map of a template string type.
 *
 * - For a literal template string, each `ref="name"` becomes a key typed with
 *   the element that carries the attribute (`HTMLDivElement`, `HTMLButtonElement`, ...).
 * - For a non-literal `string`, refs degrade to `Record<string, HTMLElement>`.
 */
export type RefsOf<S extends string> = string extends S
  ? Record<string, HTMLElement>
  : ScanRefs<S, {}>;

/** Runtime/metadata side of a parsed template. */
export interface TemplateBase {
  /** Detached fragment holding the parsed template nodes. */
  readonly fragment: DocumentFragment;
  /** First element node in the template, or `null` when there is none. */
  readonly root: Element | null;
  /** Deep-clones the template and collects its refs again. */
  clone(): this;
}

/**
 * A parsed template: metadata from `TemplateBase` plus every `ref` element
 * as an own property, typed from the literal template string.
 *
 * @example
 * const { overlay, closer } = html(`<div ref="overlay"><button ref="closer">×</button></div>`);
 * //    ^ HTMLDivElement      ^ HTMLButtonElement
 */
export type Template<S extends string> = TemplateBase & RefsOf<S>;
