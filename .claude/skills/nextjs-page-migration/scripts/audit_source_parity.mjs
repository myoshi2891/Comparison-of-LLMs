#!/usr/bin/env bun
/**
 * 原本（archive/html/*.html または archive/md/*.md）と移植先 page.tsx の
 * 要素インベントリを機械照合し、移行漏れを検出する監査スクリプト。
 *
 * 依存パッケージなし。bun / node どちらでも動く（ESM）。
 *
 * 使い方:
 *   bun .claude/skills/nextjs-page-migration/scripts/audit_source_parity.mjs \
 *     archive/md/Anthropic/claude-managed-agents-guide.md \
 *     web-next/app/claude/managed-agents/page.tsx
 *
 *   # 契約テストへ貼り付ける見出し配列を生成する
 *   ... --emit-headings
 *
 *   # CI / スクリプトから使う
 *   ... --json
 *
 * 終了コード:
 *   0 = 漏れなし（Green 判定に進んでよい）
 *   1 = 漏れあり（見出し・SVG・callout/alert・本文要素のいずれかが不足または改変）
 *   2 = 引数エラー / ファイル未検出
 */

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MERMAID_DIAGRAM_DECLARATION } from "../../fix-mermaid/scripts/mermaid-diagram-types.mjs";

/** リスト項目の照合に使う先頭文字数。長大な項目の全文一致を求めないための上限。 */
const LIST_ITEM_PROBE = 40;

// --------------------------------------------------------------------------
// テキスト正規化
// --------------------------------------------------------------------------

/**
 * Normalize text for comparison across source and JSX content.
 * @param {string} raw - The text to normalize.
 * @returns {string} The normalized comparison key.
 */
function normalize(raw) {
  return raw
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .replace(/[`*_~]/g, "")
    .trim();
}

/**
 * Creates a comparison key that ignores whitespace, leading numbering, punctuation, and letter case.
 * @param {string} raw - The display text to normalize for comparison.
 * @returns {string} The normalized comparison key.
 */
function matchKey(raw) {
  return (
    normalize(raw)
      // ① 先に空白を全除去する。「4 つの」と「4つの」を同一視するため、
      //    採番除去より前に行わないと数字の扱いが原本側とページ側で食い違う。
      .replace(/\s+/g, "")
      // ② 区切り記号を伴う先頭の採番だけを落とす（"3." / "2)" / "1：" ）。
      //    区切りのない "4つのコアコンセプト" の先頭数字は本文の一部なので残す。
      .replace(/^\d+(?:[.–-]\d+)*[.)：:]/, "")
      // ③ 句読点・括弧・記号の表記ゆれを吸収する。
      .replace(/[.,、。：:；;！!？?"'“”‘’（）()［］[\]{}／/\\|・･–—-]/g, "")
      .toLowerCase()
  );
}

/**
 * Decodes common HTML character references in a string.
 * @param {string} raw - The string containing HTML character references.
 * @returns {string} The decoded string.
 */
function decodeEntities(raw, { preserveNbsp = false } = {}) {
  return raw
    .replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (match, hex, decimal) => {
      const point = Number.parseInt(hex ?? decimal, hex === undefined ? 10 : 16);
      return point <= 0x10ffff ? String.fromCodePoint(point) : match;
    })
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, preserveNbsp ? "\u00a0" : " ")
    .replace(/&mdash;/g, "—")
    .replace(/&ndash;/g, "–")
    .replace(/&hellip;/g, "…")
    .replace(/&rsquo;/g, "’")
    .replace(/&lsquo;/g, "‘")
    .replace(/&rdquo;/g, "”")
    .replace(/&ldquo;/g, "“")
    .replace(/&amp;/g, "&");
}

/**
 * Extracts display text from an HTML or JSX fragment.
 * @param {string} fragment - The markup fragment containing tags or JSX expressions.
 * @param {boolean} [jsx=true] - Whether the fragment is JSX rather than HTML.
 * @param {boolean} [literalBreaks=false] - Whether `<br>` in JSX strings is displayed code text.
 * @returns {string} The decoded display text: tags and identifier expressions are removed, while
 *   the literal text of string expressions is kept.
 */
function stripMarkup(fragment, jsx = true, literalBreaks = false) {
  // JSX 文字列式の中身は「そのまま表示されるテキスト」であり、HTML に見える断片も本文の一部。
  // タグ除去より前にプレースホルダへ退避しないと、原本側の &lt;style&gt; は（エンティティ復号が
  // 最後なので）生き残るのに page 側の {"<style>"} だけが消え、一致している内容が漏れとして
  // 誤検出される。復元はタグ除去の後・エンティティ復号の前に行い、両側の見え方を揃える。
  //
  // 例外は <br>。図解ラベルの改行指示として頻出し、原本側でも除去されるため、
  // 文字どおりのテキストではなく空白として扱う（比較キーは空白を落とすので原本と一致する）。
  // ただしコードブロックの <br> は表示される文字列そのものなので literalBreaks で保持する。
  const preserved = [];
  const stash = (text) =>
    `\u0000JSXSTR${preserved.push(literalBreaks ? text : text.replace(/<br\s*\/?>/gi, " ")) - 1}\u0000`;
  const placeholderRe = /\u0000JSXSTR(\d+)\u0000/g;

  let text = fragment;
  if (jsx) {
    text = text
      // 文字列式と JSX コメントは同じ走査で左から消費する。コメント除去を先に別走査すると、
      // 文字列として表示される `{/* … */}` まで消える。
      // 式内のブロックコメント（`{"http://…" /* NOSONAR */}` 等）は表示されないため読み飛ばす。
      .replace(/\{\s*(?:\/\*[\s\S]*?\*\/\s*)*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|`((?:[^`\\]|\\.)*)`)\s*(?:\/\*[\s\S]*?\*\/\s*)*\}|\{\/\*[\s\S]*?\*\/\}/g,
        (_match, double, single, template) => {
          const literal = double ?? single ?? template;
          return literal === undefined ? "" : stash(decodeQuotedEntryEscapes(literal));
        })
      .replace(/\{\s*(?:styles\.[A-Za-z0-9_-]+|[A-Za-z_$][\w$]*)\s*\}/g, "");
  }
  // 引用値は 1 単位で消費する。`[^>]*` だと title="a>b" の `>` でタグが閉じたと誤認し、
  // 残りの属性（`b" id="demo">`）が本文として混入する。
  text = text.replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, "");
  // エンティティ復号は JSX 文字列の復元より前に行う。React は {"&lt;"} を復号せず文字どおり表示するため、
  // 復元後に復号すると text/plain 由来の原本（textContent でそのまま表示）と食い違う。
  text = decodeEntities(text);

  // 退避は入れ子になりうる（テンプレートリテラル式の中に "..." 式がある等）。
  // String.replace は差し込んだ文字列を再走査しないため、1 回では内側のプレースホルダが
  // 生テキストとして残り、その区間の本文が丸ごと欠落する。解けなくなるまで繰り返す。
  // 内側は必ず先に採番されるので添字は単調減少し、ループは必ず停止する。
  while (placeholderRe.test(text)) {
    placeholderRe.lastIndex = 0;
    text = text.replace(placeholderRe, (_match, index) => preserved[Number(index)]);
  }

  return text;
}

/**
 * Removes Markdown links, images, and HTML tags from an inline fragment.
 * @param {string} raw - The raw Markdown inline fragment.
 * @returns {string} The fragment with links, images, and HTML tags removed.
 */
function stripMarkdownInline(raw) {
  return raw
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]*>/g, "");
}

/**
 * Normalize code block or table row content for markup-independent comparison.
 * @param {string} raw - Element content that may contain HTML or JSX markup.
 * @param {boolean} [jsx=true] - Whether the content is JSX rather than HTML.
 * @param {boolean} [literalBreaks=false] - Whether `<br>` in JSX strings is displayed code text.
 * @returns {string} Text with markup and JSX whitespace expressions removed.
 */
function normalizeElementContent(raw, jsx = true, literalBreaks = false) {
  return normalize(stripMarkup(raw, jsx, literalBreaks));
}

/**
 * Creates a normalized comparison signature for an SVG fragment.
 * @param {string} raw - The raw SVG markup to normalize.
 * @returns {string} A JSON-encoded signature containing normalized tags, attributes, and text.
 */
function normalizeSvgElement(raw) {
  const tags = [];
  const tagRe = /<([A-Za-z][\w:.-]*)\b([^>]*)\/?\s*>/g;
  let tag = tagRe.exec(raw);
  while (tag !== null) {
    const attributes = [];
    const attributeRe =
      /([:@A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*(?:"([^"]*)"|'([^']*)'|([^{}]+))\s*\})/g;
    let attribute = attributeRe.exec(tag[2]);
    while (attribute !== null) {
      const name = attribute[1].replace(/-/g, "").toLowerCase();
      if (name !== "class" && name !== "classname") {
        attributes.push([
          name,
          normalize(decodeEntities(attribute[2] ?? attribute[3] ?? attribute[4] ?? attribute[5] ?? attribute[6] ?? "")),
        ]);
      }
      attribute = attributeRe.exec(tag[2]);
    }
    attributes.sort(([left], [right]) => left.localeCompare(right));
    tags.push([tag[1].toLowerCase(), attributes]);
    tag = tagRe.exec(raw);
  }
  return JSON.stringify({ tags, text: normalize(stripMarkup(raw)) });
}

/** JS の文字列リテラル。\x60 はバッククォートで、テンプレートの `${…}` も文字列本体として読み飛ばす。 */
const JS_STRING_LITERAL = String.raw`"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\x60(?:[^\x60\\]|\\.)*\x60`;

/** JSX 式。文字列内の `}` で閉じたと誤認しないよう文字列を 1 単位で消費し、波括弧の入れ子は 1 段まで許容する。 */
const JSX_EXPRESSION = String.raw`\{(?:[^{}"'\x60]|${JS_STRING_LITERAL}|\{(?:[^{}"'\x60]|${JS_STRING_LITERAL})*\})*\}`;

/** 開始タグの属性 1 組（名前なしの `{...props}` を含む）。値の種類ごとに捕捉する。 */
const TAG_ATTRIBUTE_RE = new RegExp(
  String.raw`${JSX_EXPRESSION}|([^\s"'<>/={}]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|(${JSX_EXPRESSION})|([^\s"'=<>\x60{}]+)))?`,
  "g"
);

/** good トークンを variant 指定として扱う属性名（小文字）。 */
const VARIANT_ATTRIBUTE_NAMES = new Set(["class", "classname", "variant", "data-variant", "data-testid"]);

/** A `textContent` or `text` template-literal key after blankNonCodeText (body blanked, length kept). */
const TEMPLATE_TEXT_CONTENT_KEY = String.raw`\x60[ \n]*\x60`;

/**
 * Decodes a quoted string or no-substitution template literal property key into its runtime name.
 * @param {string} rawLiteral - Raw literal token including surrounding quotes or backticks.
 * @return {string | undefined} The decoded key, or undefined if not a matching literal.
 */
function decodeStaticStringKey(rawLiteral) {
  const quote = rawLiteral[0];
  if ((quote !== "'" && quote !== '"' && quote !== "`") || rawLiteral[rawLiteral.length - 1] !== quote) return undefined;
  const isQuoted = quote !== "`";
  const rawKey = rawLiteral.slice(1, -1);
  const escapeRe = isQuoted
    ? /\\(?:u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|([0-3][0-7]{0,2}|[4-7][0-7]?)|(?:\r\n?|\n|\u2028|\u2029)|([\s\S]))/g
    : /\\(?:u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|((?!))|(?:\r\n?|\n|\u2028|\u2029)|([\s\S]))/g;
  return rawKey.replace(escapeRe, (_all, braced, unicode, hex, octal, simple) => {
    if (braced !== undefined || unicode !== undefined || hex !== undefined) {
      const code = Number.parseInt(braced ?? unicode ?? hex, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    if (octal !== undefined) {
      return String.fromCharCode(Number.parseInt(octal, 8));
    }
    if (simple === undefined) return "";
    return ({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", 0: "\0" })[simple] ?? simple;
  });
}

/**
 * Confirms that a write matched in masked source names textContent or text in the raw source.
 * Masking keeps offsets, so a blanked template key is checked at the same position.
 * @param {RegExpMatchArray} write - A match against the masked source.
 * @param {string} rawSource - The unmasked source with identical offsets.
 * @return {boolean} False only for a blanked template key that is not `textContent` or `text`.
 */
function isTextContentKey(write, rawSource) {
  // `write[0]` comes from the offset-aligned lexer output (`literalSource`), which already
  // stripped comments (including U+2028/U+2029 line terminators); read only the key's literal
  // span from `rawSource` to decode escapes and blanked template contents.
  const masked = write[0];
  if (/(?:^|[^\]])\.\s*(?:textContent|text)\b\s*(?:(?:[-+*/%&|^]|\*\*|<<|>>>?|&&|\|\||\?\?)?=|\+\+|--)?$/.test(masked)) {
    return true;
  }
  const keyMatch = /\[\s*('(?:[^'\\\r\n]|\\[\s\S])*'|"(?:[^"\\\r\n]|\\[\s\S])*"|\x60[ \n]*\x60)\s*\]\s*(?:(?:[-+*/%&|^]|\*\*|<<|>>>?|&&|\|\||\?\?)?=|\+\+|--)?$/.exec(masked);
  if (!keyMatch) return false;
  const keyOffset = keyMatch.index + keyMatch[0].search(/['"`]/);
  const keyStart = write.index + keyOffset;
  const decoded = decodeStaticStringKey(rawSource.slice(keyStart, keyStart + keyMatch[1].length));
  return decoded === "textContent" || decoded === "text";
}

const JS_IDENT_STICKY_RE = /(?:[\p{ID_Start}$_]|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\})(?:[\p{ID_Continue}$\u200C\u200D]|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\})*/uy;
const JS_IDENT_CONT_END_RE = /[\p{ID_Continue}$\u200C\u200D]$/u;
// Regex source for the same characters, for boundaries around a scanned name (needs the `u` flag).
const IDENT_CONT = String.raw`[\p{ID_Continue}$\u200C\u200D]`;

// Alias links followed when proving a receiver or tracing a method alias. Deeper chains stay unproven,
// which bounds both the recursion and the `seen` copies made per link.
const MAX_ALIAS_PROOF_DEPTH = 32;

/**
 * Start of the identifier-character run ending at `end` (inclusive), or `end + 1` when there is none.
 * Accepts the characters JS_IDENT_STICKY_RE does, reading a surrogate pair as one character;
 * escaped identifiers never get here because the lexer reports them as uncertain.
 */
function identifierRunStart(src, end) {
  let start = end + 1;
  while (start > 0) {
    if (/[\w$]/.test(src[start - 1])) { start--; continue; }
    if (src.charCodeAt(start - 1) < 0x80) break;
    const lead = start > 1 && /^[\uD800-\uDBFF][\uDC00-\uDFFF]$/.test(src.slice(start - 2, start)) ? 2 : 1;
    if (!JS_IDENT_CONT_END_RE.test(src.slice(start - lead, start))) break;
    start -= lead;
  }
  return start;
}

/**
 * True when the identifier at `index` is a member name whose dot is separated by whitespace (`obj. key`).
 * A spread (`... key`) or the trailing dot of a decimal literal (`1.` before a newline) is not member access.
 */
function isSpacedMemberName(executable, index) {
  let dot = index - 1;
  while (dot >= 0 && /\s/.test(executable[dot])) dot--;
  if (dot < 0 || executable[dot] !== ".") return false;
  if (dot >= 2 && executable.startsWith("...", dot - 2)) return false;
  return !/^\d[\d_]*$/.test(executable.slice(identifierRunStart(executable, dot - 1), dot));
}

// A word before `(` or `[` that starts an expression there instead of being called or read.
const EXPRESSION_KEYWORD_RE = /(?<![\p{ID_Continue}$.])(?:return|throw|case|else|do|typeof|void|delete|in|of|instanceof|await|yield)$/u;

/** Whether an expression names the global object as a value: `window`, `ok ? self : null`, but not `window.app` or `create(window)`. */
function namesGlobalObject(expression) {
  let text = expression;
  for (let previous = ""; previous !== text; ) {
    previous = text;
    text = text.replace(/([\p{ID_Continue}$)\]])\s*\([^()]*\)/gu, "$1[]");
  }
  return /(?<![\p{ID_Continue}$]|\.\s*)(?:window|globalThis|self)(?![\p{ID_Continue}$]|\s*(?:\??\.|[[(]))/u.test(text);
}

/** Text split at its commas outside brackets: the arguments of a call, the parameters of a function. */
function splitTopLevelCommas(text) {
  const items = [];
  let depth = 0;
  let start = 0;
  for (let k = 0; k < text.length; k++) {
    if (/[([{]/.test(text[k])) depth++;
    else if (/[)\]}]/.test(text[k])) depth--;
    else if (text[k] === "," && depth === 0) {
      items.push(text.slice(start, k));
      start = k + 1;
    }
  }
  items.push(text.slice(start));
  return items;
}

/**
 * End of the expression at `start`: its `,` or `;`, the bracket that closes around it, or a line break that ends the
 * statement. Returns -1 when `budget` runs out.
 */
function expressionEnd(src, start, budget = null) {
  let end = start;
  for (let d = 0; end < src.length; end++) {
    if (budget && --budget.remaining < 0) return -1;
    const ch = src[end];
    if (ch === "(" || ch === "[" || ch === "{") d++;
    else if (ch === ")" || ch === "]" || ch === "}") { if (d === 0) break; d--; }
    else if (d === 0 && (ch === ";" || ch === ",")) break;
    else if (d === 0 && (ch === "\n" || ch === "\r" || ch === "\u2028" || ch === "\u2029")) {
      let prev = end - 1;
      while (prev >= start && /\s/.test(src[prev])) prev--;
      if (prev < start) continue;
      const before = src.slice(Math.max(start, prev - 16), prev + 1);
      if (/(?:(?<!\+)\+|(?<!-)-|[*/%<>=&|^?:!~.]|(?<![\p{ID_Continue}$.])(?:in|instanceof|typeof|void|delete|new|await|yield))$/u.test(before)) {
        continue;
      }
      let next = end + 1;
      while (next < src.length && /\s/.test(src[next])) {
        if (budget && --budget.remaining < 0) return -1;
        next++;
      }
      if (/^(?:[([`.*\/%<>=&|^?:]|!=|\+(?!\+)|-(?!-)|(?:in|instanceof)(?![\p{ID_Continue}$]))/u.test(src.slice(next, next + 16))) {
        continue;
      }
      break;
    }
  }
  return end;
}

// Operators that choose the value of an expression, those that only look like them, and brackets.
const VALUE_OPERATOR_RE = /=>|(?:[-+*/%&|^]|<<|>>>?)=(?!=)|[=!]==?|[<>]=|=|\|\||&&|\?\?|\?\.(?!\d)|[?:,()[\]{}]/g;

// How a value is taken out of a promise: not at all, maybe by other code that is given it, or by an `await` of the script.
const NOT_AWAITED = 0;
const MAY_BE_AWAITED = 1;
const AWAITED = 2;

/**
 * The operands that may be the value of an expression: through groups, comma lists, assignments, conditionals, `await`
 * and logical operators. The left side of `&&` is left out, since only a falsy one is the value. `isAwaited` tells the
 * operands that `await` is applied to. `canAwait` tells whether `await` is the unary operator (`true`), an identifier
 * (`false`), or unknown (`null`, keeping both interpretations). Returns null when the value comes from elsewhere
 * (`yield`) or the groups are too deep to follow.
 */
function resultOperands(expression, isAwaited = NOT_AWAITED, canAwait = null) {
  const operands = [];
  const pending = [{ expression, isAwaited, level: 0 }];
  while (pending.length > 0) {
    const { expression: group, isAwaited, level } = pending.pop();
    if (level > MAX_ALIAS_PROOF_DEPTH) return null;
    const { lo, hi } = stripOuterParensSpan(group);
    const text = group.slice(lo, hi);
    // The operands of the branches that have been read, and of the one whose last operand begins at `start`.
    let found = [];
    let branch = [];
    let start = 0;
    let depth = 0;
    // The conditionals that are open on the right side of `+=` and the like, or -1 outside of one. Such an assignment
    // gives a number or a string, so that side is left in its operand.
    let computed = -1;
    for (const { 0: operator, index } of text.matchAll(VALUE_OPERATOR_RE)) {
      if (/[([{]/.test(operator)) depth++;
      else if (/[)\]}]/.test(operator)) depth--;
      if (depth > 0) continue;
      if (/^(?:[-+*/%&|^]|<<|>>>?)=$/.test(operator)) computed = Math.max(computed, 0);
      else if (computed >= 0 && operator === "?") computed++;
      else if (computed >= 0 && operator === ":") computed--;
      else if (operator === ",") computed = -1;
      if (computed >= 0 || !/^(?:=|\|\||&&|\?\??|[:,])$/.test(operator)) continue;
      if (/^(?:\|\||\?\?|:)$/.test(operator)) branch.push(text.slice(start, index));
      if (operator === ":") found.push(...branch);
      if (operator === ",") found = [];
      if (/^[?:,]$/.test(operator)) branch = [];
      start = index + operator.length;
    }
    branch.push(text.slice(start));
    for (const operand of [...found, ...branch].map(item => item.trim())) {
      if (/^yield(?![\p{ID_Continue}$])/u.test(operand)) return null;
      const awaited = /^await(?![\p{ID_Continue}$])([\s\S]*)$/u.exec(operand)?.[1];
      const isGroup = stripOuterParensSpan(operand).lo > 0;
      if (isGroup) {
        pending.push({ expression: operand, isAwaited, level: level + 1 });
      } else if (awaited !== undefined) {
        // A regular expression is masked to spaces, so it leaves nothing after `await`.
        const awaitedExpr = awaited.trim();
        const canBeAwaitOp = canAwait !== false && !/^(?:\?\.(?!\d)|\.(?!\d))/.test(awaitedExpr);
        if (canBeAwaitOp) {
          pending.push({ expression: awaitedExpr, isAwaited: AWAITED, level: level + 1 });
        }
        if (canAwait !== true || !canBeAwaitOp) {
          operands.push({ operand, isAwaited });
        }
      } else {
        operands.push({ operand, isAwaited });
      }
    }
  }
  return operands;
}

/** Whether the directives at the start of a script or function body, whose comments are masked, include `"use strict"`. */
function hasUseStrictDirective(src, start, end) {
  if (!src) return false;
  let k = start;
  while (k < end) {
    while (k < end && /\s/.test(src[k])) k++;
    if (k >= end) break;
    const q = src[k];
    if (q !== "'" && q !== '"') break;
    let j = k + 1;
    while (j < end) {
      if (src[j] === "\\") { j += 2; continue; }
      if (src[j] === q || src[j] === "\n" || src[j] === "\r") break;
      j++;
    }
    if (j >= end || src[j] !== q) break;
    const rawContent = src.slice(k + 1, j);
    let after = j + 1;
    let sawNewline = false;
    while (after < end && /\s/.test(src[after])) {
      if (src[after] === "\n" || src[after] === "\r" || src[after] === "\u2028" || src[after] === "\u2029") {
        sawNewline = true;
      }
      after++;
    }
    if (after < end && src[after] === ";") {
      if (rawContent === "use strict") return true;
      k = after + 1;
      continue;
    }
    const terminatedByBoundary =
      after >= end ||
      src[after] === "}" ||
      (sawNewline && !/^(?:[([`.*\/%<>=&|^?:,]|!=|\+(?!\+)|-(?!-)|\b(?:in|instanceof)\b)/.test(src.slice(after, end)));
    if (!terminatedByBoundary) break;
    if (rawContent === "use strict") return true;
    k = after;
  }
  return false;
}

/** The bodies of all classes, whose code is always strict. */
function classBodyRanges(executable) {
  const classRanges = [];
  for (const cm of executable.matchAll(/(?<![\p{ID_Continue}$.])class(?![\p{ID_Continue}$])/gu)) {
    if (/\.\s*$/.test(executable.slice(0, cm.index))) continue;
    let k = cm.index + cm[0].length;
    while (k < executable.length && /\s/.test(executable[k])) k++;
    if (k >= executable.length) continue;
    if (executable[k] !== "{") {
      JS_IDENT_STICKY_RE.lastIndex = k;
      const idOrExt = JS_IDENT_STICKY_RE.exec(executable);
      if (!idOrExt) continue;
      if (idOrExt[0] !== "extends") {
        k += idOrExt[0].length;
        while (k < executable.length && /\s/.test(executable[k])) k++;
        if (executable[k] !== "{" && !/^extends(?![\p{ID_Continue}$])/u.test(executable.slice(k))) continue;
      }
    }
    let p = 0, br = 0;
    let openBrace = -1;
    while (k < executable.length) {
      const ch = executable[k];
      if (ch === "(") p++;
      else if (ch === ")") { if (p === 0) break; p--; }
      else if (ch === "[") br++;
      else if (ch === "]") { if (br === 0) break; br--; }
      else if (ch === "{" && p === 0 && br === 0) { openBrace = k; break; }
      else if ((ch === ";" || ch === "}") && p === 0 && br === 0) break;
      k++;
    }
    if (openBrace >= 0) {
      const closeBrace = findMatchingClose(executable, openBrace, "{", "}");
      if (closeBrace > openBrace) classRanges.push({ at: cm.index, open: openBrace, end: closeBrace + 1 });
    }
  }
  return classRanges;
}

// The targets before the value of a chain of assignments: `other = lib.name =` in `name = other = lib.name = {}`.
const CHAINED_TARGETS_RE = /^(?:\s*[\p{ID_Start}$_][\p{ID_Continue}$]*(?:\s*\.\s*[\p{ID_Continue}$]+|\s*\[[^[\]]*\])*\s*(?:\|\||&&|\?\?)?=(?![=>]))+/u;
const ARROW_VALUE_RE = /^\s*(?:async(?![\p{ID_Continue}$])\s*)?(?:\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|[\p{ID_Continue}$]+)\s*=>/u;
const FUNCTION_VALUE_RE = /^\s*(?:async\s+)?function(?![\p{ID_Continue}$])/u;
// The keyword of a statement or a function right before its `(`, which is not a call.
const HEADER_KEYWORD_RE = /(?<![\p{ID_Continue}$.])(?:if|for|while|switch|catch|with|function(?:\s*\*)?(?:\s+[\p{ID_Continue}$]+)?)$/u;
// An element that an array literal skips. It reads what `Array.prototype` or `Object.prototype` has at its index, which
// another script can set, so its value is not known.
const ARRAY_HOLE = ",";
// A value that is not known, as a spread, which can hold any.
const UNKNOWN_SPAN = { text: "...unknown", from: -1 };
// `function`, with its name if it has one, right before the parameters.
const KEYWORD_HEAD_RE = /(?<![\p{ID_Continue}$.])function(?:\s*\*)?\s*([\p{ID_Continue}$]*)\s*$/u;
const isFunctionValue = text => ARROW_VALUE_RE.test(text) || FUNCTION_VALUE_RE.test(text);
// The names of the global object that are its own properties too. `frames`, and `parent` and `top`, which are the same
// object in a page that is not framed, only count as members here, since a script often has variables of its own with
// those names.
const SELF_NAMES = ["window", "self", "globalThis", "frames", "parent", "top"];
const NEW_RE = /^new(?![\p{ID_Continue}$])\s*/u;

// A number at the start of an expression. Its own dot belongs to it: `1..w` is a member of `1.`, but `017.w` is one of `017`.
const NUMBER_RE = /^(?:0[xob][\da-f_]+n?|0[0-7]+(?!\d)|\d[\d_]*n|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:e[-+]?\d[\d_]*)?)/i;

// Classes of the language and the browser whose objects have no member named like the global object.
const BUILT_IN_CLASS_RE = /^(?:Object|Function|Array|Date|RegExp|Promise|(?:Weak)?(?:Map|Set)|(?:Aggregate|Eval|Range|Reference|Syntax|Type|URI)?Error|EventTarget|(?:Custom)?Event|(?:HTML|SVG)\w*Element)$/;

/**
 * Traces by name where the global object may flow, to tell `w.eval` on it from the `eval` of another object. Names are
 * compared without their scope, so equal names in different functions share their values.
 */
function createGlobalObjectTracer(executable, rawSource, scopes, isModule = false, segments = []) {
  const endBefore = pos => {
    while (pos > 0 && /\s/.test(executable[pos - 1])) pos--;
    return pos;
  };
  // End of the object whose member is read at `accessAt` (its dot or opening bracket), or of what is called there.
  const receiverEnd = accessAt => {
    const end = endBefore(accessAt);
    if (executable.startsWith("?.", end - 2)) return endBefore(end - 2);
    return executable[end - 1] === "?" ? endBefore(end - 1) : end;
  };
  // The source with each run of whitespace as one character, so that a long comment, which is masked to spaces, does
  // not use up the text that is looked at before a position.
  const compactSource = executable.replace(/\s+/g, run => run[0]);
  const compactLengths = new Uint32Array(executable.length + 1);
  const compactStarts = [];
  for (let k = 0; k < executable.length; k++) {
    if (k === 0 || !/\s/.test(executable[k]) || !/\s/.test(executable[k - 1])) compactStarts.push(k);
    compactLengths[k + 1] = compactStarts.length;
  }
  const textBefore = pos => compactSource.slice(Math.max(0, compactLengths[pos] - 256), compactLengths[pos]);
  // Where the match of `re`, which ends at `pos`, starts in the source, or -1.
  const startBefore = (pos, re) => {
    const text = textBefore(pos);
    const index = text.search(re);
    return index < 0 ? -1 : compactStarts[compactLengths[pos] - text.length + index];
  };
  const { braceClose, parenOpen, parenClose, braceParent, bracketOpen, bracketClose } = pairCodeDelimiters(executable);
  const braceOpen = new Map(Array.from(braceClose, ([open, close]) => [close, open]));

  // The value of the string literal that fills a span, or undefined for any other expression. String contents are
  // masked in `executable`, unlike the code in a template.
  const stringValue = (from, to) => {
    const { lo, hi } = stripOuterParensSpan(executable, from, to, parenClose);
    return /^(['"\x60])\s*\1$/.test(executable.slice(lo, hi)) ? decodeStaticStringKey(rawSource.slice(lo, hi)) : undefined;
  };

  // Whether a line ends in a span, also inside of a comment.
  const hasLineBreak = (from, to) => /[\r\n\u2028\u2029]/.test(rawSource.slice(from, to));

  // The name that ends at `pos`: plain, quoted or a computed key, whose `value` is undefined when it is not known.
  const nameBefore = pos => {
    const end = endBefore(pos);
    const bracket = bracketOpen.get(end - 1);
    if (bracket !== undefined) return { at: bracket, value: stringValue(bracket + 1, end - 1) };
    const quoteAt = /['"\x60]/.test(executable[end - 1]) ? executable.lastIndexOf(executable[end - 1], end - 2) : -1;
    if (quoteAt >= 0) return { at: quoteAt, value: stringValue(quoteAt, end) };
    const at = identifierRunStart(executable, end - 1);
    return at < end ? { at, value: executable.slice(at, end) } : null;
  };

  const isSpread = arg => /^\s*\.\.\./.test(arg);

  // Top-level comma-separated spans in `executable.slice(from, to)`.
  const splitCommaSpans = (from, to) => {
    let at = from;
    return splitTopLevelCommas(executable.slice(from, to)).map(text => {
      const span = { text, from: at, to: at + text.length };
      at += text.length + 1;
      return span;
    });
  };

  // The elements of an array literal at `from..to` with their source spans, or null for any other expression.
  const arrayElementSpans = (from, to) => {
    const { lo, hi } = stripOuterParensSpan(executable, from, to, parenClose);
    if (executable[lo] !== "[" || bracketClose.get(lo) !== hi - 1) return null;
    const elements = splitCommaSpans(lo + 1, hi - 1);
    // The comma after the last element adds none.
    if (elements.at(-1).text.trim() === "") elements.pop();
    return elements.map(el => el.text.trim() === "" ? { text: ARRAY_HOLE, from: el.from, to: el.to } : el);
  };

  // The elements of the array that `name` always holds, or null: it is defined once, as an array literal, and only
  // spread into calls or given to `apply`. Any other use may change the array or belong to another binding.
  const namedElementsCache = new Map();
  const namedElements = name => {
    if (!namedElementsCache.has(name)) {
      let elements = null;
      const isKnown = mentionsOf(name).every(({ at, end, quoted }) => {
        if (quoted) return false;
        const before = textBefore(at);
        const after = executable.slice(end, end + 256);
        if (/(?<![\p{ID_Continue}$.])(?:const|let|var)\s+$/u.test(before) && /^\s*=(?![=>])/.test(after)) {
          const start = executable.indexOf("=", end) + 1;
          if (elements === null) elements = arrayElementSpans(start, expressionEnd(executable, start));
          else elements = null;
          return elements !== null;
        }
        // `(...name) {` and `(...name) =>` declare a rest parameter.
        if (/\.\.\.\s*$/.test(before)) return /^\s*(?:,|\)(?!\s*(?:\{|=>)))/.test(after);
        return /(?:Reflect\s*\.\s*apply\s*\((?:[^(),]|\([^()]*\))*,|\.\s*apply\s*\()(?:[^(),]|\([^()]*\))*,\s*$/.test(before) &&
          /^\s*,?\s*\)/.test(after);
      });
      namedElementsCache.set(name, isKnown ? elements : null);
    }
    return namedElementsCache.get(name);
  };

  // Whether the script may change what a spread array gives: with another `Array.prototype[Symbol.iterator]`, or another
  // `next` of the iterators it makes. Both need a prototype and the name of the property.
  let iteratorCache = null;
  const mayReplaceArrayIterator = () => {
    const isMentioned = name => mentionsOf(name).length > 0;
    return iteratorCache ??= ["prototype", "__proto__", "getPrototypeOf"].some(isMentioned) &&
      ["iterator", "getOwnPropertySymbols", "ownKeys", "next"].some(isMentioned);
  };

  // Arguments with the spreads of known arrays replaced by their elements, preserving source spans. The spreads that
  // are left are unknown. With `isApplied`, the first one stands for the list of `apply`, which is read by its indexes
  // and not by its iterator.
  const expandSpreadSpans = (args, isApplied = false) => {
    const expanded = [];
    const pending = [...args].reverse();
    let names = 0;
    let isIndexed = isApplied;
    while (pending.length > 0) {
      const arg = pending.pop();
      let elements = null;
      const spread = isSpread(arg.text);
      if ((spread || isIndexed) && (isIndexed || !mayReplaceArrayIterator())) {
        const lead = spread ? /^\s*\.\.\./.exec(arg.text)[0].length : 0;
        const listFrom = arg.from + lead;
        const listTo = arg.to;
        const list = executable.slice(listFrom, listTo);
        const name = /^[\s(]*([\p{ID_Start}$_][\p{ID_Continue}$]*)[\s)]*$/u.exec(list)?.[1];
        // Arrays that spread each other, or the same array many times, have no end or too many elements.
        elements = name === undefined ? arrayElementSpans(listFrom, listTo) : names++ < MAX_ALIAS_PROOF_DEPTH ? namedElements(name) : null;
      }
      const wasIndexed = isIndexed;
      isIndexed = false;
      if (elements === null) expanded.push(wasIndexed && !spread ? { text: `...${arg.text}`, from: arg.from, to: arg.to } : arg);
      else for (let k = elements.length - 1; k >= 0; k--) pending.push(elements[k]);
    }
    return expanded;
  };

  // The arguments that `apply` takes from `listSpan` at `at`: none without a list.
  const listedArguments = (at, listSpan) => {
    const list = listSpan?.text ?? "";
    if (/^\s*(?:(?:null|undefined|void\s+0)\s*)?$/.test(list) && !(list.includes("undefined") && isShadowed("undefined", at))) {
      return [];
    }
    if (isSpread(list)) return [listSpan];
    return expandSpreadSpans([listSpan], true);
  };

  const isMemberPath = text => /^[\p{ID_Continue}$]+(?:\s*(?:\?\.|\.)\s*[\p{ID_Continue}$]+)*$/u.test(text);

  // Whether the member that ends at `end` may be assigned to: by an operator, by a loop or in a pattern.
  const mayBeAssigned = end => {
    const skip = (pos, re) => {
      while (pos < executable.length && re.test(executable[pos])) pos++;
      return pos;
    };
    // The target itself can be in parentheses.
    let pos = skip(end, /[\s)]/);
    while (!/^(?:(?:\|\||&&|\?\?)?=(?![=>])|(?:of|in)(?![\p{ID_Continue}$]))/u.test(executable.slice(pos, pos + 4))) {
      // A list or an object around it may be a pattern.
      if (!/[,\]}]/.test(executable[pos] ?? "")) return false;
      for (let depth = 0; pos < executable.length; pos++) {
        if (/[([{]/.test(executable[pos])) depth++;
        else if (/[)\]}]/.test(executable[pos]) && depth-- === 0) break;
      }
      if (!/[\]}]/.test(executable[pos] ?? "")) return false;
      pos = skip(pos + 1, /\s/);
    }
    return true;
  };

  // Whether `delete` removes the member that ends at `end`, which can be in parentheses.
  const isDeleted = end => {
    let start = referenceStart(end);
    if (start < 0) return false;
    const skipSpaces = pos => {
      while (/\s/.test(executable[pos] ?? "")) pos++;
      return pos;
    };
    while (parenClose.get(endBefore(start) - 1) === skipSpaces(end)) {
      start = endBefore(start) - 1;
      end = parenClose.get(start) + 1;
    }
    // Not a method called `delete`, and not a member of the member.
    return /(?<![\p{ID_Continue}$#]|\.\s?)delete\s*$/u.test(textBefore(start)) &&
      !/^\s*(?:\?\.(?!\d)|[.([\x60])/.test(executable.slice(end, end + 256));
  };

  // Whether `Reflect` at `at` is the built-in one: a global that the script only reads members of.
  let reflectCache = null;
  const isBuiltInReflect = at => {
    reflectCache ??= mentionsOf("Reflect").every(({ end }) => {
      const member = /^\s*(?:(?:\?\.|\.)\s*[\p{ID_Continue}$]+|(?:\?\.\s*)?\[[^[\]]*\])/u.exec(executable.slice(end, end + 256));
      return member !== null && !mayBeAssigned(end + member[0].length) && !isDeleted(end + member[0].length);
    });
    return reflectCache && (!isSpacedMemberName(executable, at) || namesGlobalObject(nameBefore(executable.lastIndexOf(".", at))?.value ?? ""));
  };

  // Where the member path that ends at `end` starts, or -1 for another expression.
  const referenceStart = end => {
    for (let pos = end; ; ) {
      const bracket = bracketOpen.get(pos - 1);
      const paren = parenOpen.get(pos - 1);
      const start = bracket === undefined && paren === undefined ? identifierRunStart(executable, pos - 1) : -1;
      if (start === pos) return -1;
      if (bracket !== undefined) pos = receiverEnd(bracket);
      else if (paren !== undefined && !callCache.has(paren)) return paren;
      else if (paren !== undefined) pos = receiverEnd(paren);
      else if (isSpacedMemberName(executable, start)) pos = receiverEnd(executable.lastIndexOf(".", start));
      else return start;
    }
  };

  // The end of the callee that ends at `end`, inside of its parentheses: `(o.run)()` runs the method on `o` too. An
  // operator in them, as in `(0, o.run)()`, takes the function from its object, so such a group stays as it is.
  const calleeEnd = end => {
    const group = parenOpen.get(end - 1);
    if (group === undefined || callCache.has(group)) return end;
    const { lo, hi } = stripOuterParensSpan(executable, group, end, parenClose);
    return referenceStart(hi) === lo ? hi : end;
  };

  // Whether the `of` at `pos` is the keyword of a `for (... of ...)` header rather than an identifier.
  const isForOfKeyword = pos => {
    let headOpen = -1;
    for (let k = pos - 1; k >= 0; k--) {
      const ch = executable[k];
      if (ch === ";" || ch === "{" || ch === "[") return false;
      if (ch === ")") k = parenOpen.get(k) ?? -1;
      else if (ch === "]") k = bracketOpen.get(k) ?? -1;
      else if (ch === "}") k = braceOpen.get(k) ?? -1;
      else if (ch === "(") { headOpen = k; break; }
      if (k < 0) return false;
    }
    if (headOpen < 0) return false;
    const headEnd = endBefore(headOpen);
    const forStart = startBefore(headEnd, /(?<![\p{ID_Continue}$.])for(?:\s+await)?$/u);
    if (forStart < 0 || isSpacedMemberName(executable, forStart)) return false;
    let sawLhs = false;
    for (let k = headOpen + 1; k < pos; k++) {
      const ch = executable[k];
      if (/\s/.test(ch)) continue;
      if (ch === ";" || ch === "=") return false;
      if (ch === "(") { k = parenClose.get(k) ?? pos; sawLhs = true; continue; }
      if (ch === "[") { k = bracketClose.get(k) ?? pos; sawLhs = true; continue; }
      if (ch === "{") { k = braceClose.get(k) ?? pos; sawLhs = true; continue; }
      if (/[\p{ID_Start}$_]/u.test(ch)) {
        let end = k + 1;
        while (end < pos && /[\p{ID_Continue}$]/u.test(executable[end])) end++;
        const word = executable.slice(k, end);
        if (sawLhs && (word === "of" || word === "in") && !isSpacedMemberName(executable, k)) return false;
        sawLhs = !/^(?:var|let|const)$/.test(word) || isSpacedMemberName(executable, k);
        k = end - 1;
      } else {
        sawLhs = false;
      }
    }
    return sawLhs;
  };
  // Whether `HEADER_KEYWORD_RE` ending at `pos` is a control or function header rather than a member name (`lib. if`).
  const isHeaderKeyword = pos => {
    const start = startBefore(pos, HEADER_KEYWORD_RE);
    return start >= 0 && !isSpacedMemberName(executable, start);
  };
  // Whether `fn` is an `async` function, without consulting `calls()`.
  const isAsyncFunction = fn => {
    const isKeywordStart = /^function(?![\p{ID_Continue}$])/u.test(executable.slice(fn.start, fn.start + 10));
    const open = isKeywordStart ? executable.indexOf("(", fn.start) : fn.start;
    const isArrow = /=>\s*$/.test(executable.slice(fn.start, fn.body));
    const keyword = isArrow ? null : KEYWORD_HEAD_RE.exec(textBefore(open));
    const isAsyncAt = (asyncAt, end) => asyncAt >= 0 && !hasLineBreak(asyncAt, end);
    if (!isArrow && !keyword) {
      const name = nameBefore(open);
      const nameAt = name?.at ?? open;
      return isAsyncAt(startBefore(nameAt, /(?<![\p{ID_Continue}$.])async\s*$/u), nameAt);
    }
    const start = keyword ? startBefore(open, KEYWORD_HEAD_RE) : fn.start;
    return isAsyncAt(startBefore(start, /(?<![\p{ID_Continue}$.])async\s*$/u), start);
  };

  // Whether `await` at `pos` is the unary operator (`true`), an identifier (`false`), or unknown (`null`).
  const isAwaitContext = pos => {
    if (pos < 0) return null;
    let owner = null;
    for (const fn of scopes) if (fn.start <= pos && pos < fn.end && fn.body > (owner?.body ?? -1)) owner = fn;
    return owner ? isAsyncFunction(owner) : isModule;
  };

  // Whether `EXPRESSION_KEYWORD_RE` ending at `pos` is an expression keyword rather than a member name or identifier (`of`, `await`).
  const isExpressionKeyword = pos => {
    const start = startBefore(pos, EXPRESSION_KEYWORD_RE);
    if (start < 0 || isSpacedMemberName(executable, start)) return false;
    const word = executable.slice(start, pos);
    if (word === "of") return isForOfKeyword(start);
    if (word === "await") return isAwaitContext(start) === true;
    return true;
  };

  // Every call by its opening parenthesis. `name` is the last name of the callee, empty for an operator in parentheses, a
  // function literal, the result of a call or a computed member. A call through `call`, `apply` or `bind` is the call
  // of the function before it, and `asMethod` the same call of an object's own method with that name. A call through
  // `Reflect.apply` is the call of its first argument, at `target`. `computedOn` is the name whose member is called by a
  // key that is not known.
  let callCache = null;
  const calls = () => {
    if (callCache) return callCache;
    callCache = new Map();
    for (const [open, close] of parenClose) {
      let end = endBefore(open);
      if (executable.startsWith("?.", end - 2)) end = endBefore(end - 2);
      const before = textBefore(end);
      if (!/[\p{ID_Continue}$)\]}]$/u.test(before) || isExpressionKeyword(end)) continue;
      if (isHeaderKeyword(end)) continue;
      // The group in `new (C)(…)` is no call.
      const newAt = startBefore(end, /(?<![\p{ID_Continue}$.#])new$/u);
      if (newAt >= 0 && !isSpacedMemberName(executable, newAt)) continue;
      // The parenthesis after the head of a statement, as in `if (ok) (o.run)()`, starts the statement.
      if (parenOpen.has(end - 1) && isHeaderKeyword(endBefore(parenOpen.get(end - 1)))) continue;
      // A call cannot be followed by `{` on the same line; that is the header of a method.
      if (/^(?:[^\S\r\n\u2028\u2029]*\{|\s*=>)/.test(executable.slice(close + 1, close + 256))) continue;
      end = calleeEnd(end);
      let start = identifierRunStart(executable, end - 1);
      const writtenSpans = splitCommaSpans(open + 1, close);
      let argSpans = expandSpreadSpans(writtenSpans);
      let invoker = "";
      let receiver;
      let target = null;
      let asMethod = null;
      const bracket = executable[end - 1] === "]" ? bracketOpen.get(end - 1) : undefined;
      const key = bracket === undefined ? executable.slice(start, end) : stringValue(bracket + 1, end - 1);
      const accessAt = bracket ?? (isSpacedMemberName(executable, start) ? executable.lastIndexOf(".", start) : -1);
      if (accessAt >= 0 && /^(?:call|apply|bind)$/.test(key)) {
        asMethod = {
          open, close, start, end, name: key, isMember: true, invoker,
          hasSpread: writtenSpans.some(a => isSpread(a.text)),
          args: argSpans.map(a => a.text), argSpans: [...argSpans],
        };
        invoker = key;
        end = calleeEnd(receiverEnd(accessAt));
        start = identifierRunStart(executable, end - 1);
        // An unknown spread stays where it is, since it can hold the arguments after it too.
        const takeArgument = () => (argSpans[0] && isSpread(argSpans[0].text) ? argSpans[0] : argSpans.shift());
        // `Reflect.apply` takes the function before the receiver.
        if (executable.slice(start, end) === "Reflect") {
          const targetArg = takeArgument();
          if (invoker === "apply" && isBuiltInReflect(start) && targetArg) {
            target = stripOuterParensSpan(executable, targetArg.from, targetArg.to, parenClose);
            end = target.hi;
            start = isMemberPath(executable.slice(target.lo, end)) ? identifierRunStart(executable, end - 1) : end;
          }
        }
        receiver = takeArgument()?.text;
        if (invoker === "apply") argSpans = listedArguments(open, takeArgument());
      }
      const args = argSpans.map(a => a.text);
      const computedOn = bracket !== undefined && key === undefined
        ? executable.slice(identifierRunStart(executable, receiverEnd(bracket) - 1), receiverEnd(bracket))
        : undefined;
      callCache.set(open, {
        open, close, start, end, name: executable.slice(start, end), isMember: isSpacedMemberName(executable, start),
        invoker, receiver, target, hasSpread: writtenSpans.some(a => isSpread(a.text)), args, argSpans, asMethod, computedOn,
      });
    }
    return callCache;
  };

  // The calls in both readings, and the one whose callee ends at a position.
  let readingCache = null;
  const callReadings = () => readingCache ??= Array.from(calls().values()).flatMap(call => call.asMethod ? [call, call.asMethod] : [call]);
  let calleeCache = null;
  const callOfCallee = end => (calleeCache ??= new Map(callReadings().map(call => [call.end, call]))).get(end);

  // Whether the bracket at `open` reads a member of the expression before it, and does not start a list.
  const isMemberBracket = open => {
    const end = endBefore(open);
    const before = textBefore(end);
    const group = parenOpen.get(end - 1);
    if (group !== undefined) return !isHeaderKeyword(endBefore(group));
    return /[\p{ID_Continue}$\]'"\x60]$/u.test(before) && !isExpressionKeyword(end) && !/(?<![\p{ID_Continue}$.])(?:const|let|var)$/u.test(before);
  };

  // Every target that an assignment or a loop gives a value: `end` is where it ends, without parentheses around it, and
  // `valueAt` where its value starts, or -1 in a pattern or a loop, where the value is not known. `sourceAt` is where the
  // value of the whole pattern starts, or -1 in a loop, and `depth` how many patterns are around the target.
  let targetCache = null;
  const assignmentTargets = () => {
    if (targetCache) return targetCache;
    targetCache = [];
    // Where `mark` first is in the text outside of brackets, or -1.
    const indexOutside = (text, mark) => {
      let depth = 0;
      for (let k = 0; k < text.length; k++) {
        if (depth === 0 && text[k] === mark) return k;
        if (/[([{]/.test(text[k])) depth++;
        else if (/[)\]}]/.test(text[k])) depth--;
      }
      return -1;
    };
    for (const m of executable.matchAll(/(?<![=!<>])(?:\|\||&&|\?\?)?=(?![=>])|(?<![\p{ID_Continue}$.])(?:of|in)(?![\p{ID_Continue}$])/gu)) {
      const end = endBefore(m.index);
      const isLoop = /^[oi]/.test(m[0]);
      const bracket = bracketOpen.get(end - 1);
      const start = parenOpen.get(end - 1) ?? braceOpen.get(end - 1) ??
        (bracket !== undefined && !isMemberBracket(bracket) ? bracket : nameBefore(end)?.at);
      if (start === undefined) continue;
      // Outside of the head of a loop, `in` is an operator.
      if (m[0] === "in" && !/(?<![\p{ID_Continue}$.])for\s*\((?:[\p{ID_Continue}$.\s]|\[\s*(?:['"\x60]\s*['"\x60]|[\p{ID_Continue}$]+)\s*\])*$/u.test(textBefore(start))) continue;
      const sourceAt = isLoop ? -1 : m.index + m[0].length;
      const pending = [{ from: start, to: end, valueAt: sourceAt, depth: 0 }];
      while (pending.length > 0) {
        const { from, to, valueAt, depth } = pending.pop();
        const { lo, hi } = stripOuterParensSpan(executable, from, to, parenClose);
        const isObject = braceClose.get(lo) === hi - 1;
        if (!isObject && (bracketClose.get(lo) !== hi - 1 || isMemberBracket(lo))) {
          if (hi > lo) targetCache.push({ end: hi, valueAt, sourceAt, depth, isGrouped: lo > from && parenOpen.has(to - 1) });
          continue;
        }
        let at = lo + 1;
        for (const item of splitTopLevelCommas(executable.slice(lo + 1, hi - 1))) {
          const equals = indexOutside(item, "=");
          const target = equals < 0 ? item : item.slice(0, equals);
          const key = isObject ? indexOutside(target, ":") + 1 : 0;
          const rest = /^\s*\.\.\./.exec(target)?.[0].length ?? 0;
          pending.push({ from: at + Math.max(key, rest), to: at + target.length, valueAt: -1, depth: depth + 1 });
          at += item.length + 1;
        }
      }
    }
    return targetCache;
  };

  // Names that may hold a function other than one written where they are defined: parameters, patterns, loop
  // variables and names or properties given any other value.
  let unknownCache = null;
  const mayHoldUnknownFunction = name => {
    if (!unknownCache) {
      unknownCache = new Set();
      const addBindings = (text, at = 0, ...options) => {
        for (const b of collectDeclaredBindings(text, at, ...options)) {
          const value = /^\s*=(?![=>])/.exec(text.slice(b.pos + b.name.length));
          if (b.inPattern || !value || !isFunctionValue(text.slice(b.pos + b.name.length + value[0].length))) unknownCache.add(b.name);
        }
      };
      for (const kw of matchDeclarationKeywords(executable)) {
        if (/^(?:var|let|const)$/.test(kw[1])) {
          addBindings(executable, kw.index + kw[0].length, /(?<![\p{ID_Continue}$.])for(?:\s+await)?\s*\(\s*$/u.test(textBefore(kw.index)));
        }
      }
      for (const fn of scopes) {
        for (const param of parameters(fn)) addBindings(param, 0, false, false);
        // Calling the member that a getter defines runs what the getter returns.
        const { definition } = describeFunction(fn);
        if (definition?.isMember && /(?<![\p{ID_Continue}$.])get\s*$/u.test(textBefore(definition.at))) unknownCache.add(definition.name);
      }
      for (const m of executable.matchAll(/(?:\(([^()]*)\)|(?<![\p{ID_Continue}$.])([\p{ID_Continue}$]+))\s*=>/gu)) addBindings(m[1] ?? m[2], 0, false, false);
      for (const m of executable.matchAll(/(?<=[{,]\s*)([\p{ID_Continue}$]+)\s*:/gu)) {
        if (!isFunctionValue(executable.slice(m.index + m[0].length))) unknownCache.add(m[1]);
      }
      for (const { end, valueAt, isGrouped } of assignmentTargets()) {
        const name = nameBefore(end)?.value;
        // A function that is assigned to a name in parentheses is not found by that name.
        if (name !== undefined && (valueAt < 0 || isGrouped || !isFunctionValue(executable.slice(valueAt)))) unknownCache.add(name);
      }
    }
    return unknownCache.has(name);
  };

  // Mentions of a member or variable name, also as a whole string (`o['run']`), whose escapes are decoded.
  let stringCache = null;
  const mentionCache = new Map();
  const mentionsOf = name => {
    if (mentionCache.has(name)) return mentionCache.get(name);
    if (!stringCache) {
      stringCache = new Map();
      for (const m of executable.matchAll(/(['"\x60])\s*\1/g)) {
        const mention = { at: m.index, end: m.index + m[0].length, quoted: true };
        const value = decodeStaticStringKey(rawSource.slice(mention.at, mention.end));
        if (stringCache.has(value)) stringCache.get(value).push(mention);
        else stringCache.set(value, [mention]);
      }
    }
    // A quoted name can hold any character.
    const id = name.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
    const mentions = [
      ...Array.from(executable.matchAll(new RegExp(`(?<!${IDENT_CONT})${id}(?!${IDENT_CONT})`, "gu")), m => ({ at: m.index, end: m.index + name.length, quoted: false })),
      ...(stringCache.get(name) ?? []),
    ];
    mentionCache.set(name, mentions);
    return mentions;
  };

  // Where a mention ends, with the bracket after a quoted key.
  const mentionEnd = ({ end, quoted }) => quoted ? end + (/^\s*\]/.exec(executable.slice(end, end + 256))?.[0].length ?? 0) : end;

  const parameters = fn => {
    const head = executable.slice(fn.start, fn.body);
    const close = head.lastIndexOf(")");
    return close < 0 ? [head.replace(/\s*=>\s*$/, "")] : splitTopLevelCommas(head.slice(findMatchingOpenParen(head, close) + 1, close));
  };

  /**
   * How a function can be called: `names` it is defined under, `hasUnknownName` when one of them is a computed key that
   * is not known, `escapes` where its value goes somewhere else than into a call of it, and `isInvoked` for the call of
   * the function literal itself. `definition` is where it gets its name, and `valueAt` where it is written as a value.
   * A call of it gives a promise of what it returns (`isAsync`) or an iterator (`isGenerator`). `new` can run it if it is
   * an `isConstructor`.
   */
  const describeCache = new Map();
  const describeFunction = fn => {
    if (describeCache.has(fn)) return describeCache.get(fn);
    // The scan for scopes starts a function with a non-ASCII name or patterned parameters at its `(`.
    const isKeywordStart = /^function(?![\p{ID_Continue}$])/u.test(executable.slice(fn.start, fn.start + 10));
    const open = isKeywordStart ? executable.indexOf("(", fn.start) : fn.start;
    const isArrow = /=>\s*$/.test(executable.slice(fn.start, fn.body));
    const keyword = isArrow ? null : KEYWORD_HEAD_RE.exec(textBefore(open));
    const names = new Set();
    let hasUnknownName = false;
    let definition = null;
    let valueAt = fn.start;
    const escapes = [];
    let isGenerator = false;
    let isAsync = false;
    // A line break after `async` makes it a name of its own.
    const isAsyncAt = (asyncAt, end) => asyncAt >= 0 && !hasLineBreak(asyncAt, end);
    const addName = (name, isMember, isAssigned = false) => {
      definition = { name: name.value, at: name.at, isMember, isAssigned };
      if (name.value !== undefined) names.add(name.value);
      else {
        hasUnknownName = true;
        escapes.push(fn.start);
      }
    };
    let isInvoked = () => false;
    if (!isArrow && !keyword) {
      const name = nameBefore(open);
      if (name) addName(name, true);
      else escapes.push(fn.start);
      const nameAt = name?.at ?? open;
      isGenerator = /\*\s*$/.test(textBefore(nameAt));
      isAsync = isAsyncAt(startBefore(nameAt, /(?<![\p{ID_Continue}$.])async\s*$/u), nameAt);
    } else {
      let start = keyword ? startBefore(open, KEYWORD_HEAD_RE) : fn.start;
      const asyncAt = startBefore(start, /(?<![\p{ID_Continue}$.])async\s*$/u);
      isGenerator = keyword !== null && /^function\s*\*/.test(executable.slice(start, open));
      isAsync = isAsyncAt(asyncAt, start);
      if (asyncAt >= 0) start = asyncAt;
      if (keyword?.[1]) names.add(keyword[1]);
      isInvoked = call => {
        if (executable[call.end - 1] === "}") return call.end === fn.end;
        const group = executable[call.end - 1] === ")" ? parenOpen.get(call.end - 1) : undefined;
        if (group === undefined || calls().has(group)) return false;
        const { lo, hi } = stripOuterParensSpan(executable, group, call.end, parenClose);
        return lo === start && hi === fn.end;
      };
      const isCalledHere = Array.from(calls().values()).some(call => call.invoker !== "bind" && isInvoked(call));
      const equalsAt = isCalledHere ? -1 : startBefore(start, /(?:\|\||&&|\?\?)?=[\s(]*$/);
      const assigned = equalsAt < 0 ? null : nameBefore(equalsAt);
      const colonAt = isCalledHere || assigned ? -1 : startBefore(start, /:[\s(]*$/);
      const property = colonAt < 0 ? null : nameBefore(colonAt);
      const isAssigned = assigned !== null;
      // Not the colon of a conditional, a label or a `case`.
      const isProperty = property !== null && /[{,]\s*$/.test(textBefore(property.at));
      const isDeclared = keyword?.[1] !== undefined && keyword[1] !== "" && isDeclarationPosition(executable, start);
      if (isAssigned) addName(assigned, !/[\p{ID_Continue}$]/u.test(executable[assigned.at]) || isSpacedMemberName(executable, assigned.at), true);
      if (isProperty) addName(property, true);
      if (isDeclared && !isAssigned && !isProperty) definition = { name: keyword[1], at: start, isMember: false };
      if (isCalledHere) valueAt = -1;
      if (!isCalledHere && !isAssigned && !isProperty && !isDeclared) escapes.push(fn.start);
    }
    for (const name of names) {
      for (const { at, end, quoted } of mentionsOf(name)) {
        if (fn.start <= at && at < fn.body) continue;
        // `Reflect.apply(name, …)` and `(name)(…)` call it too.
        const call = quoted ? undefined : callOfCallee(end);
        if (call?.name === name && (call.target || /^\s*\)/.test(executable.slice(end, end + 256)))) continue;
        const after = executable.slice(end, end + 256);
        if (quoted || !/^\s*(?:(?:\?\.\s*)?\(|(?:\?\.|\.)\s*(?:call|apply)\s*\(|=(?![=>]))/.test(after)) {
          if (!/^\s*:/.test(after) || !isFunctionValue(after.replace(/^\s*:/, ""))) escapes.push(at);
        }
      }
    }
    const isConstructor = keyword !== null && !isAsync && !isGenerator;
    const description = { names, hasUnknownName, escapes, isInvoked, definition, valueAt, isAsync, isGenerator, isConstructor };
    describeCache.set(fn, description);
    return description;
  };

  // Whether a call may run a function that was passed around as a value.
  const isUnresolvedCall = call => {
    if (call.name !== "") return mayHoldUnknownFunction(call.name) || mayRunReplacement(call);
    if (executable[call.end - 1] === "}") return false;
    const group = executable[call.end - 1] === ")" ? parenOpen.get(call.end - 1) : undefined;
    if (group === undefined || calls().has(group)) return true;
    const { lo, hi } = stripOuterParensSpan(executable, group, call.end, parenClose);
    return !isFunctionValue(executable.slice(lo, hi));
  };

  // Whether a call may run `fn`: by its name, where it is written, or as a function that was passed around as a value.
  const mayRunFunction = (call, fn) => {
    const { names, hasUnknownName, escapes, isInvoked, definition } = describeFunction(fn);
    return names.has(call.name) || isInvoked(call) || (hasUnknownName && call.isMember) ||
      ((escapes.length > 0 || definition?.isMember) && isUnresolvedCall(call));
  };

  const parameterNames = param => collectDeclaredBindings(param, 0, false, false).map(b => b.name);

  // The innermost function with `pos` in its body, or null.
  const functionAround = pos => {
    let owner = null;
    for (const fn of scopes) if (fn.body <= pos && pos < fn.end && fn.body > (owner?.body ?? -1)) owner = fn;
    return owner;
  };

  // Whether a function is strict code, where a missing `this` stays as it is and does not become the global object.
  let strictCache = null;
  const isStrictFunction = fn => {
    if (isModule) return true;
    strictCache ??= {
      classRanges: classBodyRanges(executable),
      source: rawSource.includes("use strict") ? blankNonCodeText(rawSource, true, {}, false, isModule) : null,
    };
    const { classRanges, source } = strictCache;
    if (classRanges.some(({ open, end }) => open < fn.start && fn.start < end)) return true;
    if (source === null) return false;
    // A directive at the start of a script only holds for that one of the joined scripts.
    const { start, end } = segments.find(segment => segment.start <= fn.start && fn.start <= segment.end) ?? { start: 0, end: source.length };
    return hasUseStrictDirective(source, start, end) || scopes.some(outer => outer.start <= fn.start && fn.end <= outer.end &&
      braceClose.has(outer.body) && hasUseStrictDirective(source, outer.body + 1, braceClose.get(outer.body)));
  };

  // The innermost `{` around `pos`, or -1.
  const braceAround = pos => {
    let brace = -1;
    for (const [open, close] of braceClose) if (open > brace && open < pos && pos < close) brace = open;
    return brace;
  };
  // Whether a name that is declared at `at` can be read at `pos`.
  const isInBlockOf = (at, pos) => {
    const brace = braceAround(at);
    return brace < 0 || (brace < pos && pos < braceClose.get(brace));
  };

  // Every declared name with the place of its keyword. `isPlain` is a variable with a value of its own, unlike one that
  // takes it from a pattern or a loop.
  let declarationCache = null;
  const declarationsOf = name => {
    if (!declarationCache) {
      declarationCache = [];
      for (const { index: at, 0: keyword, 1: kind } of matchDeclarationKeywords(executable)) {
        const nameAt = at + keyword.length;
        if (/^(?:var|let|const)$/.test(kind)) {
          const inFor = /(?<![\p{ID_Continue}$.])for(?:\s+await)?\s*\(\s*$/u.test(textBefore(at));
          for (const b of collectDeclaredBindings(executable, nameAt, inFor)) {
            const isPlain = !inFor && !b.inPattern && /^\s*=(?![=>])/.test(executable.slice(b.pos + b.name.length));
            declarationCache.push({ name: b.name, at, nameAt: b.pos, kind, inFor, isPlain });
          }
        } else if (isDeclarationPosition(executable, at)) {
          const declared = /^\s*([\p{ID_Start}$_][\p{ID_Continue}$]*)/u.exec(executable.slice(nameAt, nameAt + 256))?.[1];
          declarationCache.push({ name: declared, at, kind: kind === "class" ? kind : "function", inFor: false, isPlain: false });
        }
      }
    }
    return declarationCache.filter(declaration => declaration.name === name);
  };

  // Whether a declaration makes its name another variable at `pos` than the global one. The names that the head of a
  // loop declares are left out, since they only exist in the loop.
  const isLocalAt = ({ at, kind, inFor }, pos) => {
    if (inFor) return false;
    if (kind === "var") return scopes.some(fn => fn.body < at && at < fn.end && fn.start <= pos && pos < fn.end);
    return (kind !== "function" || braceAround(at) >= 0) && isInBlockOf(at, pos);
  };

  const isParameterAt = (name, pos, allowPattern) => scopes.some(fn => fn.start <= pos && pos < fn.end &&
    parameters(fn).some(param => collectDeclaredBindings(param, 0, false, false).some(b => b.name === name && (allowPattern || !b.inPattern))));

  // Whether `name` at `pos` is a variable of the script whose values can be traced, and not the global one.
  const isShadowed = (name, pos) =>
    isParameterAt(name, pos, false) || declarationsOf(name).some(declaration => declaration.isPlain && isLocalAt(declaration, pos));

  // Whether a use of `name` may read the variable of the global object, which is also its property.
  const globalVariableCache = new Map();
  const mayBeGlobalVariable = name => {
    if (!globalVariableCache.has(name)) {
      globalVariableCache.set(name, mentionsOf(name).some(({ at, end, quoted }) => {
        if (quoted || isSpacedMemberName(executable, at)) return false;
        if (/^\s*:/.test(executable.slice(end, end + 256)) && /[{,]\s*$/.test(textBefore(at))) return false;
        return !isParameterAt(name, at, true) && !declarationsOf(name).some(declaration => isLocalAt(declaration, at));
      }));
    }
    return globalVariableCache.get(name);
  };

  // Whether the code after a name reads a member of it that is known.
  const readsMember = after =>
    /^\s*(?:(?:\?\.|\.)\s*[\p{ID_Start}$_]|(?:\?\.\s*)?\[\s*(['"\x60])\s*\1\s*\])/u.test(after);

  const DECLARED_NAME_RE = /(?<![\p{ID_Continue}$.])(?:const|let|var|class|function(?:\s*\*)?)\s+$/u;

  // Whether a mention of a name reads the value it holds: not a member of it, a new value for it or a parameter.
  const readsValue = ({ at, end, quoted }) => {
    const nameEnd = mentionEnd({ end, quoted });
    const after = executable.slice(nameEnd, nameEnd + 256);
    const before = textBefore(at);
    const name = executable.slice(at, end);
    // `make.call(…)` gives what the function `make` returns.
    const isCall = /^\s*(?:\?\.|\.)\s*(?:call|apply|bind)(?![\p{ID_Continue}$])/u.test(after) && scopes.some(fn => describeFunction(fn).names.has(name));
    if ((readsMember(after) && !isCall) || /^\s*(?:\|\||&&|\?\?)?=(?![=>])/.test(after) || DECLARED_NAME_RE.test(before)) return false;
    if (/^\s*:/.test(after) && /[{,]\s*$/.test(before)) return renamedKey(at, nameEnd) !== undefined;
    return !scopes.some(fn => fn.start <= at && at < fn.body && parameters(fn).some(param => parameterNames(param).includes(name)));
  };

  // The variable that takes the value of the key at `at` in a pattern: `{ key: variable } = …`.
  const renamedKey = (at, keyEnd) => {
    let brace = braceAround(at);
    while (brace >= 0 && /:\s*$/.test(textBefore(brace))) brace = braceParent.get(brace);
    const isPattern = /^\s*(?:=(?![=>])|of(?![\p{ID_Continue}$]))/u.test(executable.slice(braceClose.get(brace) + 1));
    return isPattern ? /^\s*:\s*([\p{ID_Start}$_][\p{ID_Continue}$]*)/u.exec(executable.slice(keyEnd, keyEnd + 256))?.[1] : undefined;
  };

  // Every place that stores a value under `names` (`name = …`, `name: …`, `name of …`), or returns it from the function
  // around it, without names. The object that gets a member (`o.name = …`) is one of the names if it is the script's own.
  // It is the `owner` too, which is empty for any other object and undefined without a member.
  let storeCache = null;
  // Whether `return` or `yield` at `at..end` is the name of a property and not the keyword: after a dot or `#`, or as a
  // key, a field or a method.
  const isPropertyWord = (at, end) => {
    if (executable[at - 1] === "#" || isSpacedMemberName(executable, at)) return true;
    let next = end;
    while (/\s/.test(executable[next] ?? "")) next++;
    if (/^(?::|=(?![=>]))/.test(executable.slice(next, next + 2))) return true;
    const close = executable[next] === "(" ? parenClose.get(next) : undefined;
    if (close === undefined) return false;
    // The keyword can have a block on the line after its value, but not after a comma or a modifier of a method.
    const isAfterMember = /(?:[,*]|(?<![\p{ID_Continue}$.])(?:async|get|set|static))\s*$/u.test(textBefore(at));
    return (isAfterMember ? /^\s*\{/ : /^[^\S\r\n\u2028\u2029]*\{/).test(executable.slice(close + 1, close + 256));
  };
  const stores = () => {
    if (storeCache) return storeCache;
    storeCache = [];
    for (const m of executable.matchAll(/(?<![=!<>])(?:\|\||&&|\?\?)?=(?![=>])|:|(?<![\p{ID_Continue}$.])(?:of|return|yield)(?![\p{ID_Continue}$])/gu)) {
      let names = null;
      let owner;
      if (/^[ry]/.test(m[0])) {
        if (isPropertyWord(m.index, m.index + m[0].length)) continue;
      } else {
        const target = nameBefore(m.index);
        if (!target) continue;
        const before = textBefore(target.at);
        if (m[0] === ":" && !/[{,]\s*$/.test(before)) continue;
        const isBracket = executable[target.at] === "[";
        const path = m[0] === ":" ? null : (isBracket ? /(?:[\p{ID_Continue}$]+\s*\.\s*)*[\p{ID_Continue}$]+\s*$/u : /(?:[\p{ID_Continue}$]+\s*\.\s*)+$/u).exec(before);
        if (isBracket && (!path || EXPRESSION_KEYWORD_RE.test(before.trimEnd()) || DECLARED_NAME_RE.test(before))) {
          names = executable.slice(target.at, m.index).match(/[\p{ID_Start}$_][\p{ID_Continue}$]*/gu) ?? [];
        } else {
          const owners = path?.[0].match(/[\p{ID_Continue}$]+/gu) ?? [];
          const isOwn = owners.length > 0 && mentionsOf(owners[0]).some(({ at }) => DECLARED_NAME_RE.test(textBefore(at)));
          names = [target.value, ...(isOwn ? owners : [])].filter(name => name !== undefined);
          if (owners.length > 0 || /\.\s*$/.test(before)) owner = isOwn ? owners[0] : "";
        }
      }
      const start = m.index + m[0].length;
      // A line break after `return` or `yield` ends it without a value.
      const isEmpty = names === null && hasLineBreak(start, start + executable.slice(start).search(/\S|$/));
      storeCache.push({ at: m.index, start, end: isEmpty ? start : -1, names, owner });
    }
    return storeCache;
  };

  /**
   * Where the value at `pos` goes from there: `calls` it is an argument of, `names` it is stored under, those of the
   * parameters it is passed to included, the `owners` that get it as a member, and `places` where the function that
   * returns it is a value.
   */
  const flowCache = new Map();
  const flowFrom = pos => {
    if (flowCache.has(pos)) return flowCache.get(pos);
    const owner = functionAround(pos);
    const from = owner?.body ?? -1;
    const names = new Set();
    const owners = [];
    const places = [];
    for (const store of stores()) {
      if (store.start > pos) break;
      if (store.at < from) continue;
      if (store.end < 0) store.end = expressionEnd(executable, store.start);
      if (pos >= store.end) continue;
      if (store.owner !== undefined) owners.push(store.owner);
      if (store.names) store.names.forEach(name => names.add(name));
      else if (owner) {
        describeFunction(owner).names.forEach(name => names.add(name));
        places.push(owner.start);
      }
    }
    const around = Array.from(calls().values()).filter(call => from < call.open && call.open < pos && pos < call.close);
    for (const call of around) {
      for (const reading of call.asMethod && !call.target ? [call, call.asMethod] : [call]) {
        const index = splitTopLevelCommas(executable.slice(call.open + 1, pos)).length - (/^(?:call|bind)$/.test(reading.invoker) ? 2 : 1);
        for (const fn of scopes) {
          if (!mayRunFunction(reading, fn)) continue;
          const all = parameters(fn);
          const isKnown = !reading.hasSpread && reading.invoker !== "apply";
          const taken = isKnown ? [all[index] ?? (isSpread(all.at(-1)) ? all.at(-1) : "")] : all;
          for (const param of taken) parameterNames(param).forEach(name => names.add(name));
        }
      }
    }
    const key = /^(?:[\p{ID_Continue}$]+|(['"\x60])\s*\1)(?=\s*:)/u.exec(executable.slice(pos, pos + 256));
    const renamed = key && /[{,]\s*$/.test(textBefore(pos)) ? renamedKey(pos, pos + key[0].length) : undefined;
    if (renamed !== undefined) names.add(renamed);
    const flow = { calls: around, names, owners, places };
    flowCache.set(pos, flow);
    return flow;
  };

  // Every place where the value of a function goes, also as a part of an object and through the names that hold it. A
  // call of code outside of the script is only taken to pass on what it is given itself.
  const traceCache = new Map();
  const readCache = new Map();
  const readsOf = name => {
    if (!readCache.has(name)) readCache.set(name, mentionsOf(name).filter(readsValue).map(({ at }) => at));
    return readCache.get(name);
  };
  const traceEscapes = fn => {
    if (traceCache.has(fn)) return traceCache.get(fn);
    const { names, escapes, definition, valueAt } = describeFunction(fn);
    const places = new Set(escapes);
    const held = new Set(names);
    const follow = flow => {
      flow.places.forEach(pos => places.add(pos));
      for (const name of flow.names) {
        if (held.has(name)) continue;
        held.add(name);
        readsOf(name).forEach(pos => places.add(pos));
      }
    };
    if (valueAt >= 0) {
      const flow = flowFrom(valueAt);
      if (flow.calls.length > 0) places.add(valueAt);
      follow(flow);
    }
    if (definition?.isMember && !definition.isAssigned) {
      // `this` is the object with the function in the methods next to it.
      const open = braceAround(definition.at);
      const close = braceClose.get(open) ?? -1;
      readsOf("this").filter(pos => open < pos && pos < close).forEach(pos => places.add(pos));
    }
    // Places added while iterating are visited too.
    for (const pos of places) follow(flowFrom(pos));
    traceCache.set(fn, Array.from(places));
    return traceCache.get(fn);
  };

  // Whether a call is certain to run a function of this script: by the variable that holds it, or as a method of an
  // object literal that the script only reads and writes known members of. What it passes on shows in that function.
  const runsOwnFunction = call => {
    if (call.name === "" || mayHoldUnknownFunction(call.name)) return false;
    const definitions = scopes.map(fn => describeFunction(fn).definition).filter(definition => definition?.name === call.name);
    if (!call.isMember) return !mayBeReplaced(call.name) && definitions.some(({ at, isMember }) => !isMember && isInBlockOf(at, call.open));
    if (!isSpacedMemberName(executable, call.start)) return false;
    // The plain name before the dot of the member at `at`.
    const ownerOf = at => {
      const end = receiverEnd(executable.lastIndexOf(".", at));
      const start = identifierRunStart(executable, end - 1);
      return isSpacedMemberName(executable, start) ? "" : executable.slice(start, end);
    };
    const object = ownerOf(call.start);
    const store = object === "" ? undefined : stores().find(({ names }) => names?.[0] === object);
    if (!store || mayBeReplaced(object)) return false;
    const declaredAt = endBefore(store.at) - object.length;
    if (!DECLARED_NAME_RE.test(textBefore(declaredAt)) || !isInBlockOf(declaredAt, call.open)) return false;
    const value = executable.slice(store.start, expressionEnd(executable, store.start)).trim();
    if (value[0] !== "{" || findMatchingClose(value, 0, "{", "}") !== value.length - 1) return false;
    // A spread or a computed key can replace a method.
    if (splitTopLevelCommas(value.slice(1, -1)).some(member => /^\s*(?:\.\.\.|\[)/.test(member))) return false;
    if (!mentionsOf(object).every(mention => mention.at === declaredAt || readsMember(executable.slice(mention.end, mention.end + 256)))) return false;
    // After a `delete`, the call runs the method that the object inherits.
    if (mentionsOf(call.name).some(mention => isDeleted(mentionEnd(mention)))) return false;
    const open = executable.indexOf("{", store.start);
    return definitions.some(({ at, isAssigned }) =>
      isAssigned ? isSpacedMemberName(executable, at) && ownerOf(at) === object : braceAround(at) === open);
  };

  // The other arguments of the calls that take a value at `pos`, and those of the calls they are chained to.
  const argumentsBeside = pos => {
    const args = [];
    for (const outer of flowFrom(pos).calls) {
      if (runsOwnFunction(outer)) continue;
      for (let call = outer; call; ) {
        args.push(...call.argSpans, ...(call.asMethod?.argSpans ?? []));
        const dot = endBefore(call.start) - 1;
        const end = executable[dot] === "." ? receiverEnd(dot) : 0;
        call = executable[end - 1] === ")" ? calls().get(parenOpen.get(end - 1)) : undefined;
      }
    }
    return args;
  };

  // The function that the `arguments` at `pos` belongs to, which an arrow takes from around it, or null.
  const argumentsOwner = pos => {
    let owner = null;
    for (const fn of scopes) {
      if (fn.start <= pos && pos < fn.end && fn.body > (owner?.body ?? -1) && !/=>\s*$/.test(executable.slice(fn.start, fn.body))) owner = fn;
    }
    return owner;
  };

  const isInlineFunction = call => {
    if (call.name !== "") return false;
    if (executable[call.end - 1] === "}") return true;
    const group = executable[call.end - 1] === ")" ? parenOpen.get(call.end - 1) : undefined;
    if (group === undefined || calls().has(group)) return false;
    const { lo, hi } = stripOuterParensSpan(executable, group, call.end, parenClose);
    return isFunctionValue(executable.slice(lo, hi));
  };

  // Whether the script may replace or delete a built-in property `prop` (or mutate prototypes).
  const overrideCache = new Map();
  const mayOverrideProperty = prop => {
    if (!overrideCache.has(prop)) {
      overrideCache.set(prop,
        memberWrites(prop).length > 0 ||
        definingCalls().some(defining => maySetProperty(defining, prop)) ||
        mentionsOf(prop).some(mention => isDeleted(mentionEnd(mention))) ||
        memberWrites("__proto__").length > 0 ||
        mentionsOf("setPrototypeOf").length > 0
      );
    }
    return overrideCache.get(prop);
  };

  // Whether `name` refers to the unmodified built-in global.
  const builtInGlobalCache = new Map();
  const isBuiltInGlobal = name => {
    if (!builtInGlobalCache.has(name)) {
      builtInGlobalCache.set(name,
        declarationsOf(name).length === 0 &&
        parameterScopes(name).length === 0 &&
        variableWrites(name).length === 0 &&
        !mayOverrideProperty(name)
      );
    }
    return builtInGlobalCache.get(name);
  };

  // Whether a call with `invoker === "apply"` is certain to invoke built-in `Reflect.apply` or
  // `Function.prototype.apply` rather than a custom `apply` method.
  const isBuiltInApply = call => {
    if (call.invoker !== "apply") return false;
    if (call.target) return true;
    if (mayOverrideProperty("apply")) return false;
    if (isInlineFunction(call)) return true;
    if (!runsOwnFunction(call)) return false;
    return scopes.filter(fn => mayRunFunction(call, fn)).every(fn => traceEscapes(fn).length === 0);
  };

  // Whether `expr` is established to evaluate to unmodified built-in `Array.prototype.<method>`.
  const isBuiltInArrayReadMethod = (expr, method) => {
    if (!/^(?:slice|concat|join|indexOf|lastIndexOf|includes)$/.test(method)) return false;
    if (mayOverrideProperty(method) || mayOverrideProperty("prototype")) return false;
    if (method === "concat" && mayOverrideProperty("isConcatSpreadable")) return false;
    const arrayProtoMatch = new RegExp(
      `(?<![\\p{ID_Continue}$.])(?:(window|self|globalThis)\\s*\\.\\s*)?Array\\s*\\.\\s*prototype\\s*\\.\\s*${method}$`,
      "u"
    ).exec(expr);
    if (arrayProtoMatch) {
      const [, prefix] = arrayProtoMatch;
      return (!prefix || isBuiltInGlobal(prefix)) && isBuiltInGlobal("Array");
    }
    return new RegExp(
      `(?<![\\p{ID_Continue}$)\\]}'"\\x60])\\[\\s*\\]\\s*\\.\\s*${method}$`,
      "u"
    ).test(expr);
  };

  // Whether a call only reads the elements of the object it is given as the argument at `index`.
  const onlyReadsList = (call, index) => {
    if (isBuiltInApply(call) && index === (call.target ? 2 : 1)) return true;
    if (call.hasSpread) return false;
    if (scopes.some(fn => describeFunction(fn).names.has(call.name))) return false;
    if (/^(?:call|apply)$/.test(call.invoker)) {
      const receiverIndex = call.target ? 1 : 0;
      if (index !== receiverIndex) return false;
      if (!call.target && mayOverrideProperty(call.invoker)) return false;
      const calleeText = call.target ? executable.slice(call.target.lo, call.target.hi).trim() : textBefore(call.end);
      return isBuiltInArrayReadMethod(calleeText, call.name);
    }
    if (call.invoker !== "" || index !== 0) return false;
    const match = /(?<![\p{ID_Continue}$.])(?:(window|self|globalThis)\s*\.\s*)?(Array|Object|JSON)\s*\.\s*(from|isArray|keys|values|entries|stringify)$/u.exec(textBefore(call.end));
    if (!match) return false;
    const [, prefix, globalName, method] = match;
    if ((prefix && !isBuiltInGlobal(prefix)) || !isBuiltInGlobal(globalName) || mayOverrideProperty(method)) return false;
    if (globalName === "Array" && /^(?:from|isArray)$/.test(method)) {
      return method === "isArray" || !mayOverrideProperty("iterator");
    }
    if (globalName === "Object" && /^(?:keys|values|entries)$/.test(method)) return true;
    if (globalName === "JSON" && method === "stringify") {
      return call.args.length === 1 && !mayOverrideProperty("toJSON");
    }
    return false;
  };

  // The `names` that may hold the `arguments` of `fn`, whether a function returns it (`isReturned`), and whether other
  // code gets it and may write to it (`isShared`).
  const argumentsHolderCache = new Map();
  const argumentsHolders = fn => {
    if (argumentsHolderCache.has(fn)) return argumentsHolderCache.get(fn);
    const names = new Set();
    let isReturned = false;
    let isShared = false;
    const places = new Set(mentionsOf("arguments").filter(mention => !mention.quoted && !isSpacedMemberName(executable, mention.at) &&
      argumentsOwner(mention.at) === fn && readsValue(mention)).map(({ at }) => at));
    // Places added while iterating are visited too.
    for (const pos of places) {
      const after = executable.slice(pos, pos + 256).replace(/^[\p{ID_Continue}$]+/u, "");
      // An element of it, or the elements taken out of it.
      if (/^\s*(?:\?\.\s*)?\[/.test(after) || /(?:\.\.\.|(?<![\p{ID_Continue}$.])of)\s*$/u.test(textBefore(pos)) || isTakenApart(pos)) continue;
      const flow = flowFrom(pos);
      const indexIn = call => splitTopLevelCommas(executable.slice(call.open + 1, pos)).length - 1;
      const inner = flow.calls.reduce((last, call) => (last && last.open > call.open ? last : call), null);
      if (inner && onlyReadsList(inner, indexIn(inner))) continue;
      // When `.apply` may run a custom method, check the ordinary-method reading rather than the receiver function.
      const sharesInCall = call => {
        if (call.invoker === "apply" && !isBuiltInApply(call)) {
          return indexIn(call) === 0 || !call.asMethod || !runsOwnFunction(call.asMethod);
        }
        return !runsOwnFunction(call) || (call.invoker !== "" && indexIn(call) === 0);
      };
      // As a receiver it is the `this` of the function, which is not looked at.
      isShared ||= flow.owners.some(isSharedOwner) || flow.calls.some(sharesInCall);
      isReturned ||= flow.places.length > 0;
      flow.places.forEach(place => places.add(place));
      for (const name of flow.names) {
        if (names.has(name)) continue;
        names.add(name);
        readsOf(name).forEach(place => places.add(place));
      }
    }
    const holders = { names, isReturned, isShared };
    argumentsHolderCache.set(fn, holders);
    return holders;
  };

  // The values that `arguments[index] = …` gives the parameter at `index` of `fn`: in sloppy code, both are the same
  // variable if all parameters are plain names.
  const argumentsWrites = (fn, index) => {
    if (mentionsOf("arguments").length === 0 || /=>\s*$/.test(executable.slice(fn.start, fn.body)) || isStrictFunction(fn) ||
      !parameters(fn).every(param => /^\s*[\p{ID_Start}$_][\p{ID_Continue}$]*\s*$/u.test(param))) return [];
    const { names, isReturned, isShared } = argumentsHolders(fn);
    if (isShared) return [UNKNOWN_SPAN];
    return memberWrites(String(index)).flatMap(({ accessAt, valueAt }) => {
      const key = executable[accessAt] === "[" ? executable.slice(accessAt + 1, bracketClose.get(accessAt)).trim() : "";
      if (/^\d+$/.test(key) && Number(key) !== index) return [];
      const end = calleeEnd(receiverEnd(accessAt));
      const start = identifierRunStart(executable, end - 1);
      const holder = executable.slice(start, end);
      const isOwn = holder === "arguments" && !isSpacedMemberName(executable, start);
      const isHeld = isOwn ? argumentsOwner(start) === fn : holder === "" ? isReturned : names.has(holder);
      if (!isHeld) return [];
      return [valueAt < 0 ? UNKNOWN_SPAN : { text: executable.slice(valueAt, expressionEnd(executable, valueAt)), from: valueAt }];
    });
  };

  const stripTopLevelDefault = text => {
    let depth = 0;
    for (let k = 0; k < text.length; k++) {
      const ch = text[k];
      if (ch === "(" || ch === "[" || ch === "{") depth++;
      else if (ch === ")" || ch === "]" || ch === "}") depth--;
      else if (depth === 0 && ch === "=" && text[k + 1] !== "=" && text[k + 1] !== ">") {
        return { lhs: text.slice(0, k).trim(), hasDefault: true };
      }
    }
    return { lhs: text.trim(), hasDefault: false };
  };

  // Path of array-destructuring indices leading to `name`, or null when the binding cannot be resolved purely via
  // nested array destructuring without defaults.
  const arrayPatternPath = (pattern, name) => {
    const { lhs, hasDefault } = stripTopLevelDefault(pattern);
    if (lhs === name) return { kind: "direct", indices: [] };
    const rest = /^\.\.\.\s*([\p{ID_Start}$_][\p{ID_Continue}$]*)$/u.exec(lhs);
    if (rest?.[1] === name) return { kind: "rest", indices: [] };
    if (hasDefault || !lhs.startsWith("[") || findMatchingClose(lhs, 0, "[", "]") !== lhs.length - 1) return null;
    const items = splitTopLevelCommas(lhs.slice(1, -1));
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!collectDeclaredBindings(item, 0, false, false).some(b => b.name === name)) continue;
      const trimmed = item.trim();
      if (trimmed.startsWith("...")) {
        const restName = /^\.\.\.\s*([\p{ID_Start}$_][\p{ID_Continue}$]*)$/u.exec(trimmed);
        return restName?.[1] === name ? { kind: "rest", indices: [] } : null;
      }
      if (stripTopLevelDefault(item).hasDefault) return null;
      const sub = arrayPatternPath(item, name);
      return sub ? { kind: sub.kind, indices: [i, ...sub.indices] } : null;
    }
    return null;
  };

  // Resolve an argument span against a parameter pattern. Array destructuring uses the argument's iterator, so
  // elements are extracted only when the argument is a fresh array literal and the array iterator cannot be replaced.
  const bindPatternSpan = (span, path) => {
    if (!path) return UNKNOWN_SPAN;
    if (path.kind === "rest") return { text: "[]", from: -1 };
    if (path.indices.length === 0) return span;
    if (mayReplaceArrayIterator()) return UNKNOWN_SPAN;
    let current = span;
    for (const elemIndex of path.indices) {
      if (!current || isSpread(current.text) || current.text === ARRAY_HOLE) return UNKNOWN_SPAN;
      const elements = arrayElementSpans(current.from, current.to);
      if (elements === null) return UNKNOWN_SPAN;
      const expanded = expandSpreadSpans(elements, false);
      const spreadAt = expanded.findIndex(el => isSpread(el.text));
      if (spreadAt >= 0 && spreadAt <= elemIndex) return UNKNOWN_SPAN;
      if (elemIndex >= expanded.length) return { text: "", from: -1 };
      current = expanded[elemIndex];
    }
    return current;
  };

  // Index functions by declared parameter name once per tracer to avoid rescanning all scopes on every lookup.
  let parameterScopeCache = null;
  const parameterScopes = name => {
    if (!parameterScopeCache) {
      parameterScopeCache = new Map();
      for (const fn of scopes) {
        for (const [index, param] of parameters(fn).entries()) {
          for (const binding of collectDeclaredBindings(param, 0, false, false)) {
            const entry = { fn, index, param };
            if (parameterScopeCache.has(binding.name)) parameterScopeCache.get(binding.name).push(entry);
            else parameterScopeCache.set(binding.name, [entry]);
          }
        }
      }
    }
    return parameterScopeCache.get(name) ?? [];
  };

  // Pre-indexed views over `callReadings()` so `argumentsFor` only visits calls that can match `fn`.
  let callIndexCache = null;
  const callIndex = () => {
    if (!callIndexCache) {
      const byName = new Map();
      const byComputedOn = new Map();
      const member = [];
      for (const call of callReadings()) {
        if (byName.has(call.name)) byName.get(call.name).push(call);
        else byName.set(call.name, [call]);
        if (call.computedOn !== undefined) {
          if (byComputedOn.has(call.computedOn)) byComputedOn.get(call.computedOn).push(call);
          else byComputedOn.set(call.computedOn, [call]);
        }
        if (call.isMember) member.push(call);
      }
      callIndexCache = { byName, byComputedOn, member };
    }
    return callIndexCache;
  };

  // Shared work budget across `.eval` receiver checks so repeated scope/call scans cannot grow without bound.
  const MAX_ARGUMENT_FLOW_WORK = 100000;
  let argumentFlowWork = 0;
  const spendArgumentFlowWork = (cost = 1) => (argumentFlowWork += cost) > MAX_ARGUMENT_FLOW_WORK;

  // The values that may reach the parameter `name` of `fn`: those `given` in a call of it, and those `relayed` by other
  // code, which may take them out of a promise first, as `then` does. A value is its `text` and where it starts (`from`), or
  // -1 for one that is not written in the source. Returns null when the shared work budget runs out.
  const argumentsForCache = new Map();
  const argumentsFor = (fn, name, entry = null) => {
    const resolved = entry ?? parameterScopes(name).find(item => item.fn === fn);
    if (!resolved) return { given: [], relayed: [] };
    const { index, param } = resolved;
    const cacheKey = `${fn.start}:${fn.body}:${index}:${name}`;
    if (argumentsForCache.has(cacheKey)) return argumentsForCache.get(cacheKey);
    const path = arrayPatternPath(param, name);
    const isPattern = !path || path.kind !== "direct" || path.indices.length > 0;
    const bindSpan = span => (isPattern ? bindPatternSpan(span, path) : span);
    const { names, hasUnknownName, isInvoked } = describeFunction(fn);
    const escapes = traceEscapes(fn);
    let candidates;
    if (escapes.length > 0) {
      candidates = callReadings();
    } else {
      const { byName, byComputedOn, member } = callIndex();
      candidates = new Set();
      for (const ownName of names) {
        for (const call of byName.get(ownName) ?? []) candidates.add(call);
        for (const call of byComputedOn.get(ownName) ?? []) candidates.add(call);
      }
      for (const call of byName.get("") ?? []) candidates.add(call);
      if (hasUnknownName) for (const call of member) candidates.add(call);
    }
    // `bind` may fill the first parameters, which moves the arguments of a later call.
    const isShifted = escapes.length > 0 && candidates.some(call =>
      names.has(call.computedOn) || (call.invoker === "bind" && (names.has(call.name) || isInvoked(call))));
    const given = [];
    const rawRelayed = escapes.flatMap(argumentsBeside);
    const relayed = isPattern
      ? rawRelayed.map(({ text }) => path?.kind !== "rest" && text.trim() !== "" ? UNKNOWN_SPAN : { text: path?.kind === "rest" ? "[]" : "", from: -1 })
      : rawRelayed;
    for (const call of candidates) {
      if (spendArgumentFlowWork()) return null;
      // The unknown key may be `call` or `apply`, which move the arguments.
      if (names.has(call.computedOn)) given.push(...call.argSpans.map(bindSpan));
      const isDirect = names.has(call.name) || isInvoked(call);
      const values = isDirect ? given : relayed;
      // A method whose name is not known may be the one that any member call runs.
      if (!isDirect && !(hasUnknownName && call.isMember) && (escapes.length === 0 || !isUnresolvedCall(call))) continue;
      const spread = call.args.findIndex(isSpread);
      // An unknown list can hold any of the arguments from its place on.
      if (spread >= 0 && spread <= index) values.push(bindSpan(call.argSpans[spread]));
      else values.push(...call.argSpans.slice(isDirect || !isShifted ? index : 0, index + 1).map(bindSpan));
      // A parameter without an argument has no value (or `[]` for a rest parameter).
      if (isDirect && spread < 0 && call.args.length <= index) values.push({ text: path?.kind === "rest" ? "[]" : "", from: -1 });
    }
    // Without an argument, `arguments` has no element for the parameter.
    if (escapes.length > 0 || given.length === 0 || given.some(({ text }) => text !== "")) given.push(...argumentsWrites(fn, index));
    const result = { given, relayed };
    argumentsForCache.set(cacheKey, result);
    return result;
  };

  // The dot or opening bracket of the member whose name ends at `end`, or -1 for another expression.
  const memberAccessAt = end => {
    const at = nameBefore(end)?.at ?? end;
    if (executable[at] === "[") return at;
    return at < end && isSpacedMemberName(executable, at) ? executable.lastIndexOf(".", at) : -1;
  };

  // The number that fills the bracket at `open`, as the name of the member, or undefined for any other key. Only the
  // spelling that names have is taken, so `00` and `0x0` are not known.
  const numericKey = open => {
    const { lo, hi } = stripOuterParensSpan(executable, open + 1, bracketClose.get(open), parenClose);
    return /^(?:0|[1-9]\d{0,14})$/.exec(executable.slice(lo, hi))?.[0];
  };

  // Every write to a member, by its name, or by undefined for a key that is not known: where the member is accessed and
  // where the value starts, as in `assignmentTargets`.
  let memberWriteCache = null;
  const memberWrites = name => {
    if (!memberWriteCache) {
      memberWriteCache = new Map();
      for (const { end, valueAt } of assignmentTargets()) {
        const accessAt = memberAccessAt(end);
        if (accessAt < 0) continue;
        const value = nameBefore(end).value ?? (executable[accessAt] === "[" ? numericKey(accessAt) : undefined);
        if (memberWriteCache.has(value)) memberWriteCache.get(value).push({ accessAt, valueAt });
        else memberWriteCache.set(value, [{ accessAt, valueAt }]);
      }
    }
    return [...(memberWriteCache.get(name) ?? []), ...(memberWriteCache.get(undefined) ?? [])];
  };

  // Every write to a variable, by its name, with where the name is.
  let variableWriteCache = null;
  const variableWrites = name => {
    if (!variableWriteCache) {
      variableWriteCache = new Map();
      for (const write of assignmentTargets()) {
        if (memberAccessAt(write.end) >= 0) continue;
        const { at, value } = nameBefore(write.end) ?? {};
        if (variableWriteCache.has(value)) variableWriteCache.get(value).push({ ...write, at });
        else variableWriteCache.set(value, [{ ...write, at }]);
      }
    }
    return variableWriteCache.get(name) ?? [];
  };

  // Whether a declaration takes the value at `at` apart, which does not pass it on: `const { name } = lib`.
  let patternCache = null;
  const isTakenApart = at => {
    patternCache ??= new Map(assignmentTargets().filter(({ valueAt, sourceAt }) => valueAt < 0 && sourceAt >= 0)
      .map(({ end, sourceAt }) => [sourceAt + /^\s*/.exec(executable.slice(sourceAt, sourceAt + 256))[0].length, nameBefore(end)]));
    const target = patternCache.get(at);
    return Boolean(target) && declarationsOf(target.value).some(({ nameAt }) => nameAt === target.at);
  };

  // How far below `object`, a variable that other scripts set, the script leaves the objects alone: the fewest members
  // after the name in a use that may let code set a member there, 0 for a write to any member, or Infinity without one.
  // Reading a known member further down, calling one, a test and a pattern leave them alone.
  const usedDepthCache = new Map();
  const usedDepth = object => {
    if (usedDepthCache.has(object)) return usedDepthCache.get(object);
    const written = new Set(assignmentTargets().map(({ end }) => end));
    let least = Infinity;
    for (const { end } of mentionsOf(object)) {
      let pathEnd = end;
      let depth = 0;
      for (let access; (access = /^\s*(?:(?:\?\.|\.)\s*[\p{ID_Start}$_][\p{ID_Continue}$]*|(?:\?\.\s*)?\[)/u.exec(executable.slice(pathEnd, pathEnd + 256))); depth++) {
        pathEnd += access[0].length;
        if (access[0].endsWith("[")) pathEnd = (bracketClose.get(pathEnd - 1) ?? pathEnd) + 1;
      }
      const start = referenceStart(end);
      const before = textBefore(start);
      const after = executable.slice(pathEnd, pathEnd + 256);
      if (written.has(pathEnd)) depth = 0;
      else if (isTakenApart(start) || /^\s*(?:(?:\?\.\s*)?[(\x60]|&&|[=!]=)/.test(after) || /(?:!|[=!]=|(?<![\p{ID_Continue}$.])if\s*\()\s*$/u.test(before) ||
        (/^\s*:/.test(after) && /[{,]\s*$/.test(before)) || /(?<![\p{ID_Continue}$.])import\s[^;()'"\x60]*$/u.test(before)) continue;
      least = Math.min(least, depth);
    }
    usedDepthCache.set(object, least);
    return least;
  };

  // Whether a declaration takes `name` at `at`, which is `depth` patterns deep, out of `source`, an object that only other
  // scripts set and give its members: `const { name } = lib`. The members do not count as the global object then.
  const isTakenFromLibrary = (name, at, source, depth) => {
    if (!isMemberPath(source)) return false;
    const path = source.split(/\s*\??\.\s*/);
    while (path.length > 1 && namesGlobalObject(path[0])) path.shift();
    const [object] = path;
    return declarationsOf(name).some(({ nameAt }) => nameAt === at) && declarationsOf(object).length === 0 &&
      variableWrites(object).length === 0 && !isParameterAt(object, at, true) && path.length + depth - 2 < usedDepth(object);
  };

  // Whether the object that gets a property at `pos` may be the global object, as `isGlobal` tells. The answers can depend
  // on each other, so all of them start as false and are looked at again until none changes. Answers that take too long
  // to settle count as the global object.
  const owners = new Map();
  let isSettling = false;
  const isGlobalOwner = (pos, isGlobal) => {
    if (!owners.has(pos)) owners.set(pos, { isGlobal, answer: false, isSettled: false });
    if (!isSettling) {
      isSettling = true;
      for (let pass = 0, isChanged = !owners.get(pos).isSettled; isChanged; pass++) {
        isChanged = false;
        // Owners added while iterating are visited too.
        for (const owner of owners.values()) {
          if (owner.isSettled || owner.answer) continue;
          owner.answer = pass >= MAX_ALIAS_PROOF_DEPTH || owner.isGlobal();
          if (!owner.answer) continue;
          isChanged = true;
          // Where values go was looked at with the old answer.
          for (const cache of [flowCache, traceCache, unknownValueCache, calledCache, argumentsHolderCache, argumentsForCache]) cache.clear();
        }
      }
      for (const owner of owners.values()) owner.isSettled = true;
      isSettling = false;
    }
    return owners.get(pos).answer;
  };

  // The calls that set properties of an object they are given, with their `method`.
  let definingCache = null;
  const definingCalls = () => definingCache ??= Array.from(calls().values()).flatMap(call => {
    const accessAt = memberAccessAt(call.end);
    const method = accessAt < 0 ? undefined : nameBefore(call.end).value;
    return /^(?:assign|defineProperty|defineProperties)$/.test(method) ||
      (method === "set" && /(?<![\p{ID_Continue}$])Reflect$/u.test(textBefore(receiverEnd(accessAt)))) ? [{ call, method }] : [];
  });

  // Whether one of these calls may set the property `name`.
  const maySetProperty = ({ call, method }, name) => {
    const [first, second, ...others] = call.argSpans;
    const hasUnknownSpread = call.argSpans.some(({ text }) => isSpread(text));
    if (/^(?:set|defineProperty)$/.test(method)) {
      const key = !second || isSpread(first?.text ?? "") || isSpread(second.text)
        ? undefined
        : stringValue(second.from, second.to);
      return key === undefined || key === name;
    }
    const sources = [second, ...others].filter(Boolean);
    return call.invoker === "bind" || hasUnknownSpread || !sources.every(({ text }) => isPlainObject(text)) ||
      sources.some(({ from, to }) => mentionsOf(name).some(({ at }) => from <= at && at < to));
  };

  // Whether a call may set the property `name` of the global object to a value that is not looked at.
  const mayDefineGlobal = name => definingCalls().some(defining => {
    if (!maySetProperty(defining, name)) return false;
    const { call, method } = defining;
    // `Reflect.set` writes to its fourth argument if it has one. A list that is not known can hold that too.
    const receiver = method === "set" ? call.argSpans.slice(0, 4).find(({ text }) => isSpread(text)) ?? call.argSpans[3] : undefined;
    return isGlobalOwner(call.open, () => mayBeGlobal(call.args[0] ?? "", -1, -1, undefined, null, call.argSpans[0]?.from) || (receiver !== undefined && mayBeGlobal(receiver.text, -1, -1, undefined, null, receiver.from)));
  });

  // Whether the property `name` of the global object may get a value without an assignment to that name:
  // `Reflect.set(window, …)` and `window[key] = …`.
  const unknownValueCache = new Map();
  const mayGetUnknownValue = name => {
    if (!unknownValueCache.has(name)) {
      unknownValueCache.set(name, mayDefineGlobal(name) ||
        memberWrites(undefined).some(({ accessAt }) => isGlobalOwner(accessAt, () => readsFromGlobal(accessAt))));
    }
    return unknownValueCache.get(name);
  };

  // Whether a variable may hold another value than the script gives it by its name. The variables of a module and those
  // of `let`, `const` and `class` are no properties of the global object.
  const mayBeReplaced = name => mayBeGlobalVariable(name) && mayGetUnknownValue(name) &&
    !(isModule && declarationsOf(name).some(({ at }) => braceAround(at) < 0));

  // Whether a call may run a function that the global object got that way: `run(…)` or `window.run(…)`.
  const mayRunReplacement = call => call.isMember
    ? namesGlobalObject(nameBefore(receiverEnd(executable.lastIndexOf(".", call.start)))?.value ?? "") && mayGetUnknownValue(call.name)
    : mayBeReplaced(call.name);

  // Whether an expression is an object literal whose keys are all known.
  const isPlainObject = text => {
    const value = text.trim();
    return value[0] === "{" && findMatchingClose(value, 0, "{", "}") === value.length - 1 &&
      !splitTopLevelCommas(value.slice(1, -1)).some(member => /^\s*(?:\.\.\.|\[)/.test(member));
  };

  // Whether the script may write the property `name`: as a member, as a variable of the global object, or by a call that
  // defines it there.
  const mayWriteProperty = name => memberWrites(name).length > 0 ||
    (variableWrites(name).length > 0 && mayBeGlobalVariable(name) &&
      !(isModule && declarationsOf(name).some(({ at }) => braceAround(at) < 0))) ||
    mayDefineGlobal(name);

  // The names that the member path `path` may read last, where it is written in the expression at `from`.
  const lastKeysOf = (path, from) => {
    const last = expressionEnd(executable, from) - path.length;
    const keys = [];
    for (let at = executable.indexOf(path, from); at >= 0 && at <= last; at = executable.indexOf(path, at + 1)) {
      if (referenceStart(at + path.length) === at) keys.push(nameBefore(at + path.length)?.value);
    }
    return keys;
  };

  // The object that `text` reads one of the global object's own names from: `root` in `root.window`, or undefined for any
  // other expression. String contents are masked, so a quoted key of the same length looks the same. It is read from the
  // source in the expression at `from`, if that is known. A member that the script writes, also by a key that is not known,
  // may hold the global object and counts as such a name.
  let selfCache = null;
  const selfOwner = (text, from = -1) => {
    if (!selfCache) {
      selfCache = new Map();
      // `referenceStart` tells groups from calls.
      calls();
      for (const mention of SELF_NAMES.flatMap(mentionsOf)) {
        const end = mentionEnd(mention);
        const accessAt = memberAccessAt(end);
        const start = accessAt < 0 ? -1 : referenceStart(end);
        if (start >= 0) selfCache.set(executable.slice(start, end), executable.slice(start, receiverEnd(accessAt)));
      }
    }
    const lead = NEW_RE.exec(text)?.[0] ?? "";
    const path = text.slice(lead.length);
    const owner = selfCache.get(path);
    if (owner !== undefined && from >= 0) {
      const keys = lastKeysOf(path, from);
      if (keys.length > 0 && keys.every(key => !SELF_NAMES.includes(key) && !mayWriteProperty(key))) return undefined;
    }
    // In `new C().self` it is the new object, and `new lib.self` runs a member of `lib`.
    return lead === "" || owner === undefined ? owner : constructionLength(text) <= lead.length + owner.length ? lead + owner : undefined;
  };

  // Whether braces are a pattern, which takes members out of an object, as `import` and `export` do.
  const isPatternBrace = (open, close) => /^\s*(?:=(?![=>])|(?:of|in|from)(?![\p{ID_Continue}$]))/u.test(executable.slice(close + 1, close + 257)) ||
    /(?<![\p{ID_Continue}$.])export\s*$/u.test(textBefore(open)) ||
    (scopes.some(fn => fn.start <= open && close < fn.body) && !/=\s*$/.test(textBefore(open)));

  // Whether the script shows the members of a prototype or a parent class: one that it writes, null or a built-in one. The
  // values of a variable are looked at, and `seen` has the names on the way.
  const isInspected = (text, at, seen = new Set()) => resultOperands(text)?.every(({ operand }) => {
    if (/^(?:null|undefined)$/.test(operand) || isBuiltInObject(operand) ||
      (operand[0] === "{" && findMatchingClose(operand, 0, "{", "}") === operand.length - 1)) return true;
    const open = operand.indexOf("(");
    const isCall = open >= 0 && findMatchingClose(operand, open, "(", ")") === operand.length - 1;
    // The prototype that `Object.create` is given is looked at there.
    if (isCall && /^Object\s*\.\s*create\s*\(/.test(operand)) return true;
    const path = NEW_RE.test(operand) ? operand.slice(0, isCall ? open : undefined).replace(NEW_RE, "") : operand;
    const name = /^([\p{ID_Start}$_][\p{ID_Continue}$]*)(?:\s*\.\s*prototype)?\s*$/u.exec(path)?.[1];
    if (name === undefined || isParameterAt(name, at, true)) return false;
    if (seen.has(name)) return true;
    seen.add(name);
    const declarations = declarationsOf(name);
    const writes = variableWrites(name);
    if (declarations.length === 0 && writes.length === 0) return BUILT_IN_CLASS_RE.test(name);
    return (writes.length > 0 || declarations.some(({ kind }) => /^(?:class|function)$/.test(kind))) &&
      writes.every(({ valueAt }) => valueAt >= 0 && isInspected(executable.slice(valueAt, expressionEnd(executable, valueAt)), valueAt, seen));
  }) ?? false;

  // The calls that make an object with a prototype or give it one: where the prototype is, and the `descriptors` of the
  // members that `Object.create` adds. Without `isKnown`, the arguments are not known.
  const prototypeCalls = () => Array.from(calls().values()).flatMap(call => {
    const accessAt = memberAccessAt(call.end);
    const method = nameBefore(call.end)?.value;
    const isCreate = method === "create" && accessAt >= 0 && /(?<![\p{ID_Continue}$])Object$/u.test(textBefore(receiverEnd(accessAt)));
    if (!isCreate && method !== "setPrototypeOf") return [];
    const [first, second] = call.argSpans;
    return [{
      isKnown: call.invoker !== "bind" && !call.argSpans.some(({ text }) => isSpread(text)),
      prototype: isCreate ? first : second, descriptors: isCreate ? second : undefined,
    }];
  });

  // Whether the script gives an object a prototype, or a class a parent, whose members it does not show.
  const mayInheritUnknown = () => {
    const isUnknownAt = valueAt => valueAt < 0 || !isInspected(executable.slice(valueAt, expressionEnd(executable, valueAt)), valueAt);
    const unknownWrites = new Set(memberWrites(undefined));
    return ["__proto__", "prototype"].some(name => memberWrites(name).some(write => !unknownWrites.has(write) && isUnknownAt(write.valueAt)) ||
        definingCalls().some(defining => defining.method === "set" && maySetProperty(defining, name))) ||
      // `{ __proto__: value }`, but not `{ ["__proto__"]: value }`.
      mentionsOf("__proto__").some(({ at, end }) => {
        const colon = /^\s*:/.exec(executable.slice(end, end + 256))?.[0];
        const open = braceAround(at);
        return colon !== undefined && open >= 0 && /[{,]\s*$/.test(textBefore(at)) && !isPatternBrace(open, braceClose.get(open)) && isUnknownAt(end + colon.length);
      }) ||
      prototypeCalls().some(({ isKnown, prototype, descriptors }) => !isKnown || (prototype && !isInspected(prototype.text, prototype.from)) ||
        (descriptors && !isPlainObject(descriptors.text))) ||
      classBodyRanges(executable).some(({ at, open }) => {
        const parent = /(?<![\p{ID_Continue}$.])extends(?![\p{ID_Continue}$])([\s\S]*)$/u.exec(executable.slice(at, open))?.[1];
        // `extends (A) {` looks like a method with the parameter `A` from the brace on.
        return parent !== undefined && !isInspected(parent, at);
      });
  };

  // What the script writes to members without a known name: the `values` of computed keys by where they start, and
  // whether these are all (`isComplete`). The members of an object that is spread or assigned to another one, or is its
  // prototype, are not known, unless it is written there. A method or getter with such a name counts for any call already.
  let unnamedMembersCache = null;
  const unnamedMembers = () => {
    if (unnamedMembersCache) return unnamedMembersCache;
    const values = [];
    let isComplete = !mayInheritUnknown() && !definingCalls().some(({ call, method }) => method === "assign" &&
      (call.invoker === "bind" || call.argSpans.some(({ text }) => isSpread(text)) || !call.argSpans.slice(1).every(({ text }) => isPlainObject(text))));
    const spansCache = new Map();
    // The part of an object literal that begins at `at`.
    const literalPart = at => {
      const open = braceAround(at);
      const close = braceClose.get(open);
      if (open < 0 || isPatternBrace(open, close)) return undefined;
      if (!spansCache.has(open)) spansCache.set(open, splitCommaSpans(open + 1, close));
      return spansCache.get(open).find(({ text, from }) => from + /^\s*/.exec(text)[0].length === at);
    };
    for (const { 0: token, index: at } of executable.matchAll(/\.\.\.|\[/g)) {
      const before = textBefore(at);
      if (token === "...") {
        const part = /[{,]\s*$/.test(before) ? literalPart(at) : undefined;
        if (part && !isPlainObject(part.text.trim().slice(token.length))) isComplete = false;
        continue;
      }
      const close = bracketClose.get(at);
      const after = close === undefined ? null : /^\s*(?::|=(?![=>]))/.exec(executable.slice(close + 1, close + 257))?.[0];
      if (!after || stringValue(at + 1, close) !== undefined || numericKey(at) !== undefined) continue;
      if (after.endsWith("=")
        ? /(?:[{};]|(?<![\p{ID_Continue}$.])static)\s*$/u.test(before) && classBodyRanges(executable).some(({ open }) => open === braceAround(at))
        : /[{,]\s*$/.test(before) && literalPart(at)) values.push(close + 1 + after.length);
    }
    return unnamedMembersCache = { values, isComplete };
  };

  // Where the script writes the values that a member `name` of an object may have: `values` by where they start, or -1 for
  // one that is not known, and `getters` by their functions. Which object has the member is not looked at. Without
  // `isComplete`, it may have other values too.
  const memberValuesCache = new Map();
  const memberValues = name => {
    if (memberValuesCache.has(name)) return memberValuesCache.get(name);
    const unnamed = unnamedMembers();
    const values = [...memberWrites(name).map(({ valueAt }) => valueAt), ...unnamed.values];
    const getters = [];
    if (definingCalls().some(defining => defining.method !== "assign" && maySetProperty(defining, name))) values.push(-1);
    const fieldWrites = variableWrites(name);
    const classOpens = new Set(fieldWrites.length > 0 ? classBodyRanges(executable).map(({ open }) => open) : []);
    for (const { at, valueAt } of fieldWrites) if (classOpens.has(braceAround(at))) values.push(valueAt);
    for (const mention of mentionsOf(name)) {
      const end = mentionEnd(mention);
      const start = end > mention.end ? endBefore(mention.at) - 1 : mention.at;
      const before = textBefore(start);
      const after = /^\s*([:,(}])/.exec(executable.slice(end, end + 256));
      if (!after) continue;
      if (after[1] === "(") {
        const head = end + after[0].length - 1;
        if (/(?<![\p{ID_Continue}$.])get\s*$/u.test(before)) getters.push(...scopes.filter(fn => fn.start === head));
        continue;
      }
      if (!/[{,]\s*$/.test(before) || (after[1] !== ":" && end !== start + name.length)) continue;
      const open = braceAround(start);
      const close = braceClose.get(open);
      // In a list, the name is an element or an argument.
      if (open < 0 || !splitCommaSpans(open + 1, close).some(({ text, from }) => from + /^\s*/.exec(text)[0].length === start)) continue;
      if (!isPatternBrace(open, close)) values.push(after[1] === ":" ? end + after[0].length : start);
    }
    // The descriptors of `Object.create` are not looked at.
    const isDescribed = prototypeCalls().some(({ descriptors }) => descriptors &&
      mentionsOf(name).some(({ at }) => descriptors.from <= at && at < descriptors.to));
    const result = { values, getters, isComplete: unnamed.isComplete && !isDescribed };
    memberValuesCache.set(name, result);
    return result;
  };

  // The callee that ends at `pos`, as a call has it in `calls`.
  const calleeAt = pos => {
    const end = calleeEnd(endBefore(pos));
    const start = identifierRunStart(executable, end - 1);
    return { start, end, name: executable.slice(start, end), isMember: isSpacedMemberName(executable, start), invoker: "" };
  };

  // Every class: where it is written, the `names` that hold it, the function that is its constructor, the callee that it
  // extends, and whether it is a value somewhere else (`isPassedOn`).
  let classCache = null;
  const classes = () => classCache ??= classBodyRanges(executable).map(({ at, open, end }) => {
    const [, ownName, hasParent] = /^class(?:\s+(?!extends(?![\p{ID_Continue}$]))([\p{ID_Continue}$]+))?\s*(extends(?![\p{ID_Continue}$]))?/u.exec(executable.slice(at, open));
    const holderAt = startBefore(at, /(?:(?:\|\||&&|\?\?)?=|:)[\s(]*$/);
    const names = [ownName, holderAt < 0 ? undefined : nameBefore(holderAt)?.value].filter(name => name !== undefined);
    const isRunAt = pos => /(?<![\p{ID_Continue}$.])(?:new|extends|instanceof)[\s(]*$/u.test(textBefore(pos));
    return {
      at, end, names,
      constructor: scopes.find(fn => {
        const { definition } = describeFunction(fn);
        return definition?.name === "constructor" && executable[definition.at] !== "[" && braceAround(definition.at) === open &&
          !/(?<![\p{ID_Continue}$.])static\s*$/u.test(textBefore(definition.at));
      }),
      parent: hasParent ? calleeAt(open) : null,
      isPassedOn: names.length === 0 ? !isRunAt(at) : names.some(name => readsOf(name).some(pos => !isRunAt(pos))),
    };
  });

  // The functions of the script that `new` may run for a callee: a function, or the constructor of a class. A class that
  // extends another one gives what the constructor of that one returns.
  const constructorsOf = callee => {
    const found = new Set();
    const known = new Set();
    const pending = [callee];
    // Parents added while iterating are visited too.
    for (const target of pending) {
      for (const fn of scopes) if (describeFunction(fn).isConstructor && mayRunFunction(target, fn)) found.add(fn);
      const group = executable[target.end - 1] === ")" ? parenOpen.get(target.end - 1) : undefined;
      const literalEnd = group === undefined || calls().has(group) ? target.end : stripOuterParensSpan(executable, group, target.end, parenClose).hi;
      for (const item of classes()) {
        if (known.has(item) || !(item.names.includes(target.name) || item.end === literalEnd || (item.isPassedOn && isUnresolvedCall(target)))) continue;
        known.add(item);
        if (item.constructor) found.add(item.constructor);
        if (item.parent) pending.push(item.parent);
      }
    }
    return Array.from(found);
  };

  // Where the callee of the `new` before `from` ends (`calleeEnd`), and the new object after its arguments (`end`).
  const constructionAt = from => {
    const literal = /^(?:function|class)(?![\p{ID_Continue}$])/u.exec(executable.slice(from, from + 10))?.[0];
    let pos = from + /^[\p{ID_Continue}$]*/u.exec(executable.slice(from, from + 256))[0].length;
    if (literal === "class") pos = classes().find(({ at }) => at === from)?.end ?? pos;
    else if (literal) pos = (braceClose.get(executable.indexOf("{", parenClose.get(executable.indexOf("(", from)))) ?? pos) + 1;
    else if (executable[from] === "(") pos = parenClose.get(from) + 1;
    for (let part; (part = /^\s*(?:\.\s*#?[\p{ID_Continue}$]+|\[)/u.exec(executable.slice(pos, pos + 256))); ) {
      pos += part[0].length;
      if (part[0].endsWith("[")) pos = (bracketClose.get(pos - 1) ?? pos) + 1;
    }
    const open = pos + /^\s*/.exec(executable.slice(pos, pos + 256))[0].length;
    return { calleeEnd: pos, end: executable[open] === "(" ? parenClose.get(open) + 1 : pos };
  };

  // How much of `text`, which begins with `new`, makes the object. In `new new C()()`, only the inner one is looked at.
  const constructionLength = text => {
    const at = executable.indexOf(text);
    return at < 0 ? 0 : constructionAt(at + /^(?:new(?![\p{ID_Continue}$])\s*)+/u.exec(text)[0].length).end - at;
  };

  // The functions of the script that may run when `text` is a call, or `{ constructed }` with the function that `new` runs,
  // which is always the same object for a function. `bind` only makes another function.
  const calledCache = new Map();
  const constructionCache = new Map();
  const calledFunctions = text => {
    const lead = NEW_RE.exec(text)?.[0].length ?? 0;
    if (lead === 0 && !text.endsWith(")")) return [];
    if (!calledCache.has(text)) {
      const path = text.slice(lead);
      const called = Array.from(calls().values())
        .filter(({ close }) => executable.startsWith(path, close + 1 - path.length) && referenceStart(close + 1) === close + 1 - path.length)
        .filter(({ close }) => lead === 0 || constructionAt(close + 1 - path.length).end <= close)
        .flatMap(call => call.asMethod ? [call, call.asMethod] : [call]);
      const runs = [];
      const seen = new Set();
      for (const call of called) {
        if (call.invoker === "bind") continue;
        for (const fn of scopes) {
          if (!mayRunFunction(call, fn)) continue;
          const key = `${fn.start}:${call.open}:${call.invoker}`;
          if (seen.has(key)) continue;
          seen.add(key);
          runs.push({ fn, call });
        }
      }
      for (let at = lead === 0 ? -1 : executable.indexOf(text); at >= 0; at = executable.indexOf(text, at + 1)) {
        const construction = constructionAt(at + lead);
        if (construction.end !== at + text.length) continue;
        for (const fn of constructorsOf(calleeAt(construction.calleeEnd))) {
          if (!constructionCache.has(fn)) constructionCache.set(fn, { constructed: fn });
          const entry = constructionCache.get(fn);
          if (!seen.has(entry)) {
            seen.add(entry);
            runs.push(entry);
          }
        }
      }
      calledCache.set(text, runs);
    }
    return calledCache.get(text);
  };

  // Where the values start and end that a function returns.
  let returnCache = null;
  const returnsOf = fn => {
    if (!returnCache) {
      returnCache = new Map();
      for (const store of stores()) {
        if (!executable.startsWith("return", store.at)) continue;
        if (store.end < 0) store.end = expressionEnd(executable, store.start);
        const owner = functionAround(store.at);
        if (returnCache.has(owner)) returnCache.get(owner).push(store);
        else returnCache.set(owner, [store]);
      }
    }
    return returnCache.get(fn) ?? [];
  };

  // Whether other code may have the object `owner` of a store: unless the script only gives that name new objects.
  const isSharedOwner = owner => owner === "" || variableWrites(owner).some(({ valueAt }) =>
    valueAt < 0 || !/^\s*(?:[[{]|new(?![\p{ID_Continue}$]))/u.test(executable.slice(valueAt, valueAt + 256)));

  // The names that may hold the object of the variable `name`, those of them that may be members (`members`), the `uses`
  // of it in calls of other code, and whether it becomes a member of an object that other code may have (`isShared`). A
  // function of the script shows itself what it does with an argument.
  const holdersOf = name => {
    const names = new Set([name]);
    const members = new Set();
    const uses = [];
    let isShared = false;
    const places = new Set(readsOf(name));
    for (const { valueAt } of variableWrites(name)) {
      // `name = other = {}` gives both the same object.
      const chained = valueAt < 0 ? null : CHAINED_TARGETS_RE.exec(executable.slice(valueAt, valueAt + 256));
      if (chained) places.add(valueAt + chained[0].length);
    }
    // Places added while iterating are visited too.
    for (const pos of places) {
      const flow = flowFrom(pos);
      isShared ||= flow.owners.some(isSharedOwner);
      flow.places.forEach(place => places.add(place));
      for (const call of flow.calls) if (!runsOwnFunction(call)) uses.push({ call, pos });
      // `{ name }` is a member with the name of the variable.
      const shorthand = /[{,]\s*$/.test(textBefore(pos)) ? /^([\p{ID_Start}$_][\p{ID_Continue}$]*)\s*[,}]/u.exec(executable.slice(pos, pos + 256))?.[1] : undefined;
      for (const holder of [...flow.names, ...(shorthand === undefined ? [] : [shorthand])]) {
        members.add(holder);
        if (names.has(holder)) continue;
        names.add(holder);
        readsOf(holder).forEach(place => places.add(place));
      }
    }
    return { names, members, uses, isShared };
  };

  // Whether a call runs what the `then` method around it is given, which only settles a promise. The method may have a
  // name of its own: `{ then: settle }`.
  const settlesPromise = ({ name, isMember, open }) => !isMember && scopes.some(fn => fn.body <= open && open < fn.end &&
    parameters(fn).some(param => parameterNames(param).includes(name)) &&
    Array.from(describeFunction(fn).names).some(own => own === "then" || holdersOf(own).members.has("then")));

  /**
   * How the call of a use from `holdersOf` may give the object a member `then`: "set" by a call that is made for it,
   * "pass" when other code is given the object, or null when it cannot.
   */
  const thenInstallerOf = ({ call, pos }) => {
    if (call.name === "setPrototypeOf") return "set";
    const defining = definingCalls().find(item => item.call === call);
    if (!defining) return settlesPromise(call) ? null : "pass";
    const index = call.argSpans.findIndex(({ from, to }) => from <= pos && pos < to);
    if (index <= 0 || (defining.method === "set" && index >= 3)) return maySetProperty(defining, "then") ? "set" : null;
    // `Object.assign` copies the members of a source. In any other place, the object becomes a member itself.
    return defining.method === "assign" && /^\s*[\p{ID_Continue}$]+\s*$/u.test(call.argSpans[index].text) ? null : "pass";
  };

  // Whether the script may give a prototype a `then`, which the objects below it inherit.
  let prototypeThenCache = null;
  const mayInheritThen = () => {
    const isPrototype = end => /^(?:prototype|__proto__)$/.test(nameBefore(end)?.value);
    return prototypeThenCache ??= memberWrites("then").some(({ accessAt }) => isPrototype(receiverEnd(accessAt))) ||
      definingCalls().some(defining => defining.call.argSpans.length > 0 && isPrototype(defining.call.argSpans[0].to) && maySetProperty(defining, "then"));
  };

  // Whether an awaited value is an array, a function or a regular expression, which is masked to spaces. They have no
  // `then` of their own.
  const isBuiltInObject = value => value === "" || ARROW_VALUE_RE.test(value) ||
    (/^(?:(?:async\s+)?function|class)(?![\p{ID_Continue}$])/u.test(value) && value.endsWith("}")) ||
    (value[0] === "[" && findMatchingClose(value, 0, "[", "]") === value.length - 1);

  // Whether an operand is the value of a member or a call: `b.w`, `lib.get()`, `[a][0]`. The length and
  // the characters of a string are no other objects, but its other members are not looked at. A regular expression is
  // masked, so its member begins with the dot: `/x/.w` is `.w`. A number and the object of `new` are no other objects
  // either, but their members are not looked at. For `new new C()()`, the second list counts as a call.
  const isMemberOrCall = operand => {
    const closeAt = open => operand[open] === "`" ? operand.indexOf("`", open + 1)
      : /[[(]/.test(operand[open] ?? "") ? findMatchingClose(operand, open, operand[open], operand[open] === "[" ? "]" : ")") : -1;
    const name = /^(?:new\s*\.\s*target(?![\p{ID_Continue}$])|(?!(?:typeof|void|delete|new)(?![\p{ID_Continue}$]))[\p{ID_Start}$_][\p{ID_Continue}$]*)/u.exec(operand)?.[0];
    const isConstruction = name === undefined && NEW_RE.test(operand);
    const first = isConstruction ? constructionLength(operand)
      : name?.length ?? NUMBER_RE.exec(operand)?.[0].length ?? (/['"`]/.test(operand[0] ?? "") ? operand.indexOf(operand[0], 1) : closeAt(0)) + 1;
    if (/^['"`]/.test(operand) && !/^\s*(?:\?\.|\.|\[)(?!\s*(?:length|\d+\s*\])\s*$)/.test(operand.slice(first))) return false;
    if (first === 0 && !/^\??\./.test(operand)) return isConstruction;
    let pos = first;
    while (pos < operand.length) {
      const rest = operand.slice(pos);
      const member = /^\s*\??\.\s*#?[\p{ID_Start}$_][\p{ID_Continue}$]*/u.exec(rest)?.[0].length;
      const end = member === undefined ? closeAt(pos + /^\s*(?:\?\.)?\s*/.exec(rest)[0].length) + 1 : pos + member;
      if (end <= pos) return false;
      pos = end;
    }
    return pos > first;
  };

  /**
   * Whether an expression may be the global object: by name, or through assignments, arguments and the functions of the
   * script that it calls. With `thisAt`, it is the receiver of a call there, and no value counts too, since it gives a
   * sloppy function the global object. With `exprAt`, `this` in the expression is resolved against its owning method
   * using `onMethod`. `from` is where the expression is written, if only that is known.
   */
  const mayBeGlobal = (expression, thisAt = -1, exprAt = -1, onMethod = mayRunOnGlobal, initialInvocation = null, from = exprAt) => {
    if (argumentFlowWork > MAX_ARGUMENT_FLOW_WORK) return true;
    // The names to look at the values of, and the functions to look at what they return. `await` also gives what a
    // promise holds, so a source that was only queued without it is queued again.
    const queue = [];
    const queued = new Map();
    // What each function, name or member that was looked at led to, and those with a value that nothing was looked at of.
    const links = new Map();
    const unread = new Set();
    let current = null;
    // Whether a function that calls itself may return such a value. The trace of it ends without an answer then.
    const endsUnread = () => unread.size > 0 && Array.from(links.keys()).some(fn => {
      if (fn === null || typeof fn !== "object") return false;
      // Sources added while iterating are visited too.
      const reached = new Set(links.get(fn));
      for (const source of reached) links.get(source)?.forEach(next => reached.add(next));
      return reached.has(fn) && Array.from(reached).some(source => unread.has(source));
    });
    // Whether the script awaits an object that it made, and whether other code is given something that it awaits, as an
    // argument or as a member of an object. That code may add a `then` to the object.
    let awaitsOwnObject = false;
    let passesAwaited = false;
    // The receivers that the functions of an invocation have, by the nearest call of each. `this` only depends on whether
    // they may be the global object, with a missing one as such or not, and not on the calls that led there.
    const receiverCache = new Map();
    const receiversOf = invocation => {
      const receivers = new Map();
      for (let frame = invocation; frame; frame = frame.parent) {
        if (receivers.has(frame.fn)) continue;
        if (!receiverCache.has(frame)) {
          receiverCache.set(frame, [-1, 0].map(at => isCallReceiverGlobal(frame.fn, frame.call, onMethod, frame.parent, at)).join());
        }
        receivers.set(frame.fn, receiverCache.get(frame));
      }
      return receivers;
    };
    // The invocation in which a call runs `fn`. A function that does not read its `this` adds nothing, and one that runs
    // again goes back to the invocation that had the same receivers, so that the trace of a recursion ends.
    const enterFunction = (fn, call, parent) => {
      if (!readsOwnThis(fn)) return parent;
      const entered = { fn, call, parent };
      let isRunning = false;
      for (let frame = parent; frame; frame = frame.parent) isRunning ||= frame.fn === fn;
      if (!isRunning) return entered;
      const receivers = receiversOf(entered);
      for (let earlier = parent; earlier; earlier = earlier.parent) {
        const others = receiversOf(earlier);
        if (Array.from(receivers).every(([key, value]) => others.get(key) === value)) return earlier;
      }
      return entered;
    };
    const invocationKey = inv => (inv ? `${inv.fn.start}:${inv.call.open}:${inv.call.invoker}|${invocationKey(inv.parent)}` : "");
    const enqueue = (source, depth, isAwaited, invocation = null) => {
      const sourceKey = typeof source === "string"
        ? `v:${source}`
        : source.member !== undefined
        ? `m:${source.member}`
        : source.constructed
          ? `c:${source.constructed.start}`
          : `f:${source.fn.start}:${source.call.open}:${source.call.invoker}`;
      if (!links.has(current)) links.set(current, new Set());
      links.get(current).add(source.constructed ?? source.fn ?? sourceKey);
      const key = `${sourceKey}@${invocationKey(invocation)}`;
      if (queued.has(key) && queued.get(key) >= isAwaited) return;
      queued.set(key, isAwaited);
      queue.push({ source, depth, isAwaited, invocation });
    };
    // Whether a `then(resolve, reject)` function may resolve to the global object.
    const isThenFunctionGlobal = (fnText, depth, fnAt = -1, seen = new Set()) => {
      const trimmed = fnText.trim();
      if (depth >= MAX_ALIAS_PROOF_DEPTH) return true;
      let paramsText = null;
      let bodyText = null;
      let bodyOffset = -1;
      let isArrow = false;
      if (trimmed.startsWith("(")) {
        const close = findMatchingClose(trimmed, 0, "(", ")");
        if (close < 0) return true;
        const after = trimmed.slice(close + 1);
        const arrow = /^\s*=>/.exec(after);
        if (arrow) {
          isArrow = true;
          paramsText = trimmed.slice(1, close);
          bodyOffset = close + 1 + arrow[0].length;
          bodyText = trimmed.slice(bodyOffset);
        } else if (/^\s*\{/.test(after)) {
          paramsText = trimmed.slice(1, close);
          bodyOffset = close + 1 + after.indexOf("{");
          bodyText = trimmed.slice(bodyOffset);
        }
      } else if (/^(?:async\s+)?function(?![\p{ID_Continue}$])/u.test(trimmed)) {
        const open = trimmed.indexOf("(");
        if (open < 0) return true;
        const close = findMatchingClose(trimmed, open, "(", ")");
        if (close < 0) return true;
        const after = trimmed.slice(close + 1);
        if (!/^\s*\{/.test(after)) return true;
        paramsText = trimmed.slice(open + 1, close);
        bodyOffset = close + 1 + after.indexOf("{");
        bodyText = trimmed.slice(bodyOffset);
      } else if (ARROW_VALUE_RE.test(trimmed)) {
        isArrow = true;
        const lead = /^(?:async\s+)?/u.exec(trimmed)[0].length;
        if (trimmed[lead] === "(") {
          const close = findMatchingClose(trimmed, lead, "(", ")");
          if (close < 0) return true;
          const arrow = /^\s*=>/.exec(trimmed.slice(close + 1));
          if (!arrow) return true;
          paramsText = trimmed.slice(lead + 1, close);
          bodyOffset = close + 1 + arrow[0].length;
          bodyText = trimmed.slice(bodyOffset);
        } else {
          const m = /^([\p{ID_Start}$_][\p{ID_Continue}$]*)\s*=>/u.exec(trimmed.slice(lead));
          if (!m) return true;
          paramsText = m[1];
          bodyOffset = lead + m[0].length;
          bodyText = trimmed.slice(bodyOffset);
        }
      }
      if (paramsText === null || bodyText === null) return true;
      const params = splitTopLevelCommas(paramsText).map(p => p.trim()).filter(Boolean);
      if (!isArrow && /(?<![\p{ID_Continue}$.])arguments(?![\p{ID_Continue}$])/u.test(bodyText)) return true;
      if (params.length === 0) return false;
      const resolveParam = params[0];
      if (!/^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u.test(resolveParam)) return true;
      const id = resolveParam.replace(/\$/g, "\\$");
      const baseAt = fnAt >= 0 ? fnAt + (fnText.length - fnText.trimStart().length) + bodyOffset : -1;
      for (const m of bodyText.matchAll(new RegExp(`(?<!${IDENT_CONT})${id}(?!${IDENT_CONT})`, "gu"))) {
        const idx = m.index;
        if (isSpacedMemberName(bodyText, idx)) continue;
        const after = bodyText.slice(idx + resolveParam.length);
        const before = bodyText.slice(0, idx).trimEnd();
        if (/^\s*:/.test(after) && /[{,]$/.test(before)) continue;
        const directCall = /^\s*(?:\?\.\s*)?\(/.exec(after);
        if (directCall) {
          const open = idx + resolveParam.length + directCall[0].length - 1;
          const close = findMatchingClose(bodyText, open, "(", ")");
          if (close < 0) return true;
          const callArgs = splitTopLevelCommas(bodyText.slice(open + 1, close));
          const arg0 = callArgs[0] ?? "";
          const argAt = baseAt >= 0 ? baseAt + open + 1 : -1;
          if (isGlobal(arg0, depth + 1, argAt, AWAITED)) return true;
          continue;
        }
        const viaCall = /^\s*(?:\?\.|\.)\s*call\s*(?:\?\.\s*)?\(/.exec(after);
        if (viaCall) {
          const open = idx + resolveParam.length + viaCall[0].length - 1;
          const close = findMatchingClose(bodyText, open, "(", ")");
          if (close < 0) return true;
          const callArgs = splitTopLevelCommas(bodyText.slice(open + 1, close));
          if (isSpread(callArgs[0] ?? "")) return true;
          const arg0 = callArgs[1] ?? "";
          if (isGlobal(arg0, depth + 1, -1, AWAITED)) return true;
          continue;
        }
        // Any other use of `resolve` (aliasing, escaping to another call, `.apply`, etc.) stays uncertain.
        return true;
      }
      return false;
    };

    // Whether the value of a `then` property may be callable and resolve to the global object.
    const isThenValueGlobal = (rhsText, depth, rhsAt = -1, seen = new Set()) => {
      if (depth >= MAX_ALIAS_PROOF_DEPTH) return true;
      const { lo, hi } = stripOuterParensSpan(rhsText);
      const val = rhsText.slice(lo, hi);
      const valAt = rhsAt >= 0 ? rhsAt + lo : -1;
      if (val === "") return false;
      if (/^(?:null|true|false|\d[\d_.]*(?:e[+-]?\d+)?|(['"\x60])\s*\1)$/i.test(val)) return false;
      if (val === "undefined" && (valAt < 0 ? !declarationsOf("undefined").length : !isShadowed("undefined", valAt))) return false;
      if (val[0] === "{" && findMatchingClose(val, 0, "{", "}") === val.length - 1) return false;
      if (val[0] === "[" && findMatchingClose(val, 0, "[", "]") === val.length - 1) return false;
      if (isFunctionValue(val)) return isThenFunctionGlobal(val, depth, valAt, seen);
      if (/^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u.test(val)) {
        if (seen.has(val) || mayHoldUnknownFunction(val) || mayBeReplaced(val)) return true;
        const nextSeen = new Set(seen);
        nextSeen.add(val);
        let found = false;
        for (const fn of scopes) {
          const desc = describeFunction(fn);
          if (!desc.names.has(val)) continue;
          found = true;
          if (desc.isGenerator) continue;
          if (isThenFunctionGlobal(executable.slice(fn.start, fn.end), depth + 1, fn.start, nextSeen)) return true;
        }
        for (const { valueAt, sourceAt } of variableWrites(val)) {
          if (valueAt < 0) return true;
          found = true;
          const writeVal = executable.slice(sourceAt, expressionEnd(executable, sourceAt));
          if (isThenValueGlobal(writeVal, depth + 1, sourceAt, nextSeen)) return true;
        }
        return !found;
      }
      return true;
    };

    // Whether an awaited object literal may assimilate via a `then` method to the global object.
    const isAwaitedObjectGlobal = (objectText, depth, at = -1) => {
      if (depth >= MAX_ALIAS_PROOF_DEPTH) return true;
      if (mayInheritThen()) return true;
      const exprLimit = at >= 0 ? expressionEnd(executable, at) : -1;
      const objAt = at >= 0 ? executable.indexOf(objectText, at) : -1;
      const nextObjAt = objAt >= 0 ? executable.indexOf(objectText, objAt + 1) : -1;
      const hasUniquePos = objAt >= 0 && objAt + objectText.length <= exprLimit &&
        (nextObjAt < 0 || nextObjAt + objectText.length > exprLimit);
      const hasExactPos = hasUniquePos && braceClose.get(objAt) === objAt + objectText.length - 1;
      const quotedThenLengths = new Set(mentionsOf("then").filter(m => m.quoted).map(m => m.end - m.at));
      const quotedProtoLengths = new Set(mentionsOf("__proto__").filter(m => m.quoted).map(m => m.end - m.at));
      // What the members that may be the final `then` hold. One whose key is known to be `then` replaces those before it.
      let candidates = [];
      let hasOwnThen = false;
      let hasUnknownPrototype = false;
      const addThen = (mayResolveToGlobal, { isKnown = true, isGetter = false } = {}) => {
        if (isKnown) candidates = [];
        candidates.push({ mayResolveToGlobal, isGetter });
        hasOwnThen ||= isKnown;
      };
      let pos = 1;
      for (const raw of splitTopLevelCommas(objectText.slice(1, -1))) {
        const lead = /^\s*/.exec(raw)[0].length;
        const member = raw.trim();
        const memberOffset = pos + lead;
        pos += raw.length + 1;
        if (member === "") continue;
        if (member.startsWith("...")) {
          addThen(() => true, { isKnown: false });
          continue;
        }
        const mod = /^(?:(async)\s+(?:\*\s*)?|(get|set)\s+|\*\s*)(?=[[\p{ID_Start}$_'"\x60])/u.exec(member);
        const modLen = mod?.[0].length ?? 0;
        const isGenerator = Boolean(mod?.[0].includes("*"));
        const accessor = mod?.[2];
        const rest = member.slice(modLen);
        let keyName;
        let afterKey;
        let afterKeyOffset;
        let isKnown = true;
        if (rest.startsWith("[")) {
          const close = findMatchingClose(rest, 0, "[", "]");
          if (close < 0) return true;
          const bracketPos = objAt + memberOffset + modLen;
          keyName = hasExactPos ? stringValue(bracketPos + 1, bracketPos + close) : undefined;
          if (keyName === undefined) {
            addThen(() => true, { isKnown: false, isGetter: accessor === "get" });
            continue;
          }
          afterKey = rest.slice(close + 1);
          afterKeyOffset = memberOffset + modLen + close + 1;
        } else {
          const quoted = /^(['"\x60])\s*\1/.exec(rest);
          if (quoted) {
            if (hasExactPos) {
              const qStart = objAt + memberOffset + modLen;
              keyName = stringValue(qStart, qStart + quoted[0].length);
              if (keyName === undefined) return true;
            } else {
              // Only the length tells which key it may be.
              isKnown = false;
              keyName = quotedProtoLengths.has(quoted[0].length) ? "__proto__" : quotedThenLengths.has(quoted[0].length) ? "then" : "";
            }
            afterKey = rest.slice(quoted[0].length);
            afterKeyOffset = memberOffset + modLen + quoted[0].length;
          } else {
            const ident = /^[\p{ID_Start}$_][\p{ID_Continue}$]*/u.exec(rest);
            if (!ident) continue;
            keyName = ident[0];
            afterKey = rest.slice(ident[0].length);
            afterKeyOffset = memberOffset + modLen + ident[0].length;
          }
        }
        const trimmedAfter = afterKey.trim();
        if (keyName === "__proto__" && trimmedAfter.startsWith(":")) {
          if (isKnown) hasUnknownPrototype = true;
          else addThen(() => true, { isKnown });
        }
        if (keyName !== "then") continue;
        if (accessor === "get") {
          addThen(() => true, { isKnown, isGetter: true });
        } else if (accessor === "set") {
          // It joins a getter, and any other value before it is gone.
          if (isKnown) candidates = candidates.filter(({ isGetter }) => isGetter);
          hasOwnThen ||= isKnown;
        } else if (trimmedAfter === "") {
          addThen(() => isThenValueGlobal("then", depth, hasExactPos ? objAt + memberOffset + modLen : -1));
        } else if (trimmedAfter.startsWith("(")) {
          addThen(() => !isGenerator && isThenFunctionGlobal(afterKey, depth, hasExactPos ? objAt + afterKeyOffset : -1), { isKnown });
        } else if (trimmedAfter.startsWith(":")) {
          const colonIdx = afterKey.indexOf(":");
          const rhs = afterKey.slice(colonIdx + 1);
          const rhsAt = hasExactPos ? objAt + afterKeyOffset + colonIdx + 1 : -1;
          addThen(() => isThenValueGlobal(rhs, depth, rhsAt), { isKnown });
        } else {
          addThen(() => true, { isKnown });
        }
      }
      return (hasUnknownPrototype && !hasOwnThen) || candidates.some(({ mayResolveToGlobal }) => mayResolveToGlobal());
    };
    // True for the global object itself. Another plain name is queued to look at the values it is given, and a function
    // of the script to look at the values it returns. For `new` (`isConstructed`), `this` and a value that is no object give
    // the new object. `from` is where the expression is written, also where `this` in it is not looked at (`at` is -1). It
    // tells whether `await` is the operator there.
    const isGlobal = (text, depth, at = -1, isAwaited = NOT_AWAITED, isConstructed = false, invocation = null, from = at) => {
      const value = text.trim();
      // The elements of an unknown list are not known to be other objects.
      if (isSpread(value) || value === ARRAY_HOLE) return true;
      if (isAwaited === AWAITED && /^[[{]/.test(value)) awaitsOwnObject = true;
      if (isAwaited && isBuiltInObject(value) && mayInheritThen()) return true;
      if (ARROW_VALUE_RE.test(value) || (FUNCTION_VALUE_RE.test(value) && value.endsWith("}"))) return false;
      if (value[0] === "{" && findMatchingClose(value, 0, "{", "}") === value.length - 1) {
        return isAwaited && isAwaitedObjectGlobal(value, depth, at);
      }
      if (namesGlobalObject(value)) return true;
      const operands = resultOperands(value, isAwaited, isAwaitContext(from));
      if (operands === null) return true;
      // An empty operand of an expression that is not empty is a masked regular expression, not a missing value.
      const isMissing = ({ operand }) => (operand === "" ? value === "" : /^(?:null|undefined|void(?![\p{ID_Continue}$])[\s\S]*)$/u.test(operand)) &&
        !(depth === 0 && operand === "undefined" && isShadowed(operand, thisAt));
      if (thisAt >= 0 && !isConstructed && operands.some(isMissing)) return true;
      for (const { operand, isAwaited: awaited } of operands) {
        if (awaited === AWAITED && /^[[{]/.test(operand)) awaitsOwnObject = true;
        if (awaited && operand[0] === "{" && findMatchingClose(operand, 0, "{", "}") === operand.length - 1) {
          if (isAwaitedObjectGlobal(operand, depth, at)) return true;
          continue;
        }
        if (awaited && isBuiltInObject(operand) && mayInheritThen()) return true;
        if (/^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u.test(operand)) {
          if (operand === "this") {
            if (!isConstructed && (at < 0 || isGlobalThis(at, onMethod, invocation, thisAt))) return true;
          } else enqueue(operand, depth, awaited, invocation);
        }
        const called = calledFunctions(operand);
        for (const fn of called) enqueue(fn, depth, awaited, invocation);
        const holder = selfOwner(operand, from);
        if (holder === undefined) {
          // `selfOwner` has looked at a member that is named like the global object.
          if (called.length === 0 && isMemberOrCall(operand) && !SELF_NAMES.some(name => operand.endsWith(`.${name}`))) unread.add(current);
          continue;
        }
        if (isGlobal(holder, depth, at, NOT_AWAITED, isConstructed, invocation, from)) return true;
        // Another object may hold the global object in the member, so its values are looked at too.
        const key = /[\p{ID_Continue}$]+$/u.exec(operand)?.[0];
        const keys = key !== undefined ? [key] : from < 0 ? [] : lastKeysOf(operand.replace(NEW_RE, ""), from);
        if (keys.length === 0 || keys.includes(undefined)) return true;
        for (const member of keys) enqueue({ member }, depth, awaited);
      }
      return false;
    };
    if (isGlobal(expression, 0, exprAt, NOT_AWAITED, false, initialInvocation, from)) return true;
    // Names and functions queued while iterating are visited too.
    for (const { source, depth, isAwaited, invocation } of queue) {
      current = typeof source === "string" ? `v:${source}` : source.member !== undefined ? `m:${source.member}` : source.constructed ?? source.fn;
      if (depth >= MAX_ALIAS_PROOF_DEPTH || spendArgumentFlowWork()) return true;
      if (source.member !== undefined) {
        const { values, getters, isComplete } = memberValues(source.member);
        if (!isComplete) unread.add(current);
        const starts = [...values, ...getters.flatMap(fn => returnsOf(fn).map(({ start }) => start))];
        if (starts.some(valueAt => valueAt < 0 || isGlobal(executable.slice(valueAt, expressionEnd(executable, valueAt)), depth + 1, valueAt, isAwaited))) return true;
        continue;
      }
      if (typeof source !== "string") {
        const isConstructed = Boolean(source.constructed);
        const fn = source.constructed ?? source.fn;
        const { isAsync, isGenerator } = describeFunction(fn);
        if (isGenerator || (isAsync && !isAwaited)) continue;
        const nextInvocation = isConstructed ? invocation : enterFunction(fn, source.call, invocation);
        if (returnsOf(fn).some(({ start, end }) => isGlobal(executable.slice(start, end), depth + 1, start, isAwaited, isConstructed, nextInvocation))) return true;
        continue;
      }
      for (const { at, valueAt, sourceAt, depth: patterns } of variableWrites(source)) {
        const value = sourceAt < 0 ? "" : executable.slice(sourceAt, expressionEnd(executable, sourceAt)).trim();
        // A pattern or a loop gives a value that is not known.
        if ((valueAt < 0 && !isTakenFromLibrary(source, at, value, patterns)) || isGlobal(value, depth + 1, sourceAt, isAwaited, false, invocation)) return true;
      }
      if (isAwaited) {
        const { names, members, uses, isShared } = holdersOf(source);
        const isHeldAt = accessAt => {
          const end = receiverEnd(accessAt);
          const start = identifierRunStart(executable, end - 1);
          const holder = executable.slice(start, end);
          // Which object `this` or the value of another expression is, is not looked at.
          return holder === "" || holder === "this" || (isSpacedMemberName(executable, start) ? members : names).has(holder);
        };
        for (const { accessAt, valueAt } of memberWrites("then")) {
          if (!isHeldAt(accessAt)) continue;
          if (valueAt < 0 || isThenValueGlobal(executable.slice(valueAt, expressionEnd(executable, valueAt)), depth + 1, valueAt)) return true;
        }
        const unknownWrites = new Set(memberWrites(undefined));
        if (memberWrites("__proto__").some(write => !unknownWrites.has(write) && isHeldAt(write.accessAt))) return true;
        const installers = uses.map(thenInstallerOf);
        if (installers.includes("set")) return true;
        if (isAwaited === AWAITED && (isShared || installers.includes("pass"))) passesAwaited = true;
      }
      if (mayBeGlobalVariable(source)) {
        // `window.name = …` sets the variable too.
        for (const { accessAt, valueAt } of memberWrites(source)) {
          if (!isGlobalOwner(accessAt, () => readsFromGlobal(accessAt))) continue;
          if (valueAt < 0 || isGlobal(executable.slice(valueAt, expressionEnd(executable, valueAt)), depth + 1, valueAt, isAwaited)) return true;
        }
        if (mayDefineGlobal(source)) return true;
      }
      for (const entry of parameterScopes(source)) {
        if (spendArgumentFlowWork()) return true;
        const result = argumentsFor(entry.fn, source, entry);
        if (result === null) return true;
        const { given, relayed } = result;
        if (given.some(({ text, from }) => isGlobal(text, depth + 1, -1, isAwaited, false, null, from))) return true;
        if (relayed.some(({ text, from }) => isGlobal(text, depth + 1, -1, Math.max(isAwaited, MAY_BE_AWAITED), false, null, from))) return true;
      }
    }
    return (awaitsOwnObject && passesAwaited) || endsUnread();
  };

  /**
   * Whether `this` may be the global object in a method: unless every use of its name calls it on another object. A
   * call through the `this` of another method has the receivers of that one, which is queued to be looked at once.
   */
  const mayRunOnGlobal = (method, methodName) => {
    // `isStrict` tells that no method on the way turns a missing `this` into the global object.
    const methods = new Map([[method, { name: methodName, depth: 0, isStrict: isStrictFunction(method) }]]);
    // Methods queued while iterating are visited too.
    for (const { name, depth, isStrict } of methods.values()) {
      if (depth >= MAX_ALIAS_PROOF_DEPTH) return true;
      const queueMethod = (owner, name) => {
        const isOwnerStrict = isStrict && isStrictFunction(owner);
        if (!methods.has(owner) || (methods.get(owner).isStrict && !isOwnerStrict)) {
          // A method that was looked at as a strict one comes up again at the end.
          methods.delete(owner);
          methods.set(owner, { name, depth: depth + 1, isStrict: isOwnerStrict });
        }
        return false;
      };
      if (hasUnprovenUse(name, queueMethod, isStrict)) return true;
    }
    return false;
  };

  /**
   * Whether a use of the method `name` may give it the global object. `onMethod` answers for the `this` of a method. A
   * strict method keeps a missing receiver.
   */
  const hasUnprovenUse = (name, onMethod, isStrict) => {
    // A function of the script with the same name is another value than the method.
    const isOwnFunction = !mayHoldUnknownFunction(name) && !mayBeReplaced(name) &&
      new RegExp(String.raw`(?<![\p{ID_Continue}$.])(?:function(?:\s*\*)?|const|let|var)\s+${name.replace(/\$/g, "\\$")}(?!${IDENT_CONT})`, "u").test(executable);
    const isUnprovenUse = ({ at, end, quoted }) => {
      const after = executable.slice(end, end + 256);
      const nameEnd = mentionEnd({ end, quoted });
      const accessAt = quoted ? endBefore(at) - 1 : isSpacedMemberName(executable, at) ? executable.lastIndexOf(".", at) : -1;
      const isMember = quoted ? executable[accessAt] === "[" && nameEnd > end : accessAt >= 0;
      const call = callOfCallee(nameEnd);
      // The header of a method with this name, here or in another object.
      if (!call && !isMember && /^\s*\(/.test(executable.slice(nameEnd, nameEnd + 256))) return false;
      if (!isMember) return quoted || !isOwnFunction;
      if (!call) return true;
      if (call.invoker === "") return readsFromGlobal(accessAt, onMethod);
      // A `this` that comes from a named list belongs to another place.
      if (!call.hasSpread && /^[\s(]*this[\s)]*$/.test(call.receiver)) return isGlobalThis(call.open, onMethod);
      return mayBeGlobal(call.receiver ?? "", isStrict ? -1 : call.open, call.hasSpread ? -1 : call.open, onMethod);
    };
    return mentionsOf(name).some(isUnprovenUse);
  };

  /**
   * Whether the member access at `accessAt` (its dot or opening bracket) may read from the global object: by name,
   * through a chain or a group of it, through an alias, or through `this`.
   */
  const readsFromGlobal = (accessAt, onMethod = mayRunOnGlobal, invocation = null) => {
    let end = receiverEnd(accessAt);
    while (executable[end - 1] === ")") {
      const open = findMatchingOpenParen(executable, end - 1);
      const before = executable.slice(0, Math.max(open, 0)).trimEnd();
      if (open < 0 || (/[\p{ID_Continue}$\]]$/u.test(before) && !isExpressionKeyword(endBefore(open)))) return false;
      const inner = executable.slice(open + 1, end - 1);
      if (!/^\s*[\p{ID_Continue}$]+\s*$/u.test(inner)) return mayBeGlobal(inner, -1, open, onMethod, invocation);
      end = open + 1 + inner.trimEnd().length;
    }
    const start = identifierRunStart(executable, end - 1);
    const name = executable.slice(start, end);
    if (name === "") return false;
    if (isSpacedMemberName(executable, start)) {
      return SELF_NAMES.includes(name) && readsFromGlobal(executable.lastIndexOf(".", start), onMethod, invocation);
    }
    return name === "this" ? isGlobalThis(start, onMethod, invocation) : mayBeGlobal(name, -1, -1, onMethod, invocation);
  };

  const activeReceiverCalls = new Set();
  /** Whether the explicit or implicit receiver of `call` invoking `fn` may be the global object. */
  const isCallReceiverGlobal = (fn, call, onMethod, parentInvocation, thisAt) => {
    const isStrict = isStrictFunction(fn);
    if (call.invoker === "call" || call.invoker === "apply") {
      if (!call.hasSpread && /^[\s(]*this[\s)]*$/.test(call.receiver ?? "")) {
        // `fn` turns a missing `this` that it is given into the global object, unless it is strict.
        return isGlobalThis(call.open, onMethod, parentInvocation, isStrict && thisAt < 0 ? -1 : call.open);
      }
      if (activeReceiverCalls.has(call) || activeReceiverCalls.size >= MAX_ALIAS_PROOF_DEPTH) return true;
      activeReceiverCalls.add(call);
      try {
        return mayBeGlobal(
          call.receiver ?? "",
          isStrict && thisAt < 0 ? -1 : call.open,
          call.hasSpread ? -1 : call.open,
          onMethod,
          parentInvocation
        );
      } finally {
        activeReceiverCalls.delete(call);
      }
    }
    const bracket = executable[call.end - 1] === "]" ? bracketOpen.get(call.end - 1) : undefined;
    const accessAt = bracket ?? (call.isMember ? executable.lastIndexOf(".", call.start) : -1);
    if (accessAt < 0) {
      return !isStrict || thisAt >= 0;
    }
    if (activeReceiverCalls.has(call) || activeReceiverCalls.size >= MAX_ALIAS_PROOF_DEPTH) return true;
    activeReceiverCalls.add(call);
    try {
      const recEnd = receiverEnd(accessAt);
      const recOpen = executable[recEnd - 1] === ")" ? parenOpen.get(recEnd - 1) : undefined;
      if (recOpen !== undefined && calls().has(recOpen)) {
        const recStart = referenceStart(recEnd);
        return recStart < 0 || mayBeGlobal(executable.slice(recStart, recEnd), -1, recStart, onMethod, parentInvocation);
      }
      return readsFromGlobal(accessAt, onMethod, parentInvocation);
    } finally {
      activeReceiverCalls.delete(call);
    }
  };

  // The function that `this` at `pos` belongs to, which an arrow takes from around it, or undefined.
  const thisOwner = pos => scopes.filter(f => f.start < pos && pos < f.end && !/=>\s*$/.test(executable.slice(f.start, f.body))).at(-1);

  let thisOwnersCache = null;
  const readsOwnThis = fn => (thisOwnersCache ??= new Set(mentionsOf("this").map(({ at }) => thisOwner(at)))).has(fn);

  /** Whether `this` at `pos` may be the global object. */
  const isGlobalThis = (pos, onMethod, invocation = null, thisAt = -1) => {
    // A sloppy function called without a receiver gets the global object.
    const owner = thisOwner(pos);
    for (let frame = invocation; frame; frame = frame.parent) {
      if (frame.fn === owner) return isCallReceiverGlobal(frame.fn, frame.call, onMethod, frame.parent, thisAt);
    }
    // A method body starts on the line of its `)`; a block on the next line may follow a call instead.
    if (!owner || executable[owner.start] !== "(" || !/\)[^\S\r\n\u2028\u2029]*$/.test(executable.slice(owner.start, owner.body))) return true;
    const method = /[{,]\s*(?:(async|get|set)\s+)?(?:\*\s*)?(?!function(?![\p{ID_Continue}$]))([\p{ID_Continue}$]+)$/u.exec(executable.slice(0, owner.start).trimEnd());
    if (!method) return true;
    // An accessor always runs on the object it is read from.
    return method[1] !== "get" && method[1] !== "set" && onMethod(owner, method[2]);
  };

  return { mayBeGlobal, readsFromGlobal };
}

/**
 * Where code can reach the global `eval`, by its name or by the string `'eval'` (`quoted`). Methods and object keys
 * called `eval` and members of other objects (`parser.eval(…)`) only share the name.
 */
function evalReferences(executable, rawSource, scopes, isModule = false, segments = []) {
  const references = [];
  if (!rawSource.includes("eval")) return references;
  const tracer = createGlobalObjectTracer(executable, rawSource, scopes, isModule, segments);
  // Whether the braces around `pos` are a pattern that takes its values from the global object: `{ eval: run } = window`.
  const destructuresGlobalObject = pos => {
    let depth = 0;
    let close = pos;
    for (; close < executable.length; close++) {
      if (/[([{]/.test(executable[close])) depth++;
      else if (/[)\]}]/.test(executable[close]) && depth-- === 0) break;
    }
    const equals = /^\s*=(?![=>])/.exec(executable.slice(close + 1));
    const value = close + 1 + (equals?.[0].length ?? 0);
    return equals !== null && tracer.mayBeGlobal(executable.slice(value, expressionEnd(executable, value)), -1, -1, undefined, null, value);
  };
  const add = (index, end, accessAt, quoted) => {
    const after = executable.slice(end);
    if (/^\s*:/.test(after) && /[{,]$/.test(executable.slice(0, index).trimEnd()) && !destructuresGlobalObject(end)) return;
    const args = /^\s*\(/.exec(after);
    const close = args ? findMatchingClose(executable, end + args[0].length - 1, "(", ")") : -1;
    // A call cannot be followed by `{` on the same line.
    if (close >= 0 && /^[^\S\r\n\u2028\u2029]*\{/.test(executable.slice(close + 1))) return;
    if (accessAt >= 0 && !tracer.readsFromGlobal(accessAt)) return;
    references.push({ index, quoted });
  };
  for (const { index } of executable.matchAll(/(?<![\p{ID_Continue}$#])eval(?![\p{ID_Continue}$])/gu)) {
    add(index, index + 4, isSpacedMemberName(executable, index) ? executable.lastIndexOf(".", index) : -1, false);
  }
  for (const m of rawSource.matchAll(/(['"\x60])eval\1/g)) {
    // Inside another string or a comment the quote itself is masked.
    if (executable[m.index] !== m[1]) continue;
    const end = m.index + m[0].length;
    const bracket = executable.slice(0, m.index).trimEnd().length - 1;
    const receiver = executable.slice(0, Math.max(bracket, 0)).trimEnd();
    const receiverStart = identifierRunStart(executable, receiver.length - 1);
    // Only a plain name can be told apart from the global object; any other receiver counts.
    const isNamedMember = executable[bracket] === "[" && /^\s*\]/.test(executable.slice(end)) &&
      receiverStart < receiver.length && !isSpacedMemberName(executable, receiverStart) && !EXPRESSION_KEYWORD_RE.test(receiver);
    add(m.index, end, isNamedMember ? bracket : -1, true);
  }
  return references;
}

/**
 * True when `eval` can give the binding declared at `declIndex` another value at `refIndex`. Code evaluated
 * within the scope of a `let`/`var` (`declPath`) can assign it, also when `eval` is looked up by its name
 * (`window['eval']`, `Reflect.get(window, 'eval')`). A `const` can only be shadowed, by a `var` that a direct
 * eval adds to a function enclosing the reference but not the declaration.
 */
function evalCanRebind({ executable, rawSource, kind, declIndex, declPath, refIndex, scopes, blockPathAt, isModule = false, segments = [] }) {
  const references = evalReferences(executable, rawSource, scopes, isModule, segments);
  if (kind === "const") {
    return references.some(({ index: at, quoted }) =>
      !quoted && scopes.some(f => f.start <= at && at < f.end && f.start <= refIndex && refIndex < f.end &&
        !(f.start <= declIndex && declIndex < f.end))
    );
  }
  return references.some(({ index }) => {
    const path = blockPathAt(index);
    return declPath.every((block, i) => path[i] === block);
  });
}

function findMatchingOpenParen(src, closeParen) {
  let depth = 0;
  for (let k = closeParen; k >= 0; k--) {
    if (src[k] === ")") depth++;
    else if (src[k] === "(" && --depth === 0) return k;
  }
  return -1;
}

function stripOuterParensSpan(src, start = 0, end = src.length, parenClose = null) {
  let lo = start;
  let hi = end;
  while (lo < hi && /\s/.test(src[lo])) lo++;
  while (hi > lo && /\s/.test(src[hi - 1])) hi--;
  if (hi - lo < 2 || src[lo] !== "(" || src[hi - 1] !== ")") return { lo, hi };
  if (parenClose) {
    while (hi - lo >= 2 && src[lo] === "(" && parenClose.get(lo) === hi - 1) {
      lo++;
      hi--;
      while (lo < hi && /\s/.test(src[lo])) lo++;
      while (hi > lo && /\s/.test(src[hi - 1])) hi--;
    }
    return { lo, hi };
  }
  const openPositions = [];
  const closePositions = [];
  const innerBounds = [];
  let l = lo;
  let r = hi;
  while (r - l >= 2 && src[l] === "(" && src[r - 1] === ")") {
    openPositions.push(l);
    closePositions.push(r - 1);
    l++;
    r--;
    while (l < r && /\s/.test(src[l])) l++;
    while (r > l && /\s/.test(src[r - 1])) r--;
    innerBounds.push({ lo: l, hi: r });
  }
  const pairCount = openPositions.length;
  const matched = new Array(pairCount).fill(false);
  const stack = [];
  let nextPair = 0;
  for (let i = openPositions[0]; i <= closePositions[0]; i++) {
    const ch = src[i];
    if (ch === "(") {
      if (nextPair < pairCount && i === openPositions[nextPair]) {
        stack.push(nextPair++);
      } else {
        stack.push(-1);
      }
    } else if (ch === ")") {
      if (stack.length === 0) break;
      const pairIdx = stack.pop();
      if (pairIdx >= 0) {
        if (i === closePositions[pairIdx]) {
          matched[pairIdx] = true;
        } else if (pairIdx === 0) {
          return { lo, hi };
        }
      }
    }
  }
  let stripped = 0;
  while (stripped < pairCount && matched[stripped]) stripped++;
  return stripped > 0 ? innerBounds[stripped - 1] : { lo, hi };
}

function countOpeningParens(text) {
  return (text.match(/\(/g) ?? []).length;
}

function countClosingParens(text) {
  return (text.match(/\)/g) ?? []).length;
}

function findEnclosingOpenParen(src, index, closeCount) {
  if (closeCount === 0) return index;
  let i = index - 1;
  let opens = 0;
  let outerOpen = -1;
  while (i >= 0 && opens < closeCount) {
    if (/\s/.test(src[i])) { i--; continue; }
    if (src[i] === "(") { outerOpen = i; opens++; i--; continue; }
    return -1;
  }
  return opens === closeCount ? outerOpen : -1;
}

function isForOfHeaderDelimiter(executable, wordIndex) {
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  let openParen = -1;
  for (let k = wordIndex - 1; k >= 0; k--) {
    const ch = executable[k];
    if (ch === ")") paren++;
    else if (ch === "]") bracket++;
    else if (ch === "}") brace++;
    else if (ch === "(") {
      if (paren === 0 && bracket === 0 && brace === 0) {
        openParen = k;
        break;
      }
      if (paren > 0) paren--;
      else return false;
    } else if (ch === "[") {
      if (bracket > 0) bracket--;
      else return false;
    } else if (ch === "{") {
      if (brace > 0) brace--;
      else return false;
    } else if (paren === 0 && bracket === 0 && brace === 0 && /[;,?:=+\-*/%&|^<>!~]/.test(ch)) {
      return false;
    }
  }
  if (openParen < 0) return false;
  if (!/(?<![\p{ID_Continue}$.])for(?:\s+await)?$/u.test(executable.slice(0, openParen).trimEnd())) return false;
  const lhs = executable.slice(openParen + 1, wordIndex).trim();
  return lhs !== "" && !/^(?:var|let|const)$/.test(lhs);
}

function isPostfixUpdateOp(executable, opIndex) {
  if (opIndex > 0 && executable[opIndex - 1] === executable[opIndex]) return true;
  let j = opIndex - 1;
  while (j >= 0 && /\s/.test(executable[j])) {
    if (/[\r\n\u2028\u2029]/.test(executable[j])) return false;
    j--;
  }
  if (j < 0) return false;
  const prevCh = executable[j];
  if (prevCh === "]") return true;
  if (prevCh === ")") {
    const open = findMatchingOpenParen(executable, j);
    if (open < 0) return false;
    return !/(?<![\p{ID_Continue}$.])(?:if|while|for(?:\s+await)?|with|switch|catch)$/u.test(executable.slice(0, open).trimEnd());
  }
  if (JS_IDENT_CONT_END_RE.test(prevCh) || prevCh === "}") {
    const prevWord = /(?<![\p{ID_Continue}$\u200C\u200D])(?:[\p{ID_Start}$_]|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\})(?:[\p{ID_Continue}$\u200C\u200D]|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\})*$/u.exec(executable.slice(0, j + 1));
    if (!prevWord) return false;
    if (/\.\s*$/.test(executable.slice(0, prevWord.index))) return true;
    if (prevWord[0] === "of" && isForOfHeaderDelimiter(executable, prevWord.index)) return false;
    return !/^(?:return|throw|case|default|else|do|typeof|void|delete|in|instanceof|new|await|yield)$/.test(prevWord[0]);
  }
  return false;
}

function findTopLevelForInOfKeyword(header) {
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  for (let k = 0; k < header.length; k++) {
    const ch = header[k];
    if (ch === "(") paren++;
    else if (ch === ")") { if (paren > 0) paren--; }
    else if (ch === "[") bracket++;
    else if (ch === "]") { if (bracket > 0) bracket--; }
    else if (ch === "{") brace++;
    else if (ch === "}") { if (brace > 0) brace--; }
    else if (paren === 0 && bracket === 0 && brace === 0) {
      if (ch === ";") return -1;
      if (
        (ch === "o" || ch === "i") &&
        (header.startsWith("of", k) || header.startsWith("in", k)) &&
        (k === 0 || !/[\w$.]/.test(header[k - 1])) &&
        (k + 2 >= header.length || !/[\w$]/.test(header[k + 2]))
      ) {
        const before = header.slice(0, k).trimEnd();
        if (before !== "" && !/\.\s*$/.test(before) && !/^(?:var|let|const)$/.test(before)) {
          return k;
        }
      }
    }
  }
  return -1;
}

function collectDeclaredBindings(src, startIndex, stopAtOfIn = false, stopAtNewline = !stopAtOfIn) {
  const bindings = [];
  let depth = 0;
  let inInitDepth = -1;
  let sawBinding = false;
  let k = startIndex;
  while (k < src.length) {
    const ch = src[k];
    if (depth === 0 && (ch === ";" || ch === "}")) break;
    if (depth === 0 && stopAtNewline && (ch === "\n" || ch === "\r")) {
      const beforeNl = src.slice(startIndex, k).trimEnd();
      const afterNl = src.slice(k + 1);
      if (inInitDepth >= 0) {
        const endsWithCont =
          /(?:(?<!\+)\+|(?<!-)-|[*/%<>=&|^?:!~.,]|(?<![\p{ID_Continue}$.])(?:in|instanceof|typeof|void|delete|new|await|yield))$/u.test(beforeNl);
        const nextCont =
          /^\s*(?:[([`.*\/%<>=&|^?:,]|!=|\+(?!\+)|-(?!-)|(?:in|instanceof)(?![\p{ID_Continue}$]))/u.test(afterNl);
        if (!endsWithCont && !nextCont) break;
      } else if (sawBinding && !/^\s*(?:,|=(?![=>]))/.test(afterNl) && !/[=,]\s*$/.test(beforeNl)) {
        break;
      }
    }
    if (inInitDepth < 0 && ch === "[") {
      let bDepth = 0;
      let closeBracket = -1;
      for (let j = k; j < src.length; j++) {
        if (src[j] === "[") bDepth++;
        else if (src[j] === "]" && --bDepth === 0) { closeBracket = j; break; }
      }
      if (closeBracket >= 0 && /^\s*:/.test(src.slice(closeBracket + 1))) {
        k = closeBracket + 1;
        continue;
      }
    }
    if ("([{".includes(ch)) {
      depth++;
    } else if (")]}".includes(ch)) {
      if (depth === 0) break;
      depth--;
      if (inInitDepth >= 0 && depth < inInitDepth) inInitDepth = -1;
      if (depth === 0 && inInitDepth < 0) sawBinding = true;
    } else if (inInitDepth < 0 && ch === "=" && src[k + 1] !== "=" && src[k + 1] !== ">") {
      inInitDepth = depth;
    } else if (ch === ",") {
      if (inInitDepth === depth) inInitDepth = -1;
      if (depth === 0) sawBinding = false;
    } else if (inInitDepth < 0) {
      JS_IDENT_STICKY_RE.lastIndex = k;
      const idm = JS_IDENT_STICKY_RE.exec(src);
      if (
        idm &&
        !JS_IDENT_CONT_END_RE.test(src.slice(Math.max(0, k - 2), k)) &&
        !(src[k - 1] === "." && src.slice(Math.max(0, k - 3), k) !== "...")
      ) {
        const ident = idm[0];
        const afterIdent = k + ident.length;
        if (stopAtOfIn && depth === 0 && sawBinding && (ident === "in" || ident === "of")) break;
        const isPropKey = depth > 0 && /^\s*:/.test(src.slice(afterIdent));
        if (!isPropKey) {
          bindings.push({ name: ident, pos: k, inPattern: depth > 0 });
          if (depth === 0) sawBinding = true;
        }
        k = afterIdent;
        continue;
      }
    }
    k++;
  }
  return bindings;
}

function isSwitchClauseColonAt(src, colonPos) {
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  let enclosingBrace = -1;
  for (let k = colonPos - 1; k >= 0; k--) {
    const ch = src[k];
    if (ch === ")") paren++;
    else if (ch === "(") { if (paren === 0) return false; paren--; }
    else if (ch === "]") bracket++;
    else if (ch === "[") { if (bracket === 0) return false; bracket--; }
    else if (ch === "}") brace++;
    else if (ch === "{") {
      if (brace === 0) { enclosingBrace = k; break; }
      brace--;
    }
  }
  if (enclosingBrace < 0) return false;
  const beforeBrace = src.slice(0, enclosingBrace).trimEnd();
  if (!beforeBrace.endsWith(")")) return false;
  const headOpen = findMatchingOpenParen(src, beforeBrace.length - 1);
  if (headOpen < 0 || !/(?<![\p{ID_Continue}$.])switch$/u.test(src.slice(0, headOpen).trimEnd())) return false;
  let depth = 0;
  let inClauseHead = false;
  let ternary = 0;
  for (let k = enclosingBrace + 1; k <= colonPos; k++) {
    const ch = src[k];
    if (ch === "(" || ch === "[" || ch === "{") { depth++; continue; }
    if (ch === ")" || ch === "]" || ch === "}") { if (depth > 0) depth--; continue; }
    if (depth !== 0) continue;
    if (!inClauseHead && !/[\w$.]/.test(src[k - 1] ?? "") && !/\.\s*$/.test(src.slice(enclosingBrace + 1, k))) {
      if (/^case(?![\w$])/.test(src.slice(k))) {
        inClauseHead = true;
        ternary = 0;
        k += 3;
        continue;
      }
      if (/^default(?![\w$])\s*:/.test(src.slice(k))) {
        inClauseHead = true;
        ternary = 0;
        k += 6;
        continue;
      }
    }
    if (ch === "?") {
      const nextCh = src[k + 1];
      if (nextCh === "?") { k++; continue; }
      if (nextCh === "." && !/\d/.test(src[k + 2] ?? "")) { k++; continue; }
      if (inClauseHead) ternary++;
    } else if (ch === ":") {
      if (inClauseHead) {
        if (ternary > 0) ternary--;
        else {
          if (k === colonPos) return true;
          inClauseHead = false;
        }
      }
    }
  }
  return false;
}

function isLetBracketDeclarationPosition(src, kwIndex) {
  if (/(?<![\p{ID_Continue}$.])for(?:\s+await)?\s*\(\s*$/u.test(src.slice(0, kwIndex))) {
    return true;
  }
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  for (let k = kwIndex - 1; k >= 0; k--) {
    const ch = src[k];
    if (ch === ")") paren++;
    else if (ch === "(") {
      if (paren === 0 && bracket === 0 && brace === 0) return false;
      if (paren > 0) paren--;
    } else if (ch === "]") bracket++;
    else if (ch === "[") {
      if (paren === 0 && bracket === 0 && brace === 0) return false;
      if (bracket > 0) bracket--;
    } else if (ch === "}") brace++;
    else if (ch === "{") {
      if (paren === 0 && bracket === 0 && brace === 0) break;
      if (brace > 0) brace--;
    }
  }
  const rawBefore = src.slice(0, kwIndex);
  const before = rawBefore.trimEnd();
  if (before === "" || /[;{}]$/.test(before) || /(?<![\p{ID_Continue}$.])export$/u.test(before)) {
    return true;
  }
  if (before.endsWith(":") && isSwitchClauseColonAt(src, before.length - 1)) {
    return true;
  }
  if (/[\r\n\u2028\u2029]/.test(rawBefore.slice(before.length))) {
    if (/(?:(?<!\+)\+|(?<!-)-|[([,?=+\-*/%&|^!~<>:.]|(?<![\p{ID_Continue}$.])(?:typeof|void|delete|in|instanceof|new|await|yield|else|do))$/u.test(before)) {
      return false;
    }
    if (before.endsWith(")")) {
      const openParen = findMatchingOpenParen(src, before.length - 1);
      if (openParen >= 0 && /(?<![\p{ID_Continue}$.])(?:if|for(?:\s+await)?|while|with)$/u.test(src.slice(0, openParen).trimEnd())) {
        return false;
      }
    }
    return true;
  }
  return false;
}

function* matchDeclarationKeywords(src, includeImport = false) {
  const re = includeImport
    ? /(?<![\p{ID_Continue}$])(var|let|const|function(?:\s*\*)?|class|import)(?![\p{ID_Continue}$])/gu
    : /(?<![\p{ID_Continue}$])(var|let|const|function(?:\s*\*)?|class)(?![\p{ID_Continue}$])/gu;
  for (const kw of src.matchAll(re)) {
    if (/\.\s*$/.test(src.slice(0, kw.index))) continue;
    const after = src.slice(kw.index + kw[0].length);
    if (/^\s*:/.test(after)) continue;
    if ((kw[1] === "var" || kw[1] === "let" || kw[1] === "const") && !/^(?:\s+[\p{ID_Start}$_]|\s*[\[{])/u.test(after)) continue;
    if (kw[1] === "let" && /^\s*\[/.test(after) && !isLetBracketDeclarationPosition(src, kw.index)) continue;
    if (kw[1] === "import" && /^\s*[(.=]/.test(after)) continue;
    yield kw;
  }
}

function isDeclarationPosition(src, kwIndex) {
  const rawBefore = src.slice(0, kwIndex).replace(/(?<![\p{ID_Continue}$])async[ \t]*$/u, "");
  const before = rawBefore.trimEnd();
  if (before === "" || /[;{}]$/.test(before) || /(?<![\p{ID_Continue}$.])export(?:\s+default)?$/u.test(before)) {
    return true;
  }
  if (/(?<![\p{ID_Continue}$.])(?:else|do)$/u.test(before)) return true;
  if (before.endsWith(")")) {
    const openParen = findMatchingOpenParen(src, before.length - 1);
    if (openParen >= 0 && /(?<![\p{ID_Continue}$.])(?:if|for(?:\s+await)?|while|with)$/u.test(src.slice(0, openParen).trimEnd())) {
      return true;
    }
  }
  if (/[\r\n\u2028\u2029]/.test(rawBefore.slice(before.length))) {
    if (/(?:(?<!\+)\+|(?<!-)-|[([,?=+\-*/%&|^!~<>:.]|(?<![\p{ID_Continue}$.])(?:typeof|void|delete|in|instanceof|new|await|yield))$/u.test(before)) {
      return false;
    }
    return true;
  }
  return false;
}

function functionHeaderBindsName(src, enc, name) {
  if (enc.name === name && !isDeclarationPosition(src, enc.start)) {
    return true;
  }
  const head = src.slice(enc.start, enc.body);
  const closeParen = head.lastIndexOf(")");
  if (closeParen >= 0) {
    const openParen = findMatchingOpenParen(head, closeParen);
    if (openParen >= 0) {
      return collectDeclaredBindings(head.slice(openParen + 1, closeParen), 0, false, false).some(b => b.name === name);
    }
  }
  const singleParam = /^\s*([\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*)\s*=>/u.exec(head);
  return singleParam !== null && singleParam[1] === name;
}

function findEnclosingExprArrowBodyStart(executable, searchStart, refIndex, name) {
  if (searchStart >= refIndex) return -1;
  let matchedBodyStart = -1;
  for (const am of executable.slice(searchStart, refIndex).matchAll(/=>\s*(?!\{)/g)) {
    const arrowAbs = searchStart + am.index;
    let pEnd = arrowAbs - 1;
    while (pEnd >= searchStart && /\s/.test(executable[pEnd])) pEnd--;
    if (pEnd < searchStart) continue;
    let paramsText = "";
    if (executable[pEnd] === ")") {
      const pOpen = findMatchingOpenParen(executable, pEnd);
      if (pOpen < searchStart) continue;
      paramsText = executable.slice(pOpen + 1, pEnd);
    } else {
      const pStart = Math.max(identifierRunStart(executable, pEnd), searchStart);
      if (pStart > pEnd) continue;
      paramsText = executable.slice(pStart, pEnd + 1);
    }
    if (!collectDeclaredBindings(paramsText, 0, false, false).some(b => b.name === name)) continue;
    const bodyStart = arrowAbs + am[0].length;
    let depth = 0;
    let closed = false;
    for (let k = bodyStart; k < refIndex; k++) {
      const ch = executable[k];
      if (ch === "(" || ch === "[" || ch === "{") depth++;
      else if (ch === ")" || ch === "]" || ch === "}") {
        if (depth === 0) { closed = true; break; }
        depth--;
      } else if (depth === 0 && (ch === ";" || ch === ",")) {
        closed = true;
        break;
      } else if (depth === 0 && (ch === "\r" || ch === "\n" || ch === "\u2028" || ch === "\u2029")) {
        const bodyBefore = executable.slice(bodyStart, k).trimEnd();
        if (bodyBefore === "") continue;
        if (/(?:(?<!\+)\+|(?<!-)-|[*/%<>=&|^?:!~.]|\b(?:in|instanceof|typeof|void|delete|new|await|yield))$/.test(bodyBefore)) continue;
        if (/^\s*(?:[([`.*\/%<>=&|^?:]|!=|\+(?!\+)|-(?!-)|\b(?:in|instanceof)\b)/.test(executable.slice(k + 1))) continue;
        closed = true;
        break;
      }
    }
    if (!closed) matchedBodyStart = bodyStart;
  }
  return matchedBodyStart;
}

function catchHeaderBindsName(beforeBlock, name, delimiters = null) {
  const trimmed = beforeBlock.trimEnd();
  if (!trimmed.endsWith(")")) return false;
  const closeParen = trimmed.length - 1;
  const openParen = delimiters?.parenOpen?.get(closeParen) ?? findMatchingOpenParen(trimmed, closeParen);
  if (openParen < 0) return false;
  const beforeParen = trimmed.slice(0, openParen).trimEnd();
  const catchHead = /(?<![\p{ID_Continue}$.])catch$/u.exec(beforeParen);
  if (!catchHead || /\.\s*$/.test(beforeParen.slice(0, catchHead.index))) return false;
  const header = trimmed.slice(openParen + 1, closeParen);
  return collectDeclaredBindings(header, 0, false, false).some(b => b.name === name);
}

function forHeaderDeclares(beforeBlock, bindingName, allowVar = false) {
  const trimmed = beforeBlock.trimEnd();
  if (!trimmed.endsWith(")")) return false;
  const openParen = findMatchingOpenParen(trimmed, trimmed.length - 1);
  if (openParen < 0 || !/(?<![\w$.])for(?:\s+await)?$/.test(trimmed.slice(0, openParen).trimEnd())) return false;
  const header = trimmed.slice(openParen + 1, trimmed.length - 1);
  const kwMatch = (allowVar ? /^\s*(?:var|let|const)\b/ : /^\s*(?:let|const)\b/).exec(header);
  if (!kwMatch) return false;
  return collectDeclaredBindings(header, kwMatch[0].length, true).some(b => b.name === bindingName);
}

function collectWithStatements(executable, functionBodySet, blockPathAt, delimiters = null) {
  if (!/(?<![\p{ID_Continue}$.])with(?![\p{ID_Continue}$])\s*\(/u.test(executable)) return [];
  const results = [];
  for (const m of executable.matchAll(/(?<![\p{ID_Continue}$.])with(?![\p{ID_Continue}$])\s*\(/gu)) {
    if (/\.\s*$/.test(executable.slice(0, m.index))) continue;
    const openParen = m.index + m[0].length - 1;
    const closeParen = delimiters?.parenClose?.get(openParen) ?? findMatchingClose(executable, openParen, "(", ")");
    if (closeParen < 0) continue;
    let bodyStart = closeParen + 1;
    while (bodyStart < executable.length && /\s/.test(executable[bodyStart])) bodyStart++;
    if (bodyStart >= executable.length) continue;
    if (executable[bodyStart] === "{" && functionBodySet.has(bodyStart)) continue;
    let bodyEnd;
    if (executable[bodyStart] === "{") {
      const closeBrace = delimiters?.braceClose?.get(bodyStart) ?? findMatchingClose(executable, bodyStart, "{", "}");
      bodyEnd = closeBrace >= 0 ? closeBrace + 1 : executable.length;
    } else {
      bodyEnd = findStatementEnd(executable, bodyStart);
    }
    results.push({ start: m.index, bodyStart, end: bodyEnd, outerPath: blockPathAt(m.index) });
  }
  return results;
}

function findMatchingClose(src, openIdx, openCh, closeCh) {
  let depth = 0;
  for (let k = openIdx; k < src.length; k++) {
    if (src[k] === openCh) depth++;
    else if (src[k] === closeCh && --depth === 0) return k;
  }
  return -1;
}

function findStatementEnd(src, start, maxDepth = 64) {
  let k = start;
  while (k < src.length && /\s/.test(src[k])) k++;
  if (k >= src.length || maxDepth <= 0) return src.length;
  if (src[k] === "{") {
    const closeBrace = findMatchingClose(src, k, "{", "}");
    return closeBrace >= 0 ? closeBrace + 1 : src.length;
  }
  if (src[k] === ";") return k + 1;
  const tail = src.slice(k);
  const labelMatch = /^((?:[\p{ID_Start}$_]|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\})(?:[\p{ID_Continue}$\u200C\u200D]|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\})*)\s*:(?!:)/u.exec(tail);
  if (labelMatch && labelMatch[1] !== "default" && labelMatch[1] !== "case") {
    return findStatementEnd(src, k + labelMatch[0].length, maxDepth - 1);
  }
  const ifMatch = /^if(?![\p{ID_Continue}$])\s*\(/u.exec(tail);
  if (ifMatch) {
    const closeParen = findMatchingClose(src, k + ifMatch[0].length - 1, "(", ")");
    if (closeParen < 0) return src.length;
    let end = findStatementEnd(src, closeParen + 1, maxDepth - 1);
    const elseMatch = /^\s*else(?![\p{ID_Continue}$])/u.exec(src.slice(end));
    if (elseMatch) {
      end = findStatementEnd(src, end + elseMatch[0].length, maxDepth - 1);
    }
    return end;
  }
  const headMatch = /^(?:for(?:\s+await)?|while|with)(?![\p{ID_Continue}$])\s*\(/u.exec(tail);
  if (headMatch) {
    const closeParen = findMatchingClose(src, k + headMatch[0].length - 1, "(", ")");
    if (closeParen < 0) return src.length;
    return findStatementEnd(src, closeParen + 1, maxDepth - 1);
  }
  const doMatch = /^do(?![\p{ID_Continue}$])/u.exec(tail);
  if (doMatch) {
    const bodyEnd = findStatementEnd(src, k + 2, maxDepth - 1);
    const whileMatch = /^\s*while(?![\p{ID_Continue}$])\s*\(/u.exec(src.slice(bodyEnd));
    if (!whileMatch) return bodyEnd;
    const closeParen = findMatchingClose(src, bodyEnd + whileMatch[0].length - 1, "(", ")");
    if (closeParen < 0) return src.length;
    const semi = /^[ \t]*;/.exec(src.slice(closeParen + 1));
    return closeParen + 1 + (semi ? semi[0].length : 0);
  }
  const tryMatch = /^try(?![\p{ID_Continue}$])\s*\{/u.exec(tail);
  if (tryMatch) {
    let end = findStatementEnd(src, k + tryMatch[0].length - 1, maxDepth - 1);
    const catchMatch = /^\s*catch(?![\p{ID_Continue}$])/u.exec(src.slice(end));
    if (catchMatch) {
      let cPos = end + catchMatch[0].length;
      while (cPos < src.length && /\s/.test(src[cPos])) cPos++;
      if (src[cPos] === "(") {
        const cp = findMatchingClose(src, cPos, "(", ")");
        if (cp < 0) return src.length;
        cPos = cp + 1;
      }
      end = findStatementEnd(src, cPos, maxDepth - 1);
    }
    const finallyMatch = /^\s*finally(?![\p{ID_Continue}$])\s*\{/u.exec(src.slice(end));
    if (finallyMatch) {
      end = findStatementEnd(src, end + finallyMatch[0].length - 1, maxDepth - 1);
    }
    return end;
  }
  const switchMatch = /^switch(?![\p{ID_Continue}$])\s*\(/u.exec(tail);
  if (switchMatch) {
    const closeParen = findMatchingClose(src, k + switchMatch[0].length - 1, "(", ")");
    if (closeParen < 0) return src.length;
    return findStatementEnd(src, closeParen + 1, maxDepth - 1);
  }
  const isBraceEndedDecl = /^(?:async\s+)?function(?:\s*\*)?(?![\p{ID_Continue}$])|^class(?![\p{ID_Continue}$])/u.test(tail);
  let p = 0, br = 0, bc = 0;
  let sawToken = false;
  for (let j = k; j < src.length; j++) {
    const ch = src[j];
    if (ch === "(") { p++; sawToken = true; }
    else if (ch === ")") { if (p === 0) return j; p--; }
    else if (ch === "[") { br++; sawToken = true; }
    else if (ch === "]") { if (br === 0) return j; br--; }
    else if (ch === "{") { bc++; sawToken = true; }
    else if (ch === "}") {
      if (bc === 0) return j;
      bc--;
      if (isBraceEndedDecl && p === 0 && br === 0 && bc === 0) return j + 1;
    } else if (p === 0 && br === 0 && bc === 0) {
      if (ch === ";") {
        return j + 1;
      } else if ((ch === "\r" || ch === "\n" || ch === "\u2028" || ch === "\u2029") && sawToken) {
        const beforeNl = src.slice(k, j).trimEnd();
        if (
          beforeNl === "return" ||
          beforeNl === "debugger" ||
          /^(?:break|continue)(?:\s+(?:[\p{ID_Start}$_]|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\})(?:[\p{ID_Continue}$\u200C\u200D]|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\})*)?$/u.test(beforeNl)
        ) {
          return j;
        }
        const afterNl = src.slice(j + 1);
        const endsWithCont =
          /(?:(?<!\+)\+|(?<!-)-|[*/%<>=&|^?:!~.,]|\b(?:in|instanceof|typeof|void|delete|new|await))$/.test(beforeNl);
        const nextCont = /^\s*(?:[([`.*\/%<>=&|^?:]|!=|\+(?!\+)|-(?!-)|\b(?:in|instanceof)\b)/.test(afterNl);
        if (!endsWithCont && !nextCont) return j;
      } else if (!/\s/.test(ch)) {
        sawToken = true;
      }
    }
  }
  return src.length;
}

function findForLoopExtent(src, forStart) {
  const head = /^for(?:\s+await)?\s*\(/.exec(src.slice(forStart));
  if (!head) return null;
  const openParen = forStart + head[0].length - 1;
  const closeParen = findMatchingClose(src, openParen, "(", ")");
  if (closeParen < 0) return null;
  let bodyStart = closeParen + 1;
  while (bodyStart < src.length && /\s/.test(src[bodyStart])) bodyStart++;
  if (bodyStart >= src.length) return { openParen, closeParen, bodyStart, end: src.length };
  return { openParen, closeParen, bodyStart, end: findStatementEnd(src, bodyStart) };
}

/**
 * Tests whether a scheduler handle is cancelled by the matching cancel API.
 * @param {string} executable - Comment- and string-masked script source.
 * @param {string} handle - The identifier holding the scheduler return value.
 * @param {string} scheduler - The scheduling function name.
 * @param {(name: string) => boolean} [isUnshadowed] - Predicate verifying a global binding is unshadowed.
 * @param {number} [handleIndex] - Offset of the handle in the assignment that stores the scheduler result.
 * @return {boolean | "unresolved"} True for a cancel call proven to target the timer, "unresolved" when a
 *   cancel call may target it (reassigned handle or a non-trivial argument), false otherwise; microtasks are never cancellable.
 */
function cancelsSchedulerHandle(executable, handle, scheduler, isUnshadowed = () => true, handleIndex = -1, callbackRange = null, literalSource = "", isModule = false, segments = []) {
  const cancel = { setTimeout: "clearTimeout|clearInterval", setInterval: "clearInterval|clearTimeout", requestAnimationFrame: "cancelAnimationFrame" }[scheduler];
  if (!cancel || handle === undefined) return false;
  const classRanges = classBodyRanges(executable);
  const blockPathAt = pos => {
    const stack = [];
    for (let k = 0; k < pos; k++) {
      if (executable[k] === "{") stack.push(k);
      else if (executable[k] === "}") stack.pop();
    }
    return stack;
  };
  const isPathPrefix = (prefix, full) =>
    prefix.length <= full.length && prefix.every((b, idx) => full[idx] === b);
  const fns = functionBodies(executable);
  const lps = loopExtents(executable);
  const isStrictAt = (pos, rawPath) => {
    if (isModule) return true;
    if (classRanges.some(c => c.open < pos && pos < c.end)) return true;
    const seg = segments.find(s => s.start <= pos && pos <= s.end);
    const segStart = seg ? seg.start : 0;
    const segEnd = seg ? seg.end : literalSource.length;
    if (hasUseStrictDirective(literalSource, segStart, segEnd)) return true;
    if (fns.some(f => f.body < pos && pos < f.end && hasUseStrictDirective(literalSource, f.body + 1, f.end - 1))) {
      return true;
    }
    for (const b of rawPath) {
      const before = executable.slice(0, b).trimEnd();
      if (!before.endsWith(")")) continue;
      const openParen = findMatchingOpenParen(executable, before.length - 1);
      if (openParen < 0) continue;
      const beforeParen = executable.slice(0, openParen).trimEnd();
      if (/(?<![\p{ID_Continue}$.])(?:if|while|for(?:\s+await)?|with|switch|catch)$/u.test(beforeParen)) continue;
      const closeBrace = findMatchingClose(executable, b, "{", "}");
      if (closeBrace > b && hasUseStrictDirective(literalSource, b + 1, closeBrace)) return true;
    }
    return false;
  };
  const resolveBindingKey = (name, at) => {
    if (at < 0) return `${name}@`;
    const esc = name.replace(/\$/g, "\\$");
    const nameRe = new RegExp(`(?<![\\w$.])${esc}(?![\\w$])`);
    const refPath = blockPathAt(at);
    let bestDepth = -1;
    let bestForStart = -1;
    let bestScope = "";
    const consider = (scopePath, scopeKey = scopePath.join(","), depth = scopePath.length, forStart = -1) => {
      if (!isPathPrefix(scopePath, refPath)) return;
      if (depth > bestDepth || (depth === bestDepth && forStart > bestForStart)) {
        bestDepth = depth;
        bestForStart = forStart;
        bestScope = scopeKey;
      }
    };
    for (const enc of fns) {
      if (enc.body < at && at < enc.end && functionHeaderBindsName(executable, enc, name)) {
        consider(blockPathAt(enc.body + 1));
      } else if (
        enc.name === name &&
        enc.start < at &&
        at < enc.end &&
        !isDeclarationPosition(executable, enc.start)
      ) {
        const fnOuterPath = blockPathAt(enc.start);
        consider(fnOuterPath, `fnexpr:${enc.start}`, fnOuterPath.length + 0.5, enc.start);
      }
    }
    for (let idx = 0; idx < refPath.length; idx++) {
      const beforeBlock = executable.slice(0, refPath[idx]);
      if (catchHeaderBindsName(beforeBlock, name)) {
        consider(refPath.slice(0, idx + 1));
      }
    }
    for (const kw of matchDeclarationKeywords(executable, false)) {
      const kind = kw[1];
      const afterKw = kw.index + kw[0].length;
      if (kind.startsWith("function") || kind === "class") {
        const idMatch = /^\s+((?:[\p{ID_Start}$_]|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\})(?:[\p{ID_Continue}$\u200C\u200D]|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\})*)/u.exec(executable.slice(afterKw));
        if (!idMatch || idMatch[1] !== name) continue;
        if (!isDeclarationPosition(executable, kw.index)) continue;
        const rawPath = blockPathAt(kw.index);
        if (kind.startsWith("function")) {
          if (isStrictAt(kw.index, rawPath)) {
            consider(rawPath);
          } else {
            const encFn = fns.filter(f => f.body < kw.index && kw.index < f.end).at(-1);
            consider(encFn ? rawPath.slice(0, rawPath.indexOf(encFn.body) + 1) : []);
          }
        } else {
          consider(rawPath);
        }
        continue;
      }
      const forHeadMatch = /(?<![\w$.])for(?:\s+await)?\s*\(\s*$/.exec(executable.slice(0, kw.index));
      const forHead = (kind === "let" || kind === "const") ? forHeadMatch : null;
      const bindings = collectDeclaredBindings(executable, afterKw, forHeadMatch !== null);
      if (bindings.some(b => b.name === name)) {
        const rawPath = blockPathAt(kw.index);
        if (forHead !== null) {
          const ext = findForLoopExtent(executable, forHead.index);
          if (ext && ext.openParen < at && at < ext.end) {
            const forOuterPath = blockPathAt(forHead.index);
            consider(forOuterPath, `for:${forHead.index}`, forOuterPath.length + 0.5, forHead.index);
          }
        } else if (kind === "var") {
          const encFn = fns.filter(f => f.body < kw.index && kw.index < f.end).at(-1);
          consider(encFn ? rawPath.slice(0, rawPath.indexOf(encFn.body) + 1) : []);
        } else {
          consider(rawPath);
        }
      }
    }
    // Check enclosing expression-bodied arrow function parameters.
    const arrowBodyStart = findEnclosingExprArrowBodyStart(executable, refPath.at(-1) ?? 0, at, name);
    if (arrowBodyStart >= 0) return `${name}@arrow:${arrowBodyStart}`;
    return `${name}@${bestScope}`;
  };
  const isReassigned = (name, allowedIndex, scopeKey) => {
    const esc = name.replace(/\$/g, "\\$");
    const postWriteRe = new RegExp(
      String.raw`(?<![\w$.])${esc}((?:\s*\))*)(\s*)(?:=(?!=|>)|(?:\*\*|&&|\|\||\?\?|<<|>>>?|[-+*/%&|^])=|(\+\+|--))`,
      "g"
    );
    for (const w of executable.matchAll(postWriteRe)) {
      const at = w.index;
      if (at === allowedIndex || /\.\s*$/.test(executable.slice(0, at))) continue;
      if (w[3] && /[\r\n\u2028\u2029]/.test(w[2])) continue;
      const closeCount = countClosingParens(w[1]);
      const outerOpen = findEnclosingOpenParen(executable, at, closeCount);
      if (outerOpen < 0) continue;
      if (
        closeCount > 0 &&
        /(?<![\p{ID_Continue}$.])(?:if|while|for(?:\s+await)?|with|switch|catch)$/u.test(executable.slice(0, outerOpen).trimEnd())
      ) {
        continue;
      }
      if (resolveBindingKey(name, at) === scopeKey) return true;
    }
    const preWriteRe = new RegExp(
      String.raw`(?:\+\+|--)\s*((?:\(\s*)*)${esc}(?![\w$])`,
      "g"
    );
    for (const w of executable.matchAll(preWriteRe)) {
      if (isPostfixUpdateOp(executable, w.index)) continue;
      const openCount = countOpeningParens(w[1]);
      const at = w.index + w[0].length - name.length;
      if (at === allowedIndex || /\.\s*$/.test(executable.slice(0, at))) continue;
      let afterTarget = at + name.length;
      let closed = 0;
      while (closed < openCount) {
        while (afterTarget < executable.length && /\s/.test(executable[afterTarget])) afterTarget++;
        if (executable[afterTarget] !== ")") break;
        closed++;
        afterTarget++;
      }
      if (closed !== openCount) continue;
      if (/^\s*(?:\.(?!\d)|\[|\?\.(?!\d))/.test(executable.slice(afterTarget))) continue;
      if (resolveBindingKey(name, at) === scopeKey) return true;
    }
    const forTargetRe = new RegExp(
      String.raw`((?<![\w$.])for(?:\s+await)?\s*\(\s*(?:(?:var|let|const)\s+)?((?:\(\s*)*))${esc}((?:\s*\))*)(?:(?<=\))\s*|\s+)(?:of|in)\b`,
      "g"
    );
    for (const w of executable.matchAll(forTargetRe)) {
      if (countOpeningParens(w[2]) !== countClosingParens(w[3])) continue;
      const at = w.index + w[1].length;
      if (at === allowedIndex || /\.\s*$/.test(executable.slice(0, at))) continue;
      if (resolveBindingKey(name, at) === scopeKey) return true;
    }
    return false;
  };
  const rootKey = resolveBindingKey(handle, handleIndex);
  // Any write other than the scheduler assignment means a cancel call may see a different value.
  const reassigned = isReassigned(handle, handleIndex, rootKey);
  // Track aliases (e.g. `const alias = id;` or reassigned `alias = id;`) with their copy position
  // and whether another write exists, so clears that may still hold the scheduled ID stay unresolved.
  const isTopLevelStraightLine = idx =>
    !fns.some(fn => fn.body < idx && idx < fn.end) &&
    !lps.some(lp => lp.start < idx && idx < lp.end);
  const isStraightLineBefore = (clearIdx, assignIdx) =>
    assignIdx >= 0 && clearIdx < assignIdx &&
    isTopLevelStraightLine(clearIdx) && isTopLevelStraightLine(assignIdx);
  const isInitializerAsiBreak = (str, idx) => {
    const before = str.slice(0, idx).trimEnd();
    if (before === "") return false;
    if (/(?:(?<!\+)\+|(?<!-)-|[*/%<>=&|^?:!~.]|\b(?:in|instanceof|typeof|void|delete|new|await|yield))$/.test(before)) return false;
    return !/^\s*(?:[()[\]`.*\/%<>=&|^?:]|!=|\+(?!\+)|-(?!-)|\b(?:in|instanceof)\b)/.test(str.slice(idx + 1));
  };
  const findInitializerEnd = str => {
    let depth = 0;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === "(" || ch === "[" || ch === "{") depth++;
      else if (ch === ")" || ch === "]" || ch === "}") {
        if (depth === 0) return i;
        depth--;
      } else if (depth === 0) {
        if (ch === ";" || ch === ",") return i;
        if ((ch === "\r" || ch === "\n") && isInitializerAsiBreak(str, i)) return i;
      }
    }
    return str.length;
  };
  const findTopLevelTernaryInInitializer = str => {
    let depth = 0;
    let qIndex = -1;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === "(" || ch === "[" || ch === "{") depth++;
      else if (ch === ")" || ch === "]" || ch === "}") {
        if (depth === 0) return null;
        depth--;
      } else if (depth === 0) {
        if (ch === ";" || ch === ",") return null;
        if ((ch === "\r" || ch === "\n") && isInitializerAsiBreak(str, i)) return null;
        if (ch === "?") {
          if (str[i + 1] === "?" || (str[i + 1] === "." && !/\d/.test(str[i + 2] ?? ""))) {
            i++;
          } else {
            qIndex = i;
            break;
          }
        }
      }
    }
    if (qIndex < 0) return null;
    let ternaryDepth = 0;
    let colonIndex = -1;
    depth = 0;
    for (let i = qIndex + 1; i < str.length; i++) {
      const ch = str[i];
      if (ch === "(" || ch === "[" || ch === "{") depth++;
      else if (ch === ")" || ch === "]" || ch === "}") {
        if (depth === 0) return { malformed: true };
        depth--;
      } else if (depth === 0) {
        if (ch === ";") return { malformed: true };
        if (ch === "?") {
          if (str[i + 1] === "?" || (str[i + 1] === "." && !/\d/.test(str[i + 2] ?? ""))) i++;
          else ternaryDepth++;
        } else if (ch === ":") {
          if (ternaryDepth > 0) ternaryDepth--;
          else { colonIndex = i; break; }
        }
      }
    }
    if (colonIndex < 0) return { malformed: true };
    let initEnd = str.length;
    depth = 0;
    for (let i = colonIndex + 1; i < str.length; i++) {
      const ch = str[i];
      if (ch === "(" || ch === "[" || ch === "{") depth++;
      else if (ch === ")" || ch === "]" || ch === "}") {
        if (depth === 0) { initEnd = i; break; }
        depth--;
      } else if (depth === 0) {
        if (ch === ";" || ch === ",") { initEnd = i; break; }
        if ((ch === "\r" || ch === "\n") && isInitializerAsiBreak(str, i)) { initEnd = i; break; }
      }
    }
    return { qIndex, colonIndex, initEnd };
  };
  const isTopLevelArrowFunction = str => {
    let idx = 0;
    const asyncHead = /^async(?![\p{ID_Continue}$])[ \t]*/u.exec(str);
    if (asyncHead) {
      if (str.slice(asyncHead[0].length, asyncHead[0].length + 2) === "=>") return true;
      idx = asyncHead[0].length;
    }
    if (str[idx] === "(") {
      const closeParen = findMatchingClose(str, idx, "(", ")");
      return closeParen >= 0 && /^[ \t]*=>/.test(str.slice(closeParen + 1));
    }
    JS_IDENT_STICKY_RE.lastIndex = idx;
    const idm = JS_IDENT_STICKY_RE.exec(str);
    return Boolean(idm) && /^[ \t]*=>/.test(str.slice(idx + idm[0].length));
  };
  const assignRe = /(?<![\w$.])([A-Za-z_$][\w$]*)\s*=(?!=|>)\s*/g;
  const unwrapAliasExpr = (exprStr, exprOffset) => {
    let lo = 0;
    let hi = exprStr.length;
    while (lo < hi && /\s/.test(exprStr[lo])) lo++;
    while (hi > lo && /\s/.test(exprStr[hi - 1])) hi--;
    while (hi - lo >= 2 && exprStr[lo] === "(" && exprStr[hi - 1] === ")") {
      let d = 0;
      let wrapsAll = true;
      for (let k = lo; k < hi - 1; k++) {
        if (exprStr[k] === "(") d++;
        else if (exprStr[k] === ")" && --d === 0) { wrapsAll = false; break; }
      }
      if (!wrapsAll || d !== 1) break;
      lo++;
      hi--;
      while (lo < hi && /\s/.test(exprStr[lo])) lo++;
      while (hi > lo && /\s/.test(exprStr[hi - 1])) hi--;
    }
    return { trimmed: exprStr.slice(lo, hi), base: exprOffset + lo };
  };
  let bindingDefsByKey = null;
  const getBindingDefs = () => {
    if (bindingDefsByKey) return bindingDefsByKey;
    const map = new Map();
    for (const c of executable.matchAll(assignRe)) {
      if (/\.\s*$/.test(executable.slice(0, c.index))) continue;
      const lhs = c[1];
      const key = resolveBindingKey(lhs, c.index);
      const initStart = c.index + c[0].length;
      const initTail = executable.slice(initStart);
      const initExpr = initTail.slice(0, findInitializerEnd(initTail));
      let list = map.get(key);
      if (!list) {
        list = [];
        map.set(key, list);
      }
      list.push({ name: lhs, index: c.index, initStart, initExpr, initEnd: initStart + initExpr.length });
    }
    bindingDefsByKey = map;
    return map;
  };
  const isDirectTimerCall = str => {
    const m = /^(?:(window|globalThis|self)\s*\.\s*)?(setTimeout|setInterval|requestAnimationFrame)\s*\(/.exec(str);
    if (!m) return false;
    const openParen = m[0].length - 1;
    if (findMatchingClose(str, openParen, "(", ")") !== str.length - 1) return false;
    if (m[1] && !isUnshadowed(m[1])) return false;
    return isUnshadowed(m[2]);
  };
  const isProvenTimerHandleExpr = (exprStr, exprOffset, assignIndex, seen = new Set()) => {
    const { trimmed, base } = unwrapAliasExpr(exprStr, exprOffset);
    if (trimmed === "") return false;
    let lastComma = -1;
    for (let k = 0, d = 0; k < trimmed.length; k++) {
      const ch = trimmed[k];
      if (ch === "(" || ch === "[" || ch === "{") d++;
      else if (ch === ")" || ch === "]" || ch === "}") d--;
      else if (ch === "," && d === 0) lastComma = k;
    }
    if (lastComma >= 0) {
      return isProvenTimerHandleExpr(trimmed.slice(lastComma + 1), base + lastComma + 1, assignIndex, seen);
    }
    if (isTopLevelArrowFunction(trimmed)) return false;
    const tern = findTopLevelTernaryInInitializer(trimmed);
    if (tern) {
      if (tern.malformed) return false;
      return (
        isProvenTimerHandleExpr(trimmed.slice(tern.qIndex + 1, tern.colonIndex), base + tern.qIndex + 1, assignIndex, seen) &&
        isProvenTimerHandleExpr(trimmed.slice(tern.colonIndex + 1, tern.initEnd), base + tern.colonIndex + 1, assignIndex, seen)
      );
    }
    for (let k = 0, d = 0; k < trimmed.length - 1; k++) {
      const ch = trimmed[k];
      if (ch === "(" || ch === "[" || ch === "{") d++;
      else if (ch === ")" || ch === "]" || ch === "}") d--;
      else if (d === 0 && ((ch === "|" && trimmed[k + 1] === "|") || (ch === "?" && trimmed[k + 1] === "?")) && trimmed[k + 2] !== "=") {
        return isProvenTimerHandleExpr(trimmed.slice(0, k), base, assignIndex, seen);
      }
    }
    if (isDirectTimerCall(trimmed)) return true;
    if (!/^[A-Za-z_$][\w$]*$/.test(trimmed)) return false;
    const key = resolveBindingKey(trimmed, base);
    if (seen.has(key)) return false;
    const defs = getBindingDefs().get(key);
    if (!defs || defs.length !== 1) return false;
    const def = defs[0];
    if (isReassigned(trimmed, def.index, key)) return false;
    const rawBeforeDef = executable.slice(0, def.index);
    const kwMatch = /\b(const|let|var)\s+$/.exec(rawBeforeDef);
    const declKind = kwMatch ? kwMatch[1] : "";
    const stmtStart = kwMatch ? kwMatch.index : def.index;
    if (declKind !== "const") {
      const esc = trimmed.replace(/\$/g, "\\$");
      const destructuringWriteRe = new RegExp(
        String.raw`[\[{][^;\n{}]*\b${esc}(?![\w$])[^;\n{}]*[\]}]\s*=(?!=)`
      );
      if (destructuringWriteRe.test(executable)) return false;
      const forHeadTargetRe = new RegExp(
        String.raw`(?<![\w$.])${esc}(?![\w$])`
      );
      for (const fm of executable.matchAll(/(?<![\w$.])for(?:\s+await)?\s*\(/g)) {
        const openParen = fm.index + fm[0].length - 1;
        const closeParen = findMatchingClose(executable, openParen, "(", ")");
        if (closeParen < 0) return false;
        const header = executable.slice(openParen + 1, closeParen);
        const kwIdx = findTopLevelForInOfKeyword(header);
        if (kwIdx >= 0 && forHeadTargetRe.test(header.slice(0, kwIdx))) return false;
      }
    }
    const defPath = blockPathAt(def.index);
    const assignPath = blockPathAt(assignIndex);
    if (!isPathPrefix(defPath, assignPath)) return false;
    const enclosingBlock = defPath.at(-1);
    if (enclosingBlock !== undefined) {
      const beforeBlock = executable.slice(0, enclosingBlock).trimEnd();
      if (beforeBlock.endsWith(")")) {
        const op = findMatchingOpenParen(executable, beforeBlock.length - 1);
        if (op >= 0 && /(?<![\p{ID_Continue}$.])switch$/u.test(executable.slice(0, op).trimEnd())) return false;
      }
    }
    let paren = 0, bracket = 0;
    for (let k = (enclosingBlock ?? -1) + 1; k < stmtStart; k++) {
      const ch = executable[k];
      if (ch === "(") paren++;
      else if (ch === ")" && paren > 0) paren--;
      else if (ch === "[") bracket++;
      else if (ch === "]" && bracket > 0) bracket--;
    }
    if (paren !== 0 || bracket !== 0) return false;
    const rawBeforeStmt = executable.slice(0, stmtStart);
    const beforeStmt = rawBeforeStmt.trimEnd();
    const atPlainStmtBoundary =
      beforeStmt === "" ||
      /[;{}]$/.test(beforeStmt) ||
      (/[\r\n\u2028\u2029]/.test(rawBeforeStmt.slice(beforeStmt.length)) &&
        !/(?:(?<!\+)\+|(?<!-)-|[([,?=+\-*/%&|^!~<>:.]|(?<![\p{ID_Continue}$.])(?:typeof|void|delete|in|instanceof|new|await|yield|else|do))$/u.test(beforeStmt) &&
        !(beforeStmt.endsWith(")") && (() => {
          const op = findMatchingOpenParen(executable, beforeStmt.length - 1);
          return op >= 0 && /(?<![\p{ID_Continue}$.])(?:if|for(?:\s+await)?|while|with)$/u.test(executable.slice(0, op).trimEnd());
        })()));
    if (!atPlainStmtBoundary) return false;
    const defFn = fns.filter(f => f.body < def.index && def.index < f.end).at(-1);
    const assignFn = fns.filter(f => f.body < assignIndex && assignIndex < f.end).at(-1);
    if (defFn === assignFn) {
      if (def.initEnd > assignIndex) return false;
    } else if (declKind !== "const" && declKind !== "let") {
      if (def.initEnd > assignIndex) return false;
      const betweenFns = fns.filter(f =>
        f.body < assignIndex && assignIndex < f.end &&
        (!defFn || (defFn.body < f.start && f.end <= defFn.end))
      );
      if (betweenFns.some(enc => enc.start < def.initEnd || (Boolean(enc.name) && isDeclarationPosition(executable, enc.start)))) {
        return false;
      }
    }
    const nextSeen = new Set(seen);
    nextSeen.add(key);
    return isProvenTimerHandleExpr(def.initExpr, def.initStart, def.index, nextSeen);
  };
  const resolveAliasExprHandle = (exprStr, exprOffset, assignIndex) => {
    const { trimmed, base } = unwrapAliasExpr(exprStr, exprOffset);
    if (trimmed === "") return null;
    // In a comma expression, only the final top-level expression determines the value.
    let lastComma = -1;
    for (let k = 0, d = 0; k < trimmed.length; k++) {
      const ch = trimmed[k];
      if (ch === "(" || ch === "[" || ch === "{") d++;
      else if (ch === ")" || ch === "]" || ch === "}") d--;
      else if (ch === "," && d === 0) lastComma = k;
    }
    if (lastComma >= 0) {
      const inner = resolveAliasExprHandle(trimmed.slice(lastComma + 1), base + lastComma + 1, assignIndex);
      return inner ? { info: inner.info, conditional: true } : null;
    }
    if (isTopLevelArrowFunction(trimmed)) return null;
    const tern = findTopLevelTernaryInInitializer(trimmed);
    if (tern) {
      if (tern.malformed) return null;
      const hit =
        resolveAliasExprHandle(trimmed.slice(tern.qIndex + 1, tern.colonIndex), base + tern.qIndex + 1, assignIndex) ||
        resolveAliasExprHandle(trimmed.slice(tern.colonIndex + 1, tern.initEnd), base + tern.colonIndex + 1, assignIndex);
      return hit ? { info: hit.info, conditional: true } : null;
    }
    for (let k = 0, d = 0; k < trimmed.length - 1; k++) {
      const ch = trimmed[k];
      if (ch === "(" || ch === "[" || ch === "{") d++;
      else if (ch === ")" || ch === "]" || ch === "}") d--;
      else if (d === 0 && ((ch === "|" && trimmed[k + 1] === "|") || (ch === "?" && trimmed[k + 1] === "?")) && trimmed[k + 2] !== "=") {
        const leftStr = trimmed.slice(0, k);
        if (isProvenTimerHandleExpr(leftStr, base, assignIndex)) {
          return resolveAliasExprHandle(leftStr, base, assignIndex);
        }
        const hit =
          resolveAliasExprHandle(leftStr, base, assignIndex) ||
          resolveAliasExprHandle(trimmed.slice(k + 2), base + k + 2, assignIndex);
        return hit ? { info: hit.info, conditional: true } : null;
      }
    }
    if (/^[A-Za-z_$][\w$]*$/.test(trimmed)) {
      const info = handles.get(resolveBindingKey(trimmed, base));
      if (info && !isStraightLineBefore(assignIndex, info.index)) {
        return { info, conditional: false };
      }
    }
    return null;
  };
  const handles = new Map([[rootKey, { name: handle, index: handleIndex, reassigned }]]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of executable.matchAll(assignRe)) {
      if (/\.\s*$/.test(executable.slice(0, c.index))) continue;
      const lhs = c[1];
      const lhsKey = resolveBindingKey(lhs, c.index);
      if (handles.has(lhsKey)) continue;
      const initStart = c.index + c[0].length;
      const initTail = executable.slice(initStart);
      const initExpr = initTail.slice(0, findInitializerEnd(initTail));
      const matched = resolveAliasExprHandle(initExpr, initStart, c.index);
      if (!matched) continue;
      handles.set(lhsKey, { name: lhs, index: c.index, reassigned: matched.conditional || matched.info.reassigned || isReassigned(lhs, c.index, lhsKey) || !isTopLevelStraightLine(c.index) });
      grew = true;
    }
  }
  const handleAlternation = Array.from(new Set(Array.from(handles.values(), info => info.name))).map(name => name.replace(/\$/g, "\\$")).join("|");
  const handleRefGlobal = new RegExp(String.raw`(?<![\w$.])(${handleAlternation})(?![\w$])`, "g");
  const re = new RegExp(String.raw`(?<![\w$])(?:(window|globalThis|self)\s*\.\s*)?(${cancel})\s*\(`, "g");
  let result = false;
  for (const m of executable.matchAll(re)) {
    if (callbackRange && callbackRange.start < m.index && m.index < callbackRange.end) continue;
    if (/\.\s*$/.test(executable.slice(0, m.index))) continue;
    const [, owner, cancelName] = m;
    if (owner && !isUnshadowed(owner)) continue;
    if (!isUnshadowed(cancelName)) continue;
    // First argument of the cancel call, up to a top-level comma or the closing parenthesis.
    const argStart = m.index + m[0].length;
    let end = argStart;
    for (let depth = 0; end < executable.length; end++) {
      const ch = executable[end];
      if (ch === "(" || ch === "[" || ch === "{") depth++;
      else if (ch === ")" || ch === "]" || ch === "}") { if (depth === 0) break; depth--; }
      else if (ch === "," && depth === 0) break;
    }
    const argRaw = executable.slice(argStart, end);
    const arg = argRaw.trim();
    const matchedHandles = Array.from(argRaw.matchAll(handleRefGlobal), h => ({ name: h[1], pos: argStart + h.index }));
    if (matchedHandles.length === 0) continue;
    const activeHandles = matchedHandles.filter(({ name, pos }) => {
      const info = handles.get(resolveBindingKey(name, pos));
      return info !== undefined && !isStraightLineBefore(m.index, info.index);
    });
    if (activeHandles.length === 0) continue;
    const directInfo = /^[A-Za-z_$][\w$]*$/.test(arg)
      ? handles.get(resolveBindingKey(arg, argStart + argRaw.indexOf(arg)))
      : undefined;
    if (!directInfo || directInfo.reassigned) { result = "unresolved"; continue; }
    return true;
  }
  return result;
}

/**
 * Removes generated materialized chart elements using a quote-aware tag scan, so markup that
 * merely appears inside another tag's attribute value is preserved with its surrounding prose.
 * @param {string} html - Markup that may contain generated chart elements.
 * @return {string} The markup without the generated chart elements.
 */
function removeMaterializedCharts(html) {
  const tag = /<[A-Za-z][^>"']*(?:(?:"[^"]*"|'[^']*')[^>"']*)*>/g;
  const chartOpen = /^<div\s+class="mermaid"\s+data-audit-materialized="1"\s*>$/i;
  let out = "";
  let last = 0;
  let match;
  while ((match = tag.exec(html)) !== null) {
    if (!chartOpen.test(match[0])) continue;
    const closeAt = html.slice(tag.lastIndex).search(/<\/div>/i);
    if (closeAt < 0) continue;
    out += html.slice(last, match.index);
    last = tag.lastIndex + closeAt + "</div>".length;
    tag.lastIndex = last;
  }
  return out + html.slice(last);
}

/**
 * Creates a markup-independent comparison key for a callout or alert element.
 * @param {string} openingTag - The element's opening tag, including its type markers.
 * @param {string} content - The element's body content.
 * @returns {string} A normalized key containing the callout types and content.
 */
function normalizeCalloutElement(openingTag, content) {
  const markers = new Set();
  const markerSource = `${openingTag} ${openingTag.match(/styles\.([\w-]+)/g)?.join(" ") ?? ""}`;
  for (const marker of markerSource.matchAll(/(?:callout|alert|warning|warn|note|info|tip|success)/gi)) {
    const value = marker[0].toLowerCase();
    markers.add(value === "warning" ? "warn" : value === "note" ? "info" : value);
  }
  // good は "good-practices" 等の id にも含まれやすいため、variant 系属性の完全一致トークンに限って tip とみなす。
  // 属性は左から 1 組ずつ消費してから名前を比較する。名前の検索だと title='x class="good"' の
  // 引用値内にも一致し、他の属性の説明文から tip が付いてしまう。
  for (const attribute of openingTag.matchAll(TAG_ATTRIBUTE_RE)) {
    if (!VARIANT_ATTRIBUTE_NAMES.has(attribute[1]?.toLowerCase())) continue;
    const value = attribute[2] ?? attribute[3] ?? attribute[4] ?? attribute[5] ?? "";
    if (value.split(/[^\w-]+/).some((token) => token.toLowerCase() === "good")) markers.add("tip");
  }
  if (!["warn", "info", "tip", "success"].some((variant) => markers.has(variant))) {
    markers.add("info");
  }
  return `${[...markers].sort().join("|")}::${matchKey(stripMarkup(content))}`;
}

/**
 * Extracts and normalizes SVG elements from source text.
 * @param {string} src - The source text to inspect.
 * @return {string[]} The normalized SVG elements found in the source text.
 */
function collectSvgElements(src) {
  return (src.match(/<svg\b[\s\S]*?<\/svg>/gi) ?? []).map(normalizeSvgElement);
}

// アイコンフォントのクラス（ti-alert-triangle、fa-warning、icon-alert 等）。<i> の callout 判定から除く。
const ICON_CLASS_TOKEN_RE = /(^|[\s"'{])(?:ti|fa[a-z]?|bi|mdi|icon)-[\w-]*/gi;

/**
 * Collects callout and alert elements from markup source.
 * @param {string} src - The markup source to inspect.
 * @returns {Array} The normalized callout and alert elements found in the source.
 */
function collectMarkupCalloutElements(src, htmlMode = false) {
  // <i> はアイコン用途が多いため、ti-alert-triangle 等のアイコンクラスのトークンだけを除いて判定・正規化する。
  // 明示的な callout／alert クラスや variant 属性を持つ <i> は棚卸し対象に残し、その marker は保持する。
  const withoutIconTokens = (openingTag) =>
    /^<i\b/i.test(openingTag) ? openingTag.replace(ICON_CLASS_TOKEN_RE, "$1") : openingTag;
  return extractElementContents(
    src,
    (openingTag) =>
      /<(?:Callout|Alert)\b|(?:class|className)\s*=\s*(?:["'][^"']*(?:callout|alert)|\{[^}]*styles\.(?:callout|alert))|data-(?:testid|variant)\s*=\s*["'](?:callout|alert|warn|warning|info|note|good|success|tip)/i.test(
        withoutIconTokens(openingTag)
      ),
    false,
    false,
    null,
    htmlMode
  ).map(({ openingTag, content }) => normalizeCalloutElement(withoutIconTokens(openingTag), content));
}

/**
 * Extract supported Markdown callouts and classify them by variant.
 * @param {string} src - Markdown source containing callout blocks.
 * @return {string[]} Callout keys in the form `warn::key`, `info::key`, or `tip::key`, based on the callout type and normalized body.
 */
function collectMarkdownCalloutElements(src) {
  const callouts = [];
  const lines = src.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const marker = /^\s*>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i.exec(lines[index]);
    if (!marker) continue;
    const body = [];
    while (index + 1 < lines.length) {
      const quoted = /^\s*>\s?(.*)$/.exec(lines[index + 1]);
      if (!quoted) break;
      body.push(quoted[1]);
      index += 1;
    }
    const variant = /WARNING|CAUTION/i.test(marker[1])
      ? "warn"
      : /NOTE|IMPORTANT/i.test(marker[1])
        ? "info"
        : "tip";
    callouts.push(`${variant}::${matchKey(stripMarkdownInline(body.join(" ")))}`);
  }
  return callouts;
}

/**
 * Removes fenced code block markers and their contents from Markdown text.
 * @param {string} src - The Markdown text to process.
 * @return {string} The text with fenced code blocks removed.
 */
function stripMarkdownFences(src) {
  let inFence = false;
  return src
    .split(/\r?\n/)
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        inFence = !inFence;
        return "";
      }
      return inFence ? "" : line;
    })
    .join("\n");
}

/**
 * Normalizes Mermaid source while preserving indentation that carries syntactic meaning.
 * @param {string} raw - The Mermaid source to normalize.
 * @returns {string} The normalized source for content and order comparisons.
 */
function normalizeMermaidSource(raw) {
  const lines = decodeEntities(raw).replace(/\r\n?/g, "\n").split("\n");
  while (lines.length > 0 && lines[0].trim() === "") lines.shift();
  while (lines.length > 0 && lines.at(-1)?.trim() === "") lines.pop();
  const indents = lines
    .filter((line) => line.trim().length > 0)
    .map((line) => line.match(/^\s*/)?.[0].length ?? 0);
  const commonIndent = indents.length > 0 ? Math.min(...indents) : 0;
  return lines.map((line) => line.slice(commonIndent).trimEnd()).join("\n");
}

/**
 * Extracts the contents and source positions of matching non-nested HTML or JSX tags.
 * @param {string} src - The source markup to scan.
 * @param {string} tag - The tag name to match.
 * @return {{index: number, content: string}[]} The matched contents and their starting positions.
 */
function scanJsxExpressionEnd(src, openBrace) {
  let depth = 1;
  let canStartRegex = true;
  let lastToken = "";
  let lastTokenType = "";
  let asyncExprStart = false;
  let forAwaitPending = false;
  let fnExprPhase = 0;
  let sawLineTerminator = false;
  let bracketDepth = 0;
  const ternaryLevels = [];
  const controlParens = [];
  const braceKinds = [];
  const switchFrames = [];
  const isExprStart = (tok, type) =>
    type !== "ident" &&
    type !== "member" &&
    type !== "literal" &&
    (tok === "" ||
      tok === "=>" ||
      tok === "??" ||
      /^(?:return|throw|yield|await|typeof|void|delete|in|instanceof|for-of|new)$/.test(tok) ||
      /^[([,?=+\-*/%&|^!~<>:]$/.test(tok));
  const markForHeaderNonLhs = () => {
    const topControl = controlParens.at(-1);
    if (
      topControl?.kind === "for" &&
      depth === topControl.depth &&
      bracketDepth === topControl.brackets &&
      !topControl.sawSemi &&
      !topControl.sawOf
    ) {
      topControl.sawNonLhs = true;
    }
  };
  const markForHeaderNeedsMember = () => {
    const topControl = controlParens.at(-1);
    if (
      topControl?.kind === "for" &&
      depth === topControl.depth &&
      bracketDepth === topControl.brackets &&
      !topControl.sawSemi &&
      !topControl.sawOf
    ) {
      topControl.needsMember = true;
    }
  };
  const clearForHeaderNeedsMember = () => {
    const topControl = controlParens.at(-1);
    if (
      topControl?.kind === "for" &&
      depth === topControl.depth &&
      bracketDepth === topControl.brackets &&
      !topControl.sawSemi &&
      !topControl.sawOf
    ) {
      topControl.needsMember = false;
    }
  };
  const wordRe = /(?:[\p{ID_Start}$_]|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\})(?:[\p{ID_Continue}$\u200C\u200D]|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\})*/uy;
  const numRe = /(?:0[xX][0-9a-fA-F_]+n?|0[bB][01_]+n?|0[oO][0-7_]+n?|\d[\d_]*n|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?\d[\d_]*)?|\.\d[\d_]*(?:[eE][+-]?\d[\d_]*)?)/y;
  for (let i = openBrace + 1; i < src.length; i += 1) {
    const ch = src[i];
    const next = src[i + 1];
    if (/\s/.test(ch)) {
      if (/[\n\r\u2028\u2029]/.test(ch)) sawLineTerminator = true;
      continue;
    }
    if (ch === "/" && next === "/") {
      const lineEnd = src.slice(i + 2).search(/[\n\r\u2028\u2029]/);
      if (lineEnd < 0) return -1;
      i = i + 2 + lineEnd;
      sawLineTerminator = true;
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = src.indexOf("*/", i + 2);
      if (end < 0) return -1;
      if (/[\n\r\u2028\u2029]/.test(src.slice(i + 2, end))) sawLineTerminator = true;
      i = end + 1;
      continue;
    }
    const hadLineTerminator = sawLineTerminator;
    sawLineTerminator = false;
    if (ch === "/" && canStartRegex) {
      let cursor = i + 1;
      let inClass = false;
      while (cursor < src.length && src[cursor] !== "\n" && src[cursor] !== "\r" && src[cursor] !== "\u2028" && src[cursor] !== "\u2029") {
        if (src[cursor] === "\\") { cursor += 2; continue; }
        if (src[cursor] === "[") inClass = true;
        else if (src[cursor] === "]") inClass = false;
        else if (src[cursor] === "/" && !inClass) break;
        cursor += 1;
      }
      if (src[cursor] === "/") {
        cursor += 1;
        while (/[A-Za-z]/.test(src[cursor] ?? "")) cursor += 1;
        i = cursor - 1;
        markForHeaderNeedsMember();
        canStartRegex = false;
        lastToken = "regex";
        lastTokenType = "literal";
        fnExprPhase = 0;
        forAwaitPending = false;
        continue;
      }
    }
    if (ch === '"' || ch === "'") {
      for (i += 1; i < src.length; i += 1) {
        if (src[i] === "\\") { i += 1; continue; }
        if (src[i] === ch) break;
      }
      if (i >= src.length) return -1;
      markForHeaderNeedsMember();
      canStartRegex = false;
      lastToken = "string";
      lastTokenType = "literal";
      fnExprPhase = 0;
      forAwaitPending = false;
      continue;
    }
    if (ch === "`") {
      for (i += 1; i < src.length; i += 1) {
        if (src[i] === "\\") { i += 1; continue; }
        if (src[i] === "$" && src[i + 1] === "{") {
          const exprEnd = scanJsxExpressionEnd(src, i + 1);
          if (exprEnd < 0) return -1;
          i = exprEnd;
          continue;
        }
        if (src[i] === "`") break;
      }
      if (i >= src.length) return -1;
      markForHeaderNeedsMember();
      canStartRegex = false;
      lastToken = "string";
      lastTokenType = "literal";
      fnExprPhase = 0;
      forAwaitPending = false;
      continue;
    }
    if (ch === "#" && (lastTokenType === "dot" || lastTokenType === "optional-chain")) {
      wordRe.lastIndex = i + 1;
      const privWord = wordRe.exec(src)?.[0];
      if (privWord) {
        i += privWord.length;
        if (lastTokenType === "dot") clearForHeaderNeedsMember();
        canStartRegex = false;
        lastToken = "member";
        lastTokenType = "member";
        fnExprPhase = 0;
        forAwaitPending = false;
        continue;
      }
    }
    wordRe.lastIndex = i;
    const word = wordRe.exec(src)?.[0];
    if (word) {
      i += word.length - 1;
      if (lastTokenType === "dot" || lastTokenType === "optional-chain") {
        if (lastTokenType === "dot") clearForHeaderNeedsMember();
        canStartRegex = false;
        lastToken = "member";
        lastTokenType = "member";
        fnExprPhase = 0;
        forAwaitPending = false;
      } else {
        const isAsiBreak = lastTokenType === "keyword" && (lastToken === "return" || lastToken === "yield") && hadLineTerminator;
        if (fnExprPhase === 1) {
          fnExprPhase = 2;
          asyncExprStart = false;
        } else if (word === "async") {
          asyncExprStart = !isAsiBreak && isExprStart(lastToken, lastTokenType);
          fnExprPhase = 0;
        } else if (word === "function") {
          fnExprPhase = (lastToken === "async" && lastTokenType === "ident" ? !hadLineTerminator && asyncExprStart : !isAsiBreak && isExprStart(lastToken, lastTokenType)) ? 1 : 0;
        } else {
          fnExprPhase = 0;
        }
        const topControl = controlParens.at(-1);
        const atForHeaderLevel =
          topControl?.kind === "for" &&
          depth === topControl.depth &&
          bracketDepth === topControl.brackets;
        const validForOfLhsEnd =
          lastTokenType === "ident" ||
          lastTokenType === "member" ||
          lastTokenType === "close-bracket" ||
          lastTokenType === "close-brace" ||
          lastTokenType === "close-paren";
        const isForOf =
          word === "of" &&
          atForHeaderLevel &&
          !topControl.sawSemi &&
          !topControl.sawOf &&
          !topControl.sawNonLhs &&
          !topControl.needsMember &&
          validForOfLhsEnd;
        if (isForOf) topControl.sawOf = true;
        forAwaitPending = word === "await" && lastTokenType === "keyword" && lastToken === "for";
        const prevWasDecl = lastTokenType === "decl-kw";
        const isDeclKw = !prevWasDecl && (word === "var" || word === "let" || word === "const");
        const isReceiverKw = word === "this" || word === "super";
        const isLiteralKw = word === "true" || word === "false" || word === "null";
        const isOpKw = /^(?:return|throw|case|delete|void|typeof|instanceof|in|else|do|new|await|yield)$/.test(word) && !(prevWasDecl && (word === "await" || word === "yield"));
        const isOtherKw = /^(?:function|class|if|while|for|with|switch|catch|try|finally|break|continue|debugger|export|import|default)$/.test(word);
        const isExprReceiverKw = isReceiverKw || word === "new" || word === "function" || word === "class" || word === "import";
        if (atForHeaderLevel && !topControl.sawSemi && !topControl.sawOf && !isForOf) {
          if (isExprReceiverKw || isLiteralKw) {
            topControl.needsMember = true;
          } else if (isOpKw || isOtherKw) {
            topControl.sawNonLhs = true;
          }
        }
        canStartRegex = isForOf || isOpKw;
        lastToken = isForOf ? "for-of" : word;
        lastTokenType = isForOf ? "for-of"
          : isDeclKw ? "decl-kw"
          : isReceiverKw ? "receiver-kw"
          : isLiteralKw ? "literal"
          : (isOpKw || isOtherKw) ? "keyword"
          : "ident";
      }
      continue;
    }
    if (/\d/.test(ch) || (ch === "." && /\d/.test(next ?? "") && lastTokenType !== "dot")) {
      numRe.lastIndex = i;
      const num = numRe.exec(src)?.[0];
      i += (num ? num.length : 1) - 1;
      markForHeaderNeedsMember();
      canStartRegex = false;
      lastToken = "number";
      lastTokenType = "literal";
      fnExprPhase = 0;
      forAwaitPending = false;
      continue;
    }
    if ((ch === "+" || ch === "-") && next === ch) {
      i += 1;
      markForHeaderNonLhs();
      canStartRegex = false;
      lastToken = ch + next;
      lastTokenType = "op";
      fnExprPhase = 0;
      forAwaitPending = false;
      continue;
    }
    if (ch === "=" && next === ">") {
      i += 1;
      markForHeaderNonLhs();
      canStartRegex = true;
      lastToken = "=>";
      lastTokenType = "op";
      fnExprPhase = 0;
      forAwaitPending = false;
      continue;
    }
    if (ch === "{") {
      const isObjectBrace =
        lastTokenType !== "ident" &&
        lastTokenType !== "member" &&
        lastTokenType !== "literal" &&
        (lastToken === "" ||
          lastToken === "??" ||
          /^(?:return|throw|yield|await|typeof|void|delete|in|instanceof|for-of|new)$/.test(lastToken) ||
          /^[([,?=+\-*/%&|^!~<>:]$/.test(lastToken));
      const braceKind = isObjectBrace ? "object"
        : lastTokenType === "fn-expr-end" ? "fn-expr"
        : lastTokenType === "switch-end" ? "switch"
        : "block";
      braceKinds.push(braceKind);
      if (braceKind === "switch") switchFrames.push({ parens: controlParens.length, brackets: bracketDepth });
      depth += 1;
      canStartRegex = true;
      lastToken = "{";
      lastTokenType = "open-brace";
      fnExprPhase = 0;
      forAwaitPending = false;
    } else if (ch === "}") {
      if (--depth === 0) return i;
      const poppedKind = braceKinds.pop();
      if (poppedKind === "switch") switchFrames.pop();
      canStartRegex = poppedKind === "block" || poppedKind === "switch";
      lastToken = "}";
      lastTokenType = "close-brace";
      fnExprPhase = 0;
      forAwaitPending = false;
    } else if (ch === "(") {
      const kind = fnExprPhase > 0 ? "fn-expr"
        : forAwaitPending ? "for"
        : (lastTokenType === "keyword" && /^(?:if|while|for|with|switch|catch)$/.test(lastToken)) ? lastToken
        : "";
      controlParens.push({ kind, depth, brackets: bracketDepth, sawSemi: false, sawOf: false, sawNonLhs: false, needsMember: false, memberBracket: false });
      fnExprPhase = 0;
      forAwaitPending = false;
      canStartRegex = true;
      lastToken = "(";
      lastTokenType = "open-paren";
    } else if (ch === ")") {
      const parenKind = controlParens.pop()?.kind ?? "";
      if (parenKind === "fn-expr") {
        canStartRegex = false;
        lastToken = "fn-expr-end";
        lastTokenType = "fn-expr-end";
      } else {
        const isControl = parenKind !== "";
        canStartRegex = isControl;
        lastToken = parenKind === "switch" ? "switch-end" : isControl ? "control-end" : ")";
        lastTokenType = parenKind === "switch" ? "switch-end" : isControl ? "control-end" : "close-paren";
      }
      fnExprPhase = 0;
      forAwaitPending = false;
    } else if (ch === "[") {
      const topControl = controlParens.at(-1);
      if (
        topControl?.kind === "for" &&
        depth === topControl.depth &&
        bracketDepth === topControl.brackets &&
        !topControl.sawSemi &&
        !topControl.sawOf
      ) {
        topControl.memberBracket =
          lastTokenType === "literal" ||
          lastTokenType === "receiver-kw" ||
          lastTokenType === "ident" ||
          lastTokenType === "member" ||
          lastTokenType === "close-paren" ||
          lastTokenType === "close-bracket" ||
          lastTokenType === "close-brace";
      }
      bracketDepth += 1;
      canStartRegex = true;
      lastToken = "[";
      lastTokenType = "open-bracket";
      fnExprPhase = 0;
      forAwaitPending = false;
    } else if (ch === "]") {
      if (bracketDepth > 0) bracketDepth -= 1;
      const topControl = controlParens.at(-1);
      if (
        topControl?.kind === "for" &&
        depth === topControl.depth &&
        bracketDepth === topControl.brackets &&
        !topControl.sawSemi &&
        !topControl.sawOf &&
        topControl.memberBracket
      ) {
        topControl.needsMember = false;
        topControl.memberBracket = false;
      }
      canStartRegex = false;
      lastToken = "]";
      lastTokenType = "close-bracket";
      fnExprPhase = 0;
      forAwaitPending = false;
    } else if (ch === ".") {
      canStartRegex = false;
      lastToken = ".";
      lastTokenType = "dot";
      fnExprPhase = 0;
      forAwaitPending = false;
    } else if (ch === "?" && next === "?") {
      i += 1;
      markForHeaderNonLhs();
      canStartRegex = true;
      lastToken = "??";
      lastTokenType = "op";
      fnExprPhase = 0;
      forAwaitPending = false;
    } else if (ch === "?" && next === "." && !/\d/.test(src[i + 2] ?? "")) {
      i += 1;
      markForHeaderNonLhs();
      canStartRegex = false;
      lastToken = ".";
      lastTokenType = "optional-chain";
      fnExprPhase = 0;
      forAwaitPending = false;
    } else if (ch === "?") {
      markForHeaderNonLhs();
      ternaryLevels.push({ depth, parens: controlParens.length, brackets: bracketDepth });
      canStartRegex = true;
      lastToken = "?";
      lastTokenType = "op";
      fnExprPhase = 0;
      forAwaitPending = false;
    } else if (ch === ":") {
      markForHeaderNonLhs();
      const topTernary = ternaryLevels.at(-1);
      if (
        topTernary &&
        topTernary.depth === depth &&
        topTernary.parens === controlParens.length &&
        topTernary.brackets === bracketDepth
      ) {
        ternaryLevels.pop();
        lastToken = ":";
        lastTokenType = "op";
      } else if (
        braceKinds.at(-1) === "switch" &&
        controlParens.length === switchFrames.at(-1).parens &&
        bracketDepth === switchFrames.at(-1).brackets
      ) {
        lastToken = "switch-colon";
        lastTokenType = "switch-colon";
      } else {
        lastToken = ":";
        lastTokenType = "op";
      }
      canStartRegex = true;
      fnExprPhase = 0;
      forAwaitPending = false;
    } else {
      const topControl = controlParens.at(-1);
      if (topControl?.kind === "for" && depth === topControl.depth && bracketDepth === topControl.brackets) {
        if (ch === ";") topControl.sawSemi = true;
        else if (!(ch === "*" && fnExprPhase === 1)) topControl.sawNonLhs = true;
      }
      if (!(ch === "*" && fnExprPhase === 1)) fnExprPhase = 0;
      forAwaitPending = false;
      canStartRegex = true;
      lastToken = ch;
      lastTokenType = "op";
    }
  }
  return -1;
}

function findOpeningTagEnd(src, start, isJsx = true) {
  let i = start;
  while (i < src.length) {
    const ch = src[i];
    if (ch === ">") return i;
    if (ch === '"' || ch === "'") {
      const close = src.indexOf(ch, i + 1);
      if (close < 0) return -1;
      i = close + 1;
      continue;
    }
    if (isJsx && ch === "{") {
      const braceEnd = scanJsxExpressionEnd(src, i);
      if (braceEnd >= 0) {
        i = braceEnd + 1;
        continue;
      }
    }
    i += 1;
  }
  return -1;
}

function extractTagContents(src, tag, isJsx = true) {
  const results = [];
  const openRe = new RegExp(`<${tag}\\b`, "gi");
  const closeRe = new RegExp(`<\\/${tag}>`, "gi");
  let match = openRe.exec(src);
  while (match !== null) {
    const tagEnd = findOpeningTagEnd(src, match.index + match[0].length, isJsx);
    if (tagEnd < 0) break;
    closeRe.lastIndex = tagEnd + 1;
    const closeMatch = closeRe.exec(src);
    if (!closeMatch) break;
    results.push({ index: match.index, content: src.slice(tagEnd + 1, closeMatch.index) });
    openRe.lastIndex = closeRe.lastIndex;
    match = openRe.exec(src);
  }
  return results;
}

/**
 * Extracts JSX elements whose opening tags satisfy a predicate, including their nested content.
 * @param {string} src - The source text to scan.
 * @param {function(string): boolean} predicate - Determines whether an opening tag should be extracted.
 * @param {boolean} includeNested - Also visit descendants of a matching element.
 * @returns {Array<{index: number, end: number, openingTag: string, content: string}>} Elements and their source positions.
 */
const HTML_VOID_ELEMENTS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input",
  "link", "meta", "param", "source", "track", "wbr",
]);

function isSelfClosingTag(openingTag) {
  const match = /^<[A-Za-z][\w.-]*\b([\s\S]*)>$/.exec(openingTag);
  if (!match) return false;
  let rest = match[1];
  while (rest.length > 0) {
    rest = rest.replace(/^\s+/, "");
    if (!rest) return false;
    if (rest === "/") return true;
    const attr = rest.startsWith("{")
      ? /^\{[^}]*\}/.exec(rest)
      : /^[^\s"'=<>`/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|\{[^}]*\}|[^\s"'=<>`]+))?/.exec(rest);
    if (!attr) return false;
    rest = rest.slice(attr[0].length);
  }
  return false;
}

const HTML_P_AUTO_CLOSE_TAGS = new Set([
  "address", "article", "aside", "blockquote", "details", "div", "dl", "fieldset",
  "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6",
  "header", "hgroup", "hr", "main", "menu", "nav", "ol", "p", "pre", "search",
  "section", "table", "ul",
]);
const HTML_LIST_CONTAINER_TAGS = new Set(["ul", "ol", "menu"]);

const HTML_FOREIGN_CONTAINERS = new Set(["svg", "math"]);

function computeForeignRanges(src) {
  const ranges = [];
  const stack = [];
  const tagRe = /<!--[\s\S]*?-->|<(\/?)([A-Za-z][\w.-]*)\b(?:[^>"']|"[^"]*"|'[^']*')*>/g;
  let match = tagRe.exec(src);
  while (match !== null) {
    const tag = match[2]?.toLowerCase();
    if (tag && HTML_FOREIGN_CONTAINERS.has(tag)) {
      if (match[1] === "/") {
        for (let i = stack.length - 1; i >= 0; i -= 1) {
          if (stack[i].tag === tag) {
            const opened = stack.splice(i, 1)[0];
            if (stack.length === 0) {
              ranges.push({ start: opened.openEnd, end: match.index });
            }
            break;
          }
        }
      } else if (!isSelfClosingTag(match[0])) {
        stack.push({ tag, openEnd: tagRe.lastIndex });
      }
    }
    match = tagRe.exec(src);
  }
  if (stack.length > 0) {
    ranges.push({ start: stack[0].openEnd, end: src.length });
  }
  return ranges;
}

function extractElementContents(src, predicate, includeNested = false, includeVoid = false, unsupportedBoundaries = null, htmlMode = false) {
  const results = [];
  const foreignRanges = htmlMode ? computeForeignRanges(src) : [];
  const inForeign = (pos) => foreignRanges.some((r) => pos >= r.start && pos < r.end);
  const isSelfClosingInContext = (tagStr, tagName, pos) =>
    HTML_VOID_ELEMENTS.has(tagName) || ((!htmlMode || inForeign(pos)) && isSelfClosingTag(tagStr));
  const openingRe = /<([A-Za-z][\w.-]*)\b(?:[^>"']|"[^"]*"|'[^']*')*>/g;
  let opening = openingRe.exec(src);
  while (opening !== null) {
    const openingTag = opening[0];
    const tag = opening[1].toLowerCase();
    const isVoid = isSelfClosingInContext(openingTag, tag, opening.index);
    if (isVoid) {
      if (includeVoid && predicate(openingTag)) {
        results.push({
          index: opening.index,
          openingTag,
          content: "",
          end: openingRe.lastIndex,
        });
      }
    } else if (predicate(openingTag)) {
      const nestedRe = /<!--[\s\S]*?-->|<(\/?)([A-Za-z][\w.-]*)\b(?:[^>"']|"[^"]*"|'[^']*')*>/g;
      nestedRe.lastIndex = openingRe.lastIndex;
      let depth = 1;
      let listDepth = 0;
      let closed = false;
      let boundaryEnd = src.length;
      let nested = nestedRe.exec(src);
      while (nested !== null) {
        const nestedTag = nested[2]?.toLowerCase();
        if (!nestedTag) {
          nested = nestedRe.exec(src);
          continue;
        }
        if (unsupportedBoundaries) {
          if (tag === "li") {
            if (HTML_LIST_CONTAINER_TAGS.has(nestedTag)) {
              if (nested[1] === "/") {
                if (listDepth === 0) {
                  boundaryEnd = nested.index;
                  break;
                }
                listDepth -= 1;
              } else if (!isSelfClosingInContext(nested[0], nestedTag, nested.index)) {
                listDepth += 1;
              }
              nested = nestedRe.exec(src);
              continue;
            }
            if (nestedTag === "li" && listDepth === 0) {
              if (nested[1] === "/") {
                depth = 0;
                closed = true;
                results.push({
                  index: opening.index,
                  openingTag,
                  content: src.slice(openingRe.lastIndex, nested.index),
                  end: nestedRe.lastIndex,
                });
                if (!includeNested) openingRe.lastIndex = nestedRe.lastIndex;
                break;
              }
              // An opening <li> at listDepth 0 implicitly closes the current <li> (omitted </li>).
              boundaryEnd = nested.index;
              break;
            }
            nested = nestedRe.exec(src);
            continue;
          }
          if (tag === "p" && nested[1] !== "/" && HTML_P_AUTO_CLOSE_TAGS.has(nestedTag)) {
            boundaryEnd = nested.index;
            break;
          }
        }
        if (nestedTag !== tag) {
          nested = nestedRe.exec(src);
          continue;
        }
        if (nested[1] === "/") depth -= 1;
        else if (!isSelfClosingInContext(nested[0], nestedTag, nested.index)) depth += 1;
        if (depth === 0) {
          closed = true;
          results.push({
            index: opening.index,
            openingTag,
            content: src.slice(openingRe.lastIndex, nested.index),
            end: nestedRe.lastIndex,
          });
          if (!includeNested) openingRe.lastIndex = nestedRe.lastIndex;
          break;
        }
        nested = nestedRe.exec(src);
      }
      if (!closed && unsupportedBoundaries) {
        unsupportedBoundaries.push({
          index: opening.index,
          openingTag,
          content: src.slice(openingRe.lastIndex, boundaryEnd),
          end: boundaryEnd,
        });
      }
    }
    opening = openingRe.exec(src);
  }
  return results;
}

/**
 * Extracts string constant declarations from TSX source.
 * @param {string} src - The complete TSX source text.
 * @return {Map<string, string>} A map from constant names to string values.
 */
function collectStringConstants(src) {
  const constants = new Map();
  const constantRe =
    /\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*(String\.raw\s*)?(?:`([\s\S]*?)`|"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)')\s*;/g;
  let constant = constantRe.exec(src);
  while (constant !== null) {
    const value = constant[3] ?? constant[4] ?? constant[5] ?? "";
    // 復号を抑止するのは接頭辞として String.raw を持つ場合だけ。値の中の "String.raw" という
    // テキストで判定すると、通常の文字列定数のエスケープまで生のまま残る。
    constants.set(constant[1], constant[3] !== undefined || constant[2] !== undefined ? value : decodeQuotedEntryEscapes(value));
    constant = constantRe.exec(src);
  }
  return constants;
}

/**
 * Resolves simple string constant references embedded in JSX content.
 * @param {string} content - The JSX element content.
 * @param {Map<string, string>} constants - The string constants available for resolution.
 * @param {boolean} [asStringExpression=false] - Whether to keep values as JSX string expressions.
 * @returns {string} The content with recognized constant references replaced by their values.
 */
function resolveStringConstants(content, constants, asStringExpression = false) {
  return content.replace(/\{\s*([A-Za-z_$][\w$]*)\s*\}/g, (expression, name) => {
    if (!constants.has(name)) return expression;
    const value = constants.get(name);
    // コード本文の定数は表示テキストなので、タグとして除去されないよう文字列式のまま渡す。
    return asStringExpression ? `{${JSON.stringify(value)}}` : value;
  });
}

/**
 * Decodes `\n`, `\r`, `\'`, `\"`, `` \` ``, `\$`, and `\\` escape sequences in a single left-to-right pass.
 *
 * A sequential chain of independent `.replace()` calls (one per escape) can re-interpret
 * a decoded backslash produced by an earlier step as part of a later escape — an escaped
 * backslash immediately followed by a literal `n` (source text `\\n`) would otherwise
 * decode to a newline instead of a literal backslash + "n". Consuming each escape exactly
 * once avoids that.
 * @param {string} raw - Quoted or template-literal string content with escape sequences still literal.
 * @param {boolean} strict - Reject escapes whose runtime value is not supported.
 * @returns {string|undefined} The decoded text, or an unresolved strict literal.
 */
function decodeQuotedEntryEscapes(raw, strict = false) {
  let out = "";
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index];
    if (char === "\\" && index + 1 < raw.length) {
      const next = raw[index + 1];
      if (next === "x" || next === "u") {
        const braced = next === "u" && raw[index + 2] === "{";
        const pattern = braced ? /^u\{([0-9a-fA-F]+)\}/ : next === "x" ? /^x([0-9a-fA-F]{2})/ : /^u([0-9a-fA-F]{4})/;
        const escape = pattern.exec(raw.slice(index + 1));
        const value = escape && Number.parseInt(escape[1], 16);
        if (!escape || value > 0x10ffff) {
          if (strict) return undefined;
          out += char + next;
        } else {
          out += braced ? String.fromCodePoint(value) : String.fromCharCode(value);
          index += escape[0].length;
          continue;
        }
      } else if (next === "n") {
        out += "\n";
      } else if (next === "r") {
        out += "\r";
      } else if (next === "t") {
        out += "\t";
      } else if (next === "b" || next === "f" || next === "v" || (next === "0" && !/\d/.test(raw[index + 2] ?? ""))) {
        out += { b: "\b", f: "\f", v: "\v", 0: "\0" }[next];
      } else if (next === "'" || next === '"' || next === "`" || next === "\\" || next === "$") {
        out += next;
      } else {
        if (strict) return undefined;
        out += char + next;
      }
      index += 1;
      continue;
    }
    out += char;
  }
  return out;
}

/**
 * Decodes HTML character references in an attribute value in a single pass, including numeric references.
 *
 * Each reference is decoded exactly once, so `&amp;#9;` becomes the literal text `&#9;` rather than a tab.
 * @param {string} raw - The raw attribute value.
 * @returns {string} The decoded attribute value.
 */
function decodeAttributeValue(raw) {
  return raw.replace(/&(?:#(\d+)|#[xX]([0-9A-Fa-f]+)|[A-Za-z]+);/g, (match, decimal, hex) => {
    if (decimal === undefined && hex === undefined) return decodeEntities(match, { preserveNbsp: true });
    const codePoint = decimal === undefined ? Number.parseInt(hex, 16) : Number(decimal);
    return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : match;
  });
}

/**
 * Determines whether a class attribute value contains the `mermaid` token after decoding it as a browser would.
 * @param {string} rawClass - The raw class attribute value.
 * @returns {boolean} True when one of the whitespace-separated class tokens is `mermaid`.
 */
function hasMermaidClassToken(rawClass) {
  return decodeAttributeValue(rawClass)
    .split(/[\t\n\f\r ]+/)
    .some((token) => token.toLowerCase() === "mermaid");
}

/**
 * Extracts Mermaid diagram declarations from HTML in document order.
 * @param {string} src - The complete HTML source.
 * @returns {string[]} Normalized Mermaid diagram sources found in supported HTML containers, scripts, and definitions.
 */
function collectHtmlMermaidSources(src) {
  const sources = [];
  // class の直前は空白を要求する。`\b` だと `data-class=` の `-` 直後でも一致し、
  // 後続の本物の class="mermaid" を見落とす。
  const divRe =
    /<(?:div|pre)\b([^>]*?\sclass=(["'])([^"']*)\2[^>]*)>([\s\S]*?)<\/(?:div|pre)\s*>/gi;
  let div = divRe.exec(src);
  while (div !== null) {
    if (hasMermaidClassToken(div[3])) {
      sources.push({ index: div.index, source: normalizeMermaidSource(div[4]) });
    } else {
      // 非 Mermaid の要素で本文ごと読み飛ばすと、入れ子の Mermaid 図解を見落とす。
      divRe.lastIndex = div.index + 1;
    }
    div = divRe.exec(src);
  }

  const scriptRe =
    /<script\b[^>]*\b(?:class=["'][^"']*\bmermaid-source\b[^"']*["']|id=["']src-diagram-\d+["'])[^>]*>([\s\S]*?)<\/script\s*>/gi;
  let script = scriptRe.exec(src);
  while (script !== null) {
    sources.push({ index: script.index, source: normalizeMermaidSource(script[1]) });
    script = scriptRe.exec(src);
  }

  // 非クォートキーは Unicode 識別子（"図解: `...`" 等）も許容する。CJK 見出しをキーに
  // 使う DIAGRAMS オブジェクトが実在し、ASCII 限定だと該当エントリが監査から漏れる。
  // テンプレートリテラル分岐は非貪欲な `` `([\s\S]*?)` `` だと、値の中の Mermaid ノード
  // ラベルがバッククォートを含む場合（例: `A["\`code\`"]`）、エスケープされた
  // バッククォートで閉じたと誤認し、以降の本文が丸ごと欠落する。他の分岐と同様に
  // エスケープシーケンスを読み飛ばしてから閉じバッククォートを探す。
  const diagramEntryRe =
    /(?:["'][^"']+["']|[\p{L}_$][\p{L}\p{N}_$]*)\s*:\s*(?:dedent\s*\(\s*)?(?:`((?:[^`\\]|\\.)*)`|'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"\s*\)?)/gu;
  let entry = diagramEntryRe.exec(src);
  while (entry !== null) {
    const raw = decodeQuotedEntryEscapes(entry[1] ?? entry[2] ?? entry[3] ?? "");
    sources.push({ index: entry.index, source: normalizeMermaidSource(raw) });
    entry = diagramEntryRe.exec(src);
  }

  // Plain string arrays are used by standalone guides; parse strings without executing source JS.
  // 要素間の `// …` / `/* … */` コメントも許容する。抽出は文字列を先に照合するため、
  // 文字列内の `//` や `/*`（URL を含むノードラベル等）はコメントと誤認しない。
  const arrayRe = /\b(?:const|let|var)\s+DIAGRAMS\s*=\s*\[((?:\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|\/\/[^\n]*|\/\*[\s\S]*?\*\/)\s*,?)+)\s*\]\s*;?/g;
  for (const array of src.matchAll(arrayRe)) {
    const tokenRe = /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|`((?:[^`\\]|\\.)*)`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
    for (const value of array[1].matchAll(tokenRe)) {
      const raw = value[1] ?? value[2] ?? value[3];
      if (raw === undefined) continue;
      sources.push({ index: array.index + value.index, source: normalizeMermaidSource(decodeQuotedEntryEscapes(raw)) });
    }
  }

  return sources
    .sort((a, b) => a.index - b.index)
    .map(({ source }) => source)
    .filter((source) => MERMAID_DIAGRAM_DECLARATION.test(source));
}

/**
 * Collect normalized Mermaid chart sources from `MermaidDiagram` components in occurrence order.
 * @param {string} src - The complete contents of `page.tsx`.
 * @returns {string[]} The normalized Mermaid sources, or unresolved-reference markers for constants that cannot be resolved.
 */
function collectTsxMermaidSources(src) {
  const constants = collectStringConstants(src);

  const sources = [];
  const componentRe = /<MermaidDiagram\b[^>]*\bchart\s*=\s*(?:\{\s*([A-Za-z_$][\w$]*)\s*\}|\{\s*`([\s\S]*?)`\s*\}|["']([^"']*)["'])[^>]*\/?>/g;
  let component = componentRe.exec(src);
  while (component !== null) {
    const raw = component[2] ?? component[3] ?? constants.get(component[1]);
    sources.push(raw === undefined ? `__UNRESOLVED__:${component[1]}` : normalizeMermaidSource(raw));
    component = componentRe.exec(src);
  }
  return sources;
}

/**
 * Normalizes a URL for comparison.
 * @param {string} url - The raw URL string.
 * @return {string} The URL without its query, fragment, or trailing slashes, converted to lowercase.
 */
function normalizeUrl(url) {
  return url
    .trim()
    .replace(/[#?].*$/, "")
    .replace(/\/+$/, "")
    .toLowerCase();
}

/**
 * Masks comments, regex literals and template text, preserving executable interpolations.
 * @param {string} src - The module source text.
 * @param {boolean} preserveQuotedStrings - Keep single/double-quoted contents for literal extraction.
 * @param {{uncertain?: boolean, interpolation?: boolean}} resolution - Records unresolved code.
 * @param {boolean} stopAtClosingBrace - Stop at the end of a recursive interpolation scan.
 * @return {string} The source with non-code contents replaced by spaces, preserving offsets.
 */
function blankNonCodeText(src, preserveQuotedStrings = true, resolution = {}, stopAtClosingBrace = false, initialAsync = null, initialGenerator = false) {
  const blank = (text) => text.replace(/[^\n]/g, " ");
  let out = "";
  let index = 0;
  let canStartRegex = true;
  let lastToken = "";
  const controlParens = [];
  const braces = [];
  // Track whether `await` is a keyword (true: async function or ES module top-level),
  // an ordinary identifier (false: classic top-level or non-async function), or unknown (null).
  const asyncStack = [initialAsync === true ? true : initialAsync === false ? false : null];
  let pendingAsync = false;
  let pendingFnAsync = null;
  const parenAsyncStack = [];
  let lastParenAsync = null;
  // Track whether `yield` is inside an established generator function (`function*`).
  const generatorStack = [initialGenerator === true];
  let pendingFnGenerator = null;
  const parenGeneratorStack = [];
  let lastParenGenerator = null;
  // Consume whole Unicode identifiers (incl. \u escapes) so `πreturn` is never split into `return`.
  const wordRe = /(?:[\p{ID_Start}$_]|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\})(?:[\p{ID_Continue}$\u200C\u200D]|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\})*/uy;
  while (index < src.length) {
    const char = src[index];
    const next = src[index + 1];
    if (stopAtClosingBrace && char === "}" && braces.length === 0) break;
    if (char === "/" && next === "/") {
      // JavaScript line terminators: LF, CR, LS (U+2028) and PS (U+2029). Code after any
      // of them is executable and must stay visible (e.g. a following mermaid.render call).
      const lineEnd = src.slice(index).search(/[\n\r\u2028\u2029]/);
      const stop = lineEnd === -1 ? src.length : index + lineEnd;
      out += blank(src.slice(index, stop));
      index = stop;
      continue;
    }
    if (char === "/" && next === "*") {
      const commentEnd = src.indexOf("*/", index + 2);
      const stop = commentEnd === -1 ? src.length : commentEnd + 2;
      out += src.slice(index, stop).replace(/[^\n\r\u2028\u2029]/g, " ");
      index = stop;
      continue;
    }
    if (char === "/" && canStartRegex === null) resolution.uncertain = true;
    if (char === "/" && canStartRegex === true) {
      let cursor = index + 1;
      let inClass = false;
      while (cursor < src.length && src[cursor] !== "\n" && src[cursor] !== "\r") {
        if (src[cursor] === "\\") { cursor += 2; continue; }
        if (src[cursor] === "[") inClass = true;
        else if (src[cursor] === "]") inClass = false;
        else if (src[cursor] === "/" && !inClass) break;
        cursor++;
      }
      if (src[cursor] === "/") {
        cursor++;
        while (/[A-Za-z]/.test(src[cursor] ?? "")) cursor++;
        out += blank(src.slice(index, cursor));
        index = cursor;
        canStartRegex = false;
        lastToken = "regex";
        continue;
      }
    }
    if (char === "`" || char === '"' || char === "'") {
      let cursor = index + 1;
      let maskedBody = "";
      while (cursor < src.length) {
        if (src[cursor] === "\\") {
          // CRLF is one line terminator; stopping at its LF would end the literal early.
          const escapeEnd = cursor + (src.startsWith("\r\n", cursor + 1) ? 3 : 2);
          maskedBody += blank(src.slice(cursor, escapeEnd));
          cursor = escapeEnd;
          continue;
        }
        if (src[cursor] === char) break;
        if (char !== "`" && src[cursor] === "\n") break;
        if (char === "`" && src[cursor] === "$" && src[cursor + 1] === "{") {
          // Interpolations execute code. Keep it offset-aligned for discovery,
          // including nested templates, while declining to evaluate its effects.
          resolution.interpolation = true;
          const expression = blankNonCodeText(src.slice(cursor + 2), preserveQuotedStrings, resolution, true, asyncStack.at(-1) ?? null, generatorStack.at(-1) ?? false);
          (resolution.interpolations ??= []).push(expression);
          maskedBody += "${" + expression;
          cursor += 2 + expression.length;
          if (src[cursor] === "}") { maskedBody += "}"; cursor++; }
          else resolution.uncertain = true;
          continue;
        }
        maskedBody += blank(src[cursor]);
        cursor += 1;
      }
      const body = src.slice(index + 1, Math.min(cursor, src.length));
      out += char + (char === "`" ? maskedBody : !preserveQuotedStrings ? blank(body) : body) + (src[cursor] === char ? char : "");
      index = Math.min(cursor + (src[cursor] === char ? 1 : 0), src.length);
      canStartRegex = false;
      lastToken = "string";
      continue;
    }
    wordRe.lastIndex = index;
    const word = wordRe.exec(src)?.[0];
    if (word) {
      // An escaped spelling (\u0073rc) names the same binding as its decoded form, which the
      // textual binding analysis cannot match without shifting offsets: leave it unresolved.
      if (word.includes("\\")) resolution.uncertain = true;
      out += word;
      index += word.length;
      if (lastToken !== "." && word === "async") {
        pendingAsync = true;
      } else if (lastToken !== "." && word === "function") {
        pendingFnAsync = pendingAsync;
        pendingAsync = false;
        pendingFnGenerator = false;
      } else if (lastToken !== "function") {
        // Keep pendingAsync only across `async` followed by `function`, `*`, `(`, or a single-param arrow identifier.
        if (lastToken !== "async") pendingAsync = false;
      }
      if (lastToken === ".") {
        canStartRegex = false;
      } else if (word === "await") {
        // `await` is only a unary operator keyword in async functions or ES module top-level;
        // in non-async contexts (or declaration heads) it is an identifier, so `/` is division.
        const declHead = /^(?:var|let|const|function|class)$/.test(lastToken);
        const asyncCtx = asyncStack.at(-1) ?? null;
        canStartRegex = declHead ? false : asyncCtx === true ? true : asyncCtx === false ? false : null;
      } else if (word === "yield") {
        // `yield` is only a unary operator keyword when generator context is established;
        // otherwise it may be an identifier, so leave `/` unresolved rather than masking code.
        const declHead = /^(?:var|let|const|function|class)$/.test(lastToken);
        canStartRegex = declHead ? false : generatorStack.at(-1) === true ? true : null;
      } else {
        canStartRegex = /^(?:return|throw|case|delete|void|typeof|instanceof|in|else|do)$/.test(word)
          // `of` is an ordinary identifier outside a for head; leave its slash unresolved.
          || (word === "of" ? null : false);
      }
      // A member name (obj.if) is a property, never a control keyword or statement head.
      lastToken = lastToken === "." ? "member" : word;
      continue;
    }
    if ((char === "+" || char === "-") && next === char) {
      out += char + next;
      index += 2;
      canStartRegex = false;
      lastToken = char + next;
      continue;
    }
    if (char === "=" && next === ">") {
      out += "=>";
      index += 2;
      canStartRegex = true;
      pendingFnAsync = lastParenAsync !== null ? lastParenAsync : pendingAsync;
      pendingAsync = false;
      lastParenAsync = null;
      pendingFnGenerator = false;
      lastParenGenerator = null;
      lastToken = "=>";
      continue;
    }
    if (!/\s/.test(char)) {
      if (char === "*" && lastToken === "function") {
        pendingFnGenerator = true;
      }
      if (char === "(") {
        const isControl = /^(?:if|while|for|with|switch|catch)$/.test(lastToken);
        controlParens.push(isControl);
        parenAsyncStack.push(pendingFnAsync !== null ? pendingFnAsync : pendingAsync ? true : null);
        pendingAsync = false;
        pendingFnAsync = null;
        parenGeneratorStack.push(pendingFnGenerator);
        pendingFnGenerator = null;
      }
      if (char === "{") {
        // Object expressions end an operand; statement blocks permit a new regex.
        // A colon may end a label or case (statement block) or a property/ternary
        // (object expression), so it stays ambiguous like callable bodies.
        braces.push(/^(?:=|\(|\[|,|return|yield)$/.test(lastToken) ? false
          : /^(?:;|\{|else|try|finally|do|control-end)$/.test(lastToken) || lastToken === "" ? true : null);
        if (pendingFnAsync !== null) {
          asyncStack.push(pendingFnAsync);
          pendingFnAsync = null;
        } else if (lastToken === ")" && lastParenAsync !== null) {
          asyncStack.push(lastParenAsync);
        } else {
          asyncStack.push(asyncStack.at(-1) ?? null);
        }
        lastParenAsync = null;
        pendingAsync = false;
        if (pendingFnGenerator !== null) {
          generatorStack.push(pendingFnGenerator);
          pendingFnGenerator = null;
        } else if (lastToken === ")" && lastParenGenerator !== null) {
          generatorStack.push(lastParenGenerator);
        } else {
          generatorStack.push(generatorStack.at(-1) ?? false);
        }
        lastParenGenerator = null;
      }
      if (char === "}") {
        if (asyncStack.length > 1) asyncStack.pop();
        lastParenAsync = null;
        pendingAsync = false;
        pendingFnAsync = null;
        if (generatorStack.length > 1) generatorStack.pop();
        lastParenGenerator = null;
        pendingFnGenerator = null;
      }
      const controlEnd = char === ")" && (controlParens.pop() ?? false);
      if (char === ")") {
        lastParenAsync = parenAsyncStack.pop() ?? null;
        lastParenGenerator = parenGeneratorStack.pop() ?? null;
      } else if (char === ";") {
        pendingAsync = false;
        pendingFnAsync = null;
        lastParenAsync = null;
        pendingFnGenerator = null;
        lastParenGenerator = null;
      }
      canStartRegex = char === "}" ? (braces.pop() ?? null)
        : char === ")" ? controlEnd : /[=(:,\[!&|?{;+\-*/%~^<>]/.test(char);
      lastToken = controlEnd ? "control-end" : char;
    }
    out += char;
    index += 1;
  }
  return out;
}

/** 読み飛ばしてよいトップレベル宣言の開始キーワード。これ以外に出会ったら走査を止める。 */
const DECLARATION_HEAD_RE = /(?:export|const|let|var|type|interface|declare|enum)\b/y;

/** 実行される本体を持たない宣言（型エイリアス・interface・ambient 宣言）の先頭。 */
const TYPE_ONLY_HEAD_RE = /^\s*(?:export\s+(?:default\s+)?)?(?:declare\b|(?:declare\s+)?(?:type|interface)\b)/;

/**
 * Skips the quoted string that starts at the given position.
 * @param {string} code - The module source with comments and template literal bodies blanked.
 * @param {number} start - The index of the opening quote.
 * @returns {number} The index of the closing quote, or the end of the source when unterminated.
 */
function skipQuoted(code, start) {
  const quote = code[start];
  let index = start + 1;
  while (index < code.length) {
    if (code[index] === "\\") {
      index += 2;
      continue;
    }
    if (code[index] === quote) return index;
    if (quote !== "`" && code[index] === "\n") return index - 1;
    index += 1;
  }
  return code.length;
}

/**
 * Removes insignificant whitespace from code while keeping string, template and regex literals intact.
 *
 * Whitespace between two identifier characters collapses to one space. Returns `undefined` when the
 * text cannot be compared safely (unterminated literal, comment), so callers must treat it as unresolved.
 *
 * @param {string} text - Source text to compact.
 * @returns {string | undefined} Compacted text, or undefined when literals cannot be delimited.
 */
function compactCodePreservingLiterals(text) {
  let out = "";
  let prev = "";
  let pendingSpace = false;
  let pendingLine = false;
  let ahead = "";
  const emit = chunk => {
    // A line terminator only changes automatic semicolon insertion inside restricted
    // productions: after return/throw/break/continue/yield/async, or before postfix
    // ++/--. Keep it distinguishable there; elsewhere it is ordinary whitespace.
    if (pendingLine && (/(?:^|[^\w$])(?:return|throw|break|continue|yield|async)$/.test(out) || /^(?:\+\+|--)/.test(ahead))) out += "\n";
    else if (pendingSpace && /[\w$]/.test(out.at(-1) ?? "") && /[\w$]/.test(chunk[0])) out += " ";
    pendingSpace = false;
    pendingLine = false;
    out += chunk;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    ahead = text.slice(i, i + 2);
    if (c === "'" || c === '"' || c === "`") {
      const end = skipQuoted(text, i);
      if (text[end] !== c) return undefined;
      emit(text.slice(i, end + 1));
      i = end;
      prev = c;
      continue;
    }
    if (c === "/") {
      if (text[i + 1] === "/" || text[i + 1] === "*") return undefined;
      if (!prev || "(,=:[!&|?{};".includes(prev)) {
        let j = i + 1;
        let inClass = false;
        while (j < text.length && (inClass || text[j] !== "/")) {
          if (text[j] === "\n") return undefined;
          if (text[j] === "\\") j++;
          else if (text[j] === "[") inClass = true;
          else if (text[j] === "]") inClass = false;
          j++;
        }
        if (j >= text.length) return undefined;
        while (/[a-z]/i.test(text[j + 1] ?? "")) j++;
        emit(text.slice(i, j + 1));
        i = j;
        prev = "/";
        continue;
      }
    }
    if (/\s/.test(c)) {
      pendingSpace = true;
      if (/[\n\r\u2028\u2029]/.test(c)) pendingLine = true;
      continue;
    }
    emit(c);
    prev = c;
  }
  return out;
}

/**
 * Masks balanced type-parameter and type-argument lists while preserving source offsets.
 *
 * Arrow operators inside these lists are ignored so function-type syntax does not close the list.
 * @param {string} head - The declaration head to mask.
 * @return {string} The head with each balanced angle-bracket list replaced by spaces.
 */
function maskTypeArguments(head) {
  const chars = [...head];
  const opens = [];
  for (let index = 0; index < chars.length; index += 1) {
    if (chars[index] === "=" && chars[index + 1] === ">") {
      index += 1;
      continue;
    }
    if (chars[index] === "<") opens.push(index);
    else if (chars[index] === ">" && opens.length > 0) {
      for (let cursor = opens.pop(); cursor <= index; cursor += 1) chars[cursor] = " ";
    }
  }
  return chars.join("");
}

/**
 * Finds the `=` that opens a declaration's initializer.
 *
 * Everything before it is a type annotation, where an arrow is just part of a function type.
 * Arrows and comparison operators contain an `=` of their own, so they are stepped over rather
 * than mistaken for the boundary.
 * @param {string} head - The declaration head with its type-argument lists already masked.
 * @returns {number} The index of the initializer `=`, or -1 when the declaration has no initializer.
 */
function initializerBoundary(head) {
  for (let index = 0; index < head.length; index += 1) {
    if (head[index] !== "=") continue;
    // `=>` / `==` / `===` / `!=` / `<=` / `>=` はいずれも初期化子の開始ではない。
    if (head[index + 1] === ">" || head[index + 1] === "=") continue;
    if (index > 0 && "=!<>".includes(head[index - 1])) continue;
    return index;
  }
  return -1;
}

/**
 * Advances past a top-level declaration when it can be safely skipped during import scanning.
 * @param {string} code - Module source with comments and template literal bodies blanked.
 * @param {number} start - Position at the beginning of the declaration.
 * @returns {number} The position after the declaration, or `-1` if scanning must stop.
 */
function skipTopLevelDeclaration(code, start) {
  DECLARATION_HEAD_RE.lastIndex = start;
  if (!DECLARATION_HEAD_RE.test(code)) return -1;
  const headEnd = code.slice(start).search(/[{;\n]/);
  const head = headEnd === -1 ? code.slice(start) : code.slice(start, start + headEnd);
  // 型引数リストを伏せてから境界を探す。伏せないと `<T = string>` の `=` を初期化子の開始と
  // 誤認し、`new Map<string, () => void>()` の型引数内のアローを実行本体の開始と誤認する。
  // どちらも走査を止め、後続の実 import 配下の本文が監査対象から丸ごと外れる。
  const maskedHead = maskTypeArguments(head);
  const boundary = initializerBoundary(maskedHead);
  const initializer = boundary === -1 ? "" : maskedHead.slice(boundary + 1);
  if (!TYPE_ONLY_HEAD_RE.test(head) && (/\b(?:function|class)\b/.test(head) || /=>/.test(initializer)))
    return -1;

  let depth = 0;
  let index = start;
  while (index < code.length) {
    const char = code[index];
    if (char === '"' || char === "'" || char === "`") {
      index = skipQuoted(code, index) + 1;
      continue;
    }
    if (char === "(" || char === "[" || char === "{") depth += 1;
    else if (char === ")" || char === "]" || char === "}") {
      depth -= 1;
      if (depth < 0) return -1;
      // ブロックで閉じる宣言（`interface X { … }` 等）はセミコロンを伴わないことがある。
      if (depth === 0 && char === "}" && !/^\s*;/.test(code.slice(index + 1))) return index + 1;
    } else if (char === ";" && depth === 0) return index + 1;
    index += 1;
  }
  return -1;
}

/**
 * Collects relative module specifiers from import declarations in a module's prelude.
 *
 * @param {string} src - The module source text.
 * @returns {string[]} The relative specifiers of the module's import declarations.
 */
function collectLocalImportSpecifiers(src) {
  const code = blankNonCodeText(src);
  // 空白（＝空白化済みコメントを含む）と "use client" 等のディレクティブは読み飛ばす。
  const skipRe = /(?:\s+|["'][^"'\n]*["']\s*;?)/y;
  // 名前付き / default / namespace / type とその組み合わせ。取りこぼすとそのモジュール配下の
  // 本文が監査対象から丸ごと外れる。
  const importRe =
    /import\s+(?:type\s+)?(?:[\w$]+\s*,\s*)?(?:\{[^}]*\}|\*\s+as\s+[\w$]+|[\w$]+)\s+from\s*(["'])([^"']+)\1(?:\s*(?:with|assert)\s*\{[^}]*\})?\s*;?/y;
  // 副作用 import（`import "./styles.css";`）。辿る対象ではないが、prelude の途中で
  // 走査が止まって後続の実 import を見落とさないよう、ここで消費する。
  const sideEffectRe = /import\s*(["'])([^"']+)\1(?:\s*(?:with|assert)\s*\{[^}]*\})?\s*;?/y;

  const specifiers = [];
  let cursor = 0;
  while (cursor < code.length) {
    skipRe.lastIndex = cursor;
    const skipped = skipRe.exec(code);
    if (skipped !== null) {
      cursor = skipRe.lastIndex;
      continue;
    }
    importRe.lastIndex = cursor;
    sideEffectRe.lastIndex = cursor;
    const declaration = importRe.exec(code) ?? sideEffectRe.exec(code);
    if (declaration === null) {
      // import 群の途中に挟まったトップレベル宣言（`export const revalidate = false;` 等）で
      // 走査を止めると、後続の実 import 配下の本文が丸ごと監査対象から外れる。
      const resumed = skipTopLevelDeclaration(code, cursor);
      if (resumed === -1) break;
      cursor = resumed;
      continue;
    }
    if (declaration[2].startsWith(".")) specifiers.push(declaration[2]);
    cursor += declaration[0].length;
  }
  return specifiers;
}

// --------------------------------------------------------------------------
// インベントリ抽出
// --------------------------------------------------------------------------

/**
 * Extracts structural elements and external links from Markdown source.
 *
 * @param {string} src - The complete Markdown source to inspect.
 * @return {Object} An inventory containing headings, list items, code blocks, table rows, paragraphs, Mermaid sources, SVG elements, callouts, and external links with occurrence counts where applicable.
 */
function inventoryMarkdown(src) {
  const lines = src.split(/\r?\n/);
  const proseSource = stripMarkdownFences(src);
  const headings = [];
  const listTexts = [];
  let listItems = 0;
  let codeBlocks = 0;
  let tableRows = 0;
  let inFence = false;
  let fenceLanguage = "";
  let fenceLines = [];
  const codeBlockTexts = [];
  const tableRowTexts = [];
  const mermaidSources = [];
  const paragraphTexts = [];
  let paragraphLines = [];

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    paragraphTexts.push(normalize(stripMarkdownInline(paragraphLines.join(" "))));
    paragraphLines = [];
  };

  for (const line of lines) {
    const fence = /^\s*(```|~~~)\s*([^\s]*)/.exec(line);
    if (fence) {
      flushParagraph();
      if (!inFence) {
        codeBlocks += 1;
        fenceLanguage = fence[2].toLowerCase();
        fenceLines = [];
      } else {
        const rawBlock = fenceLines.join("\n");
        if (fenceLanguage === "mermaid") {
          mermaidSources.push(normalizeMermaidSource(rawBlock));
        } else {
          codeBlockTexts.push(normalize(rawBlock));
        }
      }
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      fenceLines.push(line);
      continue;
    }

    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      flushParagraph();
      headings.push({
        level: heading[1].length,
        text: normalize(stripMarkdownInline(heading[2])),
      });
      continue;
    }
    const listItem = /^\s*(?:[-*+]|\d+\.)\s+(\S.*)$/.exec(line);
    if (listItem) {
      flushParagraph();
      listItems += 1;
      listTexts.push(normalize(stripMarkdownInline(listItem[1])));
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && !/^\s*\|?\s*:?-{3,}/.test(line)) {
      flushParagraph();
      tableRows += 1;
      tableRowTexts.push(normalize(stripMarkdownInline(line.replace(/^\s*\||\|\s*$/g, ""))));
      continue;
    }
    if (
      line.trim() === "" ||
      /^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line) ||
      /^\s*(?:>|<[^>]+>)/.test(line) ||
      /^\s*\|?\s*:?-{3,}/.test(line)
    ) {
      flushParagraph();
      continue;
    }
    paragraphLines.push(line.trim());
  }
  flushParagraph();

  return {
    headings,
    listTexts,
    listItems,
    codeBlocks,
    tableRows,
    codeBlockTexts,
    tableRowTexts,
    paragraphTexts,
    mermaidSources,
    svgElements: collectSvgElements(proseSource),
    calloutElements: collectMarkdownCalloutElements(proseSource),
    externalLinks: collectUrls(src),
  };
}

/**
 * Builds an inventory of headings and content elements found in an HTML document.
 * @param {string} src - The HTML source to inspect.
 * @return {Object} The inventory of headings, lists, code blocks, table rows, paragraphs, Mermaid sources, SVG elements, callouts, and external links.
 */
function readHtmlAttribute(attributes, name) {
  // 属性を左から順に「名前＋値」の 1 組ずつ消費してから名前を比較する。名前の検索だと
  // title="x id=other" の引用値内の id= に一致し、data-id= の id にも一致しうる。
  const attributeRe = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  const wanted = name.toLowerCase();
  for (const match of attributes.matchAll(attributeRe)) {
    // 値はブラウザと同じく文字参照を復号してから返す。data-for="a&amp;b" と id="a&#38;b" は
    // どちらも "a&b" を指すため、生の値で比較すると対応するコード本文が監査から外れる。
    if (match[1].toLowerCase() === wanted) return decodeAttributeValue(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return undefined;
}

const htmlAttributesPattern = String.raw`((?:[^>"']|"[^"]*"|'[^']*')*)`;

/** Pair `{}`, `()`, `[]` and record each `{`'s enclosing `{` in one linear pass over masked `executable`. */
function pairCodeDelimiters(executable) {
  const braceClose = new Map();
  const braceParent = new Map();
  const parenOpen = new Map();
  const parenClose = new Map();
  const bracketOpen = new Map();
  const bracketClose = new Map();
  const braceStack = [];
  const parenStack = [];
  const bracketStack = [];
  for (let i = 0; i < executable.length; i++) {
    const ch = executable[i];
    if (ch === "{") {
      braceParent.set(i, braceStack.length > 0 ? braceStack[braceStack.length - 1] : -1);
      braceStack.push(i);
    } else if (ch === "}") {
      if (braceStack.length > 0) braceClose.set(braceStack.pop(), i);
    } else if (ch === "(") {
      parenStack.push(i);
    } else if (ch === ")") {
      if (parenStack.length > 0) {
        const open = parenStack.pop();
        parenOpen.set(i, open);
        parenClose.set(open, i);
      }
    } else if (ch === "[") {
      bracketStack.push(i);
    } else if (ch === "]") {
      if (bracketStack.length > 0) {
        const open = bracketStack.pop();
        bracketOpen.set(i, open);
        bracketClose.set(open, i);
      }
    }
  }
  return { braceClose, braceParent, parenOpen, parenClose, bracketOpen, bracketClose };
}

/** Prove ordinary initialization and all enclosing callable activations precede rendering. */
/** Braced function bodies in source order: { start, body (open brace), end (after close), name, nameIndex }. */
function functionBodies(executable, delimiters = null) {
  const braceClose = delimiters?.braceClose ?? pairCodeDelimiters(executable).braceClose;
  return Array.from(
    executable.matchAll(/(?<![\p{ID_Continue}$.])function(?:\s*\*\s*([\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*)?|\s+([\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*))?\s*\([^(){}]*\)\s*\{|(?:\([^(){}]*\)|[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*)\s*=>\s*\{/gu),
    head => {
      const body = head.index + head[0].length - 1;
      const close = braceClose.get(body);
      const end = close === undefined ? executable.length : close + 1;
      const name = head[1] ?? head[2];
      return { start: head.index, body, end, name, nameIndex: name ? head.index + head[0].indexOf(name, 8) : -1 };
    }
  );
}

/**
 * Adds callable bodies that `functionBodies` cannot match: concise methods, accessors, and
 * functions/arrows whose parameters contain nested parens or patterns. A call followed by a
 * separate block looks the same without a parser and is kept as a scope, so it stays unproven.
 */
function callableScopes(executable, functions, delimiters = null) {
  const { braceClose, braceParent, parenOpen, bracketOpen } = delimiters ?? pairCodeDelimiters(executable);
  const known = new Set(functions.map(fn => fn.body));
  const scopes = [...functions];
  const CONTROL_KEYWORDS = new Set(["if", "while", "for", "with", "switch", "catch"]);
  const EXPR_BEFORE_OBJECT_KEYWORDS = new Set([
    "return", "throw", "yield", "await", "typeof", "void", "delete", "in", "instanceof", "of", "new",
  ]);
  const STMT_BEFORE_BLOCK_KEYWORDS = new Set(["else", "try", "finally", "do"]);
  const skipWsBack = pos => {
    while (pos >= 0 && /\s/.test(executable[pos])) pos--;
    return pos;
  };
  const skipWsForward = pos => {
    while (pos < executable.length && /\s/.test(executable[pos])) pos++;
    return pos;
  };
  const readIdentBack = endIdx => {
    if (endIdx < 0) return null;
    let i = endIdx;
    while (i >= 0) {
      const ch = executable[i];
      if (/[A-Za-z0-9_$]/.test(ch)) { i--; continue; }
      if (ch.charCodeAt(0) >= 0x80) {
        const start = i > 0 && ch.charCodeAt(0) >= 0xdc00 && ch.charCodeAt(0) <= 0xdfff ? i - 1 : i;
        if (/^[\p{ID_Continue}]$/u.test(executable.slice(start, i + 1))) { i = start - 1; continue; }
      }
      break;
    }
    if (i === endIdx) return null;
    return { word: executable.slice(i + 1, endIdx + 1), start: i + 1 };
  };
  const matchControlKeywordBeforeParen = openParen => {
    const kwEnd = skipWsBack(openParen - 1);
    const ident = readIdentBack(kwEnd);
    if (!ident) return null;
    if (ident.word === "await") {
      const beforeAwait = skipWsBack(ident.start - 1);
      if (beforeAwait < 0 || executable[beforeAwait] === ".") return null;
      const prev = readIdentBack(beforeAwait);
      if (!prev || prev.word !== "for") return null;
      const beforeFor = skipWsBack(prev.start - 1);
      if (beforeFor >= 0 && executable[beforeFor] === ".") return null;
      return { keyword: "for await", start: prev.start };
    }
    if (!CONTROL_KEYWORDS.has(ident.word)) return null;
    const beforeKw = skipWsBack(ident.start - 1);
    if (beforeKw >= 0 && executable[beforeKw] === ".") return null;
    return { keyword: ident.word, start: ident.start };
  };
  const isClassBodyBrace = b => {
    let k = skipWsBack(b - 1);
    let steps = 0;
    while (k >= 0 && steps++ < 64) {
      const ch = executable[k];
      if (ch === ")") {
        const op = parenOpen.get(k);
        if (op === undefined) return false;
        k = skipWsBack(op - 1);
        continue;
      }
      if (ch === "]") {
        const ob = bracketOpen.get(k);
        if (ob === undefined) return false;
        k = skipWsBack(ob - 1);
        continue;
      }
      if (ch === ".") {
        k = skipWsBack(k - 1);
        continue;
      }
      const ident = readIdentBack(k);
      if (!ident) return false;
      if (ident.word === "class") {
        const beforeClass = skipWsBack(ident.start - 1);
        return beforeClass < 0 || executable[beforeClass] !== ".";
      }
      k = skipWsBack(ident.start - 1);
    }
    return false;
  };
  const isSwitchBrace = b => {
    const p = skipWsBack(b - 1);
    if (p < 0 || executable[p] !== ")") return false;
    const op = parenOpen.get(p);
    if (op === undefined) return false;
    return matchControlKeywordBeforeParen(op)?.keyword === "switch";
  };
  const braceKind = new Map();
  const classifyBraceDirect = b => {
    if (b > 0 && executable[b - 1] === "$") return "interpolation";
    const p = skipWsBack(b - 1);
    if (p < 0) return "statement";
    const ch = executable[p];
    if (ch === ">" && p > 0 && executable[p - 1] === "=") return "statement";
    if (ch === "{" || ch === ":") return null;
    if (ch === ";" || ch === "}") return "statement";
    if ("([,=?&|+-*/%^!~<>".includes(ch)) return "object";
    if (ch === ")" || ch === "]") return isClassBodyBrace(b) ? "class" : "statement";
    const wordInfo = readIdentBack(p);
    if (!wordInfo) return "statement";
    const beforeWord = skipWsBack(wordInfo.start - 1);
    const isMemberProp = beforeWord >= 0 && executable[beforeWord] === ".";
    if (isClassBodyBrace(b)) return "class";
    if (!isMemberProp && EXPR_BEFORE_OBJECT_KEYWORDS.has(wordInfo.word)) return "object";
    if (!isMemberProp && wordInfo.word === "default") {
      const prevW = readIdentBack(beforeWord);
      return prevW?.word === "export" ? "object" : "statement";
    }
    if (!isMemberProp && STMT_BEFORE_BLOCK_KEYWORDS.has(wordInfo.word)) return "statement";
    return "statement";
  };
  const resolveBraceWithParent = (b, parentKind) => {
    const p = skipWsBack(b - 1);
    const ch = executable[p];
    if (ch === "{") return parentKind === "interpolation" ? "object" : "statement";
    // ch === ":"
    if (parentKind === "object") return "object";
    const parent = braceParent.get(b) ?? -1;
    if (parent >= 0 && isSwitchBrace(parent)) {
      const close = braceClose.get(b);
      const afterClose = close === undefined ? -1 : skipWsForward(close + 1);
      return afterClose < executable.length && afterClose >= 0 && executable[afterClose] === ":" ? "object" : "statement";
    }
    const beforeColon = skipWsBack(p - 1);
    const labelIdent = readIdentBack(beforeColon);
    if (labelIdent && /^[\p{ID_Start}$_]/u.test(labelIdent.word)) {
      const beforeLabel = skipWsBack(labelIdent.start - 1);
      if (beforeLabel < 0 || ";{}:)".includes(executable[beforeLabel])) return "statement";
      const prevWord = readIdentBack(beforeLabel);
      if (prevWord && (prevWord.word === "else" || prevWord.word === "do")) return "statement";
      const hasNewlineBeforeLabel = /[\r\n\u2028\u2029]/.test(executable.slice(beforeLabel + 1, labelIdent.start));
      if (
        hasNewlineBeforeLabel &&
        !/[?&=|,+*/%^!~<>([:\-]/.test(executable[beforeLabel]) &&
        !(prevWord && EXPR_BEFORE_OBJECT_KEYWORDS.has(prevWord.word))
      ) {
        return "statement";
      }
      return "object";
    }
    return "object";
  };
  const classifyBrace = startBrace => {
    if (startBrace < 0) return "statement";
    if (braceKind.has(startBrace)) return braceKind.get(startBrace);
    const chain = [];
    let cur = startBrace;
    while (cur >= 0 && !braceKind.has(cur)) {
      const direct = classifyBraceDirect(cur);
      if (direct !== null) {
        braceKind.set(cur, direct);
        break;
      }
      chain.push(cur);
      cur = braceParent.get(cur) ?? -1;
    }
    let resolved = cur < 0 ? "statement" : braceKind.get(cur);
    for (let i = chain.length - 1; i >= 0; i--) {
      const b = chain[i];
      resolved = resolveBraceWithParent(b, resolved);
      braceKind.set(b, resolved);
    }
    return braceKind.get(startBrace);
  };
  for (const body of braceParent.keys()) {
    if (known.has(body)) continue;
    let k = skipWsBack(body - 1);
    if (k >= 1 && executable[k] === ">" && executable[k - 1] === "=") {
      k = skipWsBack(k - 2);
    }
    if (k < 0 || executable[k] !== ")") continue;
    const start = parenOpen.get(k);
    if (start === undefined) continue;
    const control = matchControlKeywordBeforeParen(start);
    if (control) {
      // `{ if(key) {} }`, `{ nested: { if(key) {} } }`, and `class C { if(key) {} }` are methods, not statements.
      if (control.keyword === "for await") continue;
      const enclosing = braceParent.get(body) ?? -1;
      const enclosingKind = classifyBrace(enclosing);
      if (enclosingKind !== "object" && enclosingKind !== "class") continue;
    }
    const close = braceClose.get(body);
    scopes.push({ start, body, end: close === undefined ? executable.length : close + 1, name: undefined, nameIndex: -1 });
  }
  return scopes.sort((a, b) => a.body - b.body);
}

/** Loop extents (keyword through body end) for braced and unbraced for/while/do loops. */
function loopExtents(executable) {
  const loops = [];
  const doWhileStarts = new Set();
  for (const head of executable.matchAll(/(?<![\p{ID_Continue}$.])(?:(for(?:\s+await)?|while)\s*\(|(do)(?![\p{ID_Continue}$]))/gu)) {
    if (/\.\s*$/.test(executable.slice(0, head.index))) continue;
    if (head[2]) {
      if (/^\s*:/.test(executable.slice(head.index + 2))) continue;
      let bodyStart = head.index + 2;
      while (bodyStart < executable.length && /\s/.test(executable[bodyStart])) bodyStart++;
      if (bodyStart >= executable.length) continue;
      const bodyEnd = findStatementEnd(executable, bodyStart);
      const whileMatch = /^\s*(while)(?![\p{ID_Continue}$])\s*\(/u.exec(executable.slice(bodyEnd));
      let end = bodyEnd;
      if (whileMatch) {
        const whileIdx = bodyEnd + whileMatch[0].indexOf(whileMatch[1]);
        doWhileStarts.add(whileIdx);
        const closeParen = findMatchingClose(executable, bodyEnd + whileMatch[0].length - 1, "(", ")");
        if (closeParen >= 0) {
          const semi = /^[ \t]*;/.exec(executable.slice(closeParen + 1));
          end = closeParen + 1 + (semi ? semi[0].length : 0);
        }
      }
      if (end > bodyStart) loops.push({ start: head.index, open: bodyStart, end });
      continue;
    }
    if (head[1] === "while" && doWhileStarts.has(head.index)) continue;
    const openParen = head.index + head[0].length - 1;
    const closeParen = findMatchingClose(executable, openParen, "(", ")");
    if (closeParen < 0) continue;
    let bodyStart = closeParen + 1;
    while (bodyStart < executable.length && /\s/.test(executable[bodyStart])) bodyStart++;
    if (bodyStart >= executable.length) continue;
    const end = findStatementEnd(executable, bodyStart);
    if (end > bodyStart) loops.push({ start: head.index, open: bodyStart, end });
  }
  return loops;
}

/**
 * Collect matching `[...]` pairs and each opener's immediately preceding token type in one pass over masked JS `src`.
 * `prevIsObjectExpr` tells `{...}[key]` member access apart from an array literal that follows a block's `}`.
 */
function collectBracketPairsWithPrevToken(src) {
  let depth = 0;
  let bracketDepth = 0;
  let lastToken = "";
  let lastTokenType = "";
  let forAwaitPending = false;
  let inTemplate = false;
  const controlParens = [];
  const templateBraceDepths = [];
  const bracketStack = [];
  const pendingTernaries = [];
  const objectBraces = [];
  let closedObjectExpr = false;
  const pairs = [];
  const wordRe = /(?:[\p{ID_Start}$_]|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\})(?:[\p{ID_Continue}$\u200C\u200D]|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\})*/uy;
  const numRe = /(?:0[xX][0-9a-fA-F_]+n?|0[bB][01_]+n?|0[oO][0-7_]+n?|\d[\d_]*n|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?\d[\d_]*)?|\.\d[\d_]*(?:[eE][+-]?\d[\d_]*)?)/y;
  const markForHeaderNonLhs = () => {
    const topControl = controlParens.at(-1);
    if (
      topControl?.kind === "for" &&
      depth === topControl.depth &&
      bracketDepth === topControl.brackets &&
      !topControl.sawSemi &&
      !topControl.sawOf
    ) {
      topControl.sawNonLhs = true;
    }
  };
  const markForHeaderNeedsMember = () => {
    const topControl = controlParens.at(-1);
    if (
      topControl?.kind === "for" &&
      depth === topControl.depth &&
      bracketDepth === topControl.brackets &&
      !topControl.sawSemi &&
      !topControl.sawOf
    ) {
      topControl.needsMember = true;
    }
  };
  const clearForHeaderNeedsMember = () => {
    const topControl = controlParens.at(-1);
    if (
      topControl?.kind === "for" &&
      depth === topControl.depth &&
      bracketDepth === topControl.brackets &&
      !topControl.sawSemi &&
      !topControl.sawOf
    ) {
      topControl.needsMember = false;
    }
  };
  // A `{` opens an object expression only where an operand is expected; elsewhere it opens a block or a body.
  // A lone `.` before `{` can only be the end of a spread, and `default {` only an `export default`.
  const expectsOperand = () =>
    lastTokenType === "op"
      ? !/^(?:;|=>|\+\+|--|statement-colon)$/.test(lastToken)
      : /^(?:[([.]|for-of|return|throw|case|default|delete|void|typeof|instanceof|in|new|await|yield|extends)$/.test(lastToken);
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    const next = src[i + 1];
    if (inTemplate) {
      if (ch === "`") {
        inTemplate = false;
        markForHeaderNeedsMember();
        lastToken = "string";
        lastTokenType = "literal";
        forAwaitPending = false;
      } else if (ch === "$" && next === "{") {
        templateBraceDepths.push(depth);
        depth += 1;
        inTemplate = false;
        lastToken = "${";
        lastTokenType = "op";
        forAwaitPending = false;
        i += 1;
      }
      continue;
    }
    if (/\s/.test(ch)) continue;
    if (ch === "'" || ch === '"') {
      for (i += 1; i < src.length; i += 1) {
        if (src[i] === ch) break;
      }
      markForHeaderNeedsMember();
      lastToken = "string";
      lastTokenType = "literal";
      forAwaitPending = false;
      continue;
    }
    if (ch === "`") {
      inTemplate = true;
      continue;
    }
    if (ch === "#" && (lastTokenType === "dot" || lastTokenType === "optional-chain")) {
      wordRe.lastIndex = i + 1;
      const privWord = wordRe.exec(src)?.[0];
      if (privWord) {
        i += privWord.length;
        if (lastTokenType === "dot") clearForHeaderNeedsMember();
        lastToken = "member";
        lastTokenType = "member";
        forAwaitPending = false;
        continue;
      }
    }
    wordRe.lastIndex = i;
    const word = wordRe.exec(src)?.[0];
    if (word) {
      i += word.length - 1;
      if (lastTokenType === "dot" || lastTokenType === "optional-chain") {
        if (lastTokenType === "dot") clearForHeaderNeedsMember();
        lastToken = "member";
        lastTokenType = "member";
        forAwaitPending = false;
      } else {
        const topControl = controlParens.at(-1);
        const atForHeaderLevel =
          topControl?.kind === "for" &&
          depth === topControl.depth &&
          bracketDepth === topControl.brackets;
        const validForOfLhsEnd =
          lastTokenType === "ident" ||
          lastTokenType === "member" ||
          lastTokenType === "close-bracket" ||
          lastTokenType === "close-brace" ||
          lastTokenType === "close-paren";
        const isForOf =
          word === "of" &&
          atForHeaderLevel &&
          !topControl.sawSemi &&
          !topControl.sawOf &&
          !topControl.sawNonLhs &&
          !topControl.needsMember &&
          validForOfLhsEnd;
        if (isForOf) topControl.sawOf = true;
        forAwaitPending = word === "await" && lastTokenType === "keyword" && lastToken === "for";
        const prevWasDecl = lastTokenType === "decl-kw";
        const isDeclKw = !prevWasDecl && (word === "var" || word === "let" || word === "const");
        const isReceiverKw = word === "this" || word === "super";
        const isLiteralKw = word === "true" || word === "false" || word === "null";
        const isOpKw = /^(?:return|throw|case|delete|void|typeof|instanceof|in|else|do|new|await|yield)$/.test(word) && !(prevWasDecl && (word === "await" || word === "yield"));
        const isOtherKw = /^(?:function|class|if|while|for|with|switch|catch|try|finally|break|continue|debugger|export|import|default)$/.test(word);
        const isExprReceiverKw = isReceiverKw || word === "new" || word === "function" || word === "class" || word === "import";
        if (atForHeaderLevel && !topControl.sawSemi && !topControl.sawOf && !isForOf) {
          if (isExprReceiverKw || isLiteralKw) {
            topControl.needsMember = true;
          } else if (isOpKw || isOtherKw) {
            topControl.sawNonLhs = true;
          }
        }
        lastToken = isForOf ? "for-of" : word;
        lastTokenType = isForOf ? "for-of"
          : isDeclKw ? "decl-kw"
          : isReceiverKw ? "receiver-kw"
          : isLiteralKw ? "literal"
          : (isOpKw || isOtherKw) ? "keyword"
          : "ident";
      }
      continue;
    }
    if (/\d/.test(ch) || (ch === "." && /\d/.test(next ?? "") && lastTokenType !== "dot")) {
      numRe.lastIndex = i;
      const num = numRe.exec(src)?.[0];
      i += (num ? num.length : 1) - 1;
      markForHeaderNeedsMember();
      lastToken = "number";
      lastTokenType = "literal";
      forAwaitPending = false;
      continue;
    }
    if ((ch === "+" || ch === "-") && next === ch) {
      i += 1;
      markForHeaderNonLhs();
      lastToken = ch + next;
      lastTokenType = "op";
      forAwaitPending = false;
      continue;
    }
    if (ch === "=" && next === ">") {
      i += 1;
      markForHeaderNonLhs();
      lastToken = "=>";
      lastTokenType = "op";
      forAwaitPending = false;
      continue;
    }
    if (ch === "?" && next === "?") {
      i += 1;
      markForHeaderNonLhs();
      lastToken = "??";
      lastTokenType = "op";
      forAwaitPending = false;
      continue;
    }
    if (ch === "?" && next === "." && !/\d/.test(src[i + 2] ?? "")) {
      i += 1;
      markForHeaderNonLhs();
      lastToken = "?.";
      lastTokenType = "optional-chain";
      forAwaitPending = false;
      continue;
    }
    if (ch === "{") {
      objectBraces.push(expectsOperand());
      depth += 1;
      lastToken = "{";
      lastTokenType = "open-brace";
      forAwaitPending = false;
    } else if (ch === "}") {
      if (depth > 0) depth -= 1;
      if (templateBraceDepths.length > 0 && templateBraceDepths.at(-1) === depth) {
        templateBraceDepths.pop();
        inTemplate = true;
        continue;
      }
      closedObjectExpr = objectBraces.pop() ?? false;
      lastToken = "}";
      lastTokenType = "close-brace";
      forAwaitPending = false;
    } else if (ch === "(") {
      const kind = forAwaitPending ? "for"
        : (lastTokenType === "keyword" && /^(?:if|while|for|with|switch|catch)$/.test(lastToken)) ? lastToken
        : "";
      controlParens.push({ kind, depth, brackets: bracketDepth, sawSemi: false, sawOf: false, sawNonLhs: false, needsMember: false, memberBracket: false });
      lastToken = "(";
      lastTokenType = "open-paren";
      forAwaitPending = false;
    } else if (ch === ")") {
      const parenKind = controlParens.pop()?.kind ?? "";
      lastToken = parenKind !== "" ? "control-end" : ")";
      lastTokenType = parenKind !== "" ? "control-end" : "close-paren";
      forAwaitPending = false;
    } else if (ch === "[") {
      const prevIsObjectExpr = lastTokenType === "close-brace" && closedObjectExpr;
      const slot = { openIdx: i, closeIdx: -1, prevType: lastTokenType, prevIsObjectExpr };
      pairs.push(slot);
      bracketStack.push(slot);
      const topControl = controlParens.at(-1);
      if (
        topControl?.kind === "for" &&
        depth === topControl.depth &&
        bracketDepth === topControl.brackets &&
        !topControl.sawSemi &&
        !topControl.sawOf
      ) {
        topControl.memberBracket =
          lastTokenType === "literal" ||
          lastTokenType === "receiver-kw" ||
          lastTokenType === "ident" ||
          lastTokenType === "member" ||
          lastTokenType === "close-paren" ||
          lastTokenType === "close-bracket" ||
          lastTokenType === "close-brace";
      }
      bracketDepth += 1;
      lastToken = "[";
      lastTokenType = "open-bracket";
      forAwaitPending = false;
    } else if (ch === "]") {
      if (bracketStack.length > 0) {
        bracketStack.pop().closeIdx = i;
      }
      if (bracketDepth > 0) bracketDepth -= 1;
      const topControl = controlParens.at(-1);
      if (
        topControl?.kind === "for" &&
        depth === topControl.depth &&
        bracketDepth === topControl.brackets &&
        !topControl.sawSemi &&
        !topControl.sawOf &&
        topControl.memberBracket
      ) {
        topControl.needsMember = false;
        topControl.memberBracket = false;
      }
      lastToken = "]";
      lastTokenType = "close-bracket";
      forAwaitPending = false;
    } else if (ch === ".") {
      lastToken = ".";
      lastTokenType = "dot";
      forAwaitPending = false;
    } else {
      const topControl = controlParens.at(-1);
      if (topControl?.kind === "for" && depth === topControl.depth && bracketDepth === topControl.brackets) {
        if (ch === ";") topControl.sawSemi = true;
        else if (!(ch === "*" && lastTokenType === "keyword" && lastToken === "function")) topControl.sawNonLhs = true;
      }
      lastToken = ch;
      if (ch === "?") {
        pendingTernaries.push({ depth, parens: controlParens.length, brackets: bracketDepth });
      } else if (ch === ":") {
        // A ternary or property colon expects an operand; a label, `case` or `default` colon starts a statement.
        const ternary = pendingTernaries.at(-1);
        if (ternary?.depth === depth && ternary.parens === controlParens.length && ternary.brackets === bracketDepth) {
          pendingTernaries.pop();
        } else if (!objectBraces.at(-1)) {
          lastToken = "statement-colon";
        }
      }
      lastTokenType = "op";
      forAwaitPending = false;
    }
  }
  return pairs;
}

function hasSyntheticDispatchInScope({
  executable,
  literalSource,
  rawSource,
  delimiters = null,
  functions = null,
  varScopes = null,
  blockPathAt = pos => {
    const stack = [];
    for (let k = 0; k < pos; k++) {
      if (executable[k] === "{") stack.push(k);
      else if (executable[k] === "}") stack.pop();
    }
    return stack;
  },
  isPathPrefix = (prefix, full) =>
    prefix.length <= full.length && prefix.every((b, idx) => full[idx] === b),
  isBindingVisibleAt = null,
  writeIndexes = null,
  segments = [],
  isClassic = false,
}) {
  if (/(?<![\p{ID_Continue}$])dispatchEvent(?![\p{ID_Continue}$])/u.test(executable)) return true;
  const resolvedDelimiters = delimiters ?? pairCodeDelimiters(executable);
  const resolvedFunctions = functions ?? functionBodies(executable, resolvedDelimiters);
  const resolvedVarScopes = varScopes ?? callableScopes(executable, resolvedFunctions, resolvedDelimiters);
  const BUDGET_EXHAUSTED = Symbol("budget_exhausted");
  const MAX_CANDIDATES = 32;
  const MAX_STRING_LEN = 256;
  const DEFAULT_WORK_BUDGET = 1024;
  let assignmentIndexCache = null;
  const scanExprEnd = (vs, budget) => {
    const end = expressionEnd(executable, vs, budget);
    return end < 0 ? BUDGET_EXHAUSTED : end;
  };
  const getAssignmentIndex = budget => {
    if (assignmentIndexCache) return assignmentIndexCache;
    const map = new Map();
    const assignRe = /(?<![\p{ID_Continue}$\u200C\u200D.])([A-Za-z_$][\w$]*)\s*=(?!=|>)\s*/gu;
    for (const m of executable.matchAll(assignRe)) {
      if (budget && --budget.remaining < 0) return BUDGET_EXHAUSTED;
      let prev = m.index - 1;
      while (prev >= 0 && /\s/.test(executable[prev])) prev--;
      if (prev >= 0 && executable[prev] === ".") continue;
      const name = m[1];
      const vs = m.index + m[0].length;
      const ve = scanExprEnd(vs, budget);
      if (ve === BUDGET_EXHAUSTED) return BUDGET_EXHAUSTED;
      let list = map.get(name);
      if (!list) {
        list = [];
        map.set(name, list);
      }
      list.push({ vs, ve });
    }
    assignmentIndexCache = map;
    return map;
  };
  const stripParensSpan = (start, end) => {
    let lo = start;
    let hi = end;
    while (lo < hi && /\s/.test(literalSource[lo])) lo++;
    while (hi > lo && /\s/.test(literalSource[hi - 1])) hi--;
    while (hi - lo >= 2 && executable[lo] === "(" && resolvedDelimiters.parenClose.get(lo) === hi - 1) {
      lo++;
      hi--;
      while (lo < hi && /\s/.test(literalSource[lo])) lo++;
      while (hi > lo && /\s/.test(literalSource[hi - 1])) hi--;
    }
    return { lo, hi };
  };
  const splitTopLevelPlus = (lo, hi, budget) => {
    const parts = [];
    let partStart = lo;
    for (let k = lo; k < hi; k++) {
      if (--budget.remaining < 0) return BUDGET_EXHAUSTED;
      const ch = executable[k];
      if (ch === "(" || ch === "[" || ch === "{") {
        const close = ch === "("
          ? resolvedDelimiters.parenClose.get(k)
          : ch === "["
            ? resolvedDelimiters.bracketClose.get(k)
            : resolvedDelimiters.braceClose.get(k);
        if (close === undefined || close >= hi) break;
        k = close;
      } else if (ch === "+" && executable[k + 1] !== "+" && executable[k - 1] !== "+") {
        parts.push([partStart, k]);
        partStart = k + 1;
      }
    }
    if (parts.length > 0) parts.push([partStart, hi]);
    return parts;
  };
  const concatCandidateSets = (leftSet, rightSet, budget) => {
    const out = new Set();
    for (const a of leftSet) {
      for (const b of rightSet) {
        if (--budget.remaining < 0) return BUDGET_EXHAUSTED;
        const combined = a + b;
        if (combined.length > MAX_STRING_LEN) return BUDGET_EXHAUSTED;
        out.add(combined);
        if (out.size > MAX_CANDIDATES) return BUDGET_EXHAUSTED;
      }
    }
    return out;
  };
  const resolveStaticStringExpr = (start, end, active = new Set(), memo = new Map(), budget = { remaining: DEFAULT_WORK_BUDGET }) => {
    if (--budget.remaining < 0) return BUDGET_EXHAUSTED;
    const { lo, hi } = stripParensSpan(start, end);
    if (lo >= hi) return { values: null, hitCycle: false };
    const execSlice = executable.slice(lo, hi);
    const litSlice = literalSource.slice(lo, hi);
    if (/^(?:'(?:[^'\\\r\n]|\\(?:\r\n|[\s\S]))*'|"(?:[^"\\\r\n]|\\(?:\r\n|[\s\S]))*")$/.test(litSlice)) {
      const decoded = decodeStaticStringKey(rawSource.slice(lo, hi));
      if (decoded === undefined) return { values: null, hitCycle: false };
      if (decoded.length > MAX_STRING_LEN) return BUDGET_EXHAUSTED;
      return { values: new Set([decoded]), hitCycle: false };
    }
    if (execSlice.startsWith("`") && execSlice.endsWith("`")) {
      let closedEarly = false;
      let acc = new Set([""]);
      let hitCycle = false;
      let chunkStart = lo + 1;
      for (let k = lo + 1; k < hi - 1; k++) {
        if (--budget.remaining < 0) return BUDGET_EXHAUSTED;
        if (executable[k] === "`") { closedEarly = true; break; }
        if (executable[k] === "$" && executable[k + 1] === "{") {
          const quasi = decodeStaticStringKey("`" + rawSource.slice(chunkStart, k) + "`");
          if (quasi === undefined) return { values: null, hitCycle };
          acc = concatCandidateSets(acc, new Set([quasi]), budget);
          if (acc === BUDGET_EXHAUSTED) return BUDGET_EXHAUSTED;
          const exprClose = resolvedDelimiters.braceClose.get(k + 1) ?? findMatchingClose(executable, k + 1, "{", "}");
          if (exprClose < 0 || exprClose >= hi - 1) return { values: null, hitCycle };
          const part = resolveStaticStringExpr(k + 2, exprClose, active, memo, budget);
          if (part === BUDGET_EXHAUSTED) return BUDGET_EXHAUSTED;
          if (part.hitCycle) hitCycle = true;
          if (!part.values || part.values.size === 0) return { values: null, hitCycle };
          acc = concatCandidateSets(acc, part.values, budget);
          if (acc === BUDGET_EXHAUSTED) return BUDGET_EXHAUSTED;
          k = exprClose;
          chunkStart = exprClose + 1;
        }
      }
      if (!closedEarly) {
        const tail = decodeStaticStringKey("`" + rawSource.slice(chunkStart, hi - 1) + "`");
        if (tail === undefined) return { values: null, hitCycle };
        acc = concatCandidateSets(acc, new Set([tail]), budget);
        if (acc === BUDGET_EXHAUSTED) return BUDGET_EXHAUSTED;
        return { values: acc, hitCycle };
      }
    }
    if (/^[A-Za-z_$][\w$]*$/.test(execSlice)) {
      if (active.has(execSlice)) return { values: null, hitCycle: true };
      if (memo.has(execSlice)) return { values: memo.get(execSlice), hitCycle: false };
      const assignIndex = getAssignmentIndex(budget);
      if (assignIndex === BUDGET_EXHAUSTED) return BUDGET_EXHAUSTED;
      const assigns = assignIndex.get(execSlice);
      if (!assigns || assigns.length === 0) {
        memo.set(execSlice, null);
        return { values: null, hitCycle: false };
      }
      active.add(execSlice);
      const combined = new Set();
      let localCycle = false;
      for (const { vs, ve } of assigns) {
        if (--budget.remaining < 0) {
          active.delete(execSlice);
          return BUDGET_EXHAUSTED;
        }
        const res = resolveStaticStringExpr(vs, ve, active, memo, budget);
        if (res === BUDGET_EXHAUSTED) {
          active.delete(execSlice);
          return BUDGET_EXHAUSTED;
        }
        if (res.hitCycle) localCycle = true;
        if (res.values) {
          for (const val of res.values) {
            combined.add(val);
            if (combined.size > MAX_CANDIDATES) {
              active.delete(execSlice);
              return BUDGET_EXHAUSTED;
            }
          }
        }
      }
      active.delete(execSlice);
      const finalValues = combined.size > 0 ? combined : null;
      if (!localCycle) memo.set(execSlice, finalValues);
      return { values: finalValues, hitCycle: localCycle };
    }
    const parts = splitTopLevelPlus(lo, hi, budget);
    if (parts === BUDGET_EXHAUSTED) return BUDGET_EXHAUSTED;
    if (parts.length > 0) {
      let acc = new Set([""]);
      let hitCycle = false;
      for (const [ps, pe] of parts) {
        const part = resolveStaticStringExpr(ps, pe, active, memo, budget);
        if (part === BUDGET_EXHAUSTED) return BUDGET_EXHAUSTED;
        if (part.hitCycle) hitCycle = true;
        if (!part.values || part.values.size === 0) return { values: null, hitCycle };
        acc = concatCandidateSets(acc, part.values, budget);
        if (acc === BUDGET_EXHAUSTED) return BUDGET_EXHAUSTED;
      }
      return { values: acc, hitCycle };
    }
    return { values: null, hitCycle: false };
  };
  const resolveProvenStringExpr = (start, end, active = new Set(), memo = new Map(), budget = { remaining: DEFAULT_WORK_BUDGET }) => {
    if (--budget.remaining < 0) return BUDGET_EXHAUSTED;
    const { lo, hi } = stripParensSpan(start, end);
    if (lo >= hi) return undefined;
    const execSlice = executable.slice(lo, hi);
    const litSlice = literalSource.slice(lo, hi);
    if (/^(?:'(?:[^'\\\r\n]|\\(?:\r\n|[\s\S]))*'|"(?:[^"\\\r\n]|\\(?:\r\n|[\s\S]))*")$/.test(litSlice)) {
      const decoded = decodeStaticStringKey(rawSource.slice(lo, hi));
      if (decoded === undefined) return undefined;
      return decoded.length > MAX_STRING_LEN ? BUDGET_EXHAUSTED : decoded;
    }
    if (execSlice.startsWith("`") && execSlice.endsWith("`")) {
      let closedEarly = false;
      let out = "";
      let chunkStart = lo + 1;
      for (let k = lo + 1; k < hi - 1; k++) {
        if (--budget.remaining < 0) return BUDGET_EXHAUSTED;
        if (executable[k] === "`") { closedEarly = true; break; }
        if (executable[k] === "$" && executable[k + 1] === "{") {
          const quasi = decodeStaticStringKey("`" + rawSource.slice(chunkStart, k) + "`");
          if (quasi === undefined) return undefined;
          out += quasi;
          if (out.length > MAX_STRING_LEN) return BUDGET_EXHAUSTED;
          const exprClose = resolvedDelimiters.braceClose.get(k + 1) ?? findMatchingClose(executable, k + 1, "{", "}");
          if (exprClose < 0 || exprClose >= hi - 1) return undefined;
          const part = resolveProvenStringExpr(k + 2, exprClose, active, memo, budget);
          if (part === undefined || part === BUDGET_EXHAUSTED) return part;
          out += part;
          if (out.length > MAX_STRING_LEN) return BUDGET_EXHAUSTED;
          k = exprClose;
          chunkStart = exprClose + 1;
        }
      }
      if (!closedEarly) {
        const tail = decodeStaticStringKey("`" + rawSource.slice(chunkStart, hi - 1) + "`");
        if (tail === undefined) return undefined;
        const full = out + tail;
        return full.length > MAX_STRING_LEN ? BUDGET_EXHAUSTED : full;
      }
    }
    if (/^[A-Za-z_$][\w$]*$/.test(execSlice)) {
      if (typeof isBindingVisibleAt !== "function" || typeof writeIndexes !== "function") return undefined;
      const esc = execSlice.replace(/\$/g, "\\$");
      const refPath = blockPathAt(lo);
      let best = null;
      const declRe = new RegExp(`\\b(const|let|var)\\s+${esc}\\s*=(?!=|>)`, "g");
      for (const dm of executable.matchAll(declRe)) {
        const namePos = dm.index + dm[0].indexOf(execSlice, dm[1].length);
        const rawDeclPath = blockPathAt(dm.index);
        let declPath = rawDeclPath;
        if (dm[1] === "var") {
          const encFn = resolvedVarScopes.filter(f => f.body < dm.index && dm.index < f.end).at(-1);
          declPath = encFn ? rawDeclPath.slice(0, rawDeclPath.indexOf(encFn.body) + 1) : [];
        }
        if (!isPathPrefix(declPath, refPath)) continue;
        if (dm.index >= lo) continue;
        if (!best || declPath.length > best.declPath.length || (declPath.length === best.declPath.length && dm.index > best.dm.index)) {
          best = { dm, namePos, declPath };
        }
      }
      if (!best) return undefined;
      const cacheKey = `${execSlice}@${best.namePos}`;
      if (active.has(cacheKey)) return undefined;
      if (!isBindingVisibleAt(execSlice, best.namePos, best.declPath, lo)) return undefined;
      if (evalCanRebind({
        executable, rawSource, kind: best.dm[1], declIndex: best.dm.index, declPath: best.declPath,
        refIndex: lo, scopes: resolvedVarScopes, blockPathAt, isModule: !isClassic, segments,
      })) return undefined;
      const canAliasGlobal = best.dm[1] === "var" && best.declPath.length === 0;
      active.add(cacheKey);
      let val;
      try {
        const resolveComputedKey = (keyLo, keyHi) => {
          const { lo: kLo, hi: kHi } = stripParensSpan(keyLo, keyHi);
          const kExec = executable.slice(kLo, kHi);
          if (/^(?:0[xX][0-9a-fA-F_]+n?|0[bB][01_]+n?|0[oO][0-7_]+n?|\d[\d_]*n|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?\d[\d_]*)?|\.\d[\d_]*(?:[eE][+-]?\d[\d_]*)?)$/.test(kExec)) {
            return "0";
          }
          return resolveProvenStringExpr(kLo, kHi, active, memo, budget);
        };
        const writes = writeIndexes(execSlice, canAliasGlobal, resolveComputedKey, budget);
        if (budget.remaining < 0 || writes.exhausted) {
          val = BUDGET_EXHAUSTED;
        } else if (Array.from(writes).some(w => w !== best.namePos && isPathPrefix(best.declPath, blockPathAt(w)))) {
          val = undefined;
        } else {
          const rhsStart = best.dm.index + best.dm[0].length;
          const rhsEnd = scanExprEnd(rhsStart, budget);
          if (rhsEnd === BUDGET_EXHAUSTED) {
            val = BUDGET_EXHAUSTED;
          } else if (rhsEnd > lo || !initializerRunsBefore(executable, best.dm.index, rhsEnd, best.declPath, [lo], segments)) {
            val = undefined;
          } else if (memo.has(cacheKey)) {
            val = memo.get(cacheKey);
          } else {
            val = resolveProvenStringExpr(rhsStart, rhsEnd, active, memo, budget);
          }
        }
      } finally {
        active.delete(cacheKey);
      }
      if (val !== BUDGET_EXHAUSTED && val !== undefined) memo.set(cacheKey, val);
      return val;
    }
    const parts = splitTopLevelPlus(lo, hi, budget);
    if (parts === BUDGET_EXHAUSTED) return BUDGET_EXHAUSTED;
    if (parts.length > 0) {
      let out = "";
      for (const [ps, pe] of parts) {
        const val = resolveProvenStringExpr(ps, pe, active, memo, budget);
        if (val === undefined || val === BUDGET_EXHAUSTED) return val;
        out += val;
        if (out.length > MAX_STRING_LEN) return BUDGET_EXHAUSTED;
      }
      return out;
    }
    return undefined;
  };
  const resolveProvenKey = (lo, hi, provenMemo, budget) =>
    resolvePureStaticPropertyKey(executable, rawSource, lo, hi, resolvedDelimiters, budget) ??
    resolveProvenStringExpr(lo, hi, new Set(), provenMemo, budget);
  const isStaticNonDispatchKey = (start, end, provenMemo, budget) => {
    const { lo, hi } = stripParensSpan(start, end);
    const execSlice = executable.slice(lo, hi);
    if (/^(?:0[xX][0-9a-fA-F_]+n?|0[bB][01_]+n?|0[oO][0-7_]+n?|\d[\d_]*n|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?\d[\d_]*)?|\.\d[\d_]*(?:[eE][+-]?\d[\d_]*)?)$/.test(execSlice)) {
      return true;
    }
    const val = resolveProvenKey(lo, hi, provenMemo, budget);
    return val !== undefined && val !== BUDGET_EXHAUSTED && val !== "dispatchEvent";
  };
  const isNonGroupingParenPrefix = open => {
    let prev = open - 1;
    while (prev >= 0 && /\s/.test(executable[prev])) prev--;
    if (prev < 0) return false;
    const ch = executable[prev];
    if (ch === "]" || ch === ".") return true;
    if (ch === ")") {
      const headOpen = resolvedDelimiters.parenOpen.get(prev);
      if (headOpen === undefined) return true;
      let kwEnd = headOpen - 1;
      while (kwEnd >= 0 && /\s/.test(executable[kwEnd])) kwEnd--;
      if (kwEnd < 0 || !/[\w$]/.test(executable[kwEnd])) return true;
      let kwStart = kwEnd;
      while (kwStart > 0 && /[\w$]/.test(executable[kwStart - 1])) kwStart--;
      const kw = executable.slice(kwStart, kwEnd + 1);
      if (kw === "if" || kw === "while" || kw === "with" || kw === "for") {
        let beforeKw = kwStart - 1;
        while (beforeKw >= 0 && /\s/.test(executable[beforeKw])) beforeKw--;
        return beforeKw >= 0 && executable[beforeKw] === ".";
      }
      if (kw === "await") {
        let fEnd = kwStart - 1;
        while (fEnd >= 0 && /\s/.test(executable[fEnd])) fEnd--;
        if (fEnd < 0 || !/[\w$]/.test(executable[fEnd])) return true;
        let fStart = fEnd;
        while (fStart > 0 && /[\w$]/.test(executable[fStart - 1])) fStart--;
        if (executable.slice(fStart, fEnd + 1) !== "for") return true;
        let beforeFor = fStart - 1;
        while (beforeFor >= 0 && /\s/.test(executable[beforeFor])) beforeFor--;
        return beforeFor >= 0 && executable[beforeFor] === ".";
      }
      return true;
    }
    if (/[\w$]/.test(ch)) {
      let wordStart = prev;
      while (wordStart > 0 && /[\w$]/.test(executable[wordStart - 1])) wordStart--;
      const word = executable.slice(wordStart, prev + 1);
      let beforeWord = wordStart - 1;
      while (beforeWord >= 0 && /\s/.test(executable[beforeWord])) beforeWord--;
      if (beforeWord >= 0 && executable[beforeWord] === ".") return true;
      return !/^(?:return|throw|case|default|else|do|typeof|void|delete|in|of|instanceof|new|await|yield)$/.test(word);
    }
    return false;
  };
  const GLOBAL_OBJECT_RE = /^(?:window|globalThis|self)$/;
  // `this` is the global object at the top level of a classic script and in functions called with it
  // (a listener, `.call(window)`); only the top level of a module rules that out.
  const mayThisBeGlobal = pos => isClassic || resolvedVarScopes.some(f => f.start <= pos && pos < f.end);
  const isGlobalObjectName = (name, pos) => GLOBAL_OBJECT_RE.test(name) || (name === "this" && mayThisBeGlobal(pos));
  // Bounds the rescans of long operand chains; past it, any identifier may be a window alias.
  const aliasBudget = { remaining: 100_000 + 200 * executable.length };
  const nextTopLevel = (lo, hi, test) => {
    for (let k = lo; k < hi; k++) {
      if (--aliasBudget.remaining < 0) return -1;
      const close = resolvedDelimiters.parenClose.get(k) ?? resolvedDelimiters.bracketClose.get(k) ?? resolvedDelimiters.braceClose.get(k);
      if (close !== undefined) k = close;
      else if (test(k)) return k;
    }
    return -1;
  };
  const isConditionalMark = k =>
    executable[k] === "?" && executable[k + 1] !== "?" && executable[k - 1] !== "?" && !/^\?\.(?!\d)/.test(executable.slice(k, k + 3));
  const isAssignmentMark = k =>
    executable[k] === "=" && !/[=>]/.test(executable[k + 1] ?? "") &&
    (!/[=!<>]/.test(executable[k - 1]) || /(?:<<|>>)$/.test(executable.slice(Math.max(0, k - 2), k)));
  // Global objects and bare identifiers that the expression can evaluate to: `null || a` yields `a`.
  // Other operands (calls, members, literals, functions) are no evidence of an alias.
  const collectValueOperands = (from, to) => {
    const operands = [];
    const pending = [[from, to]];
    while (pending.length > 0 && aliasBudget.remaining >= 0) {
      const { lo, hi } = stripParensSpan(...pending.pop());
      const comma = nextTopLevel(lo, hi, k => executable[k] === ",");
      if (comma >= 0) {
        pending.push([comma + 1, hi]);
        continue;
      }
      const mark = nextTopLevel(lo, hi, k => isConditionalMark(k) || isAssignmentMark(k) || executable.startsWith("=>", k));
      if (mark >= 0 && executable[mark] === "?") {
        let nested = 0;
        const colon = nextTopLevel(mark + 1, hi, k => {
          if (isConditionalMark(k)) nested++;
          return executable[k] === ":" && nested-- === 0;
        });
        if (colon >= 0) pending.push([mark + 1, colon], [colon + 1, hi]);
        continue;
      }
      if (mark >= 0) {
        if (executable[mark + 1] === ">") continue;
        // `a = b` evaluates to the assigned value; `a ||= b` may also keep the value of `a`.
        if (/(?:\|\||&&|\?\?)$/.test(executable.slice(lo, mark))) pending.push([lo, mark - 2]);
        pending.push([mark + 1, hi]);
        continue;
      }
      const isEither = k => executable.startsWith("||", k) || executable.startsWith("??", k);
      let part = lo;
      for (let either; (either = nextTopLevel(part, hi, isEither)) >= 0; part = either + 2) pending.push([part, either]);
      if (part > lo) {
        pending.push([part, hi]);
        continue;
      }
      // `a && b` evaluates to `a` only when it is falsy, so it is never a global object then.
      const and = nextTopLevel(lo, hi, k => executable.startsWith("&&", k));
      if (and >= 0) {
        pending.push([and + 2, hi]);
        continue;
      }
      const operand = /^((?:(?:window|globalThis|self)\s*\.\s*)*)([\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*)$/u.exec(executable.slice(lo, hi));
      if (operand) operands.push({ value: operand[2], valuePos: lo + operand[1].length });
    }
    return operands;
  };
  // Assignments whose value may be a global object or a bare identifier: name -> [{ pos, value, valuePos }].
  // Only this positive evidence makes a receiver an alias; unknown receivers stay ordinary (`rows[i]`).
  // In a classic script `window.name = …` also assigns the global binding `name` (viaGlobal), whatever
  // binding of that name is in scope at the write.
  let aliasAssignments = null;
  const getAliasAssignments = () => {
    if (aliasAssignments) return aliasAssignments;
    aliasAssignments = new Map();
    const ident = String.raw`[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*`;
    const assignOp = String.raw`\s*(?:\|\||&&|\?\?)?=(?![=>])`;
    const add = (name, pos, valueStart, viaGlobal) => {
      const valueEnd = scanExprEnd(valueStart, aliasBudget);
      if (valueEnd === BUDGET_EXHAUSTED) return;
      for (const operand of collectValueOperands(valueStart, valueEnd)) {
        const list = aliasAssignments.get(name) ?? [];
        list.push({ pos, ...operand, viaGlobal });
        aliasAssignments.set(name, list);
      }
    };
    const assignRe = new RegExp(String.raw`(?=[\p{ID_Start}$_])(?<![\p{ID_Continue}$\u200C\u200D]|\.\s*)(${ident})${assignOp}`, "gu");
    for (const m of executable.matchAll(assignRe)) add(m[1], m.index, m.index + m[0].length, false);
    if (!isClassic) return aliasAssignments;
    const memberRe = new RegExp(String.raw`(?:\.\s*(?:window|globalThis|self)\s*)*(?:\.\s*(${ident})(?![\p{ID_Continue}$\u200C\u200D])|\[)`, "gu");
    const assignOpRe = new RegExp(assignOp, "uy");
    for (const member of executable.matchAll(memberRe)) {
      const memberEnd = member.index + member[0].length;
      const close = member[1] === undefined ? resolvedDelimiters.bracketClose.get(memberEnd - 1) : memberEnd - 1;
      if (close === undefined) continue;
      assignOpRe.lastIndex = close + 1;
      const m = assignOpRe.exec(executable);
      if (!m || !GLOBAL_OBJECT_RE.test(receiverIdentifierBefore(member.index)?.name ?? "")) continue;
      // An unproven key on a global object is already unresolved where the access itself is checked.
      const name = member[1] ?? resolveProvenKey(memberEnd, close, provenMemo, budget);
      if (typeof name === "string") add(name, member.index, assignOpRe.lastIndex, true);
    }
    return aliasAssignments;
  };
  let variableDeclarations = null;
  const getVariableDeclarations = name => {
    if (!variableDeclarations) {
      variableDeclarations = new Map();
      for (const kw of matchDeclarationKeywords(executable)) {
        if (!/^(?:var|let|const)$/.test(kw[1])) continue;
        const rawPath = blockPathAt(kw.index);
        let path = rawPath;
        if (kw[1] === "var") {
          const encFn = resolvedVarScopes.filter(f => f.body < kw.index && kw.index < f.end).at(-1);
          path = encFn ? rawPath.slice(0, rawPath.indexOf(encFn.body) + 1) : [];
        }
        const inFor = /(?<![\w$.])for(?:\s+await)?\s*\(\s*$/.test(executable.slice(0, kw.index));
        for (const binding of collectDeclaredBindings(executable, kw.index + kw[0].length, inFor)) {
          const list = variableDeclarations.get(binding.name) ?? [];
          list.push({ pos: binding.pos, path, kind: kw[1] });
          variableDeclarations.set(binding.name, list);
        }
      }
    }
    return variableDeclarations.get(name) ?? [];
  };
  // Identity of the binding `name` resolves to at `pos`: a variable declaration's position, a negative id
  // for the function whose parameters bind it, or -1 when undeclared.
  const resolveBindingId = (name, pos) => {
    const refPath = blockPathAt(pos);
    let best = null;
    for (const decl of getVariableDeclarations(name)) {
      if (decl.pos === pos) return pos;
      if (!isPathPrefix(decl.path, refPath) || (best && decl.path.length < best.path.length)) continue;
      if (isBindingVisibleAt(name, decl.pos, decl.path, pos)) best = decl;
    }
    if (best) return best.pos;
    const fn = resolvedVarScopes.filter(f => f.start <= pos && pos < f.end && functionHeaderBindsName(executable, f, name)).at(-1);
    return fn ? -2 - fn.start : -1;
  };
  // Whether `name` at `pos` is the binding a classic `window.name = …` assigns: undeclared, or a top-level
  // var/function. Top-level let/const/class and inner bindings are not properties of the global object.
  const refersToClassicGlobal = (name, pos) => {
    const globalDeclarations = new Set(
      getVariableDeclarations(name).filter(d => d.kind === "var" && d.path.length === 0).map(d => d.pos)
    );
    for (const kw of matchDeclarationKeywords(executable)) {
      if (!kw[1].startsWith("function")) continue;
      const afterKw = kw.index + kw[0].length;
      const id = /^\s+([\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*)/u.exec(executable.slice(afterKw));
      if (id?.[1] !== name || blockPathAt(kw.index).length > 0) continue;
      globalDeclarations.add(afterKw + id[0].length - name.length);
    }
    return isBindingVisibleAt(name, -1, [], pos, globalDeclarations);
  };
  const isWindowAlias = (name, pos, seen = new Set(), depth = 0) => {
    const assignments = getAliasAssignments().get(name);
    if (aliasBudget.remaining < 0) return true;
    if (!assignments) return false;
    if (depth >= MAX_ALIAS_PROOF_DEPTH) return true;
    if (typeof isBindingVisibleAt !== "function") return true;
    const binding = resolveBindingId(name, pos);
    let isGlobal;
    return assignments.some(a => {
      if (seen.has(a.valuePos)) return false;
      if (a.viaGlobal ? !(isGlobal ??= refersToClassicGlobal(name, pos)) : resolveBindingId(name, a.pos) !== binding) return false;
      seen.add(a.valuePos);
      return isGlobalObjectName(a.value, a.valuePos) || isWindowAlias(a.value, a.valuePos, seen, depth + 1);
    });
  };
  // The plain identifier, optionally grouped in parens, that a member access at `openIdx` reads from.
  const receiverIdentifierBefore = openIdx => {
    let end = openIdx;
    while (end > 0 && /\s/.test(executable[end - 1])) end--;
    if (end >= 2 && executable[end - 1] === "." && executable[end - 2] === "?") {
      end -= 2;
      while (end > 0 && /\s/.test(executable[end - 1])) end--;
    }
    let start = 0;
    while (end > start && executable[end - 1] === ")") {
      const open = resolvedDelimiters.parenOpen.get(end - 1);
      if (open === undefined || open < start) return null;
      if (isNonGroupingParenPrefix(open)) return null;
      start = open + 1;
      end--;
      while (end > start && /\s/.test(executable[end - 1])) end--;
    }
    if (end <= start) return null;
    const identStart = Math.max(identifierRunStart(executable, end - 1), start);
    let beforeIdent = identStart - 1;
    while (beforeIdent >= 0 && /\s/.test(executable[beforeIdent])) beforeIdent--;
    if (beforeIdent >= 0 && executable[beforeIdent] === ".") return null;
    return { name: executable.slice(identStart, end), pos: identStart };
  };
  const isGlobalWindowReceiver = openIdx => {
    const receiver = receiverIdentifierBefore(openIdx);
    return receiver !== null && (isGlobalObjectName(receiver.name, receiver.pos) || isWindowAlias(receiver.name, receiver.pos));
  };
  const memo = new Map();
  const provenMemo = new Map();
  const budget = { remaining: DEFAULT_WORK_BUDGET };
  const callOpenRe = /\s*(?:\?\.\s*)?\(/y;
  const adapterMemberRe = /\s*\??\.\s*(?:call|apply|bind)(?![\p{ID_Continue}$\u200C\u200D])/uy;
  const adapterOpenRe = /\s*(?:\?\.\s*)?\[/y;
  const ADAPTER_KEYS = new Set(["call", "apply", "bind"]);
  // Steps over the parens that group a callee: `(obj[key])(…)` invokes `obj[key]`. Parens closing a
  // call or a control header (`if (obj[key]) (fn)()`) do not group it.
  const skipCalleeGrouping = idx => {
    for (;;) {
      let close = idx;
      while (close < executable.length && /\s/.test(executable[close])) close++;
      if (executable[close] !== ")") return idx;
      const open = resolvedDelimiters.parenOpen.get(close);
      if (open === undefined || isNonGroupingParenPrefix(open)) return idx;
      idx = close + 1;
    }
  };
  const isCalledAt = idx => {
    callOpenRe.lastIndex = skipCalleeGrouping(idx);
    return callOpenRe.test(executable);
  };
  // `fn.call(…)` and `fn['call'](…)` invoke `fn`. Only a proven adapter key counts here: an unproven
  // key makes the adapter access itself an unresolved computed call.
  const isInvokedAt = idx => {
    if (isCalledAt(idx)) return true;
    const at = skipCalleeGrouping(idx);
    adapterMemberRe.lastIndex = at;
    if (adapterMemberRe.test(executable)) return isCalledAt(adapterMemberRe.lastIndex);
    adapterOpenRe.lastIndex = at;
    if (!adapterOpenRe.test(executable)) return false;
    const adapterOpen = adapterOpenRe.lastIndex - 1;
    const adapterClose = resolvedDelimiters.bracketClose.get(adapterOpen);
    return adapterClose !== undefined && isCalledAt(adapterClose + 1) &&
      ADAPTER_KEYS.has(resolveProvenKey(adapterOpen + 1, adapterClose, provenMemo, budget));
  };
  const bracketPairs = collectBracketPairsWithPrevToken(executable);
  for (const { openIdx, closeIdx, prevType, prevIsObjectExpr } of bracketPairs) {
    if (closeIdx < 0) continue;
    let nextNonWs = closeIdx + 1;
    while (nextNonWs < executable.length && /\s/.test(executable[nextNonWs])) nextNonWs++;
    const isPropertyAccess =
      prevType === "ident" ||
      prevType === "member" ||
      prevType === "receiver-kw" ||
      prevType === "optional-chain" ||
      prevType === "close-paren" ||
      prevType === "close-bracket" ||
      prevType === "literal" ||
      prevIsObjectExpr ||
      executable[nextNonWs] === ":";
    if (!isPropertyAccess) continue;
    const resolved = resolveStaticStringExpr(openIdx + 1, closeIdx, new Set(), memo, budget);
    if (resolved === BUDGET_EXHAUSTED) return true;
    if (resolved.values?.has("dispatchEvent")) return true;
    const isComputedCall = prevType !== "literal" && isInvokedAt(closeIdx + 1);
    const isWindowAccess = prevType !== "literal" && isGlobalWindowReceiver(openIdx);
    if ((isComputedCall || isWindowAccess) && !isStaticNonDispatchKey(openIdx + 1, closeIdx, provenMemo, budget)) return true;
  }
  return false;
}

/**
 * Evaluates a purely static computed property key expression (string/template/numeric literals
 * and `+` concatenation, with optional grouping parens) to its runtime string property name.
 * Returns `undefined` for dynamic or unproven expressions (identifiers, calls, side effects, etc.).
 */
function resolvePureStaticPropertyKey(executable, rawSource, start, end, delimiters = null, budget = { remaining: 256 }) {
  const braceClose = delimiters instanceof Map ? delimiters : delimiters?.braceClose ?? null;
  const parenClose = delimiters instanceof Map ? null : delimiters?.parenClose ?? null;
  const bracketClose = delimiters instanceof Map ? null : delimiters?.bracketClose ?? null;
  const evalPrimitive = (lo, hi, curDepth) => {
    if (curDepth > 64 || --budget.remaining < 0) return undefined;
    ({ lo, hi } = stripOuterParensSpan(executable, lo, hi, parenClose));
    if (lo >= hi) return undefined;
    const execSlice = executable.slice(lo, hi);
    if (/^(?:'[ \t\r\n]*'|"[ \t\r\n]*")$/.test(execSlice)) {
      const decoded = decodeStaticStringKey(rawSource.slice(lo, hi));
      return decoded !== undefined && decoded.length <= 256 ? decoded : undefined;
    }
    if (execSlice.startsWith("`") && execSlice.endsWith("`")) {
      let closedEarly = false;
      let out = "";
      let chunkStart = lo + 1;
      for (let k = lo + 1; k < hi - 1; k++) {
        if (--budget.remaining < 0) return undefined;
        if (executable[k] === "`") { closedEarly = true; break; }
        if (executable[k] === "$" && executable[k + 1] === "{") {
          const quasi = decodeStaticStringKey("`" + rawSource.slice(chunkStart, k) + "`");
          if (quasi === undefined) return undefined;
          out += quasi;
          if (out.length > 256) return undefined;
          const exprClose = braceClose?.get(k + 1) ?? findMatchingClose(executable, k + 1, "{", "}");
          if (exprClose < 0 || exprClose >= hi - 1) return undefined;
          const part = evalPrimitive(k + 2, exprClose, curDepth + 1);
          if (part === undefined) return undefined;
          out += String(part);
          if (out.length > 256) return undefined;
          k = exprClose;
          chunkStart = exprClose + 1;
        }
      }
      if (!closedEarly) {
        const tail = decodeStaticStringKey("`" + rawSource.slice(chunkStart, hi - 1) + "`");
        if (tail === undefined) return undefined;
        const full = out + tail;
        return full.length <= 256 ? full : undefined;
      }
    }
    if (/^(?:0[xX][0-9a-fA-F_]+n?|0[bB][01_]+n?|0[oO][0-7_]+n?|(?:0|[1-9][\d_]*)n|(?:0|[1-9][\d_]*)(?:\.[\d_]*)?(?:[eE][+-]?\d[\d_]*)?|\.\d[\d_]*(?:[eE][+-]?\d[\d_]*)?)$/.test(execSlice)) {
      const clean = execSlice.replace(/_/g, "");
      try {
        if (clean.endsWith("n")) return BigInt(clean.slice(0, -1));
        const num = Number(clean);
        return Number.isNaN(num) ? undefined : num;
      } catch {
        return undefined;
      }
    }
    const parts = [];
    let partStart = lo;
    let lastNonWs = "";
    for (let k = lo, d = 0; k < hi; k++) {
      if (--budget.remaining < 0) return undefined;
      const ch = executable[k];
      if (ch === "(" || ch === "[" || ch === "{") {
        const closeMap = ch === "(" ? parenClose : ch === "[" ? bracketClose : braceClose;
        if (closeMap) {
          const close = closeMap.get(k);
          if (close === undefined || close >= hi) break;
          k = close;
          lastNonWs = executable[close];
          continue;
        }
        d++;
        lastNonWs = ch;
      } else if (ch === ")" || ch === "]" || ch === "}") {
        if (d > 0) d--;
        lastNonWs = ch;
      } else if (
        d === 0 &&
        ch === "+" &&
        executable[k + 1] !== "+" &&
        executable[k - 1] !== "+" &&
        lastNonWs !== "" &&
        !"+-*/%<>=&|^!~?:,([{".includes(lastNonWs)
      ) {
        parts.push([partStart, k]);
        partStart = k + 1;
        lastNonWs = "";
      } else if (!/\s/.test(ch)) {
        lastNonWs = ch;
      }
    }
    if (parts.length > 0) {
      parts.push([partStart, hi]);
      let acc = evalPrimitive(parts[0][0], parts[0][1], curDepth + 1);
      if (acc === undefined) return undefined;
      for (let i = 1; i < parts.length; i++) {
        const rhs = evalPrimitive(parts[i][0], parts[i][1], curDepth + 1);
        if (rhs === undefined) return undefined;
        if (typeof acc === "string" || typeof rhs === "string") {
          acc = String(acc) + String(rhs);
          if (acc.length > 256) return undefined;
        } else if (typeof acc === typeof rhs) {
          acc = acc + rhs;
        } else {
          return undefined;
        }
      }
      return acc;
    }
    return undefined;
  };
  const val = evalPrimitive(start, end, 0);
  return val === undefined ? undefined : String(val);
}

function createWriteIndexes(executable, literalSource, isClassic, rawSource = literalSource, delimiters = null, options = {}) {
  const includeAliasedGlobalProps = Boolean(options?.includeAliasedGlobalProps);
  const matchPrefixUpdateTarget = (at, nameLen, openCount) => {
    let afterTarget = at + nameLen;
    let closed = 0;
    while (closed < openCount) {
      while (afterTarget < executable.length && /\s/.test(executable[afterTarget])) afterTarget++;
      if (executable[afterTarget] !== ")") break;
      closed++;
      afterTarget++;
    }
    if (closed !== openCount) return false;
    return !/^\s*(?:\.(?!\d)|\[|\?\.(?!\d))/.test(executable.slice(afterTarget));
  };
  const resolveGroupedGlobalStart = (receiverIndex, closersText) => {
    let prev = receiverIndex - 1;
    while (prev >= 0 && /\s/.test(executable[prev])) prev--;
    if (prev >= 0 && executable[prev] === ".") return -1;
    const closeParens = countClosingParens(closersText);
    if (closeParens === 0) return receiverIndex;
    const outerOpen = findEnclosingOpenParen(executable, receiverIndex, closeParens);
    if (outerOpen < 0) return -1;
    const beforeOpen = executable.slice(0, outerOpen).trimEnd();
    const word = /(?<![\p{ID_Continue}$])[\p{ID_Continue}$]+$/u.exec(beforeOpen);
    if (/[.\]]$/.test(beforeOpen)) return -1;
    if (word && (/\.\s*$/.test(beforeOpen.slice(0, word.index)) ||
        !/^(?:return|throw|case|default|else|do|typeof|void|delete|in|of|instanceof|new|await|yield)$/.test(word[0]))) {
      return -1;
    }
    if (beforeOpen.endsWith(")")) {
      const headOpen = findMatchingOpenParen(executable, beforeOpen.length - 1);
      if (!/(?<![\p{ID_Continue}$.])(?:if|while|for(?:\s+await)?|with)$/u.test(executable.slice(0, Math.max(headOpen, 0)).trimEnd())) {
        return -1;
      }
    }
    return outerOpen;
  };
  let resolvedDelimitersCache = delimiters;
  const getDelimiters = () => {
    if (!resolvedDelimitersCache) resolvedDelimitersCache = pairCodeDelimiters(executable);
    return resolvedDelimitersCache;
  };
  let delimiterHierarchy = null;
  const getDelimiterHierarchy = () => {
    if (delimiterHierarchy) return delimiterHierarchy;
    const len = executable.length;
    const enclosingOpen = new Int32Array(len);
    const prevNonWs = new Int32Array(len);
    // 1 when the position follows an assignment `=` in the same comma-separated item of its delimiter.
    const inInitializer = new Uint8Array(len);
    const parentOpen = new Map();
    const closeOf = new Map();
    const openOf = new Map();
    const stack = [];
    const initializerStack = [];
    let lastNonWs = -1;
    for (let idx = 0; idx < len; idx++) {
      enclosingOpen[idx] = stack.length > 0 ? stack[stack.length - 1] : -1;
      prevNonWs[idx] = lastNonWs;
      inInitializer[idx] = initializerStack.at(-1) ?? 0;
      const ch = executable[idx];
      if (!/\s/.test(ch)) lastNonWs = idx;
      if (ch === "(" || ch === "[" || ch === "{") {
        parentOpen.set(idx, stack.length > 0 ? stack[stack.length - 1] : -1);
        stack.push(idx);
        initializerStack.push(0);
      } else if (ch === ")" || ch === "]" || ch === "}") {
        if (stack.length > 0) {
          const open = stack.pop();
          initializerStack.pop();
          closeOf.set(open, idx);
          openOf.set(idx, open);
        }
      } else if (initializerStack.length > 0) {
        if (ch === ",") initializerStack[initializerStack.length - 1] = 0;
        else if (ch === "=" && !/[=>]/.test(executable[idx + 1] ?? "") && !/[=!<>]/.test(executable[idx - 1])) {
          initializerStack[initializerStack.length - 1] = 1;
        }
      }
    }
    while (stack.length > 0) closeOf.set(stack.pop(), len);
    delimiterHierarchy = { enclosingOpen, prevNonWs, inInitializer, parentOpen, closeOf, openOf };
    return delimiterHierarchy;
  };
  const blockPathAtLocal = pos => {
    const { enclosingOpen, parentOpen } = getDelimiterHierarchy();
    const stack = [];
    let open = pos < enclosingOpen.length ? enclosingOpen[pos] : -1;
    while (open >= 0) {
      if (executable[open] === "{") stack.push(open);
      open = parentOpen.get(open) ?? -1;
    }
    stack.reverse();
    return stack;
  };
  let hasWithStmtCache = null;
  const getHasWithStmt = () => {
    if (hasWithStmtCache === null) {
      hasWithStmtCache = /(?<![\p{ID_Continue}$.])with(?![\p{ID_Continue}$])\s*\(/u.test(executable);
    }
    return hasWithStmtCache;
  };
  let varDeclIndex = null;
  const getVarDeclIndex = () => {
    if (varDeclIndex) return varDeclIndex;
    varDeclIndex = new Map();
    for (const kw of matchDeclarationKeywords(executable, false)) {
      const kind = kw[1];
      if (kind !== "const" && kind !== "let" && kind !== "var") continue;
      const inFor = /(?<![\w$.])for(?:\s+await)?\s*\(\s*$/.test(executable.slice(0, kw.index));
      for (const b of collectDeclaredBindings(executable, kw.index + kw[0].length, inFor)) {
        let list = varDeclIndex.get(b.name);
        if (!list) {
          list = [];
          varDeclIndex.set(b.name, list);
        }
        list.push({ kind, kwIndex: kw.index, namePos: b.pos, inFor, inPattern: b.inPattern });
      }
    }
    return varDeclIndex;
  };
  let isBindingVisibleAtCache = typeof options?.isBindingVisibleAt === "function" ? options.isBindingVisibleAt : null;
  const getIsBindingVisibleAt = () => {
    if (!isBindingVisibleAtCache) {
      const resolvedDelimiters = getDelimiters();
      const fns = functionBodies(executable, resolvedDelimiters);
      const scopes = callableScopes(executable, fns, resolvedDelimiters);
      isBindingVisibleAtCache = createIsBindingVisibleAt(
        executable,
        fns,
        blockPathAtLocal,
        (prefix, full) => prefix.length <= full.length && prefix.every((b, idx) => full[idx] === b),
        scopes,
        resolvedDelimiters
      );
    }
    return isBindingVisibleAtCache;
  };
  const nonGlobalDeclMemo = new Map();
  const nonGlobalIdentMemo = new Map();
  const isProvenLocalNonGlobalIdent = (ident, refPos, seen = new Set()) => {
    if (getHasWithStmt() || seen.has(ident) || seen.size >= MAX_ALIAS_PROOF_DEPTH) return false;
    if (/^(?:window|globalThis|self|this)$/.test(ident)) return false;
    const memoKey = seen.size === 0 ? `${ident}@${refPos}` : null;
    if (memoKey !== null && nonGlobalIdentMemo.has(memoKey)) return nonGlobalIdentMemo.get(memoKey);
    const decls = getVarDeclIndex().get(ident) ?? [];
    // In `{ g = {} } = source` the `= {}` is only a default, not the value of `g`.
    if (decls.length !== 1 || decls[0].inFor || decls[0].inPattern || decls[0].kind !== "const") {
      if (memoKey !== null) nonGlobalIdentMemo.set(memoKey, false);
      return false;
    }
    const decl = decls[0];
    if (decl.kwIndex >= refPos) {
      if (memoKey !== null) nonGlobalIdentMemo.set(memoKey, false);
      return false;
    }
    const refPath = blockPathAtLocal(refPos);
    const declPath = blockPathAtLocal(decl.kwIndex);
    if (declPath.length > refPath.length || !declPath.every((b, idx) => refPath[idx] === b)) {
      if (memoKey !== null) nonGlobalIdentMemo.set(memoKey, false);
      return false;
    }
    let declNonGlobal;
    if (seen.size === 0 && nonGlobalDeclMemo.has(ident)) {
      declNonGlobal = nonGlobalDeclMemo.get(ident);
    } else {
      const resolvedDelimiters = getDelimiters();
      const eqMatch = /^\s*=(?![=>])/.exec(executable.slice(decl.namePos + ident.length));
      if (!eqMatch) {
        declNonGlobal = false;
      } else {
        const rhsStart = decl.namePos + ident.length + eqMatch[0].length;
        let rhsEnd = rhsStart;
        let unclosed = false;
        for (; rhsEnd < executable.length; rhsEnd++) {
          const ch = executable[rhsEnd];
          if (ch === "(" || ch === "[" || ch === "{") {
            const close = ch === "("
              ? resolvedDelimiters.parenClose.get(rhsEnd)
              : ch === "["
                ? resolvedDelimiters.bracketClose.get(rhsEnd)
                : resolvedDelimiters.braceClose.get(rhsEnd);
            if (close === undefined) {
              unclosed = true;
              break;
            }
            rhsEnd = close;
          } else if (ch === ")" || ch === "]" || ch === "}" || ch === ";" || ch === ",") {
            break;
          } else if (ch === "\r" || ch === "\n" || ch === "\u2028" || ch === "\u2029") {
            if (executable.slice(rhsStart, rhsEnd).trim() === "") continue;
            if (/^\s*(?:[([`.*\/%<>=&|^?:]|!=|\+(?!\+)|-(?!-)|\b(?:in|instanceof)\b)/.test(executable.slice(rhsEnd + 1))) continue;
            break;
          }
        }
        if (unclosed) {
          declNonGlobal = false;
        } else {
          const nextSeen = new Set(seen).add(ident);
          declNonGlobal = !canSpanBeGlobalTarget(rhsStart, rhsEnd, nextSeen);
        }
      }
      if (seen.size === 0) nonGlobalDeclMemo.set(ident, declNonGlobal);
    }
    if (!declNonGlobal) {
      if (memoKey !== null) nonGlobalIdentMemo.set(memoKey, false);
      return false;
    }
    const result = getIsBindingVisibleAt()(ident, decl.namePos, declPath, refPos);
    if (memoKey !== null) nonGlobalIdentMemo.set(memoKey, result);
    return result;
  };
  const isProvenGlobalUndefinedAt = refPos => getIsBindingVisibleAt()("undefined", -1, [], refPos);
  const canSpanBeGlobalTarget = (rawLo, rawHi, seen = new Set()) => {
    const resolvedDelimiters = getDelimiters();
    const { lo, hi } = stripOuterParensSpan(executable, rawLo, rawHi, resolvedDelimiters.parenClose);
    if (lo >= hi) return true;
    const expr = executable.slice(lo, hi);
    if (expr.startsWith("...")) return true;
    if (executable[lo] === "{" && resolvedDelimiters.braceClose.get(lo) === hi - 1) return false;
    if (executable[lo] === "[" && resolvedDelimiters.bracketClose.get(lo) === hi - 1) return false;
    if (
      /^(?:null|true|false)$/.test(expr) ||
      (expr === "undefined" && isProvenGlobalUndefinedAt(lo)) ||
      /^(?:'[ \t\r\n]*'|"[ \t\r\n]*"|\x60[ \t\r\n]*\x60)$/.test(expr) ||
      /^(?:0[xX][0-9a-fA-F_]+n?|0[bB][01_]+n?|0[oO][0-7_]+n?|\d[\d_]*n|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?\d[\d_]*)?|\.\d[\d_]*(?:[eE][+-]?\d[\d_]*)?)$/.test(expr)
    ) {
      return false;
    }
    if (/^(?:(?:window|globalThis|self)\s*\.\s*)*(?:window|globalThis|self)$/.test(expr)) return true;
    if (/^[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*$/u.test(expr)) return !isProvenLocalNonGlobalIdent(expr, lo, seen);
    return true;
  };
  const NON_RECEIVER_KEYWORDS = new Set([
    "return", "throw", "case", "default", "else", "do", "typeof", "void", "delete",
    "in", "of", "instanceof", "new", "await", "yield", "var", "let", "const",
    "function", "class", "import", "export", "try", "finally", "break", "continue",
    "debugger", "if", "while", "for", "switch", "with", "catch",
  ]);
  const GROUPING_PREFIX_KEYWORDS = new Set([
    "return", "throw", "case", "default", "else", "do", "typeof", "void", "delete",
    "in", "of", "instanceof", "new", "await", "yield",
  ]);
  // `of` is an identifier outside a `for…of` header; before a dot, `let`, `await` and `yield` are too.
  const isKeywordBefore = (keywords, word, wordStart, beforeDot) => {
    if (!keywords.has(word)) return false;
    if (word === "of") return isForOfHeaderDelimiter(executable, wordStart);
    return !(beforeDot && /^(?:let|await|yield)$/.test(word));
  };
  const exprStartEndingAtCache = new Map();
  const isControlHeaderParenAt = closePos => {
    const resolvedDelimiters = getDelimiters();
    const { prevNonWs } = getDelimiterHierarchy();
    const headOpen = resolvedDelimiters.parenOpen.get(closePos);
    if (headOpen === undefined) return false;
    const kwEnd = headOpen < prevNonWs.length ? prevNonWs[headOpen] : -1;
    if (kwEnd < 0) return false;
    const kwStart = identifierRunStart(executable, kwEnd);
    if (kwStart > kwEnd) return false;
    const kw = executable.slice(kwStart, kwEnd + 1);
    const beforeKw = kwStart < prevNonWs.length ? prevNonWs[kwStart] : -1;
    if (kw === "await") {
      if (beforeKw < 0) return false;
      const fStart = identifierRunStart(executable, beforeKw);
      if (executable.slice(fStart, beforeKw + 1) !== "for") return false;
      const beforeFor = fStart < prevNonWs.length ? prevNonWs[fStart] : -1;
      return beforeFor < 0 || executable[beforeFor] !== ".";
    }
    if (kw === "if" || kw === "while" || kw === "for" || kw === "with") {
      return beforeKw < 0 || executable[beforeKw] !== ".";
    }
    return false;
  };
  const isExpressionBraceAt = openBrace => {
    const { prevNonWs } = getDelimiterHierarchy();
    const prev = openBrace < prevNonWs.length ? prevNonWs[openBrace] : -1;
    if (prev < 0) return false;
    const pch = executable[prev];
    if ("([,=?&|+-*/%^!~<>:".includes(pch)) return true;
    const wStart = identifierRunStart(executable, prev);
    if (wStart <= prev) {
      const word = executable.slice(wStart, prev + 1);
      const beforeWord = wStart < prevNonWs.length ? prevNonWs[wStart] : -1;
      if (beforeWord >= 0 && executable[beforeWord] === ".") return false;
      if (word === "default") {
        if (beforeWord < 0) return false;
        const eStart = identifierRunStart(executable, beforeWord);
        return executable.slice(eStart, beforeWord + 1) === "export";
      }
      return /^(?:return|throw|yield|await|typeof|void|delete|in|of|instanceof)$/.test(word);
    }
    return false;
  };
  const canEndReceiverExprAt = (pos, isBracket) => {
    if (pos < 0) return false;
    const { prevNonWs, openOf } = getDelimiterHierarchy();
    const ch = executable[pos];
    if (ch === "." || ch === "?") return false;
    if (ch === ")") return !isControlHeaderParenAt(pos);
    if (ch === "]") return true;
    if (ch === "}") {
      if (!isBracket) return true;
      const open = openOf.get(pos);
      return open !== undefined && isExpressionBraceAt(open);
    }
    if (ch === "'" || ch === '"' || ch === "`") return true;
    const wStart = identifierRunStart(executable, pos);
    if (wStart <= pos) {
      const beforeWord = wStart < prevNonWs.length ? prevNonWs[wStart] : -1;
      if (beforeWord >= 0 && executable[beforeWord] === ".") return true;
      return !isKeywordBefore(NON_RECEIVER_KEYWORDS, executable.slice(wStart, pos + 1), wStart, !isBracket);
    }
    return false;
  };
  const includePrecedingNew = startPos => {
    const { prevNonWs } = getDelimiterHierarchy();
    const prev = startPos < prevNonWs.length ? prevNonWs[startPos] : -1;
    if (prev < 0) return startPos;
    const wStart = identifierRunStart(executable, prev);
    if (executable.slice(wStart, prev + 1) !== "new") return startPos;
    const beforeNew = wStart < prevNonWs.length ? prevNonWs[wStart] : -1;
    return beforeNew < 0 || executable[beforeNew] !== "." ? wStart : startPos;
  };
  // Returns >= 0 for the exact start of the receiver expression ending at `endIdx`, or -2 when unresolved/bounded.
  const findExprStartEndingAt = endIdx => {
    if (exprStartEndingAtCache.has(endIdx)) return exprStartEndingAtCache.get(endIdx);
    const resolvedDelimiters = getDelimiters();
    const { prevNonWs, openOf } = getDelimiterHierarchy();
    const visited = [];
    let cur = endIdx;
    let result = -2;
    let steps = 0;
    let capped = false;
    while (cur >= 0) {
      if (steps++ >= 512) {
        capped = true;
        result = -2;
        break;
      }
      if (exprStartEndingAtCache.has(cur)) {
        result = exprStartEndingAtCache.get(cur);
        break;
      }
      visited.push(cur);
      const ch = executable[cur];
      if (ch === ")") {
        const open = resolvedDelimiters.parenOpen.get(cur);
        if (open === undefined) { result = -2; break; }
        const prev = open < prevNonWs.length ? prevNonWs[open] : -1;
        if (prev < 0) { result = open; break; }
        const pch = executable[prev];
        if (pch === ")") {
          if (isControlHeaderParenAt(prev)) { result = open; break; }
          cur = prev;
          continue;
        }
        if (pch === "]") {
          cur = prev;
          continue;
        }
        if (pch === "}") {
          const bOpen = openOf.get(prev);
          if (bOpen !== undefined && isExpressionBraceAt(bOpen)) {
            cur = prev;
            continue;
          }
          result = open;
          break;
        }
        if (pch === ".") { result = -2; break; }
        const wStart = identifierRunStart(executable, prev);
        if (wStart <= prev) {
          const word = executable.slice(wStart, prev + 1);
          const beforeWord = wStart < prevNonWs.length ? prevNonWs[wStart] : -1;
          if (beforeWord >= 0 && executable[beforeWord] === ".") {
            cur = prev;
            continue;
          }
          if (isKeywordBefore(GROUPING_PREFIX_KEYWORDS, word, wStart, false)) {
            result = word === "new" ? wStart : open;
            break;
          }
          cur = prev;
          continue;
        }
        result = open;
        break;
      }
      if (ch === "]") {
        const open = resolvedDelimiters.bracketOpen.get(cur);
        if (open === undefined) { result = -2; break; }
        const prev = open < prevNonWs.length ? prevNonWs[open] : -1;
        if (prev >= 0 && canEndReceiverExprAt(prev, true)) {
          cur = prev;
          continue;
        }
        result = open;
        break;
      }
      if (ch === "}") {
        const open = openOf.get(cur);
        if (open === undefined) { result = -2; break; }
        result = open;
        break;
      }
      if (ch === "'" || ch === '"') {
        let p = cur - 1;
        while (p >= 0 && executable[p] !== ch && /\s/.test(executable[p]) && steps++ < 512) p--;
        if (p < 0 || executable[p] !== ch) {
          capped = steps >= 512;
          result = -2;
          break;
        }
        result = p;
        break;
      }
      if (ch === "`") {
        let p = cur - 1;
        let openTick = -1;
        while (p >= 0 && steps++ < 512) {
          const tc = executable[p];
          if (tc === "`") { openTick = p; break; }
          if (tc === "}") {
            const bOpen = openOf.get(p);
            if (bOpen === undefined) break;
            p = bOpen > 0 && executable[bOpen - 1] === "$" ? bOpen - 2 : bOpen - 1;
            continue;
          }
          if (/\s/.test(tc)) { p--; continue; }
          break;
        }
        if (openTick < 0) {
          capped = steps >= 512;
          result = -2;
          break;
        }
        const prev = openTick < prevNonWs.length ? prevNonWs[openTick] : -1;
        if (prev >= 0 && canEndReceiverExprAt(prev, false)) {
          cur = prev;
          continue;
        }
        result = openTick;
        break;
      }
      const wStart = identifierRunStart(executable, cur);
      if (wStart <= cur) {
        const prev = wStart < prevNonWs.length ? prevNonWs[wStart] : -1;
        if (prev >= 0 && executable[prev] === ".") {
          const dotIdx = prev > 0 && executable[prev - 1] === "?" ? prev - 1 : prev;
          const beforeDot = dotIdx < prevNonWs.length ? prevNonWs[dotIdx] : -1;
          if (beforeDot < 0) { result = -2; break; }
          cur = beforeDot;
          continue;
        }
        result = includePrecedingNew(wStart);
        break;
      }
      result = -2;
      break;
    }
    if (capped) {
      exprStartEndingAtCache.set(endIdx, result);
    } else {
      for (const v of visited) exprStartEndingAtCache.set(v, result);
    }
    return result;
  };
  const findMemberReceiverSpan = (memberOpIndex, isBracket = false) => {
    const { prevNonWs } = getDelimiterHierarchy();
    const end = memberOpIndex < prevNonWs.length ? prevNonWs[memberOpIndex] : -1;
    if (!canEndReceiverExprAt(end, isBracket)) return null;
    const start = findExprStartEndingAt(end);
    if (start < 0) {
      return { start: memberOpIndex, recvLo: -1, recvHi: -1, unresolved: true };
    }
    return { start, recvLo: start, recvHi: end + 1, unresolved: false };
  };
  let globalBracketTargets = null;
  const getGlobalBracketTargets = () => {
    if (globalBracketTargets) return globalBracketTargets;
    const resolvedDelimiters = getDelimiters();
    const exact = new Map();
    const dynamic = [];
    if (includeAliasedGlobalProps) {
      for (const [openBracket, closeBracket] of resolvedDelimiters.bracketClose) {
        const recv = findMemberReceiverSpan(openBracket, true);
        if (!recv) continue;
        if (!recv.unresolved && !canSpanBeGlobalTarget(recv.recvLo, recv.recvHi)) continue;
        const { lo: keyLo, hi: keyHi } = stripOuterParensSpan(executable, openBracket + 1, closeBracket, resolvedDelimiters.parenClose);
        const decoded = resolvePureStaticPropertyKey(executable, rawSource, keyLo, keyHi, resolvedDelimiters);
        if (decoded !== undefined) {
          let list = exact.get(decoded);
          if (!list) {
            list = [];
            exact.set(decoded, list);
          }
          list.push({ start: recv.start, end: closeBracket + 1 });
        } else {
          dynamic.push({ start: recv.start, end: closeBracket + 1, keyLo, keyHi, isDynamic: true });
        }
      }
    } else {
      for (const m of executable.matchAll(/(?<![\w$.])(?:window|globalThis|self)((?:\s*\))*)\s*\[/g)) {
        const start = resolveGroupedGlobalStart(m.index, m[1]);
        if (start < 0) continue;
        const openBracket = m.index + m[0].length - 1;
        const closeBracket = resolvedDelimiters.bracketClose.get(openBracket) ?? -1;
        if (closeBracket < 0) continue;
        const { lo: keyLo, hi: keyHi } = stripOuterParensSpan(executable, openBracket + 1, closeBracket, resolvedDelimiters.parenClose);
        const decoded = resolvePureStaticPropertyKey(executable, rawSource, keyLo, keyHi, resolvedDelimiters);
        if (decoded !== undefined) {
          let list = exact.get(decoded);
          if (!list) {
            list = [];
            exact.set(decoded, list);
          }
          list.push({ start, end: closeBracket + 1 });
        } else {
          dynamic.push({ start, end: closeBracket + 1, keyLo, keyHi, isDynamic: true });
        }
      }
    }
    globalBracketTargets = { exact, dynamic };
    return globalBracketTargets;
  };
  let globalReflectiveWrites = null;
  const getGlobalReflectiveWrites = () => {
    if (globalReflectiveWrites) return globalReflectiveWrites;
    const resolvedDelimiters = getDelimiters();
    const entries = [];
    const splitTopLevelItems = (lo, hi) => {
      const items = [];
      let itemStart = lo;
      for (let k = lo; k < hi; k++) {
        const ch = executable[k];
        if (ch === "(" || ch === "[" || ch === "{") {
          const close = ch === "("
            ? resolvedDelimiters.parenClose.get(k)
            : ch === "["
              ? resolvedDelimiters.bracketClose.get(k)
              : resolvedDelimiters.braceClose.get(k);
          if (close === undefined || close >= hi) return null;
          k = close;
        } else if (ch === ",") {
          items.push({ lo: itemStart, hi: k });
          itemStart = k + 1;
        }
      }
      if (itemStart < hi && executable.slice(itemStart, hi).trim() !== "") {
        items.push({ lo: itemStart, hi });
      } else if (items.length === 0 && executable.slice(lo, hi).trim() !== "") {
        items.push({ lo, hi });
      }
      return items;
    };
    const extractObjectLiteralKeys = (rawLo, rawHi) => {
      const { lo, hi } = stripOuterParensSpan(executable, rawLo, rawHi, resolvedDelimiters.parenClose);
      if (lo >= hi || executable[lo] !== "{" || resolvedDelimiters.braceClose.get(lo) !== hi - 1) {
        return { exactKeys: new Set(), dynamicKeys: [], hasUnknownKey: true };
      }
      const props = splitTopLevelItems(lo + 1, hi - 1);
      if (!props) return { exactKeys: new Set(), dynamicKeys: [], hasUnknownKey: true };
      const exactKeys = new Set();
      const dynamicKeys = [];
      for (const prop of props) {
        let pLo = prop.lo;
        let pHi = prop.hi;
        while (pLo < pHi && /\s/.test(executable[pLo])) pLo++;
        while (pHi > pLo && /\s/.test(executable[pHi - 1])) pHi--;
        if (pLo >= pHi) continue;
        if (executable.slice(pLo, pLo + 3) === "...") {
          return { exactKeys, dynamicKeys, hasUnknownKey: true };
        }
        // Skip method modifiers (`async`, `get`, `set`, `*`) only when followed by another property key.
        let kPos = pLo;
        const modMatch = /^(async|get|set)\b\s*/.exec(executable.slice(kPos, pHi));
        if (modMatch) {
          const afterMod = kPos + modMatch[0].length;
          if (afterMod < pHi && !/^[:=,(\s}]/.test(executable[afterMod])) {
            kPos = afterMod;
          }
        }
        if (kPos < pHi && executable[kPos] === "*") {
          kPos++;
          while (kPos < pHi && /\s/.test(executable[kPos])) kPos++;
        }
        if (kPos >= pHi) return { exactKeys, dynamicKeys, hasUnknownKey: true };
        const ch = executable[kPos];
        if (ch === "[") {
          const closeBr = resolvedDelimiters.bracketClose.get(kPos);
          if (closeBr === undefined || closeBr >= pHi) return { exactKeys, dynamicKeys, hasUnknownKey: true };
          const { lo: keyLo, hi: keyHi } = stripOuterParensSpan(executable, kPos + 1, closeBr, resolvedDelimiters.parenClose);
          const decoded = resolvePureStaticPropertyKey(executable, rawSource, keyLo, keyHi, resolvedDelimiters);
          if (decoded !== undefined) exactKeys.add(decoded);
          else dynamicKeys.push({ keyLo, keyHi });
        } else if (ch === "'" || ch === '"') {
          let qEnd = kPos + 1;
          while (qEnd < pHi && executable[qEnd] !== ch) qEnd++;
          if (qEnd >= pHi) return { exactKeys, dynamicKeys, hasUnknownKey: true };
          const decoded = decodeStaticStringKey(rawSource.slice(kPos, qEnd + 1));
          if (decoded === undefined) return { exactKeys, dynamicKeys, hasUnknownKey: true };
          exactKeys.add(decoded);
        } else {
          const numMatch = /^(?:0[xX][0-9a-fA-F_]+n?|0[bB][01_]+n?|0[oO][0-7_]+n?|\d[\d_]*n|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?\d[\d_]*)?|\.\d[\d_]*(?:[eE][+-]?\d[\d_]*)?)/.exec(executable.slice(kPos, pHi));
          if (numMatch) {
            const decoded = resolvePureStaticPropertyKey(executable, rawSource, kPos, kPos + numMatch[0].length, resolvedDelimiters);
            if (decoded === undefined) return { exactKeys, dynamicKeys, hasUnknownKey: true };
            exactKeys.add(decoded);
          } else {
            const idMatch = /^([A-Za-z_$][\w$]*)/.exec(executable.slice(kPos, pHi));
            if (!idMatch) return { exactKeys, dynamicKeys, hasUnknownKey: true };
            const afterId = executable.slice(kPos + idMatch[0].length, pHi).trimStart();
            if (afterId !== "" && !/^(?:[:=(])/.test(afterId)) {
              return { exactKeys, dynamicKeys, hasUnknownKey: true };
            }
            exactKeys.add(idMatch[1]);
          }
        }
      }
      return { exactKeys, dynamicKeys, hasUnknownKey: false };
    };
    const analyzeMethodArgs = (owner, method, realArgs) => {
      if (!realArgs || realArgs.length === 0) {
        return { targetCouldBeGlobal: true, exactKeys: new Set(), dynamicKeys: [], hasUnknownKey: true };
      }
      const hasSpread = realArgs.some(a => executable.slice(a.lo, a.hi).trimStart().startsWith("..."));
      if (hasSpread) {
        // If arg[0] itself isn't a spread and is proven non-global (and not Reflect.set with receiver), target may still be checked;
        // conservatively treat spread calls as unknown keys, checking target if arg[0] is explicit and not Reflect.set.
        const firstSpread = executable.slice(realArgs[0].lo, realArgs[0].hi).trimStart().startsWith("...");
        const targetCouldBeGlobal = firstSpread || (owner === "Reflect" && method === "set") || canSpanBeGlobalTarget(realArgs[0].lo, realArgs[0].hi);
        return { targetCouldBeGlobal, exactKeys: new Set(), dynamicKeys: [], hasUnknownKey: true };
      }
      let targetCouldBeGlobal = canSpanBeGlobalTarget(realArgs[0].lo, realArgs[0].hi);
      if (owner === "Reflect" && method === "set" && realArgs.length >= 4) {
        targetCouldBeGlobal = targetCouldBeGlobal || canSpanBeGlobalTarget(realArgs[3].lo, realArgs[3].hi);
      }
      if (!targetCouldBeGlobal) {
        return { targetCouldBeGlobal: false, exactKeys: new Set(), dynamicKeys: [], hasUnknownKey: false };
      }
      if (
        (owner === "Object" && method === "defineProperty") ||
        (owner === "Reflect" && (method === "defineProperty" || method === "set" || method === "deleteProperty"))
      ) {
        if (realArgs.length < 2) return { targetCouldBeGlobal: true, exactKeys: new Set(), dynamicKeys: [], hasUnknownKey: true };
        const { lo: keyLo, hi: keyHi } = stripOuterParensSpan(executable, realArgs[1].lo, realArgs[1].hi, resolvedDelimiters.parenClose);
        const decoded = resolvePureStaticPropertyKey(executable, rawSource, keyLo, keyHi, resolvedDelimiters);
        if (decoded !== undefined) {
          return { targetCouldBeGlobal: true, exactKeys: new Set([decoded]), dynamicKeys: [], hasUnknownKey: false };
        }
        return { targetCouldBeGlobal: true, exactKeys: new Set(), dynamicKeys: [{ keyLo, keyHi }], hasUnknownKey: false };
      }
      if (owner === "Object" && method === "defineProperties") {
        if (realArgs.length < 2) return { targetCouldBeGlobal: true, exactKeys: new Set(), dynamicKeys: [], hasUnknownKey: true };
        const keys = extractObjectLiteralKeys(realArgs[1].lo, realArgs[1].hi);
        return { targetCouldBeGlobal: true, ...keys };
      }
      if (owner === "Object" && method === "assign") {
        const exactKeys = new Set();
        const dynamicKeys = [];
        for (let idx = 1; idx < realArgs.length; idx++) {
          const { lo: sLo, hi: sHi } = stripOuterParensSpan(executable, realArgs[idx].lo, realArgs[idx].hi, resolvedDelimiters.parenClose);
          const sExpr = executable.slice(sLo, sHi);
          if (/^(?:null|true|false)$/.test(sExpr) ||
              (sExpr === "undefined" && isProvenGlobalUndefinedAt(sLo)) ||
              /^(?:0[xX][0-9a-fA-F_]+n?|0[bB][01_]+n?|0[oO][0-7_]+n?|\d[\d_]*n|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?\d[\d_]*)?|\.\d[\d_]*(?:[eE][+-]?\d[\d_]*)?)$/.test(sExpr)) {
            continue;
          }
          const keys = extractObjectLiteralKeys(sLo, sHi);
          if (keys.hasUnknownKey) return { targetCouldBeGlobal: true, exactKeys, dynamicKeys, hasUnknownKey: true };
          for (const k of keys.exactKeys) exactKeys.add(k);
          for (const dk of keys.dynamicKeys) dynamicKeys.push(dk);
        }
        return { targetCouldBeGlobal: true, exactKeys, dynamicKeys, hasUnknownKey: false };
      }
      return { targetCouldBeGlobal: true, exactKeys: new Set(), dynamicKeys: [], hasUnknownKey: true };
    };
    const mutatingMethods = {
      Object: /^(?:definePropert(?:y|ies)|assign|setPrototypeOf)$/,
      Reflect: /^(?:defineProperty|set|deleteProperty|setPrototypeOf)$/,
    };
    const pushUnresolved = (start, owner) => {
      entries.push({ start, owner, method: null, methodKeySpan: null, realArgs: null, targetCouldBeGlobal: true, exactKeys: new Set(), dynamicKeys: [], hasUnknownKey: true });
    };
    const recordMutatorCall = (start, owner, method, methodKeySpan, fnInvoker, openParen) => {
      const closeParen = resolvedDelimiters.parenClose.get(openParen);
      if (closeParen === undefined) {
        entries.push({ start, owner, method: method ?? null, methodKeySpan, realArgs: null, targetCouldBeGlobal: true, exactKeys: new Set(), dynamicKeys: [], hasUnknownKey: true });
        return;
      }
      const rawArgs = splitTopLevelItems(openParen + 1, closeParen);
      let realArgs = rawArgs;
      if (fnInvoker === "call") {
        realArgs = rawArgs ? rawArgs.slice(1) : null;
      } else if (fnInvoker === "apply") {
        realArgs = null;
        if (rawArgs && rawArgs.length >= 2) {
          const { lo: aLo, hi: aHi } = stripOuterParensSpan(executable, rawArgs[1].lo, rawArgs[1].hi, resolvedDelimiters.parenClose);
          if (aLo < aHi && executable[aLo] === "[" && resolvedDelimiters.bracketClose.get(aLo) === aHi - 1) {
            realArgs = splitTopLevelItems(aLo + 1, aHi - 1);
          }
        }
      } else if (fnInvoker === "bind") {
        // Bound mutator may be called later with additional args; conservatively treat as unknown unless bound target is proven non-global.
        const boundTarget = rawArgs && rawArgs.length >= 2 ? rawArgs[1] : null;
        const targetCouldBeGlobal = !boundTarget || (owner === "Reflect" && (method === undefined || method === "set")) || canSpanBeGlobalTarget(boundTarget.lo, boundTarget.hi);
        entries.push({ start, owner, method: method ?? null, methodKeySpan, realArgs: null, targetCouldBeGlobal, exactKeys: new Set(), dynamicKeys: [], hasUnknownKey: true });
        return;
      }
      if (method !== undefined) {
        const analyzed = analyzeMethodArgs(owner, method, realArgs);
        if (analyzed.targetCouldBeGlobal) {
          entries.push({ start, owner, method, methodKeySpan: null, realArgs, ...analyzed });
        }
      } else {
        entries.push({ start, owner, method: null, methodKeySpan, realArgs, analyzeMethodArgs, mutatingMethods });
      }
    };
    const { prevNonWs, openOf } = getDelimiterHierarchy();
    const nextNonWsAt = pos => {
      while (pos < executable.length && /\s/.test(executable[pos])) pos++;
      return pos;
    };
    // The parens closing right after a reference must group it: in `run(Reflect.set)(x)` they end a call.
    const closersGroupReference = (from, closers) => {
      for (let k = from; k < from + closers.length; k++) {
        if (executable[k] !== ")") continue;
        const open = resolvedDelimiters.parenOpen.get(k);
        if (open === undefined || canEndReceiverExprAt(prevNonWs[open], false)) return false;
      }
      return true;
    };
    const widenOverGroupingParens = (start, end) => {
      let lo = start;
      let hi = end;
      for (;;) {
        const open = prevNonWs[lo];
        const close = nextNonWsAt(hi);
        if (open < 0 || executable[open] !== "(" || resolvedDelimiters.parenClose.get(open) !== close) break;
        if (canEndReceiverExprAt(prevNonWs[open], false)) break;
        // `if (Reflect.set)` ends at a control header, not at a grouping paren.
        if (isControlHeaderParenAt(close)) break;
        lo = open;
        hi = close + 1;
      }
      return { lo, hi };
    };
    // References that only test, compare or overwrite the value never hand the method to other code.
    const isInertReference = (start, end) => {
      const { lo, hi } = widenOverGroupingParens(start, end);
      const before = executable.slice(Math.max(0, lo - 64), lo).trimEnd();
      if (/(?:(?<![\p{ID_Continue}$.])(?:typeof|void|delete|instanceof|new|extends)|[=!]=|!)$/u.test(before)) return true;
      const next = nextNonWsAt(hi);
      if (/^(?:[=!]==?|=(?![=>])|&&|\?(?![.?]))/.test(executable.slice(next, next + 3))) return true;
      return executable[next] === ")" && executable[prevNonWs[lo]] === "(" && isControlHeaderParenAt(next) &&
        /(?<![\p{ID_Continue}$.])(?:if|while)$/u.test(executable.slice(0, prevNonWs[lo]).trimEnd());
    };
    const findConstBinding = (name, namePos) =>
      (getVarDeclIndex().get(name) ?? []).find(d => d.namePos === namePos && d.kind === "const" && !d.inFor);
    // `const alias = <reference>` with nothing else in the initializer.
    const constAliasOf = (start, end) => {
      const { lo, hi } = widenOverGroupingParens(start, end);
      const eq = prevNonWs[lo];
      if (eq < 1 || executable[eq] !== "=") return null;
      const nameEnd = prevNonWs[eq];
      const nameStart = identifierRunStart(executable, nameEnd);
      if (nameStart > nameEnd) return null;
      const next = nextNonWsAt(hi);
      const endsInitializer = next >= executable.length || ";,}]".includes(executable[next]) ||
        (/[\r\n\u2028\u2029]/.test(executable.slice(hi, next)) &&
          !/^(?:[([`.*\/%<>=&|^?:]|!=|\+(?!\+)|-(?!-)|(?:in|instanceof)(?![\p{ID_Continue}$]))/u.test(executable.slice(next, next + 12)));
      if (!endsInitializer) return null;
      const name = executable.slice(nameStart, nameEnd + 1);
      const decl = findConstBinding(name, nameStart);
      return decl ? { name, decl } : null;
    };
    const MAX_ALIAS_REFERENCES = 256;
    let aliasReferenceCount = 0;
    // Visits every use of a const alias; false when the traced chain or its reference count is too large.
    const forEachAliasReference = ({ name, decl }, depth, visit) => {
      if (depth >= MAX_ALIAS_PROOF_DEPTH) return false;
      const declPath = blockPathAtLocal(decl.kwIndex);
      const refRe = new RegExp(`(?<![\\p{ID_Continue}$.])${name.replace(/\$/g, "\\$")}(?![\\p{ID_Continue}$\\u200C\\u200D])`, "gu");
      for (const ref of executable.matchAll(refRe)) {
        const start = ref.index;
        const end = start + name.length;
        if (start === decl.namePos || isSpacedMemberName(executable, start)) continue;
        if (++aliasReferenceCount > MAX_ALIAS_REFERENCES) return false;
        const next = nextNonWsAt(end);
        // Property names, `name(…) {` methods and `set name(…)` accessors only share the spelling.
        if (executable[next] === ":" && "{,".includes(executable[prevNonWs[start]] ?? ";")) continue;
        if (executable[next] === "(") {
          const close = resolvedDelimiters.parenClose.get(next);
          if (close !== undefined && /^[ \t]*\{/.test(executable.slice(close + 1, close + 65))) continue;
        }
        if (/^[ \t]+(?!(?:in|instanceof|of)(?![\p{ID_Continue}$]))[\p{ID_Start}$_]/u.test(executable.slice(end, end + 64))) continue;
        const refPath = blockPathAtLocal(start);
        if (declPath.length > refPath.length || !declPath.every((b, idx) => refPath[idx] === b)) continue;
        // The visibility check also answers false inside `with` and after a `get`/`set` token (`= Reflect.set\nset(…)`),
        // where nothing proves a shadow; keep those references.
        const unprovable = getHasWithStmt() || /(?<![\p{ID_Continue}$])[gs]et\s*$/u.test(executable.slice(Math.max(0, start - 64), start));
        if (!unprovable && !getIsBindingVisibleAt()(name, decl.namePos, declPath, start)) continue;
        visit(start, end);
      }
      return true;
    };
    const mutatorCallRe = /((?:\s*\))*)\s*(?:\??\.\s*(call|apply|bind)\s*)?(?:\?\.\s*)?\(/y;
    // `method` is null when a computed key (`methodKeySpan`) names the method.
    const traceMutatorReference = (start, end, owner, method, methodKeySpan, depth) => {
      mutatorCallRe.lastIndex = end;
      const call = mutatorCallRe.exec(executable);
      if (call && closersGroupReference(end, call[1])) {
        recordMutatorCall(start, owner, method ?? undefined, methodKeySpan, call[2], mutatorCallRe.lastIndex - 1);
        return;
      }
      if (isInertReference(start, end)) return;
      if (method === null) {
        entries.push({ start, owner, method: null, methodKeySpan, realArgs: null, analyzeMethodArgs, mutatingMethods });
        return;
      }
      const alias = constAliasOf(start, end);
      if (!alias || !forEachAliasReference(alias, depth, (lo, hi) => traceMutatorReference(lo, hi, owner, method, null, depth + 1))) {
        pushUnresolved(start, owner);
      }
    };
    // `const { set, assign: a } = Reflect`: trace the mutators it binds; false when one may bind another way.
    const traceDestructuredMutators = (start, end, owner, depth) => {
      const { lo } = widenOverGroupingParens(start, end);
      const eq = prevNonWs[lo];
      const patternClose = eq >= 0 && executable[eq] === "=" ? prevNonWs[eq] : -1;
      if (patternClose < 0 || executable[patternClose] !== "}") return false;
      const props = splitTopLevelItems((openOf.get(patternClose) ?? patternClose) + 1, patternClose);
      if (!props) return false;
      for (const prop of props) {
        const text = executable.slice(prop.lo, prop.hi);
        const key = /^\s*([\p{ID_Start}$_][\p{ID_Continue}$]*)\s*(?=[:=]|$)/u.exec(text);
        if (!key) return false;
        if (!mutatingMethods[owner].test(key[1])) continue;
        const binding = /^(\s*(?:[\p{ID_Start}$_][\p{ID_Continue}$]*\s*:\s*)?)([\p{ID_Start}$_][\p{ID_Continue}$]*)\s*$/u.exec(text);
        const decl = binding && findConstBinding(binding[2], prop.lo + binding[1].length);
        if (!decl || !forEachAliasReference({ name: binding[2], decl }, depth, (refLo, refHi) =>
          traceMutatorReference(refLo, refHi, owner, key[1], null, depth + 1))) {
          return false;
        }
      }
      return true;
    };
    const ownerMemberRe = /((?:\s*\))*)\s*(?:\??\.\s*([A-Za-z_$][\w$]*)|(?:\?\.\s*)?\[)/y;
    const traceOwnerReference = (start, end, owner, depth) => {
      ownerMemberRe.lastIndex = end;
      const member = ownerMemberRe.exec(executable);
      if (member && closersGroupReference(end, member[1])) {
        const memberEnd = ownerMemberRe.lastIndex;
        if (member[2] !== undefined) {
          if (mutatingMethods[owner].test(member[2])) traceMutatorReference(start, memberEnd, owner, member[2], null, depth);
          return;
        }
        const closeBracket = resolvedDelimiters.bracketClose.get(memberEnd - 1);
        if (closeBracket === undefined) {
          pushUnresolved(start, owner);
          return;
        }
        const { lo: keyLo, hi: keyHi } = stripOuterParensSpan(executable, memberEnd, closeBracket, resolvedDelimiters.parenClose);
        const method = resolvePureStaticPropertyKey(executable, rawSource, keyLo, keyHi, resolvedDelimiters);
        if (method === undefined) traceMutatorReference(start, closeBracket + 1, owner, null, { keyLo, keyHi }, depth);
        else if (mutatingMethods[owner].test(method)) traceMutatorReference(start, closeBracket + 1, owner, method, null, depth);
        return;
      }
      // `Object(value)` converts its argument and `{ Object: … }` is a property name.
      const next = nextNonWsAt(end);
      if (executable[next] === "(" || (executable[next] === ":" && "{,".includes(executable[prevNonWs[start]] ?? ";"))) return;
      if (isInertReference(start, end) || traceDestructuredMutators(start, end, owner, depth)) return;
      const alias = constAliasOf(start, end);
      if (!alias || !forEachAliasReference(alias, depth, (lo, hi) => traceOwnerReference(lo, hi, owner, depth + 1))) {
        pushUnresolved(start, owner);
      }
    };
    const ownerRe = /(?<![\w$.])(?:(?:window|globalThis|self)(?:\s*\))*\s*\??\.\s*)?(Object|Reflect)(?![\p{ID_Continue}$])/gu;
    for (const m of executable.matchAll(ownerRe)) {
      if (prevNonWs[m.index] >= 0 && executable[prevNonWs[m.index]] === ".") continue;
      traceOwnerReference(m.index, m.index + m[0].length, m[1], 0);
    }
    globalReflectiveWrites = entries;
    return globalReflectiveWrites;
  };
  let topLevelLexicalNames = null;
  const getTopLevelLexicalNames = () => {
    if (topLevelLexicalNames) return topLevelLexicalNames;
    topLevelLexicalNames = new Set();
    let braceDepth = 0;
    let pos = 0;
    const depthAt = target => {
      while (pos < target) {
        if (executable[pos] === "{") braceDepth++;
        else if (executable[pos] === "}" && braceDepth > 0) braceDepth--;
        pos++;
      }
      return braceDepth;
    };
    for (const kw of matchDeclarationKeywords(executable, true)) {
      const kind = kw[1];
      if (kind !== "let" && kind !== "const" && kind !== "class") continue;
      if (depthAt(kw.index) !== 0) continue;
      const afterKw = kw.index + kw[0].length;
      if (kind === "class") {
        if (!isDeclarationPosition(executable, kw.index)) continue;
        const idMatch = /^\s+([A-Za-z_$][\w$]*)/.exec(executable.slice(afterKw));
        if (idMatch) topLevelLexicalNames.add(idMatch[1]);
        continue;
      }
      if (/(?<![\w$.])for(?:\s+await)?\s*\(\s*$/.test(executable.slice(0, kw.index))) continue;
      for (const binding of collectDeclaredBindings(executable, afterKw, false)) {
        topLevelLexicalNames.add(binding.name);
      }
    }
    return topLevelLexicalNames;
  };
  return (name, canAliasGlobal, resolveComputedKey = null, budget = null) => {
    const id = name.replace(/\$/g, "\\$");
    const idStart = `(?<!${IDENT_CONT}|\\.)`;
    const idEnd = `(?!${IDENT_CONT})`;
    const found = new Set();
    const includeGlobalProps = isClassic && (canAliasGlobal ?? !getTopLevelLexicalNames().has(name));
    const couldDynamicKeyName = target => {
      if (typeof resolveComputedKey !== "function") return true;
      const resolved = resolveComputedKey(target.keyLo, target.keyHi);
      return typeof resolved !== "string" || resolved === name;
    };
    // `closers` are the parens closing a grouped target, `gap` the whitespace before the operator.
    // A postfix update cannot follow a line terminator, and a paren that ends a control header
    // (`if (key) ++other`) does not group the target.
    const isWriteTarget = (index, closers, gap, updateOp) => {
      if (updateOp && /[\r\n\u2028\u2029]/.test(gap)) return false;
      const closeCount = countClosingParens(closers);
      const outerOpen = findEnclosingOpenParen(executable, index, closeCount);
      if (outerOpen < 0) return false;
      return closeCount === 0 ||
        !/(?<![\p{ID_Continue}$.])(?:if|while|for(?:\s+await)?|with|switch|catch)$/u.test(executable.slice(0, outerOpen).trimEnd());
    };
    for (const m of executable.matchAll(new RegExp(`${idStart}${id}((?:\\s*\\))*)(\\s*)(?:=(?!=|>)|(?:\\*\\*|&&|\\|\\||\\?\\?|<<|>>>?|[+\\-*/%&|^])=|(\\+\\+|--))`, "gu"))) {
      if (!isSpacedMemberName(executable, m.index) && isWriteTarget(m.index, m[1], m[2], m[3])) found.add(m.index);
    }
    for (const m of executable.matchAll(new RegExp(`(?:\\+\\+|--)\\s*((?:\\(\\s*)*)${id}${idEnd}`, "gu"))) {
      if (isPostfixUpdateOp(executable, m.index)) continue;
      const at = m.index + m[0].length - name.length;
      if (matchPrefixUpdateTarget(at, name.length, countOpeningParens(m[1]))) found.add(at);
    }
    for (const m of executable.matchAll(new RegExp(`((?<![\\w$.])for(?:\\s+await)?\\s*\\(\\s*(?:(?:var|let|const)\\s+)?((?:\\(\\s*)*))${id}((?:\\s*\\))*)(?:(?<=\\))\\s*|\\s+)(?:of|in)\\b`, "g"))) {
      if (countOpeningParens(m[2]) === countClosingParens(m[3])) found.add(m.index + m[1].length);
    }
    let globalDottedTargets = null;
    if (includeGlobalProps) {
      // Classic scripts expose top-level var/function and undeclared global bindings as
      // properties on the global object; classic lexical bindings (let/const/class) and
      // module-local bindings are not aliased on window/globalThis/self.
      const checkGlobalTarget = target => {
        const { start, end } = target;
        const after = executable.slice(end);
        const assignMatch = /^((?:\s*\))*)(\s*)(?:=(?!=|>)|(?:\*\*|&&|\|\||\?\?|<<|>>>?|[+\-*/%&|^])=|(\+\+|--))/.exec(after);
        let isWrite = Boolean(assignMatch && isWriteTarget(start, assignMatch[1], assignMatch[2], assignMatch[3]));
        if (!isWrite) {
          const before = executable.slice(0, start);
          const prefixMatch = /(\+\+|--)\s*((?:\(\s*)*)$/.exec(before);
          if (
            prefixMatch &&
            !isPostfixUpdateOp(executable, before.length - prefixMatch[0].length) &&
            matchPrefixUpdateTarget(start, end - start, countOpeningParens(prefixMatch[2]))
          ) {
            isWrite = true;
          } else {
            const forBefore = /(?<![\w$.])for(?:\s+await)?\s*\(\s*((?:\(\s*)*)$/.exec(before);
            const forAfter = forBefore ? /^((?:\s*\))*)\s*(?:of|in)\b/.exec(after) : null;
            if (forBefore && forAfter && countOpeningParens(forBefore[1]) === countClosingParens(forAfter[1])) {
              isWrite = true;
            }
          }
        }
        if (isWrite && (!target.isDynamic || couldDynamicKeyName(target))) {
          found.add(start);
        }
      };
      globalDottedTargets = [];
      if (includeAliasedGlobalProps) {
        const anyDottedRe = new RegExp(`\\.\\s*${id}${idEnd}`, "gu");
        for (const m of executable.matchAll(anyDottedRe)) {
          const recv = findMemberReceiverSpan(m.index, false);
          if (!recv) continue;
          if (!recv.unresolved && !canSpanBeGlobalTarget(recv.recvLo, recv.recvHi)) continue;
          globalDottedTargets.push({ start: recv.start, end: m.index + m[0].length });
        }
      } else {
        const globalDottedRe = new RegExp(`(?<![\\w$.])(?:window|globalThis|self)((?:\\s*\\))*)\\s*\\.\\s*${id}${idEnd}`, "gu");
        for (const m of executable.matchAll(globalDottedRe)) {
          const start = resolveGroupedGlobalStart(m.index, m[1]);
          if (start < 0) continue;
          globalDottedTargets.push({ start, end: m.index + m[0].length });
        }
      }
      for (const target of globalDottedTargets) checkGlobalTarget(target);
      const { exact, dynamic } = getGlobalBracketTargets();
      for (const target of exact.get(name) ?? []) checkGlobalTarget(target);
      for (const target of dynamic) checkGlobalTarget(target);
      for (const entry of getGlobalReflectiveWrites()) {
        let info = entry;
        if (entry.method === null) {
          if (entry.methodKeySpan && typeof resolveComputedKey === "function") {
            const resolvedMethod = resolveComputedKey(entry.methodKeySpan.keyLo, entry.methodKeySpan.keyHi);
            if (typeof resolvedMethod === "string") {
              if (!entry.mutatingMethods[entry.owner].test(resolvedMethod)) continue;
              info = entry.analyzeMethodArgs(entry.owner, resolvedMethod, entry.realArgs);
              if (!info.targetCouldBeGlobal) continue;
            } else {
              const targetCouldBeGlobal = entry.realArgs
                ? entry.analyzeMethodArgs(entry.owner, "set", entry.realArgs).targetCouldBeGlobal
                : true;
              if (!targetCouldBeGlobal) continue;
              found.add(entry.start);
              continue;
            }
          } else {
            const targetCouldBeGlobal = entry.realArgs
              ? entry.analyzeMethodArgs(entry.owner, "set", entry.realArgs).targetCouldBeGlobal
              : (entry.targetCouldBeGlobal ?? true);
            if (!targetCouldBeGlobal) continue;
            found.add(entry.start);
            continue;
          }
        }
        if (info.hasUnknownKey || info.exactKeys.has(name) || info.dynamicKeys.some(couldDynamicKeyName)) {
          found.add(entry.start);
        }
      }
    }
    const destructuringPattern = new RegExp(`${idStart}${id}${idEnd}`, "gu");
    const destructuringCandidates = Array.from(executable.matchAll(destructuringPattern))
      .filter(m => !isSpacedMemberName(executable, m.index));
    if (includeGlobalProps) {
      for (const { start, end } of globalDottedTargets ?? []) {
        if (/^\s*(?:\.(?!\d)|\[|\?\.(?!\d))/.test(executable.slice(end))) continue;
        destructuringCandidates.push({ index: start, 0: executable.slice(start, end) });
      }
      // String and template keys are masked in `executable`, so reuse decoded static and dynamic global bracket targets.
      const { exact, dynamic } = getGlobalBracketTargets();
      for (const { start, end } of exact.get(name) ?? []) {
        if (/^\s*(?:\.(?!\d)|\[|\?\.(?!\d))/.test(executable.slice(end))) continue;
        destructuringCandidates.push({ index: start, 0: executable.slice(start, end) });
      }
      for (const target of dynamic) {
        if (/^\s*(?:\.(?!\d)|\[|\?\.(?!\d))/.test(executable.slice(target.end))) continue;
        destructuringCandidates.push({ index: target.start, 0: executable.slice(target.start, target.end), dynamicTarget: target });
      }
    }
    const { enclosingOpen, prevNonWs, inInitializer, parentOpen, closeOf } = getDelimiterHierarchy();
    const MAX_DESTRUCTURING_SCAN_STEPS = 4096;
    let scanSteps = 0;
    const afterColonOrMemberRe = /\s*:|(?:\s*\))*\s*(?:\.(?!\d)|\[|\?\.(?!\d))/y;
    const afterCloseWriteRe = /\s*(?:=(?!=|>)|(?:of|in)\b)/y;
    const afterComputedKeyRe = /\s*:/y;
    for (const m of destructuringCandidates) {
      if (++scanSteps > MAX_DESTRUCTURING_SCAN_STEPS || (budget && --budget.remaining < 0)) {
        if (budget) budget.remaining = -1;
        found.exhausted = true;
        found.add(m.index);
        if (m.index + 1 < executable.length) found.add(m.index + 1);
        break;
      }
      // An object key or member-write receiver names a property/target base, not this binding.
      afterColonOrMemberRe.lastIndex = m.index + m[0].length;
      if (afterColonOrMemberRe.test(executable)) continue;
      let open = m.index < enclosingOpen.length ? enclosingOpen[m.index] : -1;
      let innerEnd = m.index;
      let cur = m.index;
      while (open >= 0) {
        if (++scanSteps > MAX_DESTRUCTURING_SCAN_STEPS || (budget && --budget.remaining < 0)) {
          if (budget) budget.remaining = -1;
          found.exhausted = true;
          found.add(m.index);
          if (m.index + 1 < executable.length) found.add(m.index + 1);
          break;
        }
        // `[x = key] = values` reads `key` as a default; only the left side of that `=` is a target.
        if (inInitializer[cur]) break;
        cur = open;
        const char = executable[open];
        const prevIdx = open < prevNonWs.length ? prevNonWs[open] : -1;
        const hasMemberOrCallPrefix = prevIdx >= 0 &&
          (/[)\]]/.test(executable[prevIdx]) || identifierRunStart(executable, prevIdx) <= prevIdx);
        // Grouping parens around a bare target (e.g. `[(src)] = x`) do not end the pattern;
        // call parens or expressions inside parens do.
        if (char === "(") {
          const allWsInside = innerEnd < prevNonWs.length ? prevNonWs[innerEnd] <= open : false;
          if (allWsInside && !hasMemberOrCallPrefix) {
            innerEnd = open;
            open = parentOpen.get(open) ?? -1;
            continue;
          }
          break;
        }
        // obj[key] = value writes a member.
        if (char === "[" && hasMemberOrCallPrefix) break;
        const close = closeOf.get(open) ?? executable.length;
        // `{ [key]: target }` reads `key` to name the property; only the value after the colon is a target.
        afterComputedKeyRe.lastIndex = close + 1;
        if (char === "[" && afterComputedKeyRe.test(executable)) break;
        afterCloseWriteRe.lastIndex = close + 1;
        if (afterCloseWriteRe.test(executable)) {
          if (!m.dynamicTarget || couldDynamicKeyName(m.dynamicTarget)) {
            found.add(m.index);
          }
          break;
        }
        open = parentOpen.get(open) ?? -1;
      }
      if (found.exhausted) break;
    }
    return found;
  };
}

function createIsBindingVisibleAt(executable, braceFunctions, blockPathAt, isPathPrefix, scopes = null, delimiters = null) {
  const functions = scopes ?? callableScopes(executable, braceFunctions, delimiters);
  const functionBodySet = new Set(functions.map(fn => fn.body));
  let withStatements = null;
  const getWithStatements = () => {
    if (withStatements === null) {
      withStatements = collectWithStatements(executable, functionBodySet, blockPathAt, delimiters);
    }
    return withStatements;
  };
  // `sameBinding` holds further declaration positions of the same binding (`var x; var x;`).
  return (bindingName, bindingNameIndex, declPath, refIndex, sameBinding = null) => {
    const refPath = blockPathAt(refIndex);
    const esc = bindingName.replace(/\$/g, "\\$");
    // Reject declaration/method names that happen to be followed by `(`.
    if (/(?:\bfunction(?:\s*\*)?|\b(?:var|let|const|class|import|get|set))\s+$/.test(executable.slice(0, refIndex))) return false;
    // Reject if any enclosing function narrower than declPath shadows bindingName via parameter or name
    // (including references in default parameter initializers across the entire parameter list).
    const nameRe = new RegExp(`(?<![\\w$.])${esc}(?![\\w$])`);
    for (const enc of functions) {
      if (enc.start < refIndex && refIndex < enc.end && !declPath.includes(enc.body)) {
        if (enc.body < refIndex) {
          if (functionHeaderBindsName(executable, enc, bindingName)) return false;
        } else {
          const head = executable.slice(enc.start, enc.body);
          const closeParen = head.lastIndexOf(")");
          const openParen = closeParen >= 0 ? findMatchingOpenParen(head, closeParen) : -1;
          const paramOpen = openParen >= 0 ? enc.start + openParen : -1;
          const paramClose = closeParen >= 0 ? enc.start + closeParen : -1;
          if (
            paramOpen >= 0 &&
            paramOpen < refIndex &&
            refIndex < paramClose &&
            (bindingNameIndex < 0 || bindingNameIndex <= paramOpen || bindingNameIndex >= enc.end) &&
            functionHeaderBindsName(executable, enc, bindingName)
          ) {
            return false;
          }
          if (
            enc.name === bindingName &&
            refIndex !== enc.nameIndex &&
            !isDeclarationPosition(executable, enc.start) &&
            (bindingNameIndex < 0 || bindingNameIndex <= enc.start || bindingNameIndex >= enc.end)
          ) {
            return false;
          }
        }
      }
    }
    // Reject if any enclosing expression-bodied arrow parameter list shadows bindingName in default arguments.
    const searchFloor = declPath.at(-1) ?? 0;
    let arrowParenDepth = 0;
    for (let k = refIndex - 1; k >= searchFloor; k--) {
      const ch = executable[k];
      if (ch === ")") { arrowParenDepth++; continue; }
      if (ch !== "(") continue;
      if (arrowParenDepth > 0) { arrowParenDepth--; continue; }
      const closeP = delimiters?.parenClose?.get(k) ?? findMatchingClose(executable, k, "(", ")");
      if (closeP < refIndex) continue;
      if (bindingNameIndex >= 0 && k < bindingNameIndex && bindingNameIndex < closeP) break;
      if (/^\s*=>/.test(executable.slice(closeP + 1))) {
        if (collectDeclaredBindings(executable.slice(k + 1, closeP), 0, false, false).some(b => b.name === bindingName)) {
          return false;
        }
      }
      // A default value or computed key inside `catch (...)` resolves against the catch binding, not the outer one.
      let headEnd = k;
      while (headEnd > 0 && /\s/.test(executable[headEnd - 1])) headEnd--;
      if (
        executable.endsWith("catch", headEnd) &&
        catchHeaderBindsName(executable.slice(0, closeP + 1), bindingName, delimiters)
      ) {
        return false;
      }
    }
    // Reject if any enclosing expression-bodied arrow function narrower than declPath shadows bindingName via parameter.
    if (findEnclosingExprArrowBodyStart(executable, declPath.at(-1) ?? 0, refIndex, bindingName) >= 0) return false;
    // Reject if any enclosing catch or for-header block narrower than declPath shadows bindingName.
    for (const block of refPath.slice(declPath.length)) {
      const beforeBlock = executable.slice(0, block);
      if (catchHeaderBindsName(beforeBlock, bindingName, delimiters) || forHeaderDeclares(beforeBlock, bindingName, true)) return false;
    }
    // Reject if any enclosing `with` statement narrower than declPath can intercept the lookup.
    for (const ws of getWithStatements()) {
      if (ws.bodyStart <= refIndex && refIndex < ws.end && declPath.length <= ws.outerPath.length && isPathPrefix(declPath, ws.outerPath)) {
        return false;
      }
    }
    // Reject if any other declaration (var/let/const/function/class/import, including destructuring)
    // in declPath or a narrower enclosing scope shadows or redeclares bindingName.
    for (const kw of matchDeclarationKeywords(executable, true)) {
      const kind = kw[1];
      const afterKw = kw.index + kw[0].length;
      if (kind.startsWith("function") || kind === "class") {
        const idMatch = /^\s+([\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*)/u.exec(executable.slice(afterKw));
        if (!idMatch || idMatch[1] !== bindingName) continue;
        const namePos = afterKw + idMatch[0].length - bindingName.length;
        if (namePos === bindingNameIndex || sameBinding?.has(namePos)) continue;
        if (!isDeclarationPosition(executable, kw.index)) {
          if (kind === "class") {
            let p = 0, br = 0, braceIdx = -1;
            for (let pos = afterKw + idMatch[0].length; pos < executable.length; pos++) {
              const c = executable[pos];
              if (c === "(") p++;
              else if (c === ")" && p > 0) p--;
              else if (c === "[") br++;
              else if (c === "]" && br > 0) br--;
              else if (c === "{" && p === 0 && br === 0) { braceIdx = pos; break; }
            }
            if (braceIdx >= 0 && !declPath.includes(braceIdx) && refPath.includes(braceIdx)) return false;
          }
          continue;
        }
        const shadowScopePath = blockPathAt(kw.index);
        if (shadowScopePath.length >= declPath.length && isPathPrefix(shadowScopePath, refPath)) return false;
        continue;
      }
      if (kind === "import") {
        const semi = executable.indexOf(";", afterKw);
        const nl = executable.indexOf("\n", afterKw);
        const endPos = Math.min(semi < 0 ? executable.length : semi, nl < 0 ? executable.length : nl);
        if (!nameRe.test(executable.slice(afterKw, endPos))) continue;
        const shadowScopePath = blockPathAt(kw.index);
        if (shadowScopePath.length >= declPath.length && isPathPrefix(shadowScopePath, refPath)) return false;
        continue;
      }
      const forHead = (kind === "let" || kind === "const")
        ? /(?<![\w$.])for(?:\s+await)?\s*\(\s*$/.exec(executable.slice(0, kw.index))
        : null;
      for (const binding of collectDeclaredBindings(executable, afterKw, forHead !== null || /(?<![\w$.])for(?:\s+await)?\s*\(\s*$/.test(executable.slice(0, kw.index)))) {
        if (binding.name !== bindingName || binding.pos === bindingNameIndex || sameBinding?.has(binding.pos)) continue;
        const rawShadowPath = blockPathAt(kw.index);
        if (forHead !== null) {
          const ext = findForLoopExtent(executable, forHead.index);
          if (ext && ext.openParen < refIndex && refIndex < ext.end && rawShadowPath.length >= declPath.length && isPathPrefix(rawShadowPath, refPath)) {
            return false;
          }
          continue;
        }
        let shadowScopePath = rawShadowPath;
        if (kind === "var") {
          const encFn = functions.filter(f => f.body < kw.index && kw.index < f.end).at(-1);
          shadowScopePath = encFn ? rawShadowPath.slice(0, rawShadowPath.indexOf(encFn.body) + 1) : [];
        }
        if (shadowScopePath.length >= declPath.length && isPathPrefix(shadowScopePath, refPath)) return false;
      }
    }
    return true;
  };
}

function hasSyntheticDispatchInScript(rawSource, isModule = false) {
  const resolution = {};
  const executable = blankNonCodeText(rawSource, false, resolution, false, isModule);
  if (resolution.uncertain) return true;
  const literalSource = blankNonCodeText(rawSource, true, {}, false, isModule);
  const delimiters = pairCodeDelimiters(executable);
  const functions = functionBodies(executable, delimiters);
  const scopes = callableScopes(executable, functions, delimiters);
  const blockPathAt = pos => {
    const stack = [];
    for (let k = 0; k < pos; k++) {
      if (executable[k] === "{") stack.push(k);
      else if (executable[k] === "}") stack.pop();
    }
    return stack;
  };
  const isPathPrefix = (prefix, full) =>
    prefix.length <= full.length && prefix.every((b, idx) => full[idx] === b);
  const isBindingVisibleAt = createIsBindingVisibleAt(executable, functions, blockPathAt, isPathPrefix, scopes, delimiters);
  const writeIndexes = createWriteIndexes(executable, literalSource, !isModule, rawSource, delimiters, {
    includeAliasedGlobalProps: true,
    isBindingVisibleAt,
  });
  return hasSyntheticDispatchInScope({
    executable,
    literalSource,
    rawSource,
    delimiters,
    functions,
    varScopes: scopes,
    blockPathAt,
    isPathPrefix,
    isBindingVisibleAt,
    writeIndexes,
    isClassic: !isModule,
  });
}

function initializerRunsBefore(executable, declarationIndex, initializedAt, declarationPath, positions, segments = []) {
  // An unbraced conditional/loop may skip the initializer. Require an ordinary
  // statement boundary rather than treating a lexical declaration as dominance.
  const previous = executable.slice(0, declarationIndex).trimEnd().at(-1);
  if (previous !== undefined && !";{}".includes(previous)) return false;
  // Source order inside a hoisted function is not execution order. Trace all
  // references to enclosing named functions (including aliases and callers),
  // rejecting any activation whose order relative to initialization is unknown.
  const delimiters = pairCodeDelimiters(executable);
  const functions = functionBodies(executable, delimiters);
  // Unsupported callable syntax needs a parser to prove activation order.
  if (/=>\s*(?!\s*\{)/.test(executable) ||
      Array.from(executable.matchAll(/(?<![\p{ID_Continue}$.])function(?![\p{ID_Continue}$])/gu)).some(head => !functions.some(fn => fn.start === head.index))) return false;
  const classBodies = [];
  for (const cls of executable.matchAll(/(?<![\p{ID_Continue}$.])class(?![\p{ID_Continue}$])/gu)) {
    if (isSpacedMemberName(executable, cls.index) || /^\s*:/.test(executable.slice(cls.index + 5))) continue;
    let p = cls.index + cls[0].length;
    let foundBody = false;
    while (p < executable.length) {
      const ch = executable[p];
      if (ch === "(") { p = (delimiters.parenClose.get(p) ?? executable.length) + 1; continue; }
      if (ch === "[") { p = (delimiters.bracketClose.get(p) ?? executable.length) + 1; continue; }
      if (ch === "{") {
        const close = delimiters.braceClose.get(p);
        classBodies.push({ body: p, end: close === undefined ? executable.length : close + 1 });
        foundBody = true;
        break;
      }
      if (ch === ";" || ch === "}") break;
      p++;
    }
    if (!foundBody) return false;
  }
  const segmentOf = index => segments.findIndex(segment => segment.start <= index && index <= segment.end);
  const checked = new Set();
  const active = new Set();
  const followsInitialization = position => {
    if (position < initializedAt) return false;
    if (classBodies.some(cls => cls.body < position && position < cls.end && !declarationPath.includes(cls.body))) return false;
    for (const fn of functions.filter(fn => fn.body < position && position < fn.end && !declarationPath.includes(fn.body))) {
      if (checked.has(fn)) continue;
      if (active.has(fn) || fn.start < initializedAt) return false;
      active.add(fn);
      if (fn.name) {
        const fnSegment = segmentOf(fn.start);
        const references = executable.matchAll(new RegExp(`(?<![\\p{ID_Continue}$])${fn.name.replace(/\$/g, "\\$")}(?![\\p{ID_Continue}$])`, "gu"));
        let hasReference = false;
        for (const reference of references) {
          if (reference.index === fn.nameIndex) continue;
          // A reference in an earlier classic script cannot activate a function declared in a later script.
          const refSegment = segmentOf(reference.index);
          if (fnSegment >= 0 && refSegment >= 0 && refSegment < fnSegment) continue;
          hasReference = true;
          if (!followsInitialization(reference.index)) return false;
        }
        if (!hasReference) return false;
      }
      active.delete(fn);
      checked.add(fn);
    }
    return true;
  };
  return positions.every(followsInitialization);
}

/** Resolve the runtime Mermaid source in this scope: undefined = unused, null = unresolved, string = evaluated. */
function rendererSuffix(literalSource, rawSource, payload, dedentedPayload, cardTag, selectedScript, foreignDomWrite = false) {
  const resolution = {};
  const executable = blankNonCodeText(rawSource, false, resolution, false, !selectedScript.classic);
  if (resolution.uncertain || resolution.interpolation) return null;
  /**
   * Collect every write to a binding anywhere in the scope: assignments, updates,
   * for-of/in heads and destructuring targets. Callbacks may run after later
   * statements, so source order before a render never proves the value.
   */
  const codeDelimiters = pairCodeDelimiters(executable);
  const writeIndexes = createWriteIndexes(executable, literalSource, selectedScript.classic, rawSource, codeDelimiters);
  const declarationNames = name => new Set(Array.from(executable.matchAll(new RegExp(`\\b(?:const|let|var)\\s+${name}\\s*=`, "g")),
    declaration => declaration.index + declaration[0].lastIndexOf(name)));
  const srcWasRewritten = () => {
    const initializers = declarationNames("src");
    return Array.from(writeIndexes("src")).some(write => !initializers.has(write));
  };
  const srcIsPayload = before => {
    // A parameter, catch binding or destructuring can hide the card source.
    if (/\b(?:function\b[^()]*|catch)\s*\([^)]*\bsrc\b|\([^)]*\bsrc\b[^)]*\)\s*=>|\bsrc\s*=>|\b(?:const|let|var)\s*[{[][^;]*\bsrc\b/.test(executable)) return false;
    const pathAt = position => {
      const path = [];
      for (let i = 0; i < position; i++) {
        if (executable[i] === "{") path.push(i);
        else if (executable[i] === "}") path.pop();
      }
      return path;
    };
    const functions = functionBodies(executable);
    const loops = loopExtents(executable);
    const editCanPrecedeTarget = (editIndex, targetAt) => {
      if (editIndex <= targetAt) return true;
      if (functions.some(fn => fn.body < targetAt && targetAt < fn.end)) return true;
      if (functions.some(fn => fn.body < editIndex && editIndex < fn.end)) return true;
      if (loops.some(loop => loop.start < targetAt && targetAt < loop.end)) return true;
      return false;
    };
    const hasForeignDomWriteAt = (at, captureAt = at) => {
      if (foreignDomWrite === true) return true;
      if (!foreignDomWrite) return false;
      const isDeferred = functions.some(fn => fn.body < at && at < fn.end);
      const isDeferredCapture = functions.some(fn => fn.body < captureAt && captureAt < fn.end);
      if (typeof foreignDomWrite === "function") return foreignDomWrite(at, isDeferred, captureAt, isDeferredCapture);
      return foreignDomWrite === "deferred" && isDeferred;
    };
    // A `var` declared in a loop is one binding shared by every iteration. A read from a
    // callback created outside its declaring function sees whatever value the loop left
    // there when the callback runs (the final card), so the per-iteration capture is unproven.
    const sharedAcrossDeferredRead = (declarationIndex, at) => functions.some(fn =>
      fn.body < at && at < fn.end && !(fn.body < declarationIndex && declarationIndex < fn.end) &&
      loops.some(loop => loop.start <= declarationIndex && declarationIndex < loop.end));
    // Resolve the binding visible at `at`, with the position its initializer runs.
    // References inside that initializer resolve there, not at the later use.
    const bindingAt = (name, at = before, allowBraceInit = false) => {
      const callPath = pathAt(at);
      const hidden = new RegExp(`\\b(?:function\\b[^()]*|catch)\\s*\\([^)]*\\b${name}\\b|\\([^)]*\\b${name}\\b[^)]*\\)\\s*=>|\\b${name}\\s*=>`);
      if (hidden.test(executable) || /\bclass\b/.test(executable)) return undefined;
      // Every declaration in an enclosing block is visible across that whole block, even one
      // placed after `at`: a later inner let/const shadows the outer binding (TDZ before it).
      const declarations = Array.from(executable.matchAll(new RegExp(`\\b(?:const|let|var)\\s+${name}(?![\\w$])`, "g")))
        .filter(d => pathAt(d.index).every((block, i) => callPath[i] === block));
      declarations.sort((a, b) => pathAt(b.index).length - pathAt(a.index).length);
      // A later declarator in a const/let/var list (`var a = 1, src;`) also declares a binding, so a
      // visible list that may declare `name` can shadow the outer one; leave it unresolved.
      const declaratorNames = start => {
        const names = [];
        let depth = 0, atStart = true, quote = "";
        for (let i = start; i < executable.length; i++) {
          const char = executable[i];
          if (atStart) {
            const word = /^\s*([\w$]+)/.exec(executable.slice(i));
            if (/^\s*[{[]/.test(executable.slice(i))) {
              // Destructuring: every identifier inside the pattern may declare a binding.
              let end = i + executable.slice(i).search(/[{[]/), nest = 0;
              for (; end < executable.length; end++) {
                if ("{[".includes(executable[end])) nest++;
                else if ("}]".includes(executable[end]) && --nest === 0) break;
              }
              for (const m of executable.slice(i, end + 1).matchAll(/[\w$]+/g)) names.push(m[0]);
              i = end;
            } else if (word) {
              names.push(word[1]);
              i += word[0].length - 1;
            }
            atStart = false;
            continue;
          }
          if (quote) { if (char === "\\") i++; else if (char === quote) quote = ""; continue; }
          if (char === "'" || char === '"' || char === "`") { quote = char; continue; }
          if ("([{".includes(char)) depth++;
          else if (")]}".includes(char)) { if (depth === 0) break; depth--; }
          else if (char === ";" && depth === 0) break;
          else if (char === "," && depth === 0) atStart = true;
          else if (char === "\n" && depth === 0 && !/^\s*[,=+\-*/?:|&.]/.test(executable.slice(i + 1)) && !/[,=+\-*/?:|&.]\s*$/.test(executable.slice(start, i))) break;
        }
        return names;
      };
      const listDeclaresName = Array.from(executable.matchAll(/\b(?:const|let|var)\s+/g)).some(decl =>
        pathAt(decl.index).every((block, i) => callPath[i] === block) &&
        declaratorNames(decl.index + decl[0].length).slice(1).includes(name));
      if (listDeclaresName) return undefined;
      if (!declarations.length) return undefined;
      const d = declarations[0];
      // The visible binding is declared after the read: uninitialized there, never the outer one.
      if (d.index >= at) return undefined;
      if (declarations.slice(1).some(other => pathAt(other.index).length === pathAt(d.index).length)) return undefined;
      if (/^var\b/.test(d[0]) && sharedAcrossDeferredRead(d.index, at)) return undefined;
      // A redeclaration in this block, or a nested `var` (function-scoped), can
      // write this binding before a deferred use. Nested let/const only shadow it.
      const declarationPath = pathAt(d.index);
      if (Array.from(executable.matchAll(new RegExp(`\\b(const|let|var)\\s+${name}(?![\\w$])`, "g"))).some(other => {
        if (other.index === d.index) return false;
        const otherPath = pathAt(other.index);
        if (!declarationPath.every((block, i) => otherPath[i] === block)) return false;
        return otherPath.length === declarationPath.length || other[1] === "var";
      })) return undefined;
      const initializers = declarationNames(name);
      const bindingCanAliasGlobal = /^var\b/.test(d[0]) && !functions.some(fn => fn.body < d.index && d.index < fn.end);
      if (Array.from(writeIndexes(name, bindingCanAliasGlobal)).some(write => !initializers.has(write))) return undefined;
      // The visible binding has no initializer: unresolved, never an outer declaration.
      const equals = /^\s*=(?![=>])/.exec(executable.slice(d.index + d[0].length));
      if (!equals) return undefined;
      const start = d.index + d[0].length + equals[0].length;
      let end = -1;
      let declEnd = -1;
      const MAX_INIT_DEPTH = 64;
      const isProvenNonThrowingInit = (rootExecExpr, rootRawExpr) => {
        const stack = [{ execExpr: rootExecExpr, rawExpr: rootRawExpr, depth: 0 }];
        while (stack.length > 0) {
          const { execExpr, rawExpr, depth } = stack.pop();
          if (depth > MAX_INIT_DEPTH) return false;
          const { lo, hi } = stripOuterParensSpan(execExpr);
          const e = execExpr.slice(lo, hi);
          const r = rawExpr.slice(lo, hi);
          if (e === "") return false;
          if (/^(?:true|false|null)$/.test(e)) continue;
          if (e === "undefined") {
            if (!isUnshadowedGlobalBinding("undefined")) return false;
            continue;
          }
          if (/^(?:[+-]\s*)?(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?)$/.test(e)) continue;
          if (/^(?:-\s*)?(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*)n$/.test(e)) {
            // Inspect the raw initializer before regex masking so `/x/ - 1n` cannot appear as unary `-1n`.
            let rawNoComments = "";
            for (let i = 0; i < rawExpr.length; ) {
              if (rawExpr[i] === "/" && rawExpr[i + 1] === "*") {
                const endC = rawExpr.indexOf("*/", i + 2);
                if (endC < 0) return false;
                rawNoComments += " ";
                i = endC + 2;
                continue;
              }
              if (rawExpr[i] === "/" && rawExpr[i + 1] === "/") {
                const nl = rawExpr.slice(i + 2).search(/[\r\n\u2028\u2029]/);
                rawNoComments += " ";
                i = nl < 0 ? rawExpr.length : i + 2 + nl;
                continue;
              }
              rawNoComments += rawExpr[i++];
            }
            const { lo: rLo, hi: rHi } = stripOuterParensSpan(rawNoComments);
            if (!/^(?:-\s*)?(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*)n$/.test(rawNoComments.slice(rLo, rHi))) return false;
            continue;
          }
          if (/^(?:'[ \t\r\n]*'|"[ \t\r\n]*"|\x60[ \t\r\n]*\x60)$/.test(e)) continue;
          const voidMatch = /^void(?![\w$])/.exec(e);
          if (voidMatch) {
            stack.push({ execExpr: e.slice(voidMatch[0].length), rawExpr: r.slice(voidMatch[0].length), depth: depth + 1 });
            continue;
          }
          const createElMatch = /^document\s*\.\s*createElement\s*\(\s*('(?:[ \t\r\n]*)'|"(?:[ \t\r\n]*)"|\x60(?:[ \t\r\n]*)\x60)\s*\)$/.exec(e);
          if (createElMatch) {
            if (!isUnwrittenDocumentCreator("createElement") || !areReflectiveCallsProven()) return false;
            const argStart = e.indexOf(createElMatch[1], e.indexOf("(") + 1);
            const tag = decodeStaticStringKey(r.slice(argStart, argStart + createElMatch[1].length));
            if (!(typeof tag === "string" && /^[A-Za-z][A-Za-z0-9-]*$/.test(tag))) return false;
            continue;
          }
          if (/^(?:async\s+)?function(?:\s*\*|\s+[A-Za-z_$][\w$]*)?\s*\(/.test(e) && e.endsWith("}")) {
            const openP = e.indexOf("(");
            const closeP = findMatchingClose(e, openP, "(", ")");
            if (closeP > openP) {
              const afterP = e.slice(closeP + 1).trimStart();
              const openB = e.indexOf("{", closeP + 1);
              if (afterP.startsWith("{") && openB >= 0 && findMatchingClose(e, openB, "{", "}") === e.length - 1) continue;
            }
          }
          const arrowMatch = /^(?:async\s+)?(?:\([^()]*\)|[A-Za-z_$][\w$]*)\s*=>\s*\{/.exec(e);
          if (arrowMatch && e.endsWith("}")) {
            const openB = arrowMatch[0].length - 1;
            if (findMatchingClose(e, openB, "{", "}") === e.length - 1) continue;
          }
          if (e.startsWith("[") && e.endsWith("]") && findMatchingClose(e, 0, "[", "]") === e.length - 1) {
            const innerE = e.slice(1, -1);
            const innerR = r.slice(1, -1);
            let aDepth = 0;
            let itemStart = 0;
            const items = [];
            for (let i = 0; i < innerE.length; i++) {
              const ch = innerE[i];
              if (ch === "(" || ch === "[" || ch === "{") aDepth++;
              else if (ch === ")" || ch === "]" || ch === "}") { if (aDepth === 0) return false; aDepth--; }
              else if (ch === "," && aDepth === 0) { items.push([itemStart, i]); itemStart = i + 1; }
            }
            if (aDepth !== 0) return false;
            items.push([itemStart, innerE.length]);
            for (let idx = 0; idx < items.length; idx++) {
              const [s, t] = items[idx];
              const partE = innerE.slice(s, t).trim();
              if (partE === "") {
                if (!(idx === items.length - 1 || items.length > 1)) return false;
                continue;
              }
              if (partE.startsWith("...")) return false;
              stack.push({ execExpr: innerE.slice(s, t), rawExpr: innerR.slice(s, t), depth: depth + 1 });
            }
            continue;
          }
          if (e.startsWith("{") && e.endsWith("}") && findMatchingClose(e, 0, "{", "}") === e.length - 1) {
            const innerE = e.slice(1, -1);
            const innerR = r.slice(1, -1);
            let oDepth = 0;
            let entryStart = 0;
            const entries = [];
            for (let i = 0; i < innerE.length; i++) {
              const ch = innerE[i];
              if (ch === "(" || ch === "[" || ch === "{") oDepth++;
              else if (ch === ")" || ch === "]" || ch === "}") { if (oDepth === 0) return false; oDepth--; }
              else if (ch === "," && oDepth === 0) { entries.push([entryStart, i]); entryStart = i + 1; }
            }
            if (oDepth !== 0) return false;
            entries.push([entryStart, innerE.length]);
            for (const [s, t] of entries) {
              const partE = innerE.slice(s, t).trim();
              if (partE === "") continue;
              if (partE.startsWith("...") || partE.startsWith("[")) return false;
              let colonIdx = -1;
              let cDepth = 0;
              for (let i = 0; i < partE.length; i++) {
                const ch = partE[i];
                if (ch === "(" || ch === "[" || ch === "{") cDepth++;
                else if (ch === ")" || ch === "]" || ch === "}") { if (cDepth === 0) return false; cDepth--; }
                else if (ch === ":" && cDepth === 0) { colonIdx = i; break; }
              }
              if (colonIdx >= 0) {
                const keyE = partE.slice(0, colonIdx).trim();
                if (!/^(?:[A-Za-z_$][\w$]*|'[ \t\r\n]*'|"[ \t\r\n]*"|\d+)$/.test(keyE)) return false;
                const rawPart = innerR.slice(s, t);
                const trimOffset = innerE.slice(s, t).indexOf(partE);
                stack.push({ execExpr: partE.slice(colonIdx + 1), rawExpr: rawPart.slice(trimOffset + colonIdx + 1), depth: depth + 1 });
                continue;
              }
              const openP = partE.indexOf("(");
              if (openP > 0 && partE.endsWith("}")) {
                const closeP = findMatchingClose(partE, openP, "(", ")");
                const openB = closeP > openP ? partE.indexOf("{", closeP + 1) : -1;
                if (openB >= 0 && partE.slice(closeP + 1, openB).trim() === "" && findMatchingClose(partE, openB, "{", "}") === partE.length - 1) {
                  const head = partE.slice(0, openP).trim();
                  if (/^(?:(?:async|get|set)\s+)?(?:\*\s*)?(?:[A-Za-z_$][\w$]*|'[ \t\r\n]*'|"[ \t\r\n]*")$/.test(head)) continue;
                }
              }
              return false;
            }
            continue;
          }
          return false;
        }
        return true;
      };
      // Whether reading `name` at `pos` cannot throw: the innermost binding visible there is a parameter, a `var` or
      // function, or a lexical declaration that has already been initialized.
      const isInitializedBefore = (name, pos) => {
        const refPath = pathAt(pos);
        const isVisible = getUnrelatedVisibility();
        if (functions.some(fn =>
          fn.body < pos && pos < fn.end && functionHeaderBindsName(executable, fn, name) &&
          isVisible(name, -1, [...pathAt(fn.start), fn.body], pos)
        )) return true;
        const found = [];
        for (const kw of matchDeclarationKeywords(executable)) {
          const afterKw = kw.index + kw[0].length;
          if (kw[1].startsWith("function") || kw[1] === "class") {
            const id = /^\s+([\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*)/u.exec(executable.slice(afterKw));
            if (id?.[1] !== name || !isDeclarationPosition(executable, kw.index)) continue;
            found.push({ kind: kw[1], kwIndex: kw.index, namePos: afterKw + id[0].length - name.length });
            continue;
          }
          if (/(?<![\w$.])for(?:\s+await)?\s*\(\s*$/.test(executable.slice(0, kw.index))) continue;
          const binding = collectDeclaredBindings(executable, afterKw).find(b => b.name === name);
          if (binding) found.push({ kind: kw[1], kwIndex: kw.index, namePos: binding.pos });
        }
        // Repeated `var` and function declarations of a name share one binding, which never throws when read.
        const isHoisted = ({ kind }) => kind === "var" || kind.startsWith("function");
        const hoisted = new Set(found.filter(isHoisted).map(d => d.namePos));
        return found.some(d => {
          const declPath = scopePathOf(d.kind, d.kwIndex);
          if (!isPathPrefixLocal(declPath, refPath) || !isVisible(name, d.namePos, declPath, pos, hoisted)) return false;
          if (isHoisted(d)) return d.kind !== "var" || d.namePos < pos;
          return isInitializedWhenRun(d, declaratorEnd(d.kwIndex, d.namePos), pos);
        });
      };
      // Calls that never run, or only after the render completes, cannot stop it. The render's own arguments are
      // evaluated before it, and a render inside a function may repeat, so it also runs after the calls that follow it.
      const mayRunBeforeRenderCompletes = index => {
        const renderEnd = codeDelimiters.parenClose.get(executable.indexOf("(", before)) ?? executable.length;
        const mayRepeat = getUnrelatedScopes().some(fn => fn.start < before && before < fn.end);
        return activationSites(index, before).some(site => mayRepeat || site < renderEnd);
      };
      // A reflective call such as `Reflect.set({}, 'createElement', missing)` leaves the creator intact but throws,
      // while its arguments are evaluated or in the method itself, so the later declarator never runs. An argument may
      // itself call `document.createElement`, which asks this question again. Assume yes while answering: the outer
      // pass still checks every argument.
      let reflectiveCallsProven;
      const areReflectiveCallsProven = () => {
        if (reflectiveCallsProven !== undefined) return reflectiveCallsProven;
        reflectiveCallsProven = true;
        const calls = (getReflectiveMutationCalls() ?? []).filter(({ index }) => mayRunBeforeRenderCompletes(index));
        reflectiveCallsProven = calls.every(call => completesNormally(call) && call.args.every(({ start, text }) => {
          const name = unwrapTargetParens(text);
          if (/^(?:document|window|globalThis|self|Object|Reflect)$/.test(name)) return true;
          if (/^[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*$/u.test(name) && isInitializedBefore(name, start)) return true;
          return isProvenNonThrowingInit(text, rawSource.slice(start, start + text.length));
        }));
        return reflectiveCallsProven;
      };
      const isNonThrowingLaterDeclarator = (declStart, declLimit, isConstDecl) => {
        const execDecl = executable.slice(declStart, declLimit);
        const rawDecl = rawSource.slice(declStart, declLimit);
        const idMatch = /^\s*([A-Za-z_$][\w$]*)\s*(?:(=)(?![=>])|$)/.exec(execDecl);
        if (!idMatch) return false;
        if (!idMatch[2]) return !isConstDecl && execDecl.slice(idMatch[0].length).trim() === "";
        const initOffset = idMatch[0].length;
        return isProvenNonThrowingInit(execDecl.slice(initOffset), rawDecl.slice(initOffset));
      };
      if (allowBraceInit) {
        let depth = 0;
        let firstNonWs = start;
        while (firstNonWs < executable.length && /\s/.test(executable[firstNonWs])) firstNonWs++;
        for (let k = firstNonWs; k < executable.length; k++) {
          const ch = executable[k];
          if (ch === "(" || ch === "[" || ch === "{") depth++;
          else if (ch === ")" || ch === "]" || ch === "}") {
            if (depth === 0) { end = k; break; }
            depth--;
            if (depth === 0 && executable[firstNonWs] === "{" && ch === "}") {
              let after = k + 1;
              while (after < executable.length && (executable[after] === " " || executable[after] === "\t")) after++;
              if (executable[after] === ";") {
                end = k + 1;
                break;
              }
              if (
                (after >= executable.length || executable[after] === "\n" || executable[after] === "\r") &&
                !/^\s*(?:[([`.*\/%<>=&|^?:,]|!=|\+(?!\+)|-(?!-)|(?:in|instanceof)(?![\p{ID_Continue}$]))/u.test(executable.slice(after))
              ) {
                end = k + 1;
                break;
              }
            }
          } else if (depth === 0 && (ch === ";" || ch === ",")) {
            end = k;
            break;
          }
        }
        if (end >= 0 && executable[end] === ",") {
          const isConstDecl = /^const\b/.test(d[0]);
          let scanDepth = 0;
          let itemStart = end + 1;
          let restOk = true;
          for (let k = end + 1; k <= executable.length; k++) {
            const ch = k < executable.length ? executable[k] : "";
            if (k === executable.length) {
              if (scanDepth !== 0) { restOk = false; break; }
              if (!isNonThrowingLaterDeclarator(itemStart, k, isConstDecl)) { restOk = false; break; }
              declEnd = k;
              break;
            }
            if (ch === "(" || ch === "[" || ch === "{") scanDepth++;
            else if (ch === ")" || ch === "]" || ch === "}") {
              if (scanDepth === 0) {
                if (!isNonThrowingLaterDeclarator(itemStart, k, isConstDecl)) { restOk = false; break; }
                declEnd = k;
                break;
              }
              scanDepth--;
            } else if (scanDepth === 0 && ch === ",") {
              if (!isNonThrowingLaterDeclarator(itemStart, k, isConstDecl)) { restOk = false; break; }
              itemStart = k + 1;
            } else if (scanDepth === 0 && ch === ";") {
              if (!isNonThrowingLaterDeclarator(itemStart, k, isConstDecl)) { restOk = false; break; }
              declEnd = k;
              break;
            } else if (scanDepth === 0 && /[\r\n\u2028\u2029]/.test(ch)) {
              const beforeNl = executable.slice(itemStart, k).trimEnd();
              const afterNl = executable.slice(k + 1);
              const continues =
                beforeNl === "" ||
                /(?:(?<!\+)\+|(?<!-)-|[*/%<>=&|^?:!~.,]|(?<![\p{ID_Continue}$.])(?:in|instanceof|typeof|void|delete|new|await|yield))$/u.test(beforeNl) ||
                /^\s*(?:[([`.*\/%<>=&|^?:,]|!=|\+(?!\+)|-(?!-)|(?:in|instanceof)(?![\p{ID_Continue}$]))/u.test(afterNl);
              if (!continues) {
                if (!isNonThrowingLaterDeclarator(itemStart, k, isConstDecl)) { restOk = false; break; }
                declEnd = k;
                break;
              }
            }
          }
          if (!restOk) return undefined;
        } else {
          declEnd = end;
        }
      } else {
        end = executable.indexOf(";", start);
        declEnd = end;
      }
      if (end < 0 || declEnd < 0 || declEnd > at) return undefined;
      if (!initializerRunsBefore(executable, d.index, declEnd, pathAt(d.index), [at])) return undefined;
      const execRaw = executable.slice(start, end);
      const lead = execRaw.length - execRaw.trimStart().length;
      const trail = execRaw.length - execRaw.trimEnd().length;
      const trimmedStart = start + lead;
      const trimmedEnd = Math.max(trimmedStart, end - trail);
      return {
        value: rawSource.slice(start, end).trim(),
        execValue: executable.slice(trimmedStart, trimmedEnd),
        rawAtExec: rawSource.slice(trimmedStart, trimmedEnd),
        at: start,
      };
    };
    const binding = (name, at = before) => bindingAt(name, at)?.value;
    const initialBinding = bindingAt("src");
    const initial = initialBinding?.value;
    if (initial === undefined || srcWasRewritten()) return false;
    if (/^['"`]/.test(initial)) {
      if (skipQuoted(initial, 0) !== initial.length - 1) return false;
      const value = decodeQuotedEntryEscapes(initial.slice(1, -1), true);
      return value !== undefined && normalizeMermaidSource(value) === normalizeMermaidSource(payload)
        ? { base: value }
        : false;
    }
    // Only follow a selected card's text/plain script, optionally through an alias.
    const query = /^(\w+)\.querySelector\(\s*(['"])(.*?)\2\s*\)$/;
    /** The index of the bracket that opens the group closed at `closeIndex` (or -1). */
    const openerOf = closeIndex => {
      const pairs = { ")": "(", "]": "[", "}": "{" };
      let depth = 0;
      for (let k = closeIndex; k >= 0; k--) {
        if (pairs[executable[k]]) depth++;
        else if ("([{".includes(executable[k]) && --depth === 0) return k;
      }
      return -1;
    };
    /** Statement text from its start up to `position` (blocks, `;` and loop body bound it). */
    const statementBefore = (position, floor) => {
      let k = position - 1;
      for (; k > floor; k--) {
        const char = executable[k];
        if (char === ";" || char === "{" || char === "}") break;
        if (char === ")" || char === "]") { k = openerOf(k); if (k <= floor) return null; }
      }
      return executable.slice(k + 1, position);
    };
    /** Split a condition at top-level occurrences of `operator` (&& or ||). */
    const splitTop = (condition, operator) => {
      const parts = [];
      let depth = 0, from = 0;
      for (let k = 0; k < condition.length; k++) {
        if ("([{".includes(condition[k])) depth++;
        else if (")]}".includes(condition[k])) depth--;
        else if (depth === 0 && condition.startsWith(operator, k)) { parts.push(condition.slice(from, k)); from = k + 2; k++; }
      }
      parts.push(condition.slice(from));
      return parts.map(part => part.trim());
    };
    /**
     * Whether `position` executes on every iteration of the card loop body (open..close).
     * Enclosing try/finally and bare blocks, timer callbacks, and `if` blocks whose condition
     * holds for every selected card are transparent. `continue` guards before the position
     * may only test values shared by all iterations or elements proven present in the card.
     */
    const runsEveryIteration = (position, open, close, indexName, selected, ownerAt) => {
      if (!(position > open && position < close)) return false;
      // Same for every card: no index, no per-iteration binding or write, no call or assignment.
      const uniform = condition => {
        // Member/index reads (state.ready, flags[0]) can change without a write to the binding.
        if (/[()=.[\]]|\+\+|--/.test(condition.replace(/[!=]==?|[<>]=/g, " "))) return false;
        return Array.from(condition.matchAll(/(?<![\w$.])[A-Za-z_$][\w$]*/g)).every(name => {
          const id = name[0];
          if (/^(?:true|false|null|typeof|void|in|instanceof)$/.test(id)) return true;
          if (id === indexName) return false;
          if (Array.from(executable.matchAll(new RegExp(`\\b(?:var|let|const)\\s+${id.replace(/\$/g, "\\$")}(?![\\w$])`, "g")))
            .some(declaration => declaration.index > open && declaration.index < close)) return false;
          // A write inside any function may run from the loop body through a call.
          return !Array.from(writeIndexes(id)).some(write => (write > open && write < close) ||
            functions.some(fn => fn.body < write && write < fn.end && !(fn.body < open && close < fn.end)));
        });
      };
      // An element binding that the selected card is proven to contain, so `!name` is false.
      const hostMayBeRemoved = (hostName, hostSelector, cardName, at) => {
        if (hasForeignDomWriteAt(at)) return true;
        if (/(?<!\bclassList)\.\s*(?:remove\s*\(\s*\)|(?:replaceWith|removeChild|replaceChild|replaceChildren)\s*\(|outerHTML\s*=(?!=))/.test(executable)) return true;
        const cardEsc = cardName.replace(/\$/g, "\\$");
        if (new RegExp(`(?<![\\w$.])(?:${cardEsc}|document\\s*\\.\\s*(?:body|documentElement))\\s*\\.\\s*(?:innerHTML|textContent|innerText)\\s*=(?!=)`).test(executable)) return true;
        const wantedClass = hostSelector.startsWith(".") ? hostSelector.slice(1) : "";
        if (wantedClass) {
          for (const m of literalSource.matchAll(/\.\s*classList\s*\.\s*(remove|replace|toggle)\s*\(/g)) {
            const start = m.index + m[0].length;
            let depth = 1, end = -1;
            for (let k = start; k < executable.length; k++) {
              if (executable[k] === "(") depth++;
              else if (executable[k] === ")" && --depth === 0) { end = k; break; }
            }
            if (end < 0) return true;
            const args = literalSource.slice(start, end).split(",").map(s => s.trim()).filter(Boolean);
            if (args.length === 0) {
              if (m[1] !== "remove") return true;
              continue;
            }
            const checkedArgs = m[1] === "remove" ? args : args.slice(0, 1);
            const matchesWanted = checkedArgs.some(arg => {
              const lit = /^(['"])((?:[^'"\\\n]|\\.)*)\1$/.exec(arg);
              if (!lit) return true;
              const decoded = decodeQuotedEntryEscapes(lit[2], true);
              return decoded === undefined || decoded === wantedClass;
            });
            if (matchesWanted) return true;
          }
          const hostEsc = hostName.replace(/\$/g, "\\$");
          const selEsc = hostSelector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const hostAttrRe = new RegExp(
            `(?<![\\w$.])(?:${hostEsc}|${cardEsc}|\\w+\\s*\\.\\s*querySelector\\s*\\(\\s*(['"])${selEsc}\\1\\s*\\))\\s*\\.\\s*(?:className\\s*=(?!=)|(?:setAttribute|removeAttribute)\\s*\\(\\s*(?!(['"])(?!class\\2)[^'"\\n]*\\2))`,
            "i"
          );
          if (hostAttrRe.test(literalSource)) return true;
        }
        return false;
      };
      const present = (name, at) => {
        if (!/^[A-Za-z_$][\w$]*$/.test(name)) return false;
        const hostBinding = bindingAt(name, at);
        const value = hostBinding?.value;
        const element = value && query.exec(value);
        if (!element) return false;
        const cardBinding = bindingAt(element[1], hostBinding.at);
        if (!cardBinding || cardBinding.at !== ownerAt) return false;
        if (element[3] === selected[3]) return true;
        if (selectedScript.cardHas?.(element[3], at) !== true) return false;
        return !hostMayBeRemoved(name, element[3], element[1], at);
      };
      const loopPath = pathAt(open);
      const unwrapParens = expr => {
        let s = expr.trim();
        while (s.startsWith("(") && s.endsWith(")")) {
          let depth = 0, wrapsAll = true;
          for (let k = 0; k < s.length - 1; k++) {
            if (s[k] === "(") depth++;
            else if (s[k] === ")" && --depth === 0) { wrapsAll = false; break; }
          }
          if (!wrapsAll) break;
          s = s.slice(1, -1).trim();
        }
        return s;
      };
      const provenUniformBool = id => {
        if (!uniform(id)) return null;
        const escaped = id.replace(/\$/g, "\\$");
        const hidden = new RegExp(`\\b(?:function\\b[^()]*|catch)\\s*\\([^)]*\\b${escaped}\\b|\\([^)]*\\b${escaped}\\b[^)]*\\)\\s*=>|\\b${escaped}\\s*=>|\\b(?:const|let|var)\\s*[{[][^;]*\\b${escaped}\\b`);
        if (hidden.test(executable)) return null;
        const lexicalDecls = Array.from(executable.matchAll(new RegExp(`\\b(?:let|const)\\s+${escaped}(?![\\w$])`, "g")))
          .map(d => ({ index: d.index, path: pathAt(d.index) }));
        const writes = Array.from(writeIndexes(id)).sort((a, b) => a - b);
        const assignRe = new RegExp(`(?:\\b(var|let|const)\\s+|(?<![\\w$.]))${escaped}\\s*=\\s*(true|false)(?![\\w$])`, "g");
        let lastProven = null;
        for (const match of executable.matchAll(assignRe)) {
          const afterAssign = executable.slice(match.index + match[0].length);
          // Require a complete boolean literal initializer; reject compound expressions like `true && flag`.
          if (!/^[ \t]*(?:;|,|\}|$|[\r\n](?!\s*(?:[([`.+\-*/%<>=!&|^?:,\\]|\b(?:in|instanceof)\b)))/.test(afterAssign)) continue;
          const namePos = match.index + match[0].indexOf(id);
          if (namePos >= open) continue;
          // Must not be overwritten after this assignment before or outside the loop.
          if (writes.some(w => w > namePos)) continue;
          const assignPath = pathAt(namePos);
          // Every block enclosing the assignment that does not also enclose the loop must be
          // a plain block (not `try`, where an earlier throw can skip the assignment before reaching the loop).
          const extraBlocks = assignPath.filter(b => !loopPath.includes(b));
          // A block-scoped `let`/`const` declaration in a nested block is not visible at the guard.
          if ((match[1] === "let" || match[1] === "const") && extraBlocks.length > 0) continue;
          // Reject writes to a binding shadowed by a nested `let`/`const` in `extraBlocks`,
          // or writes to an outer binding that is shadowed by a closer `let`/`const` at the guard.
          const shadowedInExtra = extraBlocks.length > 0 && lexicalDecls.some(d =>
            d.path.length > 0 && extraBlocks.includes(d.path.at(-1)) && d.path.every((b, idx) => assignPath[idx] === b)
          );
          if (shadowedInExtra) continue;
          const shadowedAtGuard = lexicalDecls.some(d =>
            d.path.every((b, idx) => loopPath[idx] === b) &&
            d.path.length > assignPath.length &&
            d.index !== match.index
          );
          if (shadowedAtGuard) continue;
          const inNormalPath = extraBlocks.every(b => {
            const head = executable.slice(0, b).replace(/\s+$/, "");
            return head === "" || /[;{}]$/.test(head);
          });
          if (!inNormalPath) continue;
          const enclosingStart = assignPath.at(-1) ?? -1;
          const stmt = statementBefore(match.index, enclosingStart);
          if (stmt === null || /^\s*(?:if|else|while|for|do|switch|with|catch)(?![\w$])/.test(stmt) || /&&|\|\||\?/.test(stmt)) continue;
          lastProven = match[2] === "true";
        }
        return lastProven;
      };
      const isUndefinedShadowed = () =>
        /\b(?:var|let|const|function|class)\s+undefined(?![\w$])|\b(?:function\b[^()]*|catch)\s*\([^)]*\bundefined(?![\w$])|\([^)]*\bundefined(?![\w$])[^)]*\)\s*=>|\bundefined\s*=>|\b(?:const|let|var)\s+[^;\n{}]*[,{[]\s*undefined(?![\w$])|\bimport\b[^;\n]*\bundefined(?![\w$])/.test(executable);
      const provenBool = (condition, at) => {
        const s = unwrapParens(condition);
        if (s === "true") return true;
        if (/^(?:false|null|0)$/.test(s)) return false;
        if (s === "undefined") return isUndefinedShadowed() ? null : false;
        if (s.startsWith("!")) {
          const inner = provenBool(s.slice(1), at);
          return inner === null ? null : !inner;
        }
        if (/^[A-Za-z_$][\w$]*$/.test(s)) {
          if (present(s, at)) return true;
          return provenUniformBool(s);
        }
        return null;
      };
      const hasTopLevelConditionalOrComma = condition => {
        let depth = 0;
        for (let k = 0; k < condition.length; k++) {
          const ch = condition[k];
          if ("([{".includes(ch)) depth++;
          else if (")]}".includes(ch)) depth--;
          else if (depth === 0) {
            if (ch === ",") return true;
            if (ch === "?") {
              const isNullish = condition[k + 1] === "?" || condition[k - 1] === "?";
              const isOptionalChain = condition[k + 1] === "." && !/\d/.test(condition[k + 2] ?? "");
              if (!isNullish && !isOptionalChain) return true;
            }
          }
        }
        return false;
      };
      const neverTrue = (condition, at) => {
        const s = unwrapParens(condition);
        if (hasTopLevelConditionalOrComma(s)) return false;
        if (provenBool(s, at) === false) return true;
        const orParts = splitTop(s, "||");
        if (orParts.length > 1) return orParts.every(part => neverTrue(part, at));
        const andParts = splitTop(s, "&&");
        if (andParts.length > 1) {
          for (const part of andParts) {
            if (neverTrue(part, at)) return true;
            if (!alwaysTrue(part, at)) return false;
          }
          return false;
        }
        return false;
      };
      const alwaysTrue = (condition, at) => {
        const s = unwrapParens(condition);
        if (hasTopLevelConditionalOrComma(s)) return false;
        if (provenBool(s, at) === true) return true;
        const orParts = splitTop(s, "||");
        if (orParts.length > 1) {
          // Operands run left to right: a true operand counts only when every earlier one is
          // proven to evaluate false (and so completes normally) before it is reached.
          for (const part of orParts) {
            if (alwaysTrue(part, at)) return true;
            if (!neverTrue(part, at)) return false;
          }
          return false;
        }
        const andParts = splitTop(s, "&&");
        if (andParts.length > 1) return andParts.every(part => alwaysTrue(part, at));
        return false;
      };
      /** Condition text of a `(...)` group closed at `closeParen` when it follows `if` (not `else if`). */
      const ifCondition = closeParen => {
        const opener = openerOf(closeParen);
        const head = executable.slice(0, opener);
        if (opener < 0 || !/(?<![\w$.])if\s*$/.test(head) || /(?<![\w$.])else\s+if\s*$/.test(head)) return undefined;
        return executable.slice(opener + 1, closeParen);
      };
      /** Blocks between the loop body and `index`, innermost last. */
      const blocksAround = index => {
        const stack = [];
        for (let k = open + 1; k < index; k++) {
          if (executable[k] === "{") stack.push(k);
          else if (executable[k] === "}") stack.pop();
        }
        return stack;
      };
      for (const block of blocksAround(position)) {
        const head = executable.slice(open + 1, block).replace(/\s+$/, "");
        // A statement before the render inside `try` may throw into `catch` first.
        if (/(?<![\w$.])try$/.test(head) && executable.slice(block + 1, position).trim() !== "") return false;
        if (/(?<![\w$.])(?:try|finally)$/.test(head) || /[;{}]$/.test(head) || head === "") continue;
        const callable = /(?:function\s*\([^()]*\)|(?:\([^()]*\)|[A-Za-z_$][\w$]*)\s*=>)$/.exec(head);
        // A timer callback runs once for this iteration; other callbacks may never run.
        // Only certify when the scheduler binding is proven unshadowed in this scope.
        const timerCall = callable && /(?<![\w$.])(setTimeout|requestAnimationFrame|queueMicrotask)\s*\(\s*$/.exec(head.slice(0, callable.index));
        const isUnshadowedScheduler = name => {
          const esc = name.replace(/\$/g, "\\$");
          const shadowRe = new RegExp(
            String.raw`\b(?:var|let|const|function|class)\s+${esc}(?![\w$])|\b(?:function\b[^()]*|catch)\s*\([^()]*\b${esc}(?![\w$])|\([^()]*\b${esc}(?![\w$])[^()]*\)\s*=>|\b${esc}\s*=>|\b(?:const|let|var)\s+[^;\n{}]*[,{[]\s*${esc}(?![\w$])|\bimport\b[^;\n]*\b${esc}(?![\w$])`
          );
          if (shadowRe.test(executable) || writeIndexes(name).size > 0) return false;
          const globalAssignRe = new RegExp(
            String.raw`\b(?:window|globalThis|self)\s*(?:\.\s*${esc}(?![\w$])|\[\s*(['"])${esc}\1\s*\])\s*=(?!=)`,
            "g"
          );
          for (const m of literalSource.matchAll(globalAssignRe)) {
            if (executable[m.index] === literalSource[m.index]) return false;
          }
          return true;
        };
        if (timerCall && isUnshadowedScheduler(timerCall[1])) {
          // The statement registering the timer callback must itself run on every iteration.
          const regStatement = statementBefore(open + 1 + timerCall.index, open);
          if (regStatement === null || /^\s*(?:if|else|while|for|do|switch|with)(?![\w$])/.test(regStatement) || /&&|\|\||\?|=>/.test(regStatement)) return false;
          // A timer whose handle is cancelled in the scope may never run for this iteration.
          const handleMatch = /([A-Za-z_$][\w$]*)(?:\s*\))*\s*=\s*(?:\(\s*)*(?:window\s*\.\s*)?$/.exec(head.slice(0, timerCall.index));
          const cbFn = functions.find(f => f.body === block);
          const cancelled = cancelsSchedulerHandle(
            executable,
            handleMatch?.[1],
            timerCall[1],
            isUnshadowedScheduler,
            open + 1 + (handleMatch?.index ?? -1),
            cbFn ? { start: cbFn.body, end: cbFn.end } : null,
            literalSource,
            !selectedScript.classic,
            selectedScript.segments
          );
          if (!cancelled) {
            // A return/throw in the callback (at any brace depth, outside nested functions)
            // before the read or render can end the callback early.
            const base = block + 1;
            const earlyExit = Array.from(executable.slice(base, position).matchAll(/(?<![\w$.])(?:return|throw)(?![\w$])/g))
              .some(exit => !functions.some(fn => fn.body > block && fn.body < base + exit.index && base + exit.index < fn.end));
            if (earlyExit) return false;
            continue;
          }
        }
        if (head.endsWith(")")) {
          const condition = ifCondition(open + 1 + head.length - 1);
          if (condition !== undefined && alwaysTrue(condition, block)) continue;
        }
        return false;
      }
      // An unbraced `if`/loop statement or a short-circuit/ternary before the position is conditional.
      const statement = statementBefore(position, open);
      if (statement === null || /^\s*(?:if|else|while|for|do|switch|with)(?![\w$])/.test(statement) || /&&|\|\||\?/.test(statement)) return false;
      // `continue` before the position skips the rest of this iteration.
      const nested = functions.filter(fn => fn.body > open && fn.end <= close + 1);
      const innerLoops = loops.filter(loop => loop.start > open && loop.end <= close + 1);
      for (const exit of executable.slice(open, position).matchAll(/(?<![\w$.])continue(?![\w$])/g)) {
        const index = open + exit.index;
        if (nested.some(fn => fn.body < index && index < fn.end)) continue;
        // A labeled continue may target an outer loop; an inner loop's own continue does not skip this one.
        if (/^[ \t]*[A-Za-z_$]/.test(executable.slice(index + 8))) return false;
        if (innerLoops.some(loop => loop.start < index && index < loop.end)) continue;
        const guard = statementBefore(index, open);
        if (guard === null) return false;
        const braceless = /^\s*if\s*\(/.exec(guard);
        let condition;
        if (braceless) {
          // The `if (...)` group must end right before this `continue`.
          const closeParen = executable.slice(0, index).trimEnd().length - 1;
          if (executable[closeParen] !== ")" || openerOf(closeParen) !== index - guard.length + braceless[0].length - 1) return false;
          condition = executable.slice(openerOf(closeParen) + 1, closeParen);
        } else {
          if (guard.trim() !== "") return false;
          const block = blocksAround(index).at(-1);
          const head = block === undefined ? "" : executable.slice(open + 1, block).replace(/\s+$/, "");
          condition = head.endsWith(")") ? ifCondition(open + head.length) : undefined;
        }
        if (condition === undefined || !neverTrue(condition, index)) return false;
      }
      return true;
    };
    // Bindings whose subtree a script query searches; edits to them can change the selection.
    const cardOwners = new Set();
    const provenCardOwners = [];
    // An assigned value that is exactly one string literal; concatenations never match.
    const soleStringRe = /^\s*(['"])((?:(?!\1)[^\\\r\n]|\\.)*)\1\s*(?:;|$|[\r\n](?!\s*[-+*\/%.,?:&|^=<>([`]))/;
    let certifiedLoopOpen;
    let captureAt = initialBinding.at;
    let usesTypedScriptQuery = false;
    let scriptQueryAt = initialBinding.at;
    const editCanPrecede = editCanPrecedeTarget;
    // Same-scope class/id changes that can run before the query can alter which
    // elements match the card selector; changes provably after the query leave
    // an already-captured element or static NodeList intact.
    const selectorValidAt = (selector, queryAt) => {
      const selectorClasses = Array.from(selector.matchAll(/\.([\w-]+)/g), m => m[1]);
      if (selectorClasses.length > 0) {
        const classChangeRe = /(?:([A-Za-z_$][\w$]*)\s*)?\.\s*(?:className\s*(?:=(?!=)|\+=)|(?:setAttribute|removeAttribute|toggleAttribute)\s*\(\s*(?!(['"])(?!class\2)[^'"\n]*\2)|(?:setAttributeNS|removeAttributeNS|setAttributeNode(?:NS)?|removeAttributeNode)\s*\(|classList\s*\.\s*(?:add|remove|toggle|replace)\s*\()/gi;
        // Class matching follows the document mode: exact in standards mode, ASCII case-insensitive
        // in quirks mode; a case-only match in unknown mode is blocked as unresolved.
        const asciiLowerToken = value => value.replace(/[A-Z]/g, c => c.toLowerCase());
        const hitsSelectorClass = token => selectorClasses.some(wanted =>
          wanted === token || (selectedScript.docMode !== "standards" && asciiLowerToken(wanted) === asciiLowerToken(token)));
        const changesSelectorClass = match => {
          // Restrict the fresh-node exemption to plain `className = ...` assignment.
          // `className += ...` can combine with prior classes to form a selector match.
          if (/\bclassName\s*=$/.test(match[0])) {
            const targetName = match[1];
            const bound = targetName && bindingAt(targetName, match.index);
            const rhs = soleStringRe.exec(literalSource.slice(match.index + match[0].length));
            if (bound && /^document\.createElement\(\s*(['"])[A-Za-z][\w-]*\1\s*\)$/.test(bound.value) && rhs) {
              const decoded = decodeQuotedEntryEscapes(rhs[2], true);
              return decoded === undefined || classTokens(decoded).some(hitsSelectorClass);
            }
            return true;
          }
          if (!/\bclassList\s*\.\s*(?:add|remove|toggle|replace)\s*\($/i.test(match[0])) return true;
          const start = match.index + match[0].length;
          let depth = 1, end = -1;
          for (let k = start; k < executable.length; k++) {
            if (executable[k] === "(") depth++;
            else if (executable[k] === ")" && --depth === 0) { end = k; break; }
          }
          if (end < 0) return true;
          const args = literalSource.slice(start, end).split(",").map(s => s.trim()).filter(Boolean);
          if (args.length === 0) return true;
          const tokenArgs = /\btoggle\s*\($/i.test(match[0]) ? args.slice(0, 1) : args;
          return tokenArgs.some(arg => {
            const lit = /^(['"])((?:[^\\]|\\.)*)\1$/.exec(arg);
            const decoded = lit ? decodeQuotedEntryEscapes(lit[2], true) : undefined;
            return decoded === undefined || hitsSelectorClass(decoded);
          });
        };
        // Only matches that start in executable code count; quoted examples do not block.
        if (Array.from(literalSource.matchAll(classChangeRe))
          .some(edit => executable[edit.index] === literalSource[edit.index] &&
            editCanPrecede(edit.index, queryAt) && changesSelectorClass(edit))) return false;
      }
      const selectorIds = Array.from(selector.matchAll(/#([\w-]+)/g), m => m[1]);
      if (selectorIds.length > 0) {
        const idChangeRe = /\.\s*(?:id\s*(?:=(?!=)|\+=)|(?:setAttribute|removeAttribute|toggleAttribute)\s*\(\s*(?!(['"])(?!id\1)[^'"\n]*\1)|(?:setAttributeNS|removeAttributeNS|setAttributeNode(?:NS)?|removeAttributeNode)\s*\()/gi;
        if (Array.from(literalSource.matchAll(idChangeRe))
          .some(edit => executable[edit.index] === literalSource[edit.index] && editCanPrecede(edit.index, queryAt))) return false;
      }
      return true;
    };
    // A removal or replacement before document.querySelector can detach the element
    // matched by the selector; detachment after lookup leaves the captured card intact.
    const notDetachedAt = queryAt => {
      const detachRe = /(?<!\bclassList)\.\s*(?:remove\s*\(\s*\)|(?:replaceWith|removeChild|replaceChild|replaceChildren)\s*\(|outerHTML\s*=(?!=))/g;
      return !Array.from(executable.matchAll(detachRe)).some(edit => editCanPrecede(edit.index, queryAt));
    };
    const isUnshadowedDocument = () => {
      const shadowRe = /\b(?:var|let|const|function|class)\s+document(?![\w$])|\b(?:function\b[^()]*|catch)\s*\([^)]*\bdocument(?![\w$])|\([^)]*\bdocument(?![\w$])[^)]*\)\s*=>|\bdocument\s*=>|\b(?:const|let|var)\s+[^;\n{}]*[,{[]\s*document(?![\w$])|\bimport\b[^;\n]*\bdocument(?![\w$])/;
      if (shadowRe.test(executable) || writeIndexes("document").size > 0) return false;
      const globalAssignRe = /\b(?:window|globalThis|self)\s*(?:\.\s*document(?![\w$])|\[\s*(['"])document\1\s*\])\s*=(?!=)/g;
      for (const m of literalSource.matchAll(globalAssignRe)) {
        if (executable[m.index] === literalSource[m.index]) return false;
      }
      return true;
    };
    // A DOM insertion, move, or HTML mutation before document.querySelector can insert or move
    // a matching element ahead of the real card and change the query's first match.
    const noDomInsertionOrMoveBefore = (selector, queryAt) => {
      const domInsertMoveRe = /\.\s*(?:(prepend|append|appendChild|insertBefore|moveBefore|before|after|replaceWith|replaceChild|replaceChildren|insertAdjacent(?:Element|HTML)|setHTML(?:Unsafe)?|insertNode|surroundContents|write(?:ln)?)\s*\(|(?:innerHTML|outerHTML)\s*(?:=(?!=)|\+=))/g;
      const parseInsertionArgs = edit => {
        const openParen = edit.index + edit[0].length - 1;
        let depth = 1;
        let closeParen = -1;
        const args = [];
        let argStart = openParen + 1;
        const pushSpan = end => {
          let s = argStart;
          let e = end;
          while (s < e && /\s/.test(executable[s])) s++;
          while (e > s && /\s/.test(executable[e - 1])) e--;
          args.push({ start: s, end: e, exec: executable.slice(s, e), raw: rawSource.slice(s, e) });
        };
        for (let k = openParen + 1; k < executable.length; k++) {
          const ch = executable[k];
          if (ch === "(" || ch === "[" || ch === "{") depth++;
          else if (ch === ")" || ch === "]" || ch === "}") {
            depth--;
            if (depth === 0) {
              if (ch !== ")") return null;
              closeParen = k;
              pushSpan(k);
              break;
            }
          } else if (ch === "," && depth === 1) {
            pushSpan(k);
            argStart = k + 1;
          }
        }
        if (closeParen < 0) return null;
        if (args.length === 1 && args[0].exec === "") return [];
        if (args.length > 1 && args.at(-1).exec === "") args.pop();
        return args;
      };
      const isStringLiteralArg = execArg => /^(?:'[ \t\r\n]*'|"[ \t\r\n]*"|\x60[ \t\r\n]*\x60)$/.test(execArg);
      const isFreshEmptyNonMatchingElement = (argSpan, editIndex) => {
        if (/^document\.createElement\(\s*(?:'[ \t\r\n]*'|"[ \t\r\n]*")\s*\)$/.test(argSpan.exec)) {
          if (!isUnwrittenDocumentCreator("createElement")) return false;
          const inlineCreated = /^document\.createElement\(\s*(['"])([A-Za-z][\w-]*)\1\s*\)$/.exec(argSpan.raw);
          return Boolean(inlineCreated) && matchesCardSelector(`<${inlineCreated[2]}>`, selector, selectedScript.docMode) === false;
        }
        const arg = argSpan.exec;
        if (!/^[A-Za-z_$][\w$]*$/.test(arg)) return false;
        const bound = bindingAt(arg, editIndex);
        const created = bound && /^document\.createElement\(\s*(['"])([A-Za-z][\w-]*)\1\s*\)$/.exec(bound.value);
        if (!created || !isUnwrittenDocumentCreator("createElement")) return false;
        if (matchesCardSelector(`<${created[2]}>`, selector, selectedScript.docMode) !== false) return false;
        const resolveToBound = (name, pos, seen = new Set()) => {
          if (seen.has(name)) return false;
          const b = bindingAt(name, pos);
          if (!b) return false;
          if (b.at === bound.at) return true;
          if (/^[A-Za-z_$][\w$]*$/.test(b.value)) {
            const next = new Set(seen);
            next.add(name);
            return resolveToBound(b.value, b.at, next);
          }
          return false;
        };
        const aliasNames = new Set([arg]);
        const aliasDeclTargets = new Set();
        let discovered = true;
        while (discovered) {
          discovered = false;
          for (const decl of executable.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*([A-Za-z_$][\w$]*)\s*;/g)) {
            const [, lhs, rhs] = decl;
            if (!aliasNames.has(rhs)) continue;
            const rhsPos = decl.index + decl[0].lastIndexOf(rhs);
            if (!resolveToBound(rhs, rhsPos)) continue;
            const lhsBound = bindingAt(lhs, decl.index + decl[0].length);
            if (!lhsBound) return false;
            aliasDeclTargets.add(rhsPos);
            if (!aliasNames.has(lhs)) {
              aliasNames.add(lhs);
              discovered = true;
            }
          }
        }
        const safePropAccessRe = /^\s*\.\s*(?:className|id|textContent|innerText|classList|setAttribute|removeAttribute|toggleAttribute|dataset|style)\b/;
        const postQueryMutPropRe = /^\s*\.\s*(?:innerHTML|outerHTML|prepend|append|appendChild|insertBefore|moveBefore|replaceChildren|insertAdjacent(?:Element|HTML|Text))\b/;
        for (const alias of aliasNames) {
          const aliasEsc = alias.replace(/\$/g, "\\$");
          const refRe = new RegExp(`(?<![\\w$.])${aliasEsc}(?![\\w$])`, "g");
          for (const ref of executable.matchAll(refRe)) {
            const idx = ref.index;
            const beforeRef = executable.slice(0, idx);
            const afterRef = executable.slice(idx + alias.length);
            if (/\b(?:const|let|var)\s+$/.test(beforeRef) && /^\s*=/.test(afterRef)) continue;
            if (!resolveToBound(alias, idx)) continue;
            if (aliasDeclTargets.has(idx)) continue;
            if (idx >= argSpan.start && idx < argSpan.end) continue;
            if (safePropAccessRe.test(afterRef)) continue;
            if (postQueryMutPropRe.test(afterRef) && !editCanPrecede(idx, queryAt)) continue;
            return false;
          }
        }
        return true;
      };
      const validAdjacentPositions = new Set(["beforebegin", "afterbegin", "beforeend", "afterend"]);
      const asciiLower = value => value.replace(/[A-Z]/g, c => c.toLowerCase());
      const isProvenInsertAdjacentPosition = (argSpan, editIndex) => {
        if (isStringLiteralArg(argSpan.exec)) {
          const decoded = decodeStaticStringKey(argSpan.raw);
          return typeof decoded === "string" && validAdjacentPositions.has(asciiLower(decoded));
        }
        if (/^[A-Za-z_$][\w$]*$/.test(argSpan.exec)) {
          const bound = bindingAt(argSpan.exec, editIndex);
          if (bound && /^(?:'(?:[^'\\\r\n]|\\[\s\S])*'|"(?:[^"\\\r\n]|\\[\s\S])*"|\x60(?:[^`\\$]|\\[\s\S]|\$(?!\{))*\x60)$/.test(bound.value)) {
            const decoded = decodeStaticStringKey(bound.value);
            return typeof decoded === "string" && validAdjacentPositions.has(asciiLower(decoded));
          }
        }
        return false;
      };
      const simpleParamsPattern = String.raw`(?:\s*(?:\.\.\.\s*)?[A-Za-z_$][\w$]*(?:\s*,\s*(?:\.\.\.\s*)?[A-Za-z_$][\w$]*)*\s*,?)?`;
      const noopArrowBlockRe = new RegExp(String.raw`^(?:async\s+)?(?:\(${simpleParamsPattern}\)|[A-Za-z_$][\w$]*)\s*=>\s*\{\s*(?:return\s*;?\s*)?\}$`);
      const noopArrowExprRe = new RegExp(String.raw`^(?:async\s+)?(?:\(${simpleParamsPattern}\)|[A-Za-z_$][\w$]*)\s*=>\s*(?:undefined|null|void\s+0|true|false|\d+)$`);
      const noopFnExprRe = new RegExp(String.raw`^(?:async\s+)?function(?:\s+[A-Za-z_$][\w$]*)?\s*\(${simpleParamsPattern}\)\s*\{\s*(?:return\s*;?\s*)?\}$`);
      const noopMethodRestRe = new RegExp(String.raw`^\s*\(${simpleParamsPattern}\)\s*\{\s*(?:return\s*;?\s*)?\}$`);
      const isNoopFunctionExpr = (execVal, atPos, seen = new Set()) => {
        const trimmed = execVal.trim();
        if (noopArrowBlockRe.test(trimmed) || noopArrowExprRe.test(trimmed) || noopFnExprRe.test(trimmed)) return true;
        if (!/^[A-Za-z_$][\w$]*$/.test(trimmed) || seen.has(trimmed)) return false;
        const nextSeen = new Set(seen);
        nextSeen.add(trimmed);
        const boundFn = bindingAt(trimmed, atPos, true);
        if (boundFn) return isNoopFunctionExpr(boundFn.execValue, boundFn.at, nextSeen);
        const esc = trimmed.replace(/\$/g, "\\$");
        const hiddenRe = new RegExp(`\\b(?:function\\b[^()]*|catch)\\s*\\([^)]*\\b${esc}(?![\\w$])|\\([^)]*\\b${esc}(?![\\w$])[^)]*\\)\\s*=>|\\b${esc}\\s*=>|\\b(?:const|let|var|class|import)\\b[^;\\n{}]*\\b${esc}(?![\\w$])`);
        if (hiddenRe.test(executable) || writeIndexes(trimmed).size > 0) return false;
        const callPath = pathAt(atPos);
        const decls = functions.filter(f => {
          if (f.name !== trimmed) return false;
          const beforeFn = executable.slice(0, f.start).replace(/\basync\s*$/, "").trimEnd();
          if (!(beforeFn === "" || /[;{}]$/.test(beforeFn))) return false;
          const fnPath = pathAt(f.start);
          return fnPath.every((block, i) => callPath[i] === block);
        });
        if (decls.length !== 1) return false;
        return noopFnExprRe.test(executable.slice(decls[0].start, decls[0].end).trim());
      };
      const extractNoopObjectMethods = (execObj, rawObj, atPos) => {
        if (!execObj.startsWith("{") || !execObj.endsWith("}")) return null;
        if (findMatchingClose(execObj, 0, "{", "}") !== execObj.length - 1) return null;
        const rawStart = rawObj.indexOf("{");
        if (rawStart < 0 || rawObj[rawObj.length - 1] !== "}") return null;
        const execInner = execObj.slice(1, -1);
        const rawInner = rawObj.slice(rawStart + 1, -1);
        if (execInner.length !== rawInner.length) return null;
        const entries = [];
        let depth = 0;
        let entryStart = 0;
        for (let k = 0; k < execInner.length; k++) {
          const ch = execInner[k];
          if (ch === "(" || ch === "[" || ch === "{") depth++;
          else if (ch === ")" || ch === "]" || ch === "}") {
            if (depth === 0) return null;
            depth--;
          } else if (ch === "," && depth === 0) {
            entries.push({ exec: execInner.slice(entryStart, k), raw: rawInner.slice(entryStart, k) });
            entryStart = k + 1;
          }
        }
        if (depth !== 0) return null;
        entries.push({ exec: execInner.slice(entryStart), raw: rawInner.slice(entryStart) });
        const seenKeys = new Set();
        const noopMethods = new Set();
        const parsePropKey = (execKey, rawKey) => {
          const ek = execKey.trim();
          const rk = rawKey.trim();
          if (/^[A-Za-z_$][\w$]*$/.test(ek)) return ek;
          if (/^(?:'[ \t\r\n]*'|"[ \t\r\n]*")$/.test(ek)) return decodeStaticStringKey(rk);
          if (ek.startsWith("[") && ek.endsWith("]")) {
            const innerExec = ek.slice(1, -1).trim();
            const innerRaw = rk.slice(1, -1).trim();
            if (isStringLiteralArg(innerExec)) return decodeStaticStringKey(innerRaw);
          }
          return undefined;
        };
        for (const entry of entries) {
          let lo = 0;
          let hi = entry.exec.length;
          while (lo < hi && /\s/.test(entry.exec[lo])) lo++;
          while (hi > lo && /\s/.test(entry.exec[hi - 1])) hi--;
          if (lo === hi) continue;
          const eStr = entry.exec.slice(lo, hi);
          const rStr = entry.raw.slice(lo, hi);
          if (eStr.startsWith("...")) return null;
          let colonIdx = -1;
          let d = 0;
          for (let k = 0; k < eStr.length; k++) {
            const ch = eStr[k];
            if (ch === "(" || ch === "[" || ch === "{") d++;
            else if (ch === ")" || ch === "]" || ch === "}") {
              if (d === 0) return null;
              d--;
            } else if (ch === ":" && d === 0) {
              colonIdx = k;
              break;
            }
          }
          if (colonIdx >= 0) {
            const key = parsePropKey(eStr.slice(0, colonIdx), rStr.slice(0, colonIdx));
            if (key === undefined || key === "__proto__" || seenKeys.has(key)) return null;
            seenKeys.add(key);
            if (isNoopFunctionExpr(eStr.slice(colonIdx + 1), atPos)) noopMethods.add(key);
            continue;
          }
          if (/^[A-Za-z_$][\w$]*$/.test(eStr)) {
            if (eStr === "__proto__" || seenKeys.has(eStr)) return null;
            seenKeys.add(eStr);
            if (isNoopFunctionExpr(eStr, atPos)) noopMethods.add(eStr);
            continue;
          }
          const openParen = eStr.indexOf("(");
          if (openParen < 0) return null;
          const headExec = eStr.slice(0, openParen).trim();
          const headRaw = rStr.slice(0, openParen).trim();
          if (/^(?:get|set)\b|^\*/.test(headExec)) return null;
          const asyncPrefix = /^async(?![\w$])\s*/.exec(headExec);
          const keyExec = asyncPrefix ? headExec.slice(asyncPrefix[0].length) : headExec;
          const keyRaw = asyncPrefix ? headRaw.slice(asyncPrefix[0].length) : headRaw;
          const key = parsePropKey(keyExec, keyRaw);
          if (key === undefined || key === "__proto__" || seenKeys.has(key)) return null;
          seenKeys.add(key);
          if (noopMethodRestRe.test(eStr.slice(openParen))) noopMethods.add(key);
        }
        return noopMethods;
      };
      const extractReceiverIdentifier = dotIndex => {
        let end = dotIndex;
        while (end > 0 && /\s/.test(executable[end - 1])) end--;
        if (end > 0 && executable[end - 1] === "?" && executable[end - 2] !== "?") {
          end--;
          while (end > 0 && /\s/.test(executable[end - 1])) end--;
        }
        while (end > 0 && executable[end - 1] === ")") {
          const open = findMatchingOpenParen(executable, end - 1);
          if (open < 0) return null;
          const beforeOpen = executable.slice(0, open).trimEnd();
          if (/[\w$)\]]$/.test(beforeOpen)) return null;
          end--;
          while (end > open + 1 && /\s/.test(executable[end - 1])) end--;
          const inner = executable.slice(open + 1, end).trim();
          if (!/^[A-Za-z_$][\w$]*$/.test(inner)) {
            if (executable[end - 1] !== ")") return null;
            continue;
          }
          return { name: inner, start: open + 1 + executable.slice(open + 1, end).indexOf(inner), end };
        }
        const before = executable.slice(0, end);
        const m = /(?<![\w$])([A-Za-z_$][\w$]*)$/.exec(before);
        if (!m) return null;
        if (/\.\s*$/.test(executable.slice(0, m.index))) return null;
        return { name: m[1], start: m.index, end };
      };
      const unwrapExecParens = expr => {
        let trimmed = expr.trim();
        while (trimmed.startsWith("(") && trimmed.endsWith(")")) {
          let depth = 0;
          let wrapsAll = true;
          for (let k = 0; k < trimmed.length - 1; k++) {
            if (trimmed[k] === "(") depth++;
            else if (trimmed[k] === ")" && --depth === 0) { wrapsAll = false; break; }
          }
          if (!wrapsAll || depth !== 1) break;
          trimmed = trimmed.slice(1, -1).trim();
        }
        return trimmed;
      };
      const isSafeNoopWriteArg = (execArg, atPos, seen = new Set(), allowBigInt = true) => {
        const trimmed = unwrapExecParens(execArg);
        if (trimmed === "") return false;
        if (/^(?:true|false|null)$/.test(trimmed)) return true;
        if (trimmed === "undefined") return isUnshadowedGlobalBinding("undefined");
        if (/^(?:[+-]\s*)?(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?)$/.test(trimmed)) return true;
        if (allowBigInt && /^(?:-\s*)?(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*)n$/.test(trimmed)) return true;
        if (isStringLiteralArg(trimmed)) return true;
        if (/^void(?![\w$])\s*/.test(trimmed)) {
          return isSafeNoopWriteArg(trimmed.replace(/^void(?![\w$])\s*/, ""), atPos, seen, true);
        }
        if (/^[A-Za-z_$][\w$]*$/.test(trimmed) && !seen.has(trimmed)) {
          const bound = bindingAt(trimmed, atPos, true);
          if (!bound) return false;
          const nextSeen = new Set(seen);
          nextSeen.add(trimmed);
          return isSafeNoopWriteArg(bound.execValue, bound.at, nextSeen, allowBigInt);
        }
        return false;
      };
      const isKnownNoopWriteCall = edit => {
        const method = edit[1];
        if (method !== "write" && method !== "writeln") return false;
        const args = parseInsertionArgs(edit);
        if (!args || !args.every(arg => isSafeNoopWriteArg(arg.exec, edit.index))) return false;
        const receiver = extractReceiverIdentifier(edit.index);
        if (!receiver) return false;
        let bound = bindingAt(receiver.name, edit.index, true);
        const chainSeen = new Set([receiver.name]);
        while (bound && /^[A-Za-z_$][\w$]*$/.test(bound.execValue)) {
          if (chainSeen.has(bound.execValue)) return false;
          chainSeen.add(bound.execValue);
          bound = bindingAt(bound.execValue, bound.at, true);
        }
        if (!bound) return false;
        const noopMethods = extractNoopObjectMethods(bound.execValue, bound.rawAtExec, bound.at);
        if (!noopMethods || !noopMethods.has(method)) return false;
        const resolveToRoot = (name, pos, seen = new Set()) => {
          if (seen.has(name)) return false;
          const b = bindingAt(name, pos, true);
          if (!b) return false;
          if (b.at === bound.at) return true;
          if (/^[A-Za-z_$][\w$]*$/.test(b.execValue)) {
            const next = new Set(seen);
            next.add(name);
            return resolveToRoot(b.execValue, b.at, next);
          }
          return false;
        };
        const aliasNames = new Set([receiver.name]);
        const declMatch = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=(?![=>])\s*$/.exec(executable.slice(0, bound.at));
        if (declMatch) aliasNames.add(declMatch[1]);
        const aliasDeclTargets = new Set();
        let discovered = true;
        while (discovered) {
          discovered = false;
          for (const decl of executable.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*([A-Za-z_$][\w$]*)\s*;/g)) {
            const [, lhs, rhs] = decl;
            if (!aliasNames.has(rhs)) continue;
            const rhsPos = decl.index + decl[0].lastIndexOf(rhs);
            if (!resolveToRoot(rhs, rhsPos)) continue;
            const lhsBound = bindingAt(lhs, decl.index + decl[0].length, true);
            if (!lhsBound) return false;
            aliasDeclTargets.add(rhsPos);
            if (!aliasNames.has(lhs)) {
              aliasNames.add(lhs);
              discovered = true;
            }
          }
        }
        for (const alias of aliasNames) {
          const aliasEsc = alias.replace(/\$/g, "\\$");
          const refRe = new RegExp(`(?<![\\w$.])${aliasEsc}(?![\\w$])`, "g");
          for (const ref of executable.matchAll(refRe)) {
            const idx = ref.index;
            const beforeRef = executable.slice(0, idx);
            const afterRef = executable.slice(idx + alias.length);
            if (/\b(?:const|let|var)\s+$/.test(beforeRef) && /^\s*=/.test(afterRef)) continue;
            if (!resolveToRoot(alias, idx)) continue;
            if (aliasDeclTargets.has(idx)) continue;
            let bPos = idx;
            let aPos = idx + alias.length;
            while (true) {
              let bPrev = bPos - 1;
              while (bPrev >= 0 && /\s/.test(executable[bPrev])) bPrev--;
              let aNext = aPos;
              while (aNext < executable.length && /\s/.test(executable[aNext])) aNext++;
              if (bPrev >= 0 && executable[bPrev] === "(" && executable[aNext] === ")") {
                const beforeOpen = executable.slice(0, bPrev).trimEnd();
                if (/[\w$)\]]$/.test(beforeOpen)) break;
                bPos = bPrev;
                aPos = aNext + 1;
                continue;
              }
              break;
            }
            const callMatch = /^(?:\s*\?\s*)?\.\s*([A-Za-z_$][\w$]*)\s*\(/.exec(executable.slice(aPos));
            if (callMatch && noopMethods.has(callMatch[1])) continue;
            return false;
          }
        }
        return true;
      };
      const extractReceiverExpr = dotIndex => {
        let end = dotIndex;
        while (end > 0 && /\s/.test(executable[end - 1])) end--;
        if (end > 0 && executable[end - 1] === "?" && executable[end - 2] !== "?") {
          end--;
          while (end > 0 && /\s/.test(executable[end - 1])) end--;
        }
        if (end === 0) return null;
        if (executable[end - 1] === ")") {
          const open = findMatchingOpenParen(executable, end - 1);
          if (open < 0) return null;
          const beforeOpen = executable.slice(0, open).trimEnd();
          if (/[\w$)\]]$/.test(beforeOpen)) return null;
          return executable.slice(open, end);
        }
        const before = executable.slice(0, end);
        const m = /(?<![\w$])([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*)$/.exec(before);
        if (!m) return null;
        const prefix = executable.slice(0, m.index).trimEnd();
        if (/[.)\]]$/.test(prefix)) return null;
        return m[1];
      };
      const canonicalDomNodeReceiver = (expr, atPos, seen = new Set()) => {
        const unwrapped = unwrapExecParens(expr);
        if (!unwrapped) return null;
        const docProp = /^(?:(window|globalThis|self)\s*\.\s*)?document\s*\.\s*(body|head|documentElement)$/.exec(unwrapped);
        if (docProp) {
          if (docProp[1] && !isUnshadowedGlobalBinding(docProp[1])) return null;
          if (docProp[2] === "body" && /(?<![\w$.])document\s*\.\s*body\s*=(?!=)/.test(executable)) return null;
          return isUnshadowedDocument() ? `dom:document.${docProp[2]}` : null;
        }
        if (/^[A-Za-z_$][\w$]*$/.test(unwrapped) && !seen.has(unwrapped)) {
          const bound = bindingAt(unwrapped, atPos);
          if (!bound) return null;
          const nextSeen = new Set(seen);
          nextSeen.add(unwrapped);
          return canonicalDomNodeReceiver(bound.execValue, bound.at, nextSeen);
        }
        return null;
      };
      const isProvenNullExpr = (execArg, atPos, seen = new Set()) => {
        const unwrapped = unwrapExecParens(execArg);
        if (unwrapped === "null") return true;
        if (/^[A-Za-z_$][\w$]*$/.test(unwrapped) && !seen.has(unwrapped)) {
          const bound = bindingAt(unwrapped, atPos);
          if (!bound) return false;
          const nextSeen = new Set(seen);
          nextSeen.add(unwrapped);
          return isProvenNullExpr(bound.execValue, bound.at, nextSeen);
        }
        return false;
      };
      const isProvenInsertionReference = (refArg, editIndex) => {
        if (isProvenNullExpr(refArg.exec, editIndex)) return true;
        const refUnwrapped = unwrapExecParens(refArg.exec);
        const childPropMatch = /^([\s\S]+?)\s*\.\s*(firstChild|lastChild|firstElementChild|lastElementChild)$/.exec(refUnwrapped);
        if (!childPropMatch) return false;
        const receiverExpr = extractReceiverExpr(editIndex);
        if (!receiverExpr) return false;
        const receiverKey = canonicalDomNodeReceiver(receiverExpr, editIndex);
        if (!receiverKey) return false;
        const refBaseKey = canonicalDomNodeReceiver(childPropMatch[1], editIndex);
        return refBaseKey !== null && refBaseKey === receiverKey;
      };
      const isTextOnlyInsertion = edit => {
        const method = edit[1];
        if (!method) return false;
        const args = parseInsertionArgs(edit);
        if (!args) return false;
        if (method === "append" || method === "prepend" || method === "before" || method === "after") {
          return args.every(arg => isStringLiteralArg(arg.exec) || isFreshEmptyNonMatchingElement(arg, edit.index));
        }
        if (method === "appendChild") {
          return args.length === 1 && isFreshEmptyNonMatchingElement(args[0], edit.index);
        }
        if (method === "insertBefore" || method === "moveBefore") {
          return args.length === 2 &&
            isFreshEmptyNonMatchingElement(args[0], edit.index) &&
            isProvenInsertionReference(args[1], edit.index);
        }
        if (method === "insertAdjacentElement") {
          return args.length === 2 &&
            isProvenInsertAdjacentPosition(args[0], edit.index) &&
            isFreshEmptyNonMatchingElement(args[1], edit.index);
        }
        return false;
      };
      const isSafeHtmlWriteExpr = (execExpr, atPos, allowBigInt = true) => {
        const trimmed = unwrapExecParens(execExpr);
        if (trimmed === "") return false;
        if (isSafeNoopWriteArg(trimmed, atPos, new Set(), allowBigInt)) return true;
        const parts = [];
        let partStart = 0;
        for (let k = 0, d = 0; k < trimmed.length; k++) {
          const ch = trimmed[k];
          if (ch === "(" || ch === "[" || ch === "{") d++;
          else if (ch === ")" || ch === "]" || ch === "}") {
            if (d === 0) return false;
            d--;
          } else if (d === 0 && ch === "+" && trimmed[k + 1] !== "+" && trimmed[k - 1] !== "+") {
            parts.push(trimmed.slice(partStart, k));
            partStart = k + 1;
          }
        }
        if (parts.length === 0) return false;
        parts.push(trimmed.slice(partStart));
        return parts.every(part => isSafeHtmlWriteExpr(part, atPos, false));
      };
      const isProvenDetachedAdjacentPosition = (argSpan, editIndex) => {
        if (isStringLiteralArg(argSpan.exec)) {
          const decoded = decodeStaticStringKey(argSpan.raw);
          return typeof decoded === "string" && (asciiLower(decoded) === "afterbegin" || asciiLower(decoded) === "beforeend");
        }
        if (/^[A-Za-z_$][\w$]*$/.test(argSpan.exec)) {
          const bound = bindingAt(argSpan.exec, editIndex);
          if (bound && /^(?:'(?:[^'\\\r\n]|\\[\s\S])*'|"(?:[^"\\\r\n]|\\[\s\S])*"|\x60(?:[^`\\$]|\\[\s\S]|\$(?!\{))*\x60)$/.test(bound.value)) {
            const decoded = decodeStaticStringKey(bound.value);
            return typeof decoded === "string" && (asciiLower(decoded) === "afterbegin" || asciiLower(decoded) === "beforeend");
          }
        }
        return false;
      };
      const resolveDetachedBinding = (name, atPos) => {
        let bound = bindingAt(name, atPos);
        const chainSeen = new Set([name]);
        while (bound && /^[A-Za-z_$][\w$]*$/.test(bound.value)) {
          if (chainSeen.has(bound.value)) return null;
          chainSeen.add(bound.value);
          bound = bindingAt(bound.value, bound.at);
        }
        if (!bound) return null;
        let kind = null;
        if (/^document\.createElement\(\s*(['"])([A-Za-z][\w-]*)\1\s*\)$/.test(bound.value)) {
          if (!isUnwrittenDocumentCreator("createElement")) return null;
          kind = "element";
        } else if (/^document\.createDocumentFragment\(\s*\)$/.test(bound.value)) {
          if (!isUnwrittenDocumentCreator("createDocumentFragment")) return null;
          kind = "fragment";
        } else {
          return null;
        }
        const resolveToRoot = (curName, pos, seen = new Set()) => {
          if (seen.has(curName)) return false;
          const b = bindingAt(curName, pos);
          if (!b) return false;
          if (b.at === bound.at) return true;
          if (/^[A-Za-z_$][\w$]*$/.test(b.value)) {
            const next = new Set(seen);
            next.add(curName);
            return resolveToRoot(b.value, b.at, next);
          }
          return false;
        };
        const aliasNames = new Set([name]);
        const declMatch = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=(?![=>])\s*$/.exec(executable.slice(0, bound.at));
        if (declMatch) aliasNames.add(declMatch[1]);
        const aliasDeclTargets = new Set();
        let discovered = true;
        while (discovered) {
          discovered = false;
          for (const decl of executable.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*([A-Za-z_$][\w$]*)\s*;/g)) {
            const [, lhs, rhs] = decl;
            if (!aliasNames.has(rhs)) continue;
            const rhsPos = decl.index + decl[0].lastIndexOf(rhs);
            if (!resolveToRoot(rhs, rhsPos)) continue;
            const lhsBound = bindingAt(lhs, decl.index + decl[0].length);
            if (!lhsBound) return null;
            aliasDeclTargets.add(rhsPos);
            if (!aliasNames.has(lhs)) {
              aliasNames.add(lhs);
              discovered = true;
            }
          }
        }
        return { bound, kind, aliasNames, aliasDeclTargets, resolveToRoot };
      };
      const isDiscardedStatementCall = (bPos, callOpenParen) => {
        const rawBefore = executable.slice(0, bPos);
        const before = rawBefore.trimEnd();
        const atStmtStart =
          before === "" ||
          /[;{}]$/.test(before) ||
          /(?<![\w$.])(?:else|do|void)$/.test(before) ||
          (before.endsWith(")") && (() => {
            const op = findMatchingOpenParen(executable, before.length - 1);
            return op >= 0 && /(?<![\w$.])(?:if|for(?:\s+await)?|while|with)$/.test(executable.slice(0, op).trimEnd());
          })()) ||
          (/[\r\n\u2028\u2029]/.test(rawBefore.slice(before.length)) &&
            !/(?:(?<!\+)\+|(?<!-)-|[([,?=+\-*/%&|^!~<>:.]|(?<![\w$.])(?:typeof|void|delete|in|instanceof|new|await|yield|return|throw))$/.test(before));
        if (!atStmtStart) return false;
        const closeParen = findMatchingClose(executable, callOpenParen, "(", ")");
        if (closeParen < 0) return false;
        return /^[ \t]*(?:$|;|}|[\r\n\u2028\u2029](?!\s*(?:[([`.*\/%<>=&|^?:,]|!=|\+(?!\+)|-(?!-)|\b(?:in|instanceof)\b)))/.test(
          executable.slice(closeParen + 1)
        );
      };
      const isDetachedUntilQuery = (detached, allowedArgSpan = null, allowedRefSpan = null) => {
        const safeDetachedMemberRe = /^(?:\s*\?\s*)?\.\s*(?:(?:className|id|textContent|innerText|innerHTML|outerHTML|value|tagName|nodeName|classList|dataset|style)(?![\w$])|(?:setAttribute|removeAttribute|toggleAttribute|append|prepend|insertAdjacentHTML|insertAdjacentText|setHTML|setHTMLUnsafe)\s*\()/;
        const nodeReturningMutCallRe = /^(?:\s*\?\s*)?\.\s*(?:appendChild|insertBefore|moveBefore|insertAdjacentElement)\s*\(/;
        for (const alias of detached.aliasNames) {
          const aliasEsc = alias.replace(/\$/g, "\\$");
          const refRe = new RegExp(`(?<![\\w$.])${aliasEsc}(?![\\w$])`, "g");
          for (const ref of executable.matchAll(refRe)) {
            const idx = ref.index;
            const beforeRef = executable.slice(0, idx);
            const afterRaw = executable.slice(idx + alias.length);
            if (/\b(?:const|let|var)\s+$/.test(beforeRef) && /^\s*=/.test(afterRaw)) continue;
            if (!detached.resolveToRoot(alias, idx)) continue;
            if (detached.aliasDeclTargets.has(idx)) continue;
            if (allowedArgSpan && idx >= allowedArgSpan.start && idx < allowedArgSpan.end) continue;
            if (allowedRefSpan && idx >= allowedRefSpan.start && idx < allowedRefSpan.end) continue;
            if (!editCanPrecede(idx, queryAt)) continue;
            let bPos = idx;
            let aPos = idx + alias.length;
            while (true) {
              let bPrev = bPos - 1;
              while (bPrev >= 0 && /\s/.test(executable[bPrev])) bPrev--;
              let aNext = aPos;
              while (aNext < executable.length && /\s/.test(executable[aNext])) aNext++;
              if (bPrev >= 0 && executable[bPrev] === "(" && executable[aNext] === ")") {
                const beforeOpen = executable.slice(0, bPrev).trimEnd();
                if (/[\w$)\]]$/.test(beforeOpen)) break;
                bPos = bPrev;
                aPos = aNext + 1;
                continue;
              }
              break;
            }
            const afterRef = executable.slice(aPos);
            if (safeDetachedMemberRe.test(afterRef)) continue;
            const mutCall = nodeReturningMutCallRe.exec(afterRef);
            if (mutCall && isDiscardedStatementCall(bPos, aPos + mutCall[0].length - 1)) continue;
            return false;
          }
        }
        return true;
      };
      const isProvenDetachedNodeArg = (argSpan, editIndex, receiverBoundAt) => {
        if (/^document\.createElement\(\s*(?:'[ \t\r\n]*'|"[ \t\r\n]*")\s*\)$/.test(argSpan.exec)) {
          return isUnwrittenDocumentCreator("createElement") &&
            /^document\.createElement\(\s*(['"])([A-Za-z][\w-]*)\1\s*\)$/.test(argSpan.raw);
        }
        if (/^document\.createDocumentFragment\(\s*\)$/.test(argSpan.exec)) {
          return isUnwrittenDocumentCreator("createDocumentFragment");
        }
        const arg = unwrapExecParens(argSpan.exec);
        if (!/^[A-Za-z_$][\w$]*$/.test(arg)) return false;
        const childDetached = resolveDetachedBinding(arg, editIndex);
        if (!childDetached || childDetached.bound.at === receiverBoundAt) return false;
        return isDetachedUntilQuery(childDetached, argSpan);
      };
      const isProvenDetachedReceiverWrite = edit => {
        const receiver = extractReceiverIdentifier(edit.index);
        if (!receiver) return false;
        const detached = resolveDetachedBinding(receiver.name, edit.index);
        if (!detached) return false;
        const method = edit[1];
        if (!method) {
          if (detached.kind !== "element" || !/^\.\s*innerHTML\s*(?:=|\+=)$/.test(edit[0])) return false;
          const rhsStart = edit.index + edit[0].length;
          let rhsEnd = rhsStart;
          for (let d = 0; rhsEnd < executable.length; rhsEnd++) {
            const ch = executable[rhsEnd];
            if (ch === "(" || ch === "[" || ch === "{") d++;
            else if (ch === ")" || ch === "]" || ch === "}") {
              if (d === 0) break;
              d--;
            } else if (d === 0 && (ch === ";" || ch === ",")) {
              break;
            } else if (d === 0 && (ch === "\r" || ch === "\n" || ch === "\u2028" || ch === "\u2029")) {
              const beforeNl = executable.slice(rhsStart, rhsEnd).trimEnd();
              if (beforeNl === "") continue;
              if (/(?:(?<!\+)\+|(?<!-)-|[*/%<>=&|^?:!~.,]|\b(?:in|instanceof|typeof|void|delete|new|await))$/.test(beforeNl)) continue;
              if (/^\s*(?:[([`.*\/%<>=&|^?:]|!=|\+(?!\+)|-(?!-)|\b(?:in|instanceof)\b)/.test(executable.slice(rhsEnd + 1))) continue;
              break;
            }
          }
          return isSafeHtmlWriteExpr(executable.slice(rhsStart, rhsEnd), edit.index) && isDetachedUntilQuery(detached);
        }
        const args = parseInsertionArgs(edit);
        if (!args) return false;
        if (method === "insertAdjacentHTML") {
          return detached.kind === "element" &&
            args.length === 2 &&
            isProvenDetachedAdjacentPosition(args[0], edit.index) &&
            isSafeHtmlWriteExpr(args[1].exec, edit.index) &&
            isDetachedUntilQuery(detached);
        }
        if (method === "setHTML" || method === "setHTMLUnsafe") {
          return detached.kind === "element" &&
            args.length === 1 &&
            isSafeHtmlWriteExpr(args[0].exec, edit.index) &&
            isDetachedUntilQuery(detached);
        }
        if (method === "append" || method === "prepend") {
          return args.every(arg =>
            isSafeHtmlWriteExpr(arg.exec, edit.index) || isProvenDetachedNodeArg(arg, edit.index, detached.bound.at)
          ) && isDetachedUntilQuery(detached);
        }
        if (method === "appendChild") {
          return args.length === 1 &&
            isProvenDetachedNodeArg(args[0], edit.index, detached.bound.at) &&
            isDetachedUntilQuery(detached);
        }
        if (method === "insertBefore" || method === "moveBefore") {
          if (args.length !== 2 || !isProvenDetachedNodeArg(args[0], edit.index, detached.bound.at)) return false;
          if (isProvenNullExpr(args[1].exec, edit.index)) return isDetachedUntilQuery(detached);
          const refUnwrapped = unwrapExecParens(args[1].exec);
          const childPropMatch = /^([A-Za-z_$][\w$]*)\s*\.\s*(firstChild|lastChild|firstElementChild|lastElementChild)$/.exec(refUnwrapped);
          if (!childPropMatch || !detached.resolveToRoot(childPropMatch[1], edit.index)) return false;
          return isDetachedUntilQuery(detached, null, args[1]);
        }
        if (method === "insertAdjacentElement") {
          return detached.kind === "element" &&
            args.length === 2 &&
            isProvenDetachedAdjacentPosition(args[0], edit.index) &&
            isProvenDetachedNodeArg(args[1], edit.index, detached.bound.at) &&
            isDetachedUntilQuery(detached);
        }
        return false;
      };
      if (Array.from(executable.matchAll(domInsertMoveRe)).some(edit => editCanPrecede(edit.index, queryAt) && !isTextOnlyInsertion(edit) && !isKnownNoopWriteCall(edit) && !isProvenDetachedReceiverWrite(edit))) return false;
      const bracketHtmlWriteRe = /\[\s*(['"])(?:innerHTML|outerHTML)\1\s*\]\s*(?:=(?!=)|\+=)/g;
      for (const edit of literalSource.matchAll(bracketHtmlWriteRe)) {
        if (executable[edit.index] === literalSource[edit.index] && editCanPrecede(edit.index, queryAt)) return false;
      }
      return true;
    };
    const isProvenDirectCardOwnerBinding = ownerBinding => {
      const direct = ownerBinding && /^document\.querySelector\(\s*(['"])(.*?)\1\s*\)$/.exec(ownerBinding.value);
      if (!direct) return false;
      return isUnshadowedDocument() &&
        selectedScript.cardAvailableAt(ownerBinding.at) &&
        selectedScript.unique(direct[2]) &&
        selectorValidAt(direct[2], ownerBinding.at) &&
        notDetachedAt(ownerBinding.at) &&
        noDomInsertionOrMoveBefore(direct[2], ownerBinding.at);
    };
    const scriptElement = (value, at = before, recordSelection = false) => {
      const selected = query.exec(value);
      // An unquoted text/plain is an invalid selector (querySelector throws); quotes must match.
      if (!selected || !/^script(?:\[type=(['"])text\/plain\1\])?$/.test(selected[3])) return false;
      cardOwners.add(selected[1]);
      if (!(selected[3] === "script" ? selectedScript.any : selectedScript.plain)) return false;
      // A classic script that runs before the payload is parsed reads nothing: unresolved.
      if (!selectedScript.availableAt(at)) return false;
      const ownerBinding = bindingAt(selected[1], at);
      const owner = ownerBinding?.value;
      // Same-scope DOM reorder edits before querySelectorAll can move a matching element
      // (e.g. a broken card) ahead of this card, invalidating document-order traversal.
      const orderValidAt = (selector, queryAt) => {
        const reorderRe = /\.\s*(prepend|append|appendChild|insertBefore|moveBefore|before|after|replaceWith|replaceChildren|insertAdjacent(?:Element|HTML|Text))\s*\(/g;
        const selectorClasses = Array.from(selector.matchAll(/\.([\w-]+)/g), m => m[1]);
        const selectorIds = Array.from(selector.matchAll(/#([\w-]+)/g), m => m[1]);
        const selectorTag = /^([A-Za-z][\w-]*)/.exec(selector)?.[1]?.toLowerCase();
        const isFreshNonMatchingElement = (arg, atIndex, queryIndex) => {
          if (!/^[A-Za-z_$][\w$]*$/.test(arg)) return false;
          const bound = bindingAt(arg, atIndex);
          const created = bound && /^document\.createElement\(\s*(['"])([A-Za-z][\w-]*)\1\s*\)$/.exec(bound.value);
          if (!created) return false;
          if (selectorTag && selectorClasses.length === 0 && selectorIds.length === 0 && created[2].toLowerCase() === selectorTag) return false;
          // Resolve aliases by binding identity (`bound.at`) so edits made through aliases
          // (e.g. `const alias = wrap; alias.innerHTML = ...` or `alias.appendChild(...)`) are audited,
          // and leave the wrapper unresolved if it escapes to an untracked binding, call, or container.
          const resolveToBound = (name, pos, seen = new Set()) => {
            if (seen.has(name)) return false;
            const b = bindingAt(name, pos);
            if (!b) return false;
            if (b.at === bound.at) return true;
            if (/^[A-Za-z_$][\w$]*$/.test(b.value)) {
              const next = new Set(seen);
              next.add(name);
              return resolveToBound(b.value, b.at, next);
            }
            return false;
          };
          const aliasNames = new Set([arg]);
          const aliasDeclTargets = new Set();
          let discovered = true;
          while (discovered) {
            discovered = false;
            for (const decl of executable.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*([A-Za-z_$][\w$]*)\s*;/g)) {
              const [, lhs, rhs] = decl;
              if (!aliasNames.has(rhs)) continue;
              const rhsPos = decl.index + decl[0].lastIndexOf(rhs);
              if (!resolveToBound(rhs, rhsPos)) continue;
              const lhsBound = bindingAt(lhs, decl.index + decl[0].length);
              if (!lhsBound) return false;
              aliasDeclTargets.add(rhsPos);
              if (!aliasNames.has(lhs)) {
                aliasNames.add(lhs);
                discovered = true;
              }
            }
          }
          // Find the parenthesized argument span of the DOM insertion call at `atIndex`.
          const callOpen = executable.indexOf("(", atIndex);
          let callClose = -1;
          if (callOpen >= 0) {
            let d = 1;
            for (let k = callOpen + 1; k < executable.length; k++) {
              if (executable[k] === "(") d++;
              else if (executable[k] === ")" && --d === 0) { callClose = k; break; }
            }
          }
          const safePropAccessRe = /^\s*\.\s*(?:innerHTML|className|id|textContent|innerText|classList|setAttribute|removeAttribute|toggleAttribute|dataset|style|prepend|append|appendChild|insertBefore|moveBefore|replaceChildren|insertAdjacent(?:Element|HTML|Text))\b/;
          for (const alias of aliasNames) {
            const aliasEsc = alias.replace(/\$/g, "\\$");
            const refRe = new RegExp(`(?<![\\w$.])${aliasEsc}(?![\\w$])`, "g");
            for (const ref of executable.matchAll(refRe)) {
              const idx = ref.index;
              const beforeRef = executable.slice(0, idx);
              const afterRef = executable.slice(idx + alias.length);
              // Declaration head for this binding (`const alias = ...`): skip.
              if (/\b(?:const|let|var)\s+$/.test(beforeRef) && /^\s*=/.test(afterRef)) continue;
              if (!resolveToBound(alias, idx)) continue;
              // Simple alias initializer (`const other = alias;`): tracked in aliasNames.
              if (aliasDeclTargets.has(idx)) continue;
              // The DOM insertion call argument itself.
              if (callOpen >= 0 && callClose >= 0 && idx > callOpen && idx < callClose) continue;
              // Direct property access handled by childMoveRe / innerHtmlRe / selectorValidAt.
              if (safePropAccessRe.test(afterRef)) continue;
              // Any other use (passing to a function, assigning to an untracked variable/property/array/object)
              // may alias and mutate the wrapper outside our checks.
              return false;
            }
            const childMoveRe = new RegExp(`(?<![\\w$.])${aliasEsc}\\s*\\.\\s*(?:prepend|append|appendChild|insertBefore|moveBefore|replaceChildren|insertAdjacent(?:Element|HTML))\\s*\\(`, "g");
            if (Array.from(executable.matchAll(childMoveRe)).some(m => resolveToBound(alias, m.index) && editCanPrecede(m.index, atIndex))) return false;
            const innerHtmlRe = new RegExp(`(?<![\\w$.])${aliasEsc}\\s*\\.\\s*innerHTML\\s*(?:=(?!=)|\\+=)`, "g");
            for (const assign of executable.matchAll(innerHtmlRe)) {
              if (!resolveToBound(alias, assign.index)) continue;
              // Writes that can run before the collection query matter; later writes cannot change the captured list.
              if (!editCanPrecede(assign.index, queryIndex)) continue;
              const rhs = soleStringRe.exec(literalSource.slice(assign.index + assign[0].length));
              if (!rhs) return false;
              const html = decodeQuotedEntryEscapes(rhs[2], true);
              if (html === undefined) return false;
              // Only unambiguous tags are read; any markup left over is not provably safe.
              const tagRe = /<\/?[A-Za-z][\w-]*(?:\s+[^\s"'<>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>/g;
              if (html.replace(tagRe, "").includes("<")) return false;
              for (const [tag] of html.matchAll(tagRe)) {
                if (tag.startsWith("</")) continue;
                // A character reference the decoder leaves in place may still spell a selector token.
                if ([readHtmlAttribute(tag, "class"), readHtmlAttribute(tag, "id")].some(value => value?.includes("&"))) return false;
                if (matchesCardSelector(tag, selector, selectedScript.docMode) !== false) return false;
              }
            }
          }
          return true;
        };
        for (const edit of executable.matchAll(reorderRe)) {
          if (!editCanPrecede(edit.index, queryAt)) continue;
          const method = edit[1];
          // Text-only insertion adds no elements, so it cannot change selector matches or their order.
          if (method === "insertAdjacentText") continue;
          if (method === "replaceWith" || method === "replaceChildren" || method === "insertAdjacentHTML") return false;
          const openParen = edit.index + edit[0].length;
          let depth = 1, closeParen = -1;
          for (let k = openParen; k < executable.length; k++) {
            if (executable[k] === "(") depth++;
            else if (executable[k] === ")" && --depth === 0) { closeParen = k; break; }
          }
          if (closeParen < 0) return false;
          const args = executable.slice(openParen, closeParen).split(",").map(s => s.trim()).filter(Boolean);
          if (args.length === 0) return false;
          const movedArgs = (method === "insertBefore" || method === "moveBefore") ? args.slice(0, 1)
            : method === "insertAdjacentElement" ? args.slice(1, 2)
            : args;
          if (movedArgs.length === 0 || !movedArgs.every(arg => isFreshNonMatchingElement(arg, edit.index, queryAt))) return false;
        }
        return true;
      };
      const direct = owner && /^document\.querySelector\(\s*(['"])(.*?)\1\s*\)$/.exec(owner);
      // The query runs where its initializer runs; before the card is parsed it returns null.
      if (direct) {
        if (!isProvenDirectCardOwnerBinding(ownerBinding)) return false;
        captureAt = ownerBinding.at;
        provenCardOwners.push({ at: ownerBinding.at });
        if (recordSelection) {
          usesTypedScriptQuery = selected[3] !== "script";
          scriptQueryAt = at;
        }
        return true;
      }
      const indexed = owner && /^(\w+)\[(\w+)\]$/.exec(owner);
      const collectionBinding = indexed && bindingAt(indexed[1], ownerBinding.at);
      const collection = collectionBinding?.value;
      const all = collection && /^document\.querySelectorAll\(\s*(['"])(.*?)\1\s*\)$/.exec(collection);
      // The supported indexed traversal visits the selected cards in order.
      if (!all || !isUnshadowedDocument() || matchesCardSelector(cardTag, all[2], selectedScript.docMode) !== true) return false;
      // Every selector match preceding this card must also be able to complete the loop's
      // script lookup; otherwise a null.textContent TypeError aborts the loop before this card.
      if (selectedScript.priorMatchesComplete && !selectedScript.priorMatchesComplete(all[2], selected[3] === "script")) return false;
      // querySelectorAll returns a static list of the elements parsed when its initializer ran.
      // A card that a classic initializer may precede is not provably in the traversed list.
      if (!selectedScript.cardAvailableAt(collectionBinding.at)) return false;
      if (!selectorValidAt(all[2], collectionBinding.at)) return false;
      if (!orderValidAt(all[2], collectionBinding.at)) return false;
      // The card initializer and this read must both run inside the body of the same loop;
      // a matching loop elsewhere in the scope proves nothing about this payload.
      const loopHeader = new RegExp(`for\\s*\\(\\s*var\\s+${indexed[2]}\\s*=\\s*0\\s*;\\s*${indexed[2]}\\s*<\\s*${indexed[1]}\\.length\\s*;\\s*${indexed[2]}\\+\\+\\s*\\)\\s*\\{`, "g");
      return Array.from(executable.matchAll(loopHeader)).some(loop => {
        const loopCollectionAt = loop.index + loop[0].indexOf(indexed[1], loop[0].indexOf(";"));
        const loopCollectionBinding = bindingAt(indexed[1], loopCollectionAt);
        if (!loopCollectionBinding || loopCollectionBinding.at !== collectionBinding.at) return false;
        const open = loop.index + loop[0].length - 1;
        let depth = 0, close = -1;
        for (let k = open; k < executable.length; k++) {
          if (executable[k] === "{") depth++;
          else if (executable[k] === "}" && --depth === 0) { close = k; break; }
        }
        if (close <= open || ![ownerBinding.at, at].every(position => position > open && position < close)) return false;
        // The index is a loop-header `var`; reading it from a callback sees its final value.
        if (sharedAcrossDeferredRead(loop.index + loop[0].indexOf("var"), ownerBinding.at)) return false;
        // A closer let/const/catch/parameter declaration of the index name shadows the header
        // binding, so `cards[index]` no longer reads the loop index: unresolved.
        const indexName = indexed[2];
        const shadowDeclaration = new RegExp(`(?<![\\w$.])(?:let|const)\\s+${indexName}(?![\\w$])|catch\\s*\\(\\s*${indexName}\\s*\\)`);
        if (shadowDeclaration.test(executable.slice(open, close))) return false;
        const parameterShadow = new RegExp(`(?<![\\w$.])${indexName}(?![\\w$])`);
        if (functions.some(fn => fn.body < ownerBinding.at && ownerBinding.at < fn.end && fn.start > loop.index &&
          parameterShadow.test(executable.slice(fn.start, fn.body).replace(/^function\s+[\w$]+/, "function")))) return false;
        if (functions.some(fn => fn.body < at && at < fn.end && fn.start > loop.index &&
          parameterShadow.test(executable.slice(fn.start, fn.body).replace(/^function\s+[\w$]+/, "function")))) return false;
        // break/return/throw outside nested callbacks end the traversal early and may leave
        // later selected cards unvisited. `continue` still advances to the next card.
        const nested = functions.filter(fn => fn.body > open && fn.end <= close + 1);
        if (Array.from(executable.slice(open, close).matchAll(/(?<![\w$.])(?:break|return|throw)(?![\w$])/g))
          .some(exit => !nested.some(fn => fn.body < open + exit.index && open + exit.index < fn.end))) return false;
        // Any other write to the index inside the body, or inside a function in the same
        // lexical scope that may be called during traversal (even if defined outside the loop),
        // skips or repeats cards, so the in-order card-to-payload mapping is no longer proven.
        const headerStart = loop.index;
        const enclosingFn = functions.filter(fn => fn.body < open && close < fn.end).at(-1);
        const indexScopeStart = enclosingFn ? enclosingFn.body : 0;
        const indexScopeEnd = enclosingFn ? enclosingFn.end : executable.length;
        if (Array.from(writeIndexes(indexed[2])).some(write =>
          (write > open && write < close) ||
          (!(write >= headerStart && write < open) &&
            write > indexScopeStart && write < indexScopeEnd &&
            functions.some(fn => fn.body < write && write < fn.end &&
              fn.body > indexScopeStart && fn.end <= indexScopeEnd &&
              !(fn.body < open && close < fn.end)))
        )) return false;
        // The loop statement itself must be guaranteed to execute (not nested under a
        // conditional/branch/short-circuit such as `if (cond) for (...)` or `if (cond) { for (...) }`).
        const loopPath = pathAt(loop.index);
        const loopFloor = loopPath.at(-1) ?? -1;
        const loopStmt = statementBefore(loop.index, loopFloor);
        if (loopStmt === null || /^\s*(?:if|else|while|for|do|switch|with|catch)(?![\w$])/.test(loopStmt) || /&&|\|\||\?/.test(loopStmt)) return false;
        if (loopPath.some(block => {
          const head = executable.slice(0, block).replace(/\s+$/, "");
          if (head === "" || /[;{}]$/.test(head) || /(?<![\w$.])(?:try|finally)$/.test(head)) return false;
          return !/(?:\bfunction\b[^{}]*\)|=>)$/.test(head);
        })) return false;
        // The card binding, the payload read and mermaid.render must run on every selected
        // iteration. A condition such as `i === 0` would certify cards it never renders.
        if ([ownerBinding.at, at, initialBinding.at, before].every(position => runsEveryIteration(position, open, close, indexed[2], selected, ownerBinding.at))) {
          certifiedLoopOpen = open;
          captureAt = collectionBinding.at;
          provenCardOwners.push({ at: ownerBinding.at, loopOpen: open, loopClose: close });
          if (recordSelection) {
            usesTypedScriptQuery = selected[3] !== "script";
            scriptQueryAt = at;
          }
          return true;
        }
        return false;
      });
    };
    let value = initial;
    let usesValidatedDedent = false;
    if (value.startsWith("dedent(")) {
      if (!value.endsWith(")")) return false;
      // Recognize the archived renderer's exact, whitespace-only normalization.
      const head = /\bfunction\s+dedent\(text\)\s*\{/.exec(executable);
      if (!head) return false;
      // The call must bind this one declaration: no second (hoisted) declaration,
      // parameter, variable or assignment may shadow or replace it, and its
      // block must enclose every call.
      const headPath = pathAt(head.index);
      const references = Array.from(executable.matchAll(/(?<![\w$.])dedent(?![\w$])/g));
      const declarationAt = head.index + head[0].indexOf("dedent");
      if (references.some(reference => reference.index !== declarationAt &&
        (!/^\s*\(/.test(executable.slice(reference.index + 6)) || /\bfunction\s+$/.test(executable.slice(0, reference.index)) ||
          !headPath.every((block, i) => pathAt(reference.index)[i] === block)))) return false;
      let end = head.index + head[0].length, depth = 1;
      while (end < executable.length && depth) {
        if (executable[end] === "{") depth++;
        if (executable[end] === "}") depth--;
        end++;
      }
      const canonical = String.raw`function dedent(text) {
        var lines = text.replace(/^\n+/, '').replace(/\s+$/, '').split('\n');
        var min = Infinity;
        lines.forEach(function (l) { if (!l.trim()) return; var m = l.match(/^[ \t]*/)[0].length; if (m < min) min = m; });
        if (!isFinite(min) || min === 0) return lines.join('\n');
        return lines.map(function (l) { return l.slice(min); }).join('\n');
      }`;
      // Whitespace inside string and regex literals is significant (e.g. a join delimiter), so
      // compare token-aware; an uncomparable helper stays unresolved.
      const actualCompact = compactCodePreservingLiterals(rawSource.slice(head.index, end));
      const canonicalCompact = compactCodePreservingLiterals(canonical);
      if (actualCompact === undefined || actualCompact !== canonicalCompact) return false;
      // The helper reads isFinite and Infinity as free names. Any other occurrence may
      // declare, assign or bind (as a parameter) a shadowing name, so it stays unresolved.
      if (Array.from(executable.matchAll(/(?<![\w$.])(?:isFinite|Infinity)(?![\w$])/g))
        .some(reference => reference.index < head.index || reference.index >= end)) return false;
      value = value.slice(7, -1).trim();
      usesValidatedDedent = true;
    }
    if (!value.endsWith(".textContent")) return false;
    const element = value.slice(0, -12).trim();
    const isSelectedScript = (reference, at = before, seen = new Set(), recordSelection = false, validateTypedQuery = false) => {
      if (scriptElement(reference, at, recordSelection)) {
        if (validateTypedQuery) {
          const selected = query.exec(reference);
          if (selected && selected[3] !== "script" && hasPriorTypeEditAt(at)) return false;
        }
        return true;
      }
      if (!/^\w+$/.test(reference) || seen.has(reference)) return false;
      seen.add(reference);
      const alias = bindingAt(reference, at);
      return isSelectedScript(alias?.value ?? "", alias?.at ?? at, seen, recordSelection, validateTypedQuery);
    };
    // The src initializer evaluates `element` where it runs, not at the render call.
    if (!isSelectedScript(element, initialBinding.at, new Set(), true)) return false;
    // A textContent write in another scope (even one without a renderer) may replace this
    // DOM-backed payload before the read, while ID-only writers affect the capture lookup.
    // A deferred module writer runs after parsing, so only a classic read/capture that completes
    // synchronously while parsing (not in a callback or after an await) precedes it.
    if (hasForeignDomWriteAt(initialBinding.at, captureAt)) return false;
    const mayBeSelectedScript = (reference, at, seen = new Set()) => {
      if (isSelectedScript(reference, at)) return true;
      if (!/^\w+$/.test(reference) || seen.has(reference)) return false;
      const next = new Set(seen).add(reference);
      // Reassigned/conditional aliases can still have pointed to this script.
      // Any observed copy is enough to make a later write unresolved.
      const copies = new RegExp(`\\b${reference}\\s*=\\s*([^;]+);`, "g");
      return Array.from(literalSource.matchAll(copies))
        .some(copy => mayBeSelectedScript(copy[1].trim(), copy.index, next));
    };
    // Reading an element binding does not establish its current textContent.
    // Unresolved writes through the element, a DOM query or a known alias block certification
    // whenever the write can precede the read that captures `src` (writes provably after a
    // top-level synchronous capture do not alter the already-captured string).
    // Static computed access (script["textContent"]) writes the same property as dot access.
    // Template keys are blanked in literalSource; match their length and confirm them in rawSource.
    const writeCanPrecedeRead = writeIndex => editCanPrecedeTarget(writeIndex, initialBinding.at);
    const target = String.raw`(?<![\w$.])(\w+(?:\.querySelector\(\s*(?:'(?:[^'\\\r\n]|\\[\s\S])*'|"(?:[^"\\\r\n]|\\[\s\S])*")\s*\))?)(?:\s*\.\s*(?:textContent|text)\b|\s*\[\s*(?:'(?:[^'\\\r\n]|\\[\s\S])*'|"(?:[^"\\\r\n]|\\[\s\S])*"|${TEMPLATE_TEXT_CONTENT_KEY})\s*\])`;
    const writes = new RegExp(`${target}\\s*(?:=(?!=|>)|(?:\\*\\*|&&|\\|\\||\\?\\?|[+\\-*/%&|^])=|\\+\\+|--)`, "g");
    const prefixWrites = new RegExp(`(?:\\+\\+|--)\\s*${target}`, "g");
    if ([...literalSource.matchAll(writes), ...literalSource.matchAll(prefixWrites)]
      .some(write => executable[write.index] === literalSource[write.index] && writeCanPrecedeRead(write.index) && isTextContentKey(write, rawSource) && mayBeSelectedScript(write[1], write.index))) return false;
    // Structural edits can change which script the card query returns (for example removing
    // the first matching script), so the read no longer proves this payload. Edits elsewhere,
    // such as replacing a separate diagram host's markup or appending after the script, keep it.
    const mayBeCardOwner = (name, seen = new Set()) => {
      if (cardOwners.has(name)) return true;
      if (seen.has(name)) return false;
      const next = new Set(seen).add(name);
      return Array.from(literalSource.matchAll(new RegExp(`(?<![\\w$.])${name}\\s*=\\s*(\\w+)\\s*;`, "g")))
        .some(copy => mayBeCardOwner(copy[1], next));
    };
    const mayBeScriptContainer = (reference, at, onlyContaining = false, seen = new Set()) => {
      if (mayBeCardOwner(reference)) return true;
      const q = query.exec(reference);
      if (q && mayBeCardOwner(q[1])) return selectedScript.mayContainScript?.(q[3], onlyContaining) ?? true;
      if (!/^\w+$/.test(reference) || seen.has(reference)) return false;
      const next = new Set(seen).add(reference);
      const bound = bindingAt(reference, at);
      if (bound && mayBeScriptContainer(bound.value, bound.at, onlyContaining, next)) return true;
      const copies = new RegExp(`\\b${reference}\\s*=\\s*([^;]+);`, "g");
      return Array.from(literalSource.matchAll(copies))
        .some(copy => mayBeScriptContainer(copy[1].trim(), copy.index, onlyContaining, next));
    };
    const mayBeCardScript = (reference, at, seen = new Set()) => {
      if (mayBeSelectedScript(reference, at)) return true;
      const q = query.exec(reference);
      if (q && /^script(?![\w-])/i.test(q[3]) && mayBeCardOwner(q[1])) return true;
      if (!/^\w+$/.test(reference) || seen.has(reference)) return false;
      const next = new Set(seen).add(reference);
      const bound = bindingAt(reference, at);
      if (bound && mayBeCardScript(bound.value, bound.at, next)) return true;
      const copies = new RegExp(`\\b${reference}\\s*=\\s*([^;]+);`, "g");
      return Array.from(literalSource.matchAll(copies))
        .some(copy => mayBeCardScript(copy[1].trim(), copy.index, next));
    };
    // The selector stays inside one quoted literal so a match cannot span two queries.
    const receiver = String.raw`(\w+(?:\.querySelector\(\s*(?:'([^'\r\n]*)'|"([^"\r\n]*)")\s*\))?)\s*\.\s*`;
    const scriptEdits = new RegExp(`${receiver}(?:(?:remove|replaceWith|before|after|insertAdjacent(?:HTML|Element|Text))\\s*\\(|outerHTML\\s*=(?!=))`, "g");
    const ownerEdits = new RegExp(`${receiver}(?:(?:removeChild|replaceChild|insertBefore|prepend|replaceChildren|insertAdjacent(?:HTML|Element|Text))\\s*\\(|(?:innerHTML|outerHTML|textContent|innerText)\\s*=(?!=))`, "g");
    const wrapperAppendEdits = new RegExp(`${receiver}(?:append|appendChild)\\s*\\(`, "g");
    const isSvgOnlyEdit = edit => {
      if (!/\binnerHTML\s*=\s*$/.test(edit[0])) return false;
      const rhs = /^\s*(['"])((?:[^\\\r\n]|\\.)*)\1\s*(?:;|$|[\r\n](?!\s*(?:[([`.+\-*/%<>=!&|^?:,\\]|\b(?:in|instanceof)\b)))/.exec(rawSource.slice(edit.index + edit[0].length));
      if (!rhs) return false;
      const html = decodeQuotedEntryEscapes(rhs[2], true);
      return html !== undefined && /^\s*<svg\b[\s\S]*<\/svg>\s*$/i.test(html) && !/<script\b/i.test(html);
    };
    const extractCallArgs = edit => {
      const start = edit.index + edit[0].length;
      let depth = 1, end = -1;
      for (let k = start; k < executable.length; k++) {
        if (executable[k] === "(") depth++;
        else if (executable[k] === ")" && --depth === 0) { end = k; break; }
      }
      if (end < 0) return null;
      const args = [];
      let argStart = start, paren = 0, bracket = 0, brace = 0;
      for (let k = start; k < end; k++) {
        const ch = executable[k];
        if (ch === "(") paren++;
        else if (ch === ")") paren--;
        else if (ch === "[") bracket++;
        else if (ch === "]") bracket--;
        else if (ch === "{") brace++;
        else if (ch === "}") brace--;
        else if (ch === "," && paren === 0 && bracket === 0 && brace === 0) {
          args.push(literalSource.slice(argStart, k).trim());
          argStart = k + 1;
        }
      }
      args.push(literalSource.slice(argStart, end).trim());
      if (args.length === 0 || args.some(a => a === "")) return null;
      return args;
    };
    // Match receivers and methods on `executable` so string literals never trigger edits,
    // while reading selector arguments from the offset-aligned `literalSource`.
    const matchExecutableEdits = re =>
      Array.from(executable.matchAll(re), edit =>
        Object.assign(edit, { 1: literalSource.slice(edit.index, edit.index + edit[1].length) })
      );
    const allOwnerEdits = matchExecutableEdits(ownerEdits);
    const allWrapperAppendEdits = matchExecutableEdits(wrapperAppendEdits);
    const isFreshNonScriptNode = (expr, at, seen = new Set()) => {
      const createEl = /^document\.createElement\(\s*(['"])([A-Za-z][\w-]*)\1\s*\)$/.exec(expr);
      if (createEl) return createEl[2].toLowerCase() !== "script";
      if (/^document\.createTextNode\(\s*(['"])(?:[^\\]|\\.)*\1\s*\)$/.test(expr)) return true;
      if (/^(['"])(?:[^\\]|\\.)*\1$/.test(expr)) return true;
      if (/^\w+$/.test(expr) && !seen.has(expr)) {
        const bound = bindingAt(expr, at);
        if (!bound) return false;
        const nextSeen = new Set(seen).add(expr);
        if (!isFreshNonScriptNode(bound.value, bound.at, nextSeen)) return false;
        // A detached wrapper that receives non-fresh children or HTML edits (e.g. a moved
        // card script or injected markup) is no longer provably an empty fresh node.
        if (allOwnerEdits.some(e => e[1] === expr && !isSvgOnlyEdit(e))) return false;
        if (allWrapperAppendEdits.some(e => e[1] === expr && !isSafeFreshAppend(e, nextSeen))) return false;
        return true;
      }
      return false;
    };
    const isSafeFreshAppend = (edit, seen = new Set()) => {
      const args = extractCallArgs(edit);
      if (!args) return false;
      return args.every(arg => isFreshNonScriptNode(arg, edit.index, seen));
    };
    // Changing a script's type can move a typed query (script[type="text/plain"]) to another script.
    // Attribute writes with a literal non-type name keep the selection; computed names stay unresolved.
    const typeEdits = new RegExp(`${receiver}(?:type\\s*=(?!=)|(?:setAttribute|removeAttribute|toggleAttribute|setAttributeNS|removeAttributeNS|setAttributeNode(?:NS)?|removeAttributeNode)\\s*\\()`, "gi");
    const isNonTypeLiteralAttrEdit = edit =>
      /\b(?:setAttribute|removeAttribute|toggleAttribute)\s*\($/i.test(edit[0]) &&
      /^\s*(['"])(?!type\1)[^'"\n]*\1/i.test(literalSource.slice(edit.index + edit[0].length));
    const isSafeTypeLiteralExpr = expr => {
      const trimmed = expr.trim();
      if (trimmed === "") return false;
      if (trimmed.startsWith("(") && trimmed.endsWith(")")) {
        let depth = 0;
        let wrapsAll = true;
        for (let k = 0; k < trimmed.length - 1; k++) {
          if (trimmed[k] === "(") depth++;
          else if (trimmed[k] === ")" && --depth === 0) { wrapsAll = false; break; }
        }
        if (wrapsAll && depth === 1) return isSafeTypeLiteralExpr(trimmed.slice(1, -1));
      }
      if (/^(?:true|false|null)$/.test(trimmed)) return true;
      if (/^(?:[+-]\s*)?(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?)$/.test(trimmed)) return true;
      if (/^(?:-\s*)?(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*)n$/.test(trimmed)) return true;
      if (/^(?:'[ \n]*'|"[ \n]*"|\x60[ \n]*\x60)$/.test(trimmed)) return true;
      if (/^void\s+/.test(trimmed)) return isSafeTypeLiteralExpr(trimmed.slice(4));
      return false;
    };
    const allTypeEdits = matchExecutableEdits(typeEdits);
    const hasPriorTypeEditAt = at => allTypeEdits.some(e =>
      e.index !== at &&
      !isNonTypeLiteralAttrEdit(e) &&
      mayBeCardScript(e[1], e.index) &&
      editCanPrecedeTarget(e.index, at)
    );
    const resolvesToProvenCardOwner = (name, at, checkAt = at, seen = new Set()) => {
      if (!/^\w+$/.test(name)) return false;
      const bound = bindingAt(name, at);
      if (!bound || seen.has(bound.at)) return false;
      if (provenCardOwners.some(owner => owner.at === bound.at && (owner.loopOpen === undefined || (checkAt > owner.loopOpen && checkAt < owner.loopClose)))) return true;
      if (isProvenDirectCardOwnerBinding(bound)) return true;
      seen.add(bound.at);
      return resolvesToProvenCardOwner(bound.value, bound.at, checkAt, seen);
    };
    const isProvenNonNullScriptReceiver = (reference, at, seen = new Set()) => {
      if (isSelectedScript(reference, at, new Set(), false, true)) return true;
      const q = query.exec(reference);
      if (q && q[3] === "script" && resolvesToProvenCardOwner(q[1], at) && selectedScript.availableAt(at)) return true;
      if (!/^\w+$/.test(reference) || seen.has(reference)) return false;
      seen.add(reference);
      const alias = bindingAt(reference, at);
      return isProvenNonNullScriptReceiver(alias?.value ?? "", alias?.at ?? at, seen);
    };
    const typeEditCompletesNormally = edit => {
      if (!isProvenNonNullScriptReceiver(edit[1], edit.index)) return false;
      if (/\btype\s*=$/i.test(edit[0])) {
        const start = edit.index + edit[0].length;
        let end = start;
        let paren = 0, bracket = 0, brace = 0;
        for (; end < executable.length; end++) {
          const ch = executable[end];
          if (ch === "(") paren++;
          else if (ch === ")") { if (paren === 0) break; paren--; }
          else if (ch === "[") bracket++;
          else if (ch === "]") { if (bracket === 0) break; bracket--; }
          else if (ch === "{") brace++;
          else if (ch === "}") { if (brace === 0) break; brace--; }
          else if (paren === 0 && bracket === 0 && brace === 0) {
            if (ch === ";") break;
            if (ch === "\r" || ch === "\n") {
              if (executable.slice(start, end).trim() === "") continue;
              if (!/^\s*(?:[()[\]`.*\/%<>=&|^?:,]|!=|\+(?!\+)|-(?!-)|\b(?:in|instanceof)\b)/.test(executable.slice(end))) break;
            }
          }
        }
        return isSafeTypeLiteralExpr(executable.slice(start, end));
      }
      const methodMatch = /\b(setAttribute|removeAttribute|toggleAttribute)\s*\($/i.exec(edit[0]);
      if (!methodMatch) return false;
      const start = edit.index + edit[0].length;
      let depth = 1, end = -1;
      for (let k = start; k < executable.length; k++) {
        if (executable[k] === "(") depth++;
        else if (executable[k] === ")" && --depth === 0) { end = k; break; }
      }
      if (end < 0) return false;
      const args = [];
      let argStart = start, paren = 0, bracket = 0, brace = 0;
      for (let k = start; k < end; k++) {
        const ch = executable[k];
        if (ch === "(") paren++;
        else if (ch === ")") paren--;
        else if (ch === "[") bracket++;
        else if (ch === "]") bracket--;
        else if (ch === "{") brace++;
        else if (ch === "}") brace--;
        else if (ch === "," && paren === 0 && bracket === 0 && brace === 0) {
          args.push({ start: argStart, end: k });
          argStart = k + 1;
        }
      }
      const lastExec = executable.slice(argStart, end).trim();
      if (lastExec !== "" || args.length === 0) args.push({ start: argStart, end });
      const minArgs = methodMatch[1].toLowerCase() === "setattribute" ? 2 : 1;
      if (args.length < minArgs) return false;
      const nameLit = literalSource.slice(args[0].start, args[0].end).trim();
      if (!/^(['"])([A-Za-z_:][\w:.-]*)\1$/.test(nameLit)) return false;
      let groupStart = edit.index;
      let groupEnd = end;
      while (true) {
        let prev = groupStart - 1;
        while (prev >= 0 && /\s/.test(executable[prev])) prev--;
        let next = groupEnd + 1;
        while (next < executable.length && /\s/.test(executable[next])) next++;
        if (prev < 0 || next >= executable.length || executable[prev] !== "(" || executable[next] !== ")") break;
        groupStart = prev;
        groupEnd = next;
      }
      const endMatch = /^[ \t]*(?:(;)|\}|$|([\r\n])(?!\s*(?:[()[\]`.*\/%<>=&|^?:,]|!=|\+(?!\+)|-(?!-)|\b(?:in|instanceof)\b)))/.exec(executable.slice(groupEnd + 1));
      if (!endMatch) return false;
      const bodyEnd = endMatch[1] || endMatch[2] ? groupEnd + 1 + endMatch[0].length : -1;
      if (groupStart < edit.index) {
        const isStatementBlockBrace = openBrace => {
          if (openBrace < 0) return false;
          const beforeBrace = executable.slice(0, openBrace).trimEnd();
          if (beforeBrace === "" || /[;{}]$/.test(beforeBrace) || /(?<![\w$.])(?:else|do|try|finally)$/.test(beforeBrace)) return true;
          if (beforeBrace.endsWith(":")) return isStatementStart(openBrace, true);
          if (!beforeBrace.endsWith(")")) return false;
          const headOpen = openerOf(beforeBrace.length - 1);
          if (headOpen < 0) return false;
          const beforeHead = executable.slice(0, headOpen).trimEnd();
          return /(?<![\w$.])(?:if|for|while|switch|catch)$/.test(beforeHead) ||
            /(?:^|[;{}])\s*(?:async\s+)?function\s*\*?\s*[\w$]+$/.test(beforeHead);
        };
        const isOpenBlockBrace = openBrace => {
          if (isStatementBlockBrace(openBrace)) return true;
          if (openBrace < 0) return false;
          const beforeBrace = executable.slice(0, openBrace).trimEnd();
          if (beforeBrace.endsWith("=>")) return true;
          if (!beforeBrace.endsWith(")")) return false;
          const headOpen = openerOf(beforeBrace.length - 1);
          if (headOpen < 0) return false;
          const beforeHead = executable.slice(0, headOpen).trimEnd();
          return /(?<![\w$.])function\s*\*?(?:\s+[\w$]+)?$/.test(beforeHead);
        };
        const splitTopLevelTernary = expr => {
          let depth = 0;
          let qIndex = -1;
          for (let k = 0; k < expr.length; k++) {
            const ch = expr[k];
            if (ch === "(" || ch === "[" || ch === "{") depth++;
            else if (ch === ")" || ch === "]" || ch === "}") {
              if (depth === 0) return null;
              depth--;
            } else if (depth === 0 && ch === "?") {
              if (expr[k + 1] === "?" || (expr[k + 1] === "." && !/\d/.test(expr[k + 2] ?? ""))) k++;
              else { qIndex = k; break; }
            }
          }
          if (qIndex < 0) return null;
          let ternaryDepth = 0;
          depth = 0;
          for (let k = qIndex + 1; k < expr.length; k++) {
            const ch = expr[k];
            if (ch === "(" || ch === "[" || ch === "{") depth++;
            else if (ch === ")" || ch === "]" || ch === "}") {
              if (depth === 0) return null;
              depth--;
            } else if (depth === 0) {
              if (ch === "?") {
                if (expr[k + 1] === "?" || (expr[k + 1] === "." && !/\d/.test(expr[k + 2] ?? ""))) k++;
                else ternaryDepth++;
              } else if (ch === ":") {
                if (ternaryDepth > 0) ternaryDepth--;
                else return { qIndex, colonIndex: k };
              }
            }
          }
          return null;
        };
        const evalSafeSwitchLiteral = (start, end) => {
          let lo = start;
          let hi = end;
          while (lo < hi && /\s/.test(executable[lo])) lo++;
          while (hi > lo && /\s/.test(executable[hi - 1])) hi--;
          while (hi - lo >= 2 && executable[lo] === "(" && executable[hi - 1] === ")") {
            let d = 0;
            let wrapsAll = true;
            for (let k = lo; k < hi - 1; k++) {
              if (executable[k] === "(") d++;
              else if (executable[k] === ")" && --d === 0) { wrapsAll = false; break; }
            }
            if (!wrapsAll || d !== 1) break;
            lo++;
            hi--;
            while (lo < hi && /\s/.test(executable[lo])) lo++;
            while (hi > lo && /\s/.test(executable[hi - 1])) hi--;
          }
          const execTrimmed = executable.slice(lo, hi);
          const litTrimmed = literalSource.slice(lo, hi);
          if (execTrimmed === "") return { safe: false };
          const tern = splitTopLevelTernary(execTrimmed);
          if (tern) {
            const cond = evalSafeSwitchLiteral(lo, lo + tern.qIndex);
            const thenBranch = evalSafeSwitchLiteral(lo + tern.qIndex + 1, lo + tern.colonIndex);
            const elseBranch = evalSafeSwitchLiteral(lo + tern.colonIndex + 1, hi);
            if (!cond.safe || !thenBranch.safe || !elseBranch.safe) return { safe: false };
            if (!cond.known) return { safe: true, known: false };
            return cond.value ? thenBranch : elseBranch;
          }
          if (!isSafeTypeLiteralExpr(execTrimmed)) return { safe: false };
          if (execTrimmed === "true") return { safe: true, known: true, value: true };
          if (execTrimmed === "false") return { safe: true, known: true, value: false };
          if (execTrimmed === "null") return { safe: true, known: true, value: null };
          if (/^void\s+/.test(execTrimmed)) return { safe: true, known: true, value: undefined };
          const strLit = /^(['"])((?:[^\\]|\\.)*)\1$/.exec(litTrimmed);
          if (strLit) {
            const decoded = decodeQuotedEntryEscapes(strLit[2], true);
            return decoded !== undefined ? { safe: true, known: true, value: decoded } : { safe: true, known: false };
          }
          const noSep = execTrimmed.replace(/_/g, "").replace(/\s+/g, "");
          if (/^-?(?:0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|0|[1-9]\d*)n$/.test(noSep)) {
            const neg = noSep.startsWith("-");
            const mag = BigInt(noSep.slice(neg ? 1 : 0, -1));
            return { safe: true, known: true, value: neg ? -mag : mag };
          }
          const numMatch = /^([+-]?)(0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)$/.exec(noSep);
          if (numMatch) {
            if (/^0\d/.test(numMatch[2])) {
              return { safe: true, known: false };
            }
            const parsed = Number(numMatch[2]);
            if (!Number.isNaN(parsed)) {
              return { safe: true, known: true, value: numMatch[1] === "-" ? -parsed : parsed };
            }
          }
          return { safe: true, known: false };
        };
        const checkSwitchClauseColon = colonPos => {
          let paren = 0, bracket = 0, brace = 0;
          let enclosingBrace = -1;
          for (let k = colonPos - 1; k >= 0; k--) {
            const ch = executable[k];
            if (ch === ")") paren++;
            else if (ch === "(") { if (paren === 0) return "not-switch"; paren--; }
            else if (ch === "]") bracket++;
            else if (ch === "[") { if (bracket === 0) return "not-switch"; bracket--; }
            else if (ch === "}") brace++;
            else if (ch === "{") {
              if (brace === 0) { enclosingBrace = k; break; }
              brace--;
            }
          }
          if (enclosingBrace < 0) return "not-switch";
          const beforeBrace = executable.slice(0, enclosingBrace).trimEnd();
          if (!beforeBrace.endsWith(")")) return "not-switch";
          const headOpen = openerOf(beforeBrace.length - 1);
          if (headOpen < 0 || !/(?<![\w$.])switch$/.test(executable.slice(0, headOpen).trimEnd())) return "not-switch";
          let switchClose = -1;
          for (let k = enclosingBrace, bDepth = 0; k < executable.length; k++) {
            if (executable[k] === "{") bDepth++;
            else if (executable[k] === "}" && --bDepth === 0) { switchClose = k; break; }
          }
          if (switchClose < 0) return "invalid";
          let depth = 0;
          let inClauseHead = false;
          let clauseKind = "";
          let caseExprStart = -1;
          let ternary = 0;
          let colonIsClause = false;
          const caseClauses = [];
          for (let k = enclosingBrace + 1; k < switchClose; k++) {
            const ch = executable[k];
            if (ch === "(" || ch === "[" || ch === "{") { depth++; continue; }
            if (ch === ")" || ch === "]" || ch === "}") { if (depth > 0) depth--; continue; }
            if (depth !== 0) continue;
            if (!inClauseHead && !/[\w$.]/.test(executable[k - 1] ?? "") && !/\.\s*$/.test(executable.slice(enclosingBrace + 1, k))) {
              if (/^case(?![\w$])/.test(executable.slice(k))) {
                inClauseHead = true;
                clauseKind = "case";
                caseExprStart = k + 4;
                ternary = 0;
                k += 3;
                continue;
              }
              if (/^default(?![\w$])\s*:/.test(executable.slice(k))) {
                inClauseHead = true;
                clauseKind = "default";
                caseExprStart = -1;
                ternary = 0;
                k += 6;
                continue;
              }
            }
            if (ch === "?") {
              const nextCh = executable[k + 1];
              if (nextCh === "?") { k++; continue; }
              if (nextCh === "." && !/\d/.test(executable[k + 2] ?? "")) { k++; continue; }
              if (inClauseHead) ternary++;
            } else if (ch === ":") {
              if (inClauseHead) {
                if (ternary > 0) {
                  ternary--;
                } else {
                  if (k === colonPos) colonIsClause = true;
                  if (clauseKind === "case") caseClauses.push({ exprStart: caseExprStart, exprEnd: k });
                  inClauseHead = false;
                  clauseKind = "";
                  caseExprStart = -1;
                }
              }
            } else if (ch === ";") {
              inClauseHead = false;
              clauseKind = "";
              caseExprStart = -1;
              ternary = 0;
            }
          }
          if (!colonIsClause) return "not-switch";
          const disc = evalSafeSwitchLiteral(headOpen + 1, beforeBrace.length - 1);
          if (!disc.safe) return "invalid";
          for (const clause of caseClauses) {
            const ev = evalSafeSwitchLiteral(clause.exprStart, clause.exprEnd);
            if (!ev.safe) return "invalid";
            if (disc.known && ev.known && disc.value === ev.value) break;
          }
          return "valid";
        };
        const isFalsySafeTypeLiteral = expr => {
          let trimmed = expr.trim();
          while (trimmed.startsWith("(") && trimmed.endsWith(")")) {
            let depth = 0;
            let wrapsAll = true;
            for (let k = 0; k < trimmed.length - 1; k++) {
              if (trimmed[k] === "(") depth++;
              else if (trimmed[k] === ")" && --depth === 0) { wrapsAll = false; break; }
            }
            if (!wrapsAll || depth !== 1) break;
            trimmed = trimmed.slice(1, -1).trim();
          }
          if (trimmed === "false" || trimmed === "null") return true;
          if (/^void\s+/.test(trimmed)) return isSafeTypeLiteralExpr(trimmed.slice(4));
          const noSep = trimmed.replace(/_/g, "");
          if (/^[+-]?\s*(?:0[xX]0+|0[bB]0+|0[oO]0+|(?:0+(?:\.0*)?|\.0+)(?:[eE][+-]?\d+)?)$/.test(noSep)) return true;
          if (/^-?\s*0(?:[xX]0+|[bB]0+|[oO]0+)?n$/.test(noSep)) return true;
          return false;
        };
        const isSafeControlHeader = (keyword, header) => {
          if (keyword === "if") return isSafeTypeLiteralExpr(header);
          if (keyword === "while") return isFalsySafeTypeLiteral(header);
          if (keyword === "for") {
            const parts = [];
            let partStart = 0, p = 0, br = 0, bc = 0;
            for (let k = 0; k < header.length; k++) {
              const ch = header[k];
              if (ch === "(") p++;
              else if (ch === ")") p--;
              else if (ch === "[") br++;
              else if (ch === "]") br--;
              else if (ch === "{") bc++;
              else if (ch === "}") bc--;
              else if (ch === ";" && p === 0 && br === 0 && bc === 0) {
                parts.push(header.slice(partStart, k).trim());
                partStart = k + 1;
              }
            }
            parts.push(header.slice(partStart).trim());
            if (parts.length !== 3) return false;
            const [init, test] = parts;
            const initSafe = init === "" || isSafeTypeLiteralExpr(init) || (() => {
              const dm = /^(?:var|let|const)\s+[A-Za-z_$][\w$]*(?:\s*=\s*([\s\S]+))?$/.exec(init);
              return dm !== null && (dm[1] === undefined || isSafeTypeLiteralExpr(dm[1]));
            })();
            return initSafe && isFalsySafeTypeLiteral(test);
          }
          return false;
        };
        const validateDoWhileTail = stmtEnd => {
          if (stmtEnd < 0) return -1;
          const afterBody = executable.slice(stmtEnd);
          const whileMatch = /^\s*while\s*\(/.exec(afterBody);
          if (!whileMatch) return -1;
          const openIdx = stmtEnd + whileMatch[0].length - 1;
          let depth = 1;
          let closeIdx = -1;
          for (let k = openIdx + 1; k < executable.length; k++) {
            if (executable[k] === "(") depth++;
            else if (executable[k] === ")" && --depth === 0) { closeIdx = k; break; }
          }
          if (closeIdx < 0) return -1;
          const cond = executable.slice(openIdx + 1, closeIdx);
          if (!isSafeControlHeader("while", cond)) return -1;
          const afterWhile = executable.slice(closeIdx + 1);
          const semi = /^[ \t]*;/.exec(afterWhile);
          if (semi) return closeIdx + 1 + semi[0].length;
          if (/^[ \t]*(?:\}|\{|$|[\r\n](?!\s*[.,])|[A-Za-z_$])/.test(afterWhile)) {
            return closeIdx + 1;
          }
          return -1;
        };
        const findMatchingIfForElse = elsePos => {
          let paren = 0, bracket = 0, brace = 0;
          let scopeStart = 0;
          for (let k = elsePos - 1; k >= 0; k--) {
            const ch = executable[k];
            if (ch === ")") paren++;
            else if (ch === "(") { if (paren === 0) return null; paren--; }
            else if (ch === "]") bracket++;
            else if (ch === "[") { if (bracket === 0) return null; bracket--; }
            else if (ch === "}") brace++;
            else if (ch === "{") {
              if (brace === 0) { scopeStart = k + 1; break; }
              brace--;
            }
          }
          let p = 0, br = 0, bc = 0;
          for (let k = scopeStart; k < elsePos; k++) {
            const ch = executable[k];
            if (ch === "(") { p++; continue; }
            if (ch === ")") { if (p > 0) p--; continue; }
            if (ch === "[") { br++; continue; }
            if (ch === "]") { if (br > 0) br--; continue; }
            if (ch === "{") { bc++; continue; }
            if (ch === "}") { if (bc > 0) bc--; continue; }
            if (p !== 0 || br !== 0 || bc !== 0) continue;
            if (ch !== "i" || executable[k + 1] !== "f") continue;
            if (/[\p{ID_Continue}$]/u.test(executable[k - 1] ?? "") || /\.\s*$/.test(executable.slice(scopeStart, k))) continue;
            const head = /^if(?![\p{ID_Continue}$])\s*\(/u.exec(executable.slice(k));
            if (!head) continue;
            const condOpen = k + head[0].length - 1;
            const condClose = findMatchingClose(executable, condOpen, "(", ")");
            if (condClose < 0 || condClose >= elsePos) continue;
            const thenEnd = findStatementEnd(executable, condClose + 1);
            if (thenEnd <= elsePos && executable.slice(thenEnd, elsePos).trim() === "") {
              return { start: k, condOpen, condClose };
            }
          }
          return null;
        };
        const isDeclKwStart = kwPos => {
          if (/\.\s*$/.test(executable.slice(0, kwPos))) return false;
          const rawBeforeKw = executable.slice(0, kwPos);
          const beforeKw = rawBeforeKw.trimEnd();
          if (beforeKw === "" || beforeKw.endsWith(";")) return true;
          if (beforeKw.endsWith("{")) return isOpenBlockBrace(beforeKw.length - 1);
          if (beforeKw.endsWith("}")) {
            return isStatementBlockBrace(openerOf(beforeKw.length - 1)) || /[\r\n\u2028\u2029]/.test(rawBeforeKw.slice(beforeKw.length));
          }
          if (/(?<![\p{ID_Continue}$.])(?:export|else|do)$/u.test(beforeKw) && !/\.\s*$/.test(beforeKw.replace(/(?:export|else|do)$/, ""))) {
            return true;
          }
          if (beforeKw.endsWith(":")) {
            const sw = checkSwitchClauseColon(beforeKw.length - 1);
            if (sw !== "not-switch") return sw === "valid";
            const lm = /(?<![\w$.])([A-Za-z_$][\w$]*)\s*:$/.exec(beforeKw);
            return lm !== null && lm[1] !== "default";
          }
          if (beforeKw.endsWith(")")) {
            const op = openerOf(beforeKw.length - 1);
            if (op >= 0 && /(?<![\p{ID_Continue}$.])(?:if|for(?:\s+await)?|while|with)$/u.test(executable.slice(0, op).trimEnd())) {
              return true;
            }
          }
          if (/[\r\n\u2028\u2029]/.test(rawBeforeKw.slice(beforeKw.length))) {
            return !/(?:(?<!\+)\+|(?<!-)-|[([,?=+\-*/%&|^!~<>:.]|(?<![\p{ID_Continue}$.])(?:typeof|void|delete|in|instanceof|new|await|yield))$/u.test(beforeKw);
          }
          return false;
        };
        const endsWithUninitializedDecl = pref => {
          const tailIdMatch = /(?:[\p{ID_Start}$_]|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\})(?:[\p{ID_Continue}$\u200C\u200D]|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\})*$/u.exec(pref);
          if (!tailIdMatch) return false;
          const tailId = tailIdMatch[0];
          if (/^(?:var|const|return|throw|else|do|in|instanceof|typeof|void|delete|new|function|class|if|for|while|with|switch|try|catch|finally|import|export|default|case|this|super|true|false|null|break|continue|debugger)$/.test(tailId)) {
            return false;
          }
          const idStart = tailIdMatch.index;
          if (idStart === 0 || /[\p{ID_Continue}$]/u.test(pref[idStart - 1])) return false;
          const beforeId = pref.slice(0, idStart).trimEnd();
          if (beforeId.endsWith(".")) return false;
          const directKw = /(?<![\p{ID_Continue}$.])(var|let)$/u.exec(beforeId);
          if (directKw) {
            if (directKw[1] === "let" && tailId === "let") return false;
            return isDeclKwStart(directKw.index);
          }
          if (!beforeId.endsWith(",")) return false;
          const commaIdx = beforeId.length - 1;
          let p = 0, br = 0, bc = 0;
          let regionStart = 0;
          for (let k = commaIdx - 1; k >= 0; k--) {
            const ch = pref[k];
            if (ch === ")") p++;
            else if (ch === "(") { if (p === 0) { regionStart = k + 1; break; } p--; }
            else if (ch === "]") br++;
            else if (ch === "[") { if (br === 0) { regionStart = k + 1; break; } br--; }
            else if (ch === "}") bc++;
            else if (ch === "{") { if (bc === 0) { regionStart = k + 1; break; } bc--; }
            else if (ch === ";" && p === 0 && br === 0 && bc === 0) { regionStart = k + 1; break; }
          }
          let candidateKw = null;
          p = 0; br = 0; bc = 0;
          for (let k = regionStart; k < commaIdx; k++) {
            const ch = pref[k];
            if (ch === "(") { p++; continue; }
            if (ch === ")") { if (p > 0) p--; continue; }
            if (ch === "[") { br++; continue; }
            if (ch === "]") { if (br > 0) br--; continue; }
            if (ch === "{") { bc++; continue; }
            if (ch === "}") { if (bc > 0) bc--; continue; }
            if (p !== 0 || br !== 0 || bc !== 0) continue;
            if ((ch === "v" || ch === "l") && !/[\p{ID_Continue}$.]/u.test(pref[k - 1] ?? "")) {
              const kwM = /^(var|let)(?![\p{ID_Continue}$])/u.exec(pref.slice(k));
              if (kwM && isDeclKwStart(k)) {
                candidateKw = { kind: kwM[1], start: k, after: k + kwM[0].length };
                k += kwM[0].length - 1;
              }
            }
          }
          if (!candidateKw) return false;
          if (candidateKw.kind === "let" && tailId === "let") return false;
          p = 0; br = 0; bc = 0;
          let sawDeclToken = false;
          for (let k = candidateKw.after; k < commaIdx; k++) {
            const ch = pref[k];
            if (ch === "(") { p++; sawDeclToken = true; }
            else if (ch === ")") { if (p === 0) return false; p--; }
            else if (ch === "[") { br++; sawDeclToken = true; }
            else if (ch === "]") { if (br === 0) return false; br--; }
            else if (ch === "{") { bc++; sawDeclToken = true; }
            else if (ch === "}") { if (bc === 0) return false; bc--; }
            else if (p === 0 && br === 0 && bc === 0) {
              if (ch === ";") return false;
              if ((ch === "\r" || ch === "\n" || ch === "\u2028" || ch === "\u2029") && sawDeclToken) {
                const beforeNl = pref.slice(candidateKw.after, k).trimEnd();
                const afterNl = pref.slice(k + 1, commaIdx + 1);
                const endsWithCont =
                  /(?:(?<!\+)\+|(?<!-)-|[*/%<>=&|^?:!~.,]|(?<![\p{ID_Continue}$.])(?:in|instanceof|typeof|void|delete|new|await))$/u.test(beforeNl);
                const nextCont = /^\s*(?:[([`.*\/%<>=&|^?:,]|!=|\+(?!\+)|-(?!-)|\b(?:in|instanceof)\b)/.test(afterNl);
                if (!endsWithCont && !nextCont) return false;
              } else if (!/\s/.test(ch)) {
                sawDeclToken = true;
              }
            }
          }
          return p === 0 && br === 0 && bc === 0 && sawDeclToken;
        };
        const isStatementStart = (pos, requireBlockBrace = false, stmtEnd = -1) => {
          const rawBefore = executable.slice(0, pos);
          const prefix = rawBefore.trimEnd();
          if (prefix === "" || prefix.endsWith(";")) return true;
          if (prefix.endsWith("{")) return !requireBlockBrace || isOpenBlockBrace(prefix.length - 1);
          const hasLineBreakAfterPrefix = /[\r\n\u2028\u2029]/.test(rawBefore.slice(prefix.length));
          const elseMatch = /(?<![\w$.])else$/.exec(prefix);
          if (elseMatch && !/\.\s*$/.test(executable.slice(0, elseMatch.index))) {
            const matchedIf = findMatchingIfForElse(elseMatch.index);
            if (!matchedIf) return false;
            if (!isSafeControlHeader("if", executable.slice(matchedIf.condOpen + 1, matchedIf.condClose))) return false;
            const beforeIf = executable.slice(0, matchedIf.start).trimEnd();
            if (/(?<![\w$.])(?:do|else)$/.test(beforeIf) || beforeIf.endsWith(":")) {
              return isStatementStart(matchedIf.start, true, stmtEnd);
            }
            if (beforeIf.endsWith(")")) {
              const outerOpen = openerOf(beforeIf.length - 1);
              if (outerOpen >= 0 && /(?<![\w$.])(?:if|for|while)$/.test(executable.slice(0, outerOpen).trimEnd())) {
                return isStatementStart(matchedIf.start, true, stmtEnd);
              }
            }
            return true;
          }
          const doMatch = /(?<![\w$.])do$/.exec(prefix);
          if (doMatch && !/\.\s*$/.test(executable.slice(0, doMatch.index))) {
            const doEnd = validateDoWhileTail(stmtEnd);
            if (doEnd < 0) return false;
            const beforeDo = executable.slice(0, doMatch.index).trimEnd();
            if (/(?<![\w$.])(?:do|else)$/.test(beforeDo) || beforeDo.endsWith(":")) {
              return isStatementStart(doMatch.index, true, doEnd);
            }
            if (beforeDo.endsWith(")")) {
              const outerOpen = openerOf(beforeDo.length - 1);
              if (outerOpen >= 0 && /(?<![\w$.])(?:if|for|while)$/.test(executable.slice(0, outerOpen).trimEnd())) {
                return isStatementStart(doMatch.index, true, doEnd);
              }
            }
            return true;
          }
          if (prefix.endsWith(":")) {
            const switchStatus = checkSwitchClauseColon(prefix.length - 1);
            if (switchStatus !== "not-switch") return switchStatus === "valid";
            const labelMatch = /(?<![\w$.])([A-Za-z_$][\w$]*)\s*:$/.exec(prefix);
            return labelMatch !== null && labelMatch[1] !== "default" && isStatementStart(labelMatch.index, true, stmtEnd);
          }
          if (prefix.endsWith(")")) {
            const condOpen = openerOf(prefix.length - 1);
            if (condOpen < 0) return false;
            const headMatch = /(?<![\w$.])(if|for|while)$/.exec(executable.slice(0, condOpen).trimEnd());
            if (!headMatch) return false;
            if (!isSafeControlHeader(headMatch[1], executable.slice(condOpen + 1, prefix.length - 1))) return false;
            const beforeHead = executable.slice(0, headMatch.index).trimEnd();
            if (/(?<![\w$.])(?:do|else)$/.test(beforeHead) || beforeHead.endsWith(":")) {
              return isStatementStart(headMatch.index, true, stmtEnd);
            }
            if (beforeHead.endsWith(")")) {
              const outerOpen = openerOf(beforeHead.length - 1);
              if (outerOpen >= 0 && /(?<![\w$.])(?:if|for|while)$/.test(executable.slice(0, outerOpen).trimEnd())) {
                return isStatementStart(headMatch.index, true, stmtEnd);
              }
            }
            return true;
          }
          if (prefix.endsWith("}")) return isStatementBlockBrace(openerOf(prefix.length - 1));
          if (hasLineBreakAfterPrefix && endsWithUninitializedDecl(prefix)) return true;
          return false;
        };
        if (!isStatementStart(groupStart, false, bodyEnd)) return false;
      }
      return args.every(arg => isSafeTypeLiteralExpr(executable.slice(arg.start, arg.end)));
    };
    if (matchExecutableEdits(scriptEdits).some(edit =>
      mayBeScriptContainer(edit[1], edit.index) ||
      (writeCanPrecedeRead(edit.index) && mayBeSelectedScript(edit[1], edit.index))
    ) ||
      allTypeEdits.some(edit => {
        if (!mayBeCardScript(edit[1], edit.index)) return false;
        const precedesQuery = editCanPrecedeTarget(edit.index, scriptQueryAt);
        if (precedesQuery && usesTypedScriptQuery && !isNonTypeLiteralAttrEdit(edit)) return true;
        if (precedesQuery || writeCanPrecedeRead(edit.index) || editCanPrecedeTarget(edit.index, before)) return !typeEditCompletesNormally(edit);
        return false;
      }) ||
      allOwnerEdits.some(edit =>
        mayBeScriptContainer(edit[1], edit.index, isSvgOnlyEdit(edit)) ||
        (writeCanPrecedeRead(edit.index) && mayBeSelectedScript(edit[1], edit.index))
      ) ||
      allWrapperAppendEdits.some(edit =>
        mayBeCardOwner(edit[1])
          ? !isSafeFreshAppend(edit)
          : mayBeScriptContainer(edit[1], edit.index) || (extractCallArgs(edit) ?? []).some(arg => mayBeCardScript(arg, edit.index))
      )) return false;
    return { base: usesValidatedDedent ? dedentedPayload : payload, certifiedLoopOpen };
  };
  // Verify that `mermaid` resolves to the page's global renderer rather than a locally
  // declared, assigned, shadowed, or foreign-object property binding.
  const isUnshadowedGlobalBinding = name => {
    const esc = name.replace(/\$/g, "\\$");
    const shadowRe = new RegExp(
      String.raw`\b(?:function|class)\s+${esc}(?![\w$])|\b(?:function\b[^()]*|catch)\s*\([^()]*\b${esc}(?![\w$])|\([^()]*\b${esc}(?![\w$])[^()]*\)\s*=>|\b${esc}\s*=>|\bimport\b[^;\n]*\b${esc}(?![\w$])`
    );
    const hasVarDeclShadow = Array.from(matchDeclarationKeywords(executable, false))
      .filter(kw => kw[1] === "var" || kw[1] === "let" || kw[1] === "const")
      .some(kw => {
        const inFor = /(?<![\w$.])for(?:\s+await)?\s*\(\s*$/.test(executable.slice(0, kw.index));
        return collectDeclaredBindings(executable, kw.index + kw[0].length, inFor).some(b => b.name === name);
      });
    if (shadowRe.test(executable) || hasVarDeclShadow || writeIndexes(name).size > 0) return false;
    const globalAssignRe = new RegExp(
      String.raw`(?<![\w$.])(?:window|globalThis|self)\s*(?:\.\s*${esc}(?![\w$])|\[\s*(['"])${esc}\1\s*\])(?:\s*\))*\s*(?:(?:\*\*|&&|\|\||\?\?|<<|>>>?|[-+*/%&|^])?=(?!=|>)|\+\+|--)`,
      "g"
    );
    for (const m of literalSource.matchAll(globalAssignRe)) {
      if (executable[m.index] === literalSource[m.index]) return false;
    }
    const globalPrefixRe = new RegExp(
      String.raw`(?:\+\+|--)\s*(?:\(\s*)*(?:window|globalThis|self)\s*(?:\.\s*${esc}(?![\w$])|\[\s*(['"])${esc}\1\s*\])`,
      "g"
    );
    for (const m of literalSource.matchAll(globalPrefixRe)) {
      if (executable[m.index] === literalSource[m.index]) return false;
    }
    return true;
  };
  const reflectPathAt = pos => {
    const path = [];
    for (let k = 0; k < pos; k++) {
      if (executable[k] === "{") path.push(k);
      else if (executable[k] === "}") path.pop();
    }
    return path;
  };
  const isPathPrefixLocal = (prefix, full) =>
    prefix.length <= full.length && prefix.every((b, idx) => full[idx] === b);
  const unwrapTargetParens = slice => {
    let s = slice.trim();
    while (s.startsWith("(") && s.endsWith(")")) {
      let d = 0;
      let wrapsAll = true;
      for (let k = 0; k < s.length - 1; k++) {
        if (s[k] === "(") d++;
        else if (s[k] === ")" && --d === 0) { wrapsAll = false; break; }
      }
      if (!wrapsAll || d !== 1) break;
      s = s.slice(1, -1).trim();
    }
    return s;
  };
  let unrelatedFnsCache = null;
  let unrelatedScopesCache = null;
  let unrelatedVisibilityCache = null;
  const getUnrelatedFns = () => {
    if (unrelatedFnsCache === null) unrelatedFnsCache = functionBodies(executable, codeDelimiters);
    return unrelatedFnsCache;
  };
  const getUnrelatedScopes = () => {
    if (unrelatedScopesCache === null) {
      unrelatedScopesCache = callableScopes(executable, getUnrelatedFns(), codeDelimiters);
    }
    return unrelatedScopesCache;
  };
  const getUnrelatedVisibility = () => {
    if (unrelatedVisibilityCache === null) {
      unrelatedVisibilityCache = createIsBindingVisibleAt(
        executable,
        getUnrelatedFns(),
        reflectPathAt,
        isPathPrefixLocal,
        getUnrelatedScopes(),
        codeDelimiters
      );
    }
    return unrelatedVisibilityCache;
  };
  // Where a binding may be used through its name. Includes members, strings, `eval` and computed keys of the global
  // object, since an extra position only leaves a proof unresolved.
  const mentionsOf = binding => {
    const name = binding.replace(/\$/g, "\\$");
    const mentions = [
      ...literalSource.matchAll(new RegExp(`(?<!${IDENT_CONT})${name}(?!${IDENT_CONT})`, "gu")),
      ...evalReferences(executable, rawSource, getUnrelatedScopes(), !selectedScript.classic, selectedScript.segments),
      ...executable.matchAll(/(?<![\p{ID_Continue}$.])(?:window|globalThis|self)\s*(?:\?\.\s*)?\[(?!\s*(['"\x60])\s*\1\s*\])/gu),
      // Template bodies are masked in both views; inside another string or a comment the quote itself is masked.
      ...Array.from(rawSource.matchAll(new RegExp(`(['"\x60])${name}\\1`, "gu"))).filter(m => executable[m.index] === m[1]),
    ];
    return mentions.map(m => m.index);
  };
  // Where a callable can be activated: every mention of its name, or the place that creates it when it has none.
  const callableActivations = fn => {
    // The scan for scopes starts a function with a non-ASCII name or patterned parameters at its `(`.
    const isKeywordStart = /^function(?![\p{ID_Continue}$])/u.test(executable.slice(fn.start, fn.start + 10));
    const head = executable.slice(0, isKeywordStart ? executable.indexOf("(", fn.start) : fn.start);
    const declared = /(?<![\p{ID_Continue}$.])function(?:\s*\*)?\s+([\p{ID_Continue}$\u200C\u200D]+)\s*$/du.exec(head);
    const bound = /(?<![\p{ID_Continue}$.])(?:const|let|var)\s+([\p{ID_Continue}$\u200C\u200D]+)\s*=\s*(?:async\s*)?(function(?:\s*\*)?\s*[\p{ID_Continue}$\u200C\u200D]*\s*)?$/du.exec(head);
    // `const v = (1)` followed by a block on the next line looks the same without its `function` or `=>`.
    const isBoundFunction = bound && (bound[2] || /=>\s*$/.test(executable.slice(fn.start, fn.body)));
    let named = null;
    if (declared && isDeclarationPosition(executable, declared.index)) named = declared;
    // `const value = function () {}()` runs where it is created.
    else if (isBoundFunction && !/^\s*(?:[(.[\x60]|\?\.)/.test(executable.slice(fn.end))) named = bound;
    return named ? mentionsOf(named[1]).filter(at => at !== named.indices[1][0]) : [fn.start];
  };
  // Positions at which the code at `pos` may start running, seen from the callable that contains `target`: a use
  // inside a function runs where that function is activated. Empty when nothing activates it.
  const activationSites = (pos, target) => {
    const sites = [];
    const seen = new Set();
    const queue = [pos];
    for (const at of queue) {
      const fn = getUnrelatedScopes().filter(f => f.start < at && at < f.end && !(f.start < target && target < f.end)).at(-1);
      if (!fn) sites.push(at);
      else if (!seen.has(fn)) {
        seen.add(fn);
        queue.push(...callableActivations(fn));
      }
    }
    return sites;
  };
  // The control keyword whose head (`if (…)`, `else`) ends right before `pos`.
  const controlKeywordBefore = pos => {
    const before = executable.slice(0, pos).trimEnd();
    const open = codeDelimiters.parenOpen.get(before.length - 1);
    return /(?<![\p{ID_Continue}$.])(?:if|for(?:\s+await)?|while|with|switch|else)$/u
      .exec(open === undefined ? before : before.slice(0, open).trimEnd())?.[0];
  };
  // The blocks around the scope of a declaration: a `var` belongs to its function.
  const scopePathOf = (kind, kwIndex) => {
    const path = reflectPathAt(kwIndex);
    if (kind !== "var") return path;
    const encFn = getUnrelatedScopes().filter(f => f.body < kwIndex && kwIndex < f.end).at(-1);
    return encFn ? path.slice(0, path.indexOf(encFn.body) + 1) : [];
  };
  // End of the declarator that holds `namePos`, or of the whole class declaration.
  const declaratorEnd = (kwIndex, namePos) => {
    const statementEnd = findStatementEnd(executable, kwIndex);
    if (executable.startsWith("class", kwIndex)) return statementEnd;
    const { parenClose, bracketClose, braceClose } = codeDelimiters;
    for (let k = kwIndex; k < statementEnd; k++) {
      k = parenClose.get(k) ?? bracketClose.get(k) ?? braceClose.get(k) ?? k;
      if (executable[k] === "," && k > namePos) return k;
    }
    return statementEnd;
  };
  // Whether the initializer ending at `initEnd` has run whenever the code at `refPos` does: a `var` may sit in a branch
  // that is skipped, a `switch` may enter at a later clause, and a function may be called before the declaration.
  const isInitializedWhenRun = ({ kind, kwIndex }, initEnd, refPos) => {
    const path = reflectPathAt(kwIndex);
    if (kind === "var" &&
        (controlKeywordBefore(kwIndex) !== undefined || !isPathPrefixLocal(path, reflectPathAt(refPos)))) return false;
    const inSwitch = path.length > 0 && controlKeywordBefore(path.at(-1)) === "switch";
    return activationSites(refPos, kwIndex).every(site =>
      site >= initEnd &&
      !(inSwitch && /(?<![\p{ID_Continue}$.])(?:case|default)(?![\p{ID_Continue}$])/u.test(executable.slice(initEnd, site))));
  };
  const isProvenUnrelatedTarget = (expr, refPos, seen = new Set(), opts = {}) => {
    const { allowObjectCreate = true, disallowSetters = false, plainObjectOnly = false } = opts;
    const target = unwrapTargetParens(expr);
    if (target === "" || target.startsWith("...")) return false;
    if (target.startsWith("{") && target.endsWith("}") && findMatchingClose(target, 0, "{", "}") === target.length - 1) {
      if (disallowSetters && /(?<![\p{ID_Continue}$.])(?:set|__proto__)(?![\p{ID_Continue}$])/u.test(target)) return false;
      return !(plainObjectOnly && /(?<![\p{ID_Continue}$.])get(?![\p{ID_Continue}$])/u.test(target));
    }
    // Writing the `length` of an array can throw.
    if (plainObjectOnly && target.startsWith("[")) return false;
    if (target.startsWith("[") && target.endsWith("]") && findMatchingClose(target, 0, "[", "]") === target.length - 1) {
      return true;
    }
    if (/^Object\s*\.\s*create\s*\(\s*null\s*\)$/.test(target)) {
      return allowObjectCreate && isUnwrittenObjectCreate();
    }
    if (!/^[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*$/u.test(target) || seen.has(target) || seen.size >= MAX_ALIAS_PROOF_DEPTH) return false;
    if (/^(?:document|(?:HTML)?Document|Node|EventTarget|Object|Function|window|globalThis|self)$/.test(target)) return false;
    const targetId = `(?<!${IDENT_CONT})${target.replace(/\$/g, "\\$")}(?!${IDENT_CONT})`;
    const shadowRe = new RegExp(
      String.raw`\b(?:function|class)\s+${targetId}|\b(?:function\b[^()]*|catch)\s*\([^()]*${targetId}|\([^()]*${targetId}[^()]*\)\s*=>|${targetId}\s*=>|\bimport\b[^;\n]*${targetId}`,
      "u"
    );
    if (shadowRe.test(executable)) return false;
    const decls = [];
    for (const kw of matchDeclarationKeywords(executable, false)) {
      const kind = kw[1];
      if (kind !== "var" && kind !== "let" && kind !== "const") continue;
      const inFor = /(?<![\w$.])for(?:\s+await)?\s*\(\s*$/.test(executable.slice(0, kw.index));
      for (const b of collectDeclaredBindings(executable, kw.index + kw[0].length, inFor)) {
        if (b.name === target) decls.push({ kind, kwIndex: kw.index, namePos: b.pos, inFor, inPattern: b.inPattern });
      }
    }
    if (decls.length !== 1 || decls[0].inFor || decls[0].inPattern) return false;
    const decl = decls[0];
    const reflectScopes = getUnrelatedScopes();
    const canAliasGlobal = decl.kind === "var" && !reflectScopes.some(f => f.body < decl.kwIndex && decl.kwIndex < f.end);
    if (Array.from(writeIndexes(target, canAliasGlobal)).some(w => w !== decl.namePos)) return false;
    const declPath = scopePathOf(decl.kind, decl.kwIndex);
    if (!isPathPrefixLocal(declPath, reflectPathAt(refPos))) return false;
    if (!getUnrelatedVisibility()(target, decl.namePos, declPath, refPos)) return false;
    if (evalCanRebind({
      executable, rawSource, kind: decl.kind, declIndex: decl.kwIndex, declPath,
      refIndex: refPos, scopes: reflectScopes, blockPathAt: reflectPathAt, isModule: !selectedScript.classic, segments: selectedScript.segments,
    })) return false;
    const eqMatch = /^\s*=(?![=>])/.exec(executable.slice(decl.namePos + target.length));
    if (!eqMatch) return false;
    const rhsStart = decl.namePos + target.length + eqMatch[0].length;
    let rhsEnd = rhsStart;
    let depth = 0;
    for (; rhsEnd < executable.length; rhsEnd++) {
      const ch = executable[rhsEnd];
      if (ch === "(" || ch === "[" || ch === "{") depth++;
      else if (ch === ")" || ch === "]" || ch === "}") {
        if (depth === 0) break;
        depth--;
      } else if (depth === 0 && (ch === ";" || ch === ",")) {
        break;
      } else if (depth === 0 && (ch === "\r" || ch === "\n")) {
        if (executable.slice(rhsStart, rhsEnd).trim() === "") continue;
        if (/^\s*(?:[([`.*\/%<>=&|^?:]|!=|\+(?!\+)|-(?!-)|\b(?:in|instanceof)\b)/.test(executable.slice(rhsEnd + 1))) continue;
        break;
      }
    }
    if (!isInitializedWhenRun(decl, rhsEnd, refPos)) return false;
    let rhsRefPos = rhsStart;
    while (rhsRefPos < rhsEnd && /\s/.test(executable[rhsRefPos])) rhsRefPos++;
    if (plainObjectOnly && seen.size > 0) return false;
    const nextSeen = new Set(seen);
    nextSeen.add(target);
    return isProvenUnrelatedTarget(executable.slice(rhsStart, rhsEnd), rhsRefPos, nextSeen, opts);
  };
  const extractReceiverExprBefore = memberStart => {
    let end = memberStart - 1;
    while (end >= 0 && /\s/.test(executable[end])) end--;
    if (end >= 0 && executable[end] === ".") {
      if (end >= 1 && executable[end - 1] === "?") {
        end -= 2;
        while (end >= 0 && /\s/.test(executable[end])) end--;
      } else {
        return null;
      }
    } else if (end >= 0 && executable[end] === "?") {
      end--;
      while (end >= 0 && /\s/.test(executable[end])) end--;
    }
    if (end < 0) return null;
    const isNonGroupingPrefix = openPos => {
      const before = executable.slice(0, openPos).trimEnd();
      if (/[.\]]$/.test(before)) return true;
      const word = /(?<![\p{ID_Continue}$])[\p{ID_Continue}$]+$/u.exec(before);
      if (word && (/\.\s*$/.test(before.slice(0, word.index)) ||
          !/^(?:return|throw|case|default|else|do|typeof|void|delete|in|of|instanceof|await|yield)$/.test(word[0]))) {
        return true;
      }
      if (before.endsWith(")")) {
        const headOpen = codeDelimiters.parenOpen.get(before.length - 1) ?? findMatchingOpenParen(executable, before.length - 1);
        if (!/(?<![\p{ID_Continue}$.])(?:if|while|for(?:\s+await)?|with)$/u.test(executable.slice(0, Math.max(headOpen, 0)).trimEnd())) {
          return true;
        }
      }
      return false;
    };
    let boundStart = 0;
    while (end >= boundStart && executable[end] === ")") {
      const open = codeDelimiters.parenOpen.get(end) ?? findMatchingOpenParen(executable, end);
      if (open < boundStart) return null;
      const beforeOpen = executable.slice(boundStart, open).trimEnd();
      const objCreateMatch = /(?<![\w$.])Object\s*\.\s*create$/.exec(beforeOpen);
      if (objCreateMatch) {
        const objStart = boundStart + objCreateMatch.index;
        if (boundStart > 0 && executable.slice(boundStart, objStart).trim() !== "") return null;
        let prev = objStart - 1;
        while (prev >= 0 && /\s/.test(executable[prev])) prev--;
        if (prev >= 0 && executable[prev] === ".") return null;
        const expr = executable.slice(objStart, end + 1);
        return /^Object\s*\.\s*create\s*\(\s*null\s*\)$/.test(expr) ? { expr, pos: objStart } : null;
      }
      if (isNonGroupingPrefix(open)) return null;
      boundStart = open + 1;
      end--;
      while (end >= boundStart && /\s/.test(executable[end])) end--;
    }
    if (end < boundStart) return null;
    const lastCh = executable[end];
    if (lastCh === "}") {
      let depth = 0;
      let open = -1;
      for (let k = end; k >= boundStart; k--) {
        if (executable[k] === "}") depth++;
        else if (executable[k] === "{" && --depth === 0) { open = k; break; }
      }
      if (open < boundStart) return null;
      if (boundStart > 0 && executable.slice(boundStart, open).trim() !== "") return null;
      const beforeBrace = executable.slice(0, open).trimEnd();
      if (beforeBrace !== "" && !/[([,=?&|+\-*/%^!~<>:;{]$/.test(beforeBrace) &&
          !/(?<![\p{ID_Continue}$.])(?:return|throw|yield|await|typeof|void|delete|in|of|instanceof|export\s+default)$/u.test(beforeBrace)) {
        return null;
      }
      return { expr: executable.slice(open, end + 1), pos: open };
    }
    if (lastCh === "]") {
      const open = codeDelimiters.bracketOpen.get(end) ?? -1;
      if (open < boundStart) return null;
      if (boundStart > 0 && executable.slice(boundStart, open).trim() !== "") return null;
      if (isNonGroupingPrefix(open)) return null;
      return { expr: executable.slice(open, end + 1), pos: open };
    }
    const identStart = identifierRunStart(executable, end);
    if (identStart <= end) {
      const start = Math.max(identStart, boundStart);
      const beforeIdent = executable.slice(boundStart, start).trimEnd();
      if (beforeIdent !== "") {
        if (boundStart > 0) return null;
        if (beforeIdent.endsWith(".")) return null;
        if (/(?<![\p{ID_Continue}$.])new$/u.test(beforeIdent)) return null;
      }
      const expr = executable.slice(start, end + 1);
      if (!/^[\p{ID_Start}$_]/u.test(expr)) return null;
      return { expr, pos: start };
    }
    return null;
  };
  const isProvenUnrelatedReceiver = (memberStart, opts) => {
    const receiver = extractReceiverExprBefore(memberStart);
    if (!receiver) return false;
    return isProvenUnrelatedTarget(receiver.expr, receiver.pos, new Set(), opts);
  };
  let codeBracketPairsCache = null;
  const getCodeBracketPairs = () => {
    if (codeBracketPairsCache === null) codeBracketPairsCache = collectBracketPairsWithPrevToken(executable);
    return codeBracketPairsCache;
  };
  let targetScanIndexCache = null;
  const getTargetScanIndex = () => {
    if (targetScanIndexCache !== null) return targetScanIndexCache;
    const len = executable.length;
    const enclosingOpen = new Int32Array(len);
    const prevNonWs = new Int32Array(len);
    const prevLevelSemi = new Int32Array(len);
    const prevLevelComma = new Int32Array(len);
    const prevLevelAssign = new Int32Array(len);
    const parentOpen = new Map();
    const closeOf = new Map();
    const forHeaderKwIdx = new Map();
    const stack = [];
    let lastNonWs = -1;
    let topSemi = -1;
    let topComma = -1;
    let topAssign = -1;
    for (let idx = 0; idx < len; idx++) {
      const top = stack.length > 0 ? stack[stack.length - 1] : null;
      enclosingOpen[idx] = top ? top.open : -1;
      prevLevelSemi[idx] = top ? top.semi : topSemi;
      prevLevelComma[idx] = top ? top.comma : topComma;
      prevLevelAssign[idx] = top ? top.assign : topAssign;
      prevNonWs[idx] = lastNonWs;
      const ch = executable[idx];
      if (!/\s/.test(ch)) lastNonWs = idx;
      if (ch === "(" || ch === "[" || ch === "{") {
        parentOpen.set(idx, top ? top.open : -1);
        stack.push({ open: idx, semi: -1, comma: -1, assign: -1 });
      } else if (ch === ")" || ch === "]" || ch === "}") {
        if (stack.length > 0) closeOf.set(stack.pop().open, idx);
      } else if (ch === ";") {
        if (top) top.semi = idx;
        else topSemi = idx;
      } else if (ch === ",") {
        if (top) top.comma = idx;
        else topComma = idx;
      } else if (
        ch === "=" &&
        executable[idx + 1] !== "=" &&
        executable[idx + 1] !== ">" &&
        executable[idx - 1] !== "=" &&
        executable[idx - 1] !== "!" &&
        executable[idx - 1] !== "<" &&
        executable[idx - 1] !== ">"
      ) {
        if (top) top.assign = idx;
        else topAssign = idx;
      }
    }
    targetScanIndexCache = {
      enclosingOpen,
      prevNonWs,
      prevLevelSemi,
      prevLevelComma,
      prevLevelAssign,
      parentOpen,
      closeOf,
      forHeaderKwIdx,
    };
    return targetScanIndexCache;
  };
  const findMemberChainStart = openBracket => {
    let pos = openBracket;
    while (pos > 0) {
      let p = pos - 1;
      while (p >= 0 && /\s/.test(executable[p])) p--;
      if (p < 0) break;
      if (executable[p] === "." && p >= 1 && executable[p - 1] === "?") {
        p -= 2;
        while (p >= 0 && /\s/.test(executable[p])) p--;
        if (p < 0) break;
      }
      const ch = executable[p];
      if (ch === ")") {
        const open = codeDelimiters.parenOpen.get(p) ?? findMatchingOpenParen(executable, p);
        if (open < 0) break;
        pos = open;
        let before = open - 1;
        while (before >= 0 && /\s/.test(executable[before])) before--;
        if (before >= 0 && (executable[before] === "]" || executable[before] === ")")) {
          if (executable[before] === ")") {
            const hOpen = codeDelimiters.parenOpen.get(before) ?? -1;
            if (hOpen >= 0 && /(?<![\p{ID_Continue}$.])(?:if|while|for(?:\s+await)?|with)$/u.test(executable.slice(0, hOpen).trimEnd())) {
              break;
            }
          }
          continue;
        }
        const ws = before >= 0 ? identifierRunStart(executable, before) : before + 1;
        if (ws <= before) {
          const w = executable.slice(ws, before + 1);
          let bw = ws - 1;
          while (bw >= 0 && /\s/.test(executable[bw])) bw--;
          const afterDot = bw >= 0 && executable[bw] === ".";
          if (!afterDot && /^(?:return|throw|case|default|else|do|typeof|void|delete|in|of|instanceof|new|await|yield)$/.test(w)) {
            break;
          }
          continue;
        }
        break;
      }
      if (ch === "]") {
        const open = codeDelimiters.bracketOpen.get(p) ?? -1;
        if (open < 0) break;
        pos = open;
        let before = open - 1;
        while (before >= 0 && /\s/.test(executable[before])) before--;
        if (before >= 0 && (/[)\]]/.test(executable[before]) || identifierRunStart(executable, before) <= before)) continue;
        break;
      }
      if (ch === "}") {
        let depth = 0;
        let open = -1;
        for (let k = p; k >= 0; k--) {
          if (executable[k] === "}") depth++;
          else if (executable[k] === "{" && --depth === 0) { open = k; break; }
        }
        if (open >= 0) pos = open;
        break;
      }
      const s = identifierRunStart(executable, p);
      if (s <= p) {
        pos = s;
        let before = s - 1;
        while (before >= 0 && /\s/.test(executable[before])) before--;
        if (before >= 0 && executable[before] === ".") {
          pos = before;
          if (before >= 1 && executable[before - 1] === "?") pos = before - 1;
          continue;
        }
        break;
      }
      break;
    }
    return pos;
  };
  const hasDirectPropertyMutation = (propName, receiverCheck = null) => {
    const esc = propName.replace(/\$/g, "\\$");
    // `if (doc.createElement) ++n` and `doc.createElement\n++n` read the member and update the next target.
    const updatesNextTarget = m =>
      /(?:\+\+|--)$/.test(m[0]) && !isPostfixUpdateOp(executable, m.index + m[0].length - 2);
    const propWriteRe = new RegExp(
      String.raw`(?:\.\s*${esc}(?!${IDENT_CONT})|\[\s*(['"])${esc}\1\s*\])(?:\s*\))*\s*(?:(?:\*\*|&&|\|\||\?\?|<<|>>>?|[\-+*/%&|^])?=(?!=|>)|\+\+|--)`,
      "gu"
    );
    for (const m of literalSource.matchAll(propWriteRe)) {
      if (updatesNextTarget(m)) continue;
      if (executable[m.index] === literalSource[m.index] && !receiverCheck?.(m.index)) return true;
    }
    const templatePropWriteRe = /\[\s*(\x60[ \t\r\n]*\x60)\s*\](?:\s*\))*\s*(?:(?:\*\*|&&|\|\||\?\?|<<|>>>?|[-+*/%&|^])?=(?!=|>)|\+\+|--)/g;
    for (const m of executable.matchAll(templatePropWriteRe)) {
      if (updatesNextTarget(m)) continue;
      const keyStart = m.index + m[0].indexOf("`");
      const decoded = decodeStaticStringKey(rawSource.slice(keyStart, keyStart + m[1].length));
      if ((decoded === undefined || decoded === propName) && !receiverCheck?.(m.index)) return true;
    }
    const updateOp = `(?:\\+\\+|--|(?<!${IDENT_CONT})delete(?!${IDENT_CONT}))`;
    const propPrefixOrDeleteRe = new RegExp(
      String.raw`${updateOp}\s*(?:\(\s*)*${IDENT_CONT}+(?:\s*\))*(?:\s*(?:\??\.\s*${IDENT_CONT}+|\[\s*(?:'(?:[^'\\\r\n]|\\[\s\S])*'|"(?:[^"\\\r\n]|\\[\s\S])*")\s*\])(?:\s*\))*)*\s*(?:\?\s*)?(\.\s*${esc}(?!${IDENT_CONT})|\[\s*(['"])${esc}\2\s*\])`,
      "gu"
    );
    for (const m of literalSource.matchAll(propPrefixOrDeleteRe)) {
      const memberStart = m.index + m[0].length - m[1].length;
      if (executable[m.index] === literalSource[m.index] && !receiverCheck?.(memberStart)) return true;
    }
    const templatePrefixOrDeleteRe = new RegExp(
      String.raw`${updateOp}\s*(?:\(\s*)*${IDENT_CONT}+(?:\s*\))*(?:\s*(?:\??\.\s*${IDENT_CONT}+|\[\s*(?:'[ \t\r\n]*'|"[ \t\r\n]*"|\x60[ \t\r\n]*\x60)\s*\])(?:\s*\))*)*\s*(?:\?\s*)?\[\s*(\x60[ \t\r\n]*\x60)\s*\]`,
      "gu"
    );
    for (const m of executable.matchAll(templatePrefixOrDeleteRe)) {
      const keyStart = m.index + m[0].lastIndexOf(m[1]);
      const memberStart = m.index + m[0].lastIndexOf("[");
      const decoded = decodeStaticStringKey(rawSource.slice(keyStart, keyStart + m[1].length));
      if ((decoded === undefined || decoded === propName) && !receiverCheck?.(memberStart)) return true;
    }
    const propMemberRe = new RegExp(
      String.raw`(?:\.\s*${esc}(?!${IDENT_CONT})|\[\s*(['"])${esc}\1\s*\])`,
      "gu"
    );
    const targetScanBudget = { remaining: 4096, exhausted: false };
    const afterMemberOpRe = /(?:\(|\[|\.(?!\d)|\?\.(?!\d))/y;
    const afterCloseWriteRe = /\s*(?:=(?!=|>)|(?:of|in)\b)/y;
    const afterComputedKeyRe = /\s*:/y;
    const endsMemberOrCallee = idx =>
      idx >= 0 && (/[)\]]/.test(executable[idx]) || identifierRunStart(executable, idx) <= idx);
    const isDestructuringOrForTarget = (memberStart, memberEnd) => {
      let after = memberEnd;
      while (after < executable.length && /[\s)]/.test(executable[after])) {
        if (--targetScanBudget.remaining < 0) {
          targetScanBudget.exhausted = true;
          return true;
        }
        after++;
      }
      afterMemberOpRe.lastIndex = after;
      if (afterMemberOpRe.test(executable)) return false;
      if (--targetScanBudget.remaining < 0) {
        targetScanBudget.exhausted = true;
        return true;
      }
      const {
        enclosingOpen,
        prevNonWs,
        prevLevelSemi,
        prevLevelComma,
        prevLevelAssign,
        parentOpen,
        closeOf,
        forHeaderKwIdx,
      } = getTargetScanIndex();
      const isForHeaderOpen = openPos => {
        const kwEnd = openPos < prevNonWs.length ? prevNonWs[openPos] : -1;
        if (kwEnd < 0 || !/[\w$]/.test(executable[kwEnd])) return false;
        let kwStart = kwEnd;
        while (kwStart > 0 && /[\w$]/.test(executable[kwStart - 1])) kwStart--;
        const kw = executable.slice(kwStart, kwEnd + 1);
        if (kw === "for") {
          const before = kwStart < prevNonWs.length ? prevNonWs[kwStart] : -1;
          return before < 0 || executable[before] !== ".";
        }
        if (kw === "await") {
          const fEnd = kwStart < prevNonWs.length ? prevNonWs[kwStart] : -1;
          if (fEnd < 0 || !/[\w$]/.test(executable[fEnd])) return false;
          let fStart = fEnd;
          while (fStart > 0 && /[\w$]/.test(executable[fStart - 1])) fStart--;
          if (executable.slice(fStart, fEnd + 1) !== "for") return false;
          const beforeFor = fStart < prevNonWs.length ? prevNonWs[fStart] : -1;
          return beforeFor < 0 || executable[beforeFor] !== ".";
        }
        return false;
      };
      let cur = memberStart;
      let open = cur < enclosingOpen.length ? enclosingOpen[cur] : -1;
      while (true) {
        const semi = cur < prevLevelSemi.length ? prevLevelSemi[cur] : -1;
        if (semi > open) return false;
        const assign = cur < prevLevelAssign.length ? prevLevelAssign[cur] : -1;
        const comma = cur < prevLevelComma.length ? prevLevelComma[cur] : -1;
        if (assign > open && comma < assign) return false;
        if (open < 0) return false;
        if (--targetScanBudget.remaining < 0) {
          targetScanBudget.exhausted = true;
          return true;
        }
        const ch = executable[open];
        const prevIdx = open < prevNonWs.length ? prevNonWs[open] : -1;
        const close = closeOf.get(open) ?? -1;
        if (ch === "(") {
          if (isForHeaderOpen(open)) {
            if (close < 0) return true;
            let kwIdx = forHeaderKwIdx.get(open);
            if (kwIdx === undefined) {
              kwIdx = findTopLevelForInOfKeyword(executable.slice(open + 1, close));
              forHeaderKwIdx.set(open, kwIdx);
            }
            return kwIdx >= 0 && memberEnd <= open + 1 + kwIdx;
          }
          if (endsMemberOrCallee(prevIdx)) return false;
          cur = open;
          open = parentOpen.get(open) ?? -1;
          continue;
        }
        if (ch === "[" && endsMemberOrCallee(prevIdx)) return false;
        if (close < 0) return true;
        // A computed key (`{ [doc.createElement]: target }`) is read, not assigned.
        afterComputedKeyRe.lastIndex = close + 1;
        if (ch === "[" && afterComputedKeyRe.test(executable)) return false;
        afterCloseWriteRe.lastIndex = close + 1;
        if (afterCloseWriteRe.test(executable)) return true;
        cur = open;
        open = parentOpen.get(open) ?? -1;
      }
    };
    for (const m of literalSource.matchAll(propMemberRe)) {
      if (executable[m.index] !== literalSource[m.index]) continue;
      if (isDestructuringOrForTarget(m.index, m.index + m[0].length)) {
        if (targetScanBudget.exhausted || !receiverCheck?.(m.index)) return true;
      }
    }
    // Check every computed member-access write across all receivers (including document/prototype aliases)
    // before ruling out the receiver, while keeping proven unrelated keys and proven unrelated receivers exempt.
    const resolveProvenKeyExpr = (start, end, active = new Set(), budget = { remaining: 256 }) => {
      if (--budget.remaining < 0) return undefined;
      const { lo, hi } = stripOuterParensSpan(executable, start, end, codeDelimiters.parenClose);
      if (lo >= hi) return undefined;
      const staticVal = resolvePureStaticPropertyKey(executable, rawSource, lo, hi, codeDelimiters, budget);
      if (staticVal !== undefined) return staticVal;
      const execSlice = executable.slice(lo, hi);
      if (/^[A-Za-z_$][\w$]*$/.test(execSlice)) {
        const keyEsc = execSlice.replace(/\$/g, "\\$");
        const refPath = reflectPathAt(lo);
        let best = null;
        const declRe = new RegExp(`\\b(const|let|var)\\s+${keyEsc}\\s*=(?!=|>)`, "g");
        const scopes = getUnrelatedScopes();
        for (const dm of executable.matchAll(declRe)) {
          const namePos = dm.index + dm[0].indexOf(execSlice, dm[1].length);
          const rawDeclPath = reflectPathAt(dm.index);
          let declPath = rawDeclPath;
          if (dm[1] === "var") {
            const encFn = scopes.filter(f => f.body < dm.index && dm.index < f.end).at(-1);
            declPath = encFn ? rawDeclPath.slice(0, rawDeclPath.indexOf(encFn.body) + 1) : [];
          }
          if (!isPathPrefixLocal(declPath, refPath) || dm.index >= lo) continue;
          if (!best || declPath.length > best.declPath.length || (declPath.length === best.declPath.length && dm.index > best.dm.index)) {
            best = { dm, namePos, declPath };
          }
        }
        if (!best) return undefined;
        const cacheKey = `${execSlice}@${best.namePos}`;
        if (active.has(cacheKey)) return undefined;
        if (!getUnrelatedVisibility()(execSlice, best.namePos, best.declPath, lo)) return undefined;
        if (evalCanRebind({
          executable, rawSource, kind: best.dm[1], declIndex: best.dm.index, declPath: best.declPath,
          refIndex: lo, scopes, blockPathAt: reflectPathAt, isModule: !selectedScript.classic, segments: selectedScript.segments,
        })) return undefined;
        const canAliasGlobal = best.dm[1] === "var" && best.declPath.length === 0;
        active.add(cacheKey);
        try {
          const resolveComputedKey = (kLo, kHi) => resolveProvenKeyExpr(kLo, kHi, active, budget);
          const writes = writeIndexes(execSlice, canAliasGlobal, resolveComputedKey, budget);
          if (budget.remaining < 0 || writes.exhausted) {
            return undefined;
          }
          if (Array.from(writes).some(w => w !== best.namePos && isPathPrefixLocal(best.declPath, reflectPathAt(w)))) {
            return undefined;
          }
          const rhsStart = best.dm.index + best.dm[0].length;
          let rhsEnd = rhsStart;
          for (let d = 0; rhsEnd < executable.length; rhsEnd++) {
            if (--budget.remaining < 0) return undefined;
            const ch = executable[rhsEnd];
            if (ch === "(" || ch === "[" || ch === "{") d++;
            else if (ch === ")" || ch === "]" || ch === "}") { if (d === 0) break; d--; }
            else if (d === 0 && (ch === ";" || ch === ",")) break;
            else if (d === 0 && (ch === "\r" || ch === "\n" || ch === "\u2028" || ch === "\u2029")) {
              if (executable.slice(rhsStart, rhsEnd).trim() === "") continue;
              if (/^\s*(?:[([`.*\/%<>=&|^?:]|!=|\+(?!\+)|-(?!-)|\b(?:in|instanceof)\b)/.test(executable.slice(rhsEnd + 1))) continue;
              break;
            }
          }
          if (rhsEnd > lo || !initializerRunsBefore(executable, best.dm.index, rhsEnd, best.declPath, [lo], selectedScript.segments)) {
            return undefined;
          }
          return resolveProvenKeyExpr(rhsStart, rhsEnd, active, budget);
        } finally {
          active.delete(cacheKey);
        }
      }
      const parts = [];
      let partStart = lo;
      for (let k = lo; k < hi; k++) {
        if (--budget.remaining < 0) return undefined;
        const ch = executable[k];
        if (ch === "(" || ch === "[" || ch === "{") {
          const close = ch === "("
            ? codeDelimiters.parenClose.get(k)
            : ch === "["
              ? codeDelimiters.bracketClose.get(k)
              : codeDelimiters.braceClose.get(k);
          if (close === undefined || close >= hi) return undefined;
          k = close;
        } else if (ch === "+" && executable[k + 1] !== "+" && executable[k - 1] !== "+") {
          parts.push([partStart, k]);
          partStart = k + 1;
        }
      }
      if (parts.length > 0) {
        parts.push([partStart, hi]);
        let out = "";
        for (const [ps, pe] of parts) {
          const part = resolveProvenKeyExpr(ps, pe, active, budget);
          if (part === undefined) return undefined;
          out += part;
          if (out.length > 256) return undefined;
        }
        return out;
      }
      return undefined;
    };
    for (const { openIdx: openBracket, closeIdx: closeBracket, prevType } of getCodeBracketPairs()) {
      const isMemberBracket =
        prevType === "ident" ||
        prevType === "member" ||
        prevType === "receiver-kw" ||
        prevType === "optional-chain" ||
        prevType === "close-paren" ||
        prevType === "close-bracket" ||
        prevType === "close-brace";
      if (!isMemberBracket) continue;
      if (prevType === "close-brace") {
        let p = openBracket - 1;
        while (p >= 0 && /\s/.test(executable[p])) p--;
        let d = 0;
        let openBrace = -1;
        for (let k = p; k >= 0; k--) {
          if (executable[k] === "}") d++;
          else if (executable[k] === "{" && --d === 0) { openBrace = k; break; }
        }
        if (openBrace < 0) continue;
        const beforeBrace = executable.slice(0, openBrace).trimEnd();
        if (beforeBrace === "" || (!/[([,=?&|+\-*/%^!~<>:]$/.test(beforeBrace) &&
            !/(?<![\p{ID_Continue}$.])(?:return|throw|yield|await|typeof|void|delete|in|of|instanceof|export\s+default)$/u.test(beforeBrace))) {
          continue;
        }
      }
      if (closeBracket < 0) return true;
      const chainStart = findMemberChainStart(openBracket);
      const afterBracket = executable.slice(closeBracket + 1);
      const assignMatch = /^((?:\s*\))*)(\s*)(?:(?:\*\*|&&|\|\||\?\?|<<|>>>?|[-+*/%&|^])?=(?!=|>)|(\+\+|--))/.exec(afterBracket);
      let isWrite = false;
      if (assignMatch) {
        const isAsiUpdate = Boolean(assignMatch[3] && /[\r\n\u2028\u2029]/.test(assignMatch[2]));
        if (!isAsiUpdate) {
          const closeCount = countClosingParens(assignMatch[1]);
          if (closeCount === 0) {
            isWrite = true;
          } else {
            const outerOpen = findEnclosingOpenParen(executable, chainStart, closeCount);
            if (outerOpen >= 0 &&
                !/(?<![\p{ID_Continue}$.])(?:if|while|for(?:\s+await)?|with|switch|catch)$/u.test(executable.slice(0, outerOpen).trimEnd())) {
              isWrite = true;
            }
          }
        }
      }
      if (!isWrite) {
        let outerStart = chainStart;
        let outerEnd = closeBracket + 1;
        while (true) {
          let prev = outerStart - 1;
          while (prev >= 0 && /\s/.test(executable[prev])) prev--;
          let next = outerEnd;
          while (next < executable.length && /\s/.test(executable[next])) next++;
          if (prev >= 0 && executable[prev] === "(" && next < executable.length && executable[next] === ")") {
            outerStart = prev;
            outerEnd = next + 1;
            continue;
          }
          break;
        }
        if (!/^\s*(?:\.(?!\d)|\[|\?\.(?!\d))/.test(executable.slice(outerEnd))) {
          const beforeOuter = executable.slice(0, outerStart).trimEnd();
          if (
            (/(?:\+\+|--)$/.test(beforeOuter) && !isPostfixUpdateOp(executable, beforeOuter.length - 2)) ||
            (/(?<![\w$.])delete$/.test(beforeOuter) && !/\.\s*delete$/.test(beforeOuter))
          ) {
            isWrite = true;
          }
        }
      }
      if (!isWrite && isDestructuringOrForTarget(chainStart, closeBracket + 1)) {
        if (targetScanBudget.exhausted) return true;
        isWrite = true;
      }
      if (!isWrite) continue;
      const { lo: keyLo, hi: keyHi } = stripOuterParensSpan(executable, openBracket + 1, closeBracket, codeDelimiters.parenClose);
      const decoded = resolveProvenKeyExpr(keyLo, keyHi);
      if (decoded !== undefined && decoded !== propName) continue;
      if (!receiverCheck?.(openBracket)) return true;
    }
    return false;
  };
  let unwrittenObjectCreateCache = null;
  const isUnwrittenObjectCreate = () => {
    if (unwrittenObjectCreateCache !== null) return unwrittenObjectCreateCache;
    if (!isUnshadowedGlobalBinding("Object")) {
      unwrittenObjectCreateCache = false;
      return false;
    }
    if (hasDirectPropertyMutation("create", memberStart =>
      isProvenUnrelatedReceiver(memberStart, { allowObjectCreate: false, disallowSetters: true })
    )) {
      unwrittenObjectCreateCache = false;
      return false;
    }
    // Reject if `Object` is aliased or passed as a value (anything other than member access,
    // property key, or instanceof/typeof operand), since aliases could mutate `Object.create`.
    for (const m of executable.matchAll(/(?<![\w$.])Object(?![\w$])/g)) {
      const after = executable.slice(m.index + 6);
      if (/^\s*:/.test(after)) continue;
      if (/(?<![\w$.])(?:instanceof|typeof)\s+$/.test(executable.slice(0, m.index))) continue;
      if (!/^\s*(?:\.|\[|\?\.)/.test(after)) {
        unwrittenObjectCreateCache = false;
        return false;
      }
    }
    unwrittenObjectCreateCache = true;
    return true;
  };
  const isUnwrittenDocumentCreator = creatorName => {
    if (!isUnshadowedGlobalBinding("document")) return false;
    if (hasDirectPropertyMutation(creatorName, memberStart =>
      isProvenUnrelatedReceiver(memberStart, { allowObjectCreate: true, disallowSetters: true })
    )) return false;
    const reflectiveCalls = getReflectiveMutationCalls();
    return reflectiveCalls !== null && reflectiveCalls.every(({ args, isReflectSet }) => {
      if (args.length === 0 || args.some(a => a.text.startsWith("..."))) return false;
      if (!isProvenUnrelatedTarget(args[0].text, args[0].start, new Set(), { allowObjectCreate: true, disallowSetters: isReflectSet })) return false;
      return !(isReflectSet && args.length >= 4 &&
        !isProvenUnrelatedTarget(args[3].text, args[3].start, new Set(), { allowObjectCreate: true, disallowSetters: true }));
    });
  };
  // Direct calls to `Object`/`Reflect` methods that can replace a property, with their arguments;
  // null when a call cannot be parsed.
  let reflectiveMutationCallsCache;
  const getReflectiveMutationCalls = () => {
    if (reflectiveMutationCallsCache === undefined) reflectiveMutationCallsCache = collectReflectiveMutationCalls();
    return reflectiveMutationCallsCache;
  };
  const collectReflectiveMutationCalls = () => {
    const reflectMethods = {
      Object: /^(?:definePropert(?:y|ies)|assign|setPrototypeOf)$/,
      Reflect: /^(?:defineProperty|set|deleteProperty|setPrototypeOf)$/,
    };
    const calls = [];
    const reflectRe = /(?<![\w$.])(?:(?:window|globalThis|self)\s*\??\.\s*)?(Object|Reflect)\s*(?:\??\.\s*([A-Za-z]+)\s*(?:\?\.\s*)?\(|(?:\?\.\s*)?\[)/g;
    for (const m of executable.matchAll(reflectRe)) {
      let method = m[2];
      let openParen = m.index + m[0].length - 1;
      if (method === undefined) {
        const closeBracket = findMatchingClose(executable, openParen, "[", "]");
        if (closeBracket < 0) return null;
        const callHead = /^\s*(?:\?\.\s*)?\(/.exec(executable.slice(closeBracket + 1));
        if (!callHead) continue;
        // Only a lone literal names the method; any other key may resolve to a mutating one.
        const key = executable.slice(openParen + 1, closeBracket);
        if (/^\s*(?:'[ \t\r\n]*'|"[ \t\r\n]*"|\x60[ \t\r\n]*\x60)\s*$/.test(key)) {
          const keyStart = openParen + 1 + key.length - key.trimStart().length;
          method = decodeStaticStringKey(rawSource.slice(keyStart, keyStart + key.trim().length));
        }
        openParen = closeBracket + callHead[0].length;
      }
      if (method !== undefined && !reflectMethods[m[1]].test(method)) continue;
      const closeParen = findMatchingClose(executable, openParen, "(", ")");
      if (closeParen < 0) return null;
      const args = [];
      let argStart = openParen + 1;
      let depth = 0;
      for (let k = openParen + 1; k <= closeParen; k++) {
        const ch = executable[k];
        if (k === closeParen || (ch === "," && depth === 0)) {
          const text = executable.slice(argStart, k);
          args.push({ start: argStart + text.length - text.trimStart().length, text: text.trim() });
          argStart = k + 1;
        } else if (ch === "(" || ch === "[" || ch === "{") {
          depth++;
        } else if (ch === ")" || ch === "]" || ch === "}") {
          depth--;
        }
      }
      // An empty list or a trailing comma leaves an empty last item that is not an argument.
      if (args.at(-1).text === "") args.pop();
      calls.push({
        index: m.index, end: closeParen, owner: m[1], method, args,
        isReflectSet: m[1] === "Reflect" && (method === undefined || method === "set"),
      });
    }
    return calls;
  };
  const PRIMITIVE_LITERAL_RE = /^(?:'\s*'|"\s*"|\x60\s*\x60|[\d.]+|true|false|null|undefined)$/;
  // Entries of the object literal spanning [start, end), or null for anything else and for spreads, shorthands and
  // computed keys. `accessor` is set for a getter or setter, `isFunction` for a method or function value.
  const literalEntries = (start, end) => {
    const { lo, hi } = stripOuterParensSpan(executable, start, end, codeDelimiters.parenClose);
    const { parenClose, bracketClose, braceClose } = codeDelimiters;
    if (executable[lo] !== "{" || braceClose.get(lo) !== hi - 1) return null;
    const entries = [];
    for (let from = lo + 1, k = from; k < hi; k++) {
      if (k < hi - 1 && executable[k] !== ",") {
        k = parenClose.get(k) ?? bracketClose.get(k) ?? braceClose.get(k) ?? k;
        continue;
      }
      const text = executable.slice(from, k);
      const head = /^\s*(?:(get|set|async)\s+)?(?:\*\s*)?([\p{ID_Start}$_][\p{ID_Continue}$]*|'\s*'|"\s*"|\d+)\s*([:(])/du.exec(text);
      if (!head && text.trim() !== "") return null;
      if (head) {
        const [keyLo, keyHi] = head.indices[2];
        const isMethod = head[3] === "(";
        const valueStart = from + head[0].length;
        entries.push({
          key: /^['"]/.test(head[2]) ? decodeStaticStringKey(rawSource.slice(from + keyLo, from + keyHi)) : head[2],
          accessor: isMethod && /^[gs]et$/.test(head[1] ?? "") ? head[1] : undefined,
          isFunction: isMethod ||
            /^\s*(?:async\s+)?(?:function(?![\p{ID_Continue}$])|(?:\([^()]*\)|[\p{ID_Continue}$]+)\s*=>)/u.test(executable.slice(valueStart, k)),
          valueStart,
          valueEnd: k,
        });
      }
      from = k + 1;
    }
    return entries;
  };
  const isValidDescriptor = (start, end) => {
    const entries = literalEntries(start, end);
    if (!entries?.every(e =>
      !e.accessor && /^(?:value|writable|enumerable|configurable|get|set)$/.test(e.key) && (!/^[gs]et$/.test(e.key) || e.isFunction)
    )) return false;
    return !(entries.some(e => /^[gs]et$/.test(e.key)) && entries.some(e => /^(?:value|writable)$/.test(e.key)));
  };
  // Whether a target accepts any property at the call: a plain object without accessors, written in place or bound to a
  // name of the same block and loop pass that nothing else uses before the call, so it cannot be frozen or already have
  // the property.
  const isUntouchedTarget = ({ start, text }, call) => {
    if (/(['"\x60])__proto__\1/.test(rawSource)) return false;
    if (!isProvenUnrelatedTarget(text, start, new Set(), { disallowSetters: true, plainObjectOnly: true })) return false;
    const name = unwrapTargetParens(text);
    if (!/^[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*$/u.test(name)) return true;
    const mentions = mentionsOf(name).filter(at => at < call.index || at > call.end);
    const declaredAt = mentions.find(at => /^\s*=(?![=>])/.test(executable.slice(at + name.length)));
    const callPath = reflectPathAt(call.index);
    return declaredAt !== undefined &&
      isPathPrefixLocal(callPath, reflectPathAt(declaredAt)) &&
      !loopExtents(executable).some(loop => declaredAt < loop.start && loop.start < call.index && call.index < loop.end) &&
      mentions.every(at => at === declaredAt || activationSites(at, call.index).every(site => site > call.end));
  };
  // Whether an argument is a primitive, so converting it to a property key cannot throw: a literal, or a `const` bound
  // to one. A missing argument is `undefined`.
  const isPrimitive = arg => {
    if (arg === undefined) return true;
    const text = unwrapTargetParens(arg.text);
    if (PRIMITIVE_LITERAL_RE.test(text)) return true;
    if (!/^[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*$/u.test(text)) return false;
    const name = text.replace(/\$/g, "\\$");
    const declRe = new RegExp(`(?<![\\p{ID_Continue}$.])const\\s+(${name})\\s*=\\s*(?:'\\s*'|"\\s*"|[\\d.]+)\\s*[;,]`, "dgu");
    return Array.from(executable.matchAll(declRe)).some(m => {
      const path = reflectPathAt(m.index);
      return isPathPrefixLocal(path, reflectPathAt(arg.start)) &&
        getUnrelatedVisibility()(text, m.indices[1][0], path, arg.start);
    });
  };
  const unwrittenMethods = new Map();
  const isUnwrittenMethod = method => {
    if (!unwrittenMethods.has(method)) {
      unwrittenMethods.set(method, !hasDirectPropertyMutation(method, memberStart =>
        isProvenUnrelatedReceiver(memberStart, { allowObjectCreate: true, disallowSetters: true })));
    }
    return unwrittenMethods.get(method);
  };
  // Whether a reflective call returns once its arguments are evaluated. Each method throws under its own conditions;
  // a call without evidence against all of them stays unresolved.
  const completesNormally = call => {
    const { owner, method, args } = call;
    const [target, key, value, receiver] = args;
    if (method === undefined || !target || !isUnshadowedGlobalBinding(owner) || !isUnwrittenMethod(method)) return false;
    if (!isUntouchedTarget(target, call)) return false;
    const entriesOf = arg => literalEntries(arg.start, arg.start + arg.text.length);
    switch (method) {
      case "assign":
        return args.slice(1).every(arg => isPrimitive(arg) || entriesOf(arg)?.every(e => e.accessor !== "get"));
      case "defineProperty":
        return isPrimitive(key) && value !== undefined && isValidDescriptor(value.start, value.start + value.text.length);
      case "defineProperties":
        return key !== undefined &&
          Boolean(entriesOf(key)?.every(e => isValidDescriptor(e.valueStart, e.valueEnd)));
      case "setPrototypeOf":
        return key !== undefined && (unwrapTargetParens(key.text) === "null" || entriesOf(key) !== null);
      case "deleteProperty":
        return isPrimitive(key);
      case "set":
        return isPrimitive(key) && (receiver === undefined || isUntouchedTarget(receiver, call));
      default:
        return false;
    }
  };
  // Strings/comments are already masked. Balance parentheses so later ASI
  // statements cannot supply a suffix that this render call never receives.
  const renderUses = [];
  const suffixFreeCalls = [];
  for (const call of executable.matchAll(/\bmermaid\s*\.\s*render\s*\(/g)) {
    const beforeCall = executable.slice(0, call.index);
    const memberAccess = /\.\s*$/.test(beforeCall);
    if (memberAccess) {
      const globalOwner = /(?<![\w$.])(window|globalThis|self)\s*\.\s*$/.exec(beforeCall);
      if (!globalOwner || !isUnshadowedGlobalBinding(globalOwner[1]) || !isUnshadowedGlobalBinding("mermaid")) return null;
    } else if (!isUnshadowedGlobalBinding("mermaid")) {
      return null;
    }
    const start = call.index + call[0].length;
    const arguments_ = [];
    const stack = ["("];
    let argumentStart = start;
    let complete = false;
    for (let end = start; end < executable.length; end++) {
      const char = executable[end];
      if ("([{".includes(char)) stack.push(char);
      else if (")]}".includes(char)) {
        if (stack.pop() !== { ")": "(", "]": "[", "}": "{" }[char]) return null;
        if (stack.length === 0) {
          arguments_.push({ start: argumentStart, end });
          complete = true;
          break;
        }
      } else if (char === "," && stack.length === 1) {
        arguments_.push({ start: argumentStart, end });
        argumentStart = end + 1;
      }
    }
    if (!complete || arguments_.length < 2) return null;
    // A spread among the first two arguments can shift which value reaches the source parameter.
    if (arguments_.slice(0, 2).some(argument => /^\s*\.\.\./.test(executable.slice(argument.start, argument.end)))) return null;
    const source = arguments_[1];
    const expression = executable.slice(source.start, source.end);
    // Template bodies are masked in both analysis views. Inspect their original,
    // offset-aligned text so interpolated suffixes cannot certify the base chart.
    // Evaluating these expressions is beyond this literal-only resolver.
    for (const template of expression.matchAll(/`[^`]*`/g)) {
      const start = source.start + template.index;
      if (/(?:^|[^\\])(?:\\\\)*\$\{/.test(rawSource.slice(start, start + template[0].length))) return null;
    }
    const names = Array.from(expression.matchAll(/\bCLASSDEFS\b/g));
    if (names.length === 0) {
      // A source alias (including a rewritten src) may already carry CLASSDEFS.
      // Only the base src and literal-only arguments are known suffix-free here;
      // resolving arbitrary assignments/calls needs data-flow analysis.
      const base = expression.trim();
      if (base !== "src" && !/^(?:"[^"\r\n]*"|'[^'\r\n]*'|`[^`]*`)$/.test(base)) return null;
      let resolvedSrc;
      if (base === "src") {
        resolvedSrc = srcIsPayload(call.index);
        if (!resolvedSrc) return null;
      } else {
        const leading = expression.indexOf(base);
        const literalStart = source.start + leading;
        const literal = rawSource.slice(literalStart, literalStart + base.length);
        const value = decodeQuotedEntryEscapes(literal.slice(1, -1), true);
        if (value === undefined || normalizeMermaidSource(value) !== normalizeMermaidSource(payload)) return null;
      }
      suffixFreeCalls.push({ call: call.index, certifiedLoopOpen: resolvedSrc?.certifiedLoopOpen });
      continue;
    }
    const unwrap = value => {
      value = value.trim();
      while (value.startsWith("(")) {
        let depth = 0;
        let closing = -1;
        for (let i = 0; i < value.length; i++) {
          if (value[i] === "(") depth++;
          if (value[i] === ")" && --depth === 0) { closing = i; break; }
        }
        if (closing !== value.length - 1) break;
        value = value.slice(1, -1).trim();
      }
      return value;
    };
    const value = unwrap(expression);
    let depth = 0;
    const plus = [];
    for (let i = 0; i < value.length; i++) {
      if (value[i] === "(") depth++;
      else if (value[i] === ")") depth--;
      else if (value[i] === "+" && depth === 0) plus.push(i);
    }
    if (plus.length !== 1 || unwrap(value.slice(0, plus[0])) !== "src" || unwrap(value.slice(plus[0] + 1)) !== "CLASSDEFS") return null;
    const resolvedSrc = srcIsPayload(call.index);
    if (!resolvedSrc) return null;
    renderUses.push({ index: source.start + names[0].index, call: call.index, base: resolvedSrc.base, certifiedLoopOpen: resolvedSrc.certifiedLoopOpen });
  }
  // Unproven loops (for/while) may execute zero times; only function bodies and
  // loops whose entry/iteration is already proven (certifiedLoopOpen) are transparent.
  const functionHead = /(?:\bfunction\b[^{}]*\)|=>)\s*$/;
  const exitKeyword = /(?:return|throw|break|continue)(?![\w$])/y;
  const isUnbracedOrShortCircuited = (callIndex, callPath) => {
    const blockStart = callPath.length > 0 ? callPath[callPath.length - 1] + 1 : 0;
    let stmtStart = blockStart;
    let paren = 0, bracket = 0, brace = 0;
    for (let i = blockStart; i < callIndex; i++) {
      const ch = executable[i];
      if (ch === "(") paren++;
      else if (ch === ")") paren--;
      else if (ch === "[") bracket++;
      else if (ch === "]") bracket--;
      else if (ch === "{") brace++;
      else if (ch === "}") {
        brace--;
        if (paren === 0 && bracket === 0 && brace === 0) stmtStart = i + 1;
      } else if (ch === ";" && paren === 0 && bracket === 0 && brace === 0) {
        stmtStart = i + 1;
      }
    }
    const stmtPrefix = executable.slice(stmtStart, callIndex);
    return /^\s*(?:if|else|while|for|do|switch|with)(?![\w$])/.test(stmtPrefix) || /&&|\|\||\?/.test(stmtPrefix);
  };
  const functions = functionBodies(executable, codeDelimiters);
  const loops = loopExtents(executable);
  const blockPathAt = idx => {
    const path = [];
    for (let k = 0; k < idx; k++) {
      if (executable[k] === "{") path.push(k);
      else if (executable[k] === "}") path.pop();
    }
    return path;
  };
  const isPathPrefix = (prefix, full) =>
    prefix.length <= full.length && prefix.every((block, i) => full[i] === block);
  const isControlKeywordAt = (idx, kwLen) => {
    // Property accesses (including whitespace around `.`) and object/class property names
    // such as `{ return: 1 }` or `{ return() {} }` are not control-flow keywords.
    if (/\.\s*$/.test(executable.slice(0, idx))) return false;
    if (/^\s*:/.test(executable.slice(idx + kwLen))) return false;
    if (/^\s*\([^()]*\)\s*\{/.test(executable.slice(idx + kwLen))) {
      const enclosingBrace = blockPathAt(idx).at(-1);
      if (enclosingBrace !== undefined) {
        const beforeBrace = executable.slice(0, enclosingBrace).trimEnd();
        const isClassBody = /(?<![\w$.])class(?:\s+[A-Za-z_$][\w$]*)?(?:\s+extends\s+[^\s{;]+)?$/.test(beforeBrace);
        const isObjLiteral = !beforeBrace.endsWith("=>") && (
          /(?:[([,?=+\-*/%&|^!~<>]|(?<![\w$.])(?:return|throw|yield|await|case|default|typeof|void|delete|in|instanceof|of|new))$/.test(beforeBrace) ||
          (beforeBrace.endsWith(":") && !/(?<![\w$.])(?:default|case\b[^:]*):$/.test(beforeBrace))
        );
        const beforeMember = executable.slice(enclosingBrace + 1, idx).trimEnd();
        const isMemberPos = beforeMember === "" || /[,;}*]$/.test(beforeMember) || /(?<![\w$.])(?:async|get|set|static)$/.test(beforeMember);
        if ((isClassBody || isObjLiteral) && isMemberPos) return false;
      }
    }
    return true;
  };
  const findMatchingCloseBrace = openBrace => {
    let depth = 0;
    for (let k = openBrace; k < executable.length; k++) {
      if (executable[k] === "{") depth++;
      else if (executable[k] === "}" && --depth === 0) return k;
    }
    return -1;
  };
  const isSwitchBlock = openBrace => {
    const beforeBrace = executable.slice(0, openBrace).trimEnd();
    if (!beforeBrace.endsWith(")")) return false;
    const op = findMatchingOpenParen(executable, beforeBrace.length - 1);
    return op >= 0 && /(?<![\w$.])switch$/.test(executable.slice(0, op).trimEnd());
  };
  const hasSwitchClauseBetween = (switchBrace, from, to) => {
    const clauseRe = /(?<![\w$.])(?:case|default)(?![\w$])/g;
    clauseRe.lastIndex = from;
    let m;
    while ((m = clauseRe.exec(executable)) !== null && m.index < to) {
      if (/\.\s*$/.test(executable.slice(0, m.index))) continue;
      if (blockPathAt(m.index).at(-1) === switchBrace) return true;
    }
    return false;
  };
  const isStaticallyFalsyCondition = cond => {
    let trimmed = cond.trim();
    while (trimmed.startsWith("(") && trimmed.endsWith(")")) {
      let depth = 0;
      let wrapsAll = true;
      for (let k = 0; k < trimmed.length - 1; k++) {
        if (trimmed[k] === "(") depth++;
        else if (trimmed[k] === ")" && --depth === 0) { wrapsAll = false; break; }
      }
      if (!wrapsAll || depth !== 1) break;
      trimmed = trimmed.slice(1, -1).trim();
    }
    if (trimmed === "false" || trimmed === "null") return true;
    const noSep = trimmed.replace(/_/g, "");
    if (/^[+-]?\s*(?:0[xX]0+|0[bB]0+|0[oO]0+|(?:0+(?:\.0*)?|\.0+)(?:[eE][+-]?\d+)?)$/.test(noSep)) return true;
    if (/^-?\s*0(?:[xX]0+|[bB]0+|[oO]0+)?n$/.test(noSep)) return true;
    if (/^void\s+(?:true|false|null|\d[\d_]*)$/.test(trimmed)) return true;
    return false;
  };
  const splitForHeaderParts = head => {
    const parts = [];
    let start = 0;
    for (let k = 0, p = 0, br = 0, bc = 0; k < head.length; k++) {
      const ch = head[k];
      if (ch === "(") p++;
      else if (ch === ")") p--;
      else if (ch === "[") br++;
      else if (ch === "]") br--;
      else if (ch === "{") bc++;
      else if (ch === "}") bc--;
      else if (ch === ";" && p === 0 && br === 0 && bc === 0) {
        parts.push(head.slice(start, k));
        start = k + 1;
      }
    }
    parts.push(head.slice(start));
    return parts;
  };
  const isInFalsyBranch = (pos, scopeStart) => {
    const posPath = blockPathAt(pos);
    for (const b of posPath) {
      if (b < scopeStart) continue;
      const beforeBlock = executable.slice(0, b).trimEnd();
      if (!beforeBlock.endsWith(")")) continue;
      const openParen = findMatchingOpenParen(executable, beforeBlock.length - 1);
      if (openParen < 0) continue;
      const kwMatch = /(?<![\w$.])(if|while|for)$/.exec(executable.slice(0, openParen).trimEnd());
      if (!kwMatch) continue;
      const head = executable.slice(openParen + 1, beforeBlock.length - 1);
      if ((kwMatch[1] === "if" || kwMatch[1] === "while") && isStaticallyFalsyCondition(head)) return true;
      if (kwMatch[1] === "for") {
        const parts = splitForHeaderParts(head);
        if (parts.length === 3 && isStaticallyFalsyCondition(parts[1])) return true;
      }
    }
    const blockStart = Math.max(scopeStart, (posPath.at(-1) ?? -1) + 1);
    let stmtStart = blockStart;
    for (let k = blockStart, p = 0, br = 0, bc = 0; k < pos; k++) {
      const ch = executable[k];
      if (ch === "(") p++;
      else if (ch === ")") p--;
      else if (ch === "[") br++;
      else if (ch === "]") br--;
      else if (ch === "{") bc++;
      else if (ch === "}") {
        bc--;
        if (p === 0 && br === 0 && bc === 0) stmtStart = k + 1;
      } else if (ch === ";" && p === 0 && br === 0 && bc === 0) {
        stmtStart = k + 1;
      }
    }
    let cur = stmtStart;
    while (cur < pos) {
      while (cur < pos && /\s/.test(executable[cur])) cur++;
      if (cur >= pos) break;
      const tail = executable.slice(cur);
      const labelMatch = /^((?:[\p{ID_Start}$_]|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\})(?:[\p{ID_Continue}$\u200C\u200D]|\\u[\da-fA-F]{4}|\\u\{[\da-fA-F]+\})*)\s*:(?!:)/u.exec(tail);
      if (labelMatch && labelMatch[1] !== "default" && labelMatch[1] !== "case") {
        cur += labelMatch[0].length;
        continue;
      }
      const elseLead = /^else(?![\p{ID_Continue}$])/u.exec(tail);
      if (elseLead) {
        cur += elseLead[0].length;
        continue;
      }
      const doLead = /^do(?![\p{ID_Continue}$])/u.exec(tail);
      if (doLead) {
        const doEnd = findStatementEnd(executable, cur);
        if (doEnd <= pos && doEnd > cur) {
          cur = doEnd;
          continue;
        }
        const doBodyEnd = findStatementEnd(executable, cur + 2);
        if (pos < doBodyEnd) {
          cur += 2;
          continue;
        }
        break;
      }
      const headMatch = /^(if|while|for(?:\s+await)?|with)(?![\p{ID_Continue}$])\s*\(/u.exec(tail);
      if (headMatch) {
        const openIdx = cur + headMatch[0].length - 1;
        const closeIdx = findMatchingClose(executable, openIdx, "(", ")");
        if (closeIdx < 0 || closeIdx >= pos) break;
        const kw = headMatch[1];
        const head = executable.slice(openIdx + 1, closeIdx);
        const bodyEnd = findStatementEnd(executable, closeIdx + 1);
        if (pos < bodyEnd) {
          if ((kw === "if" || kw === "while") && isStaticallyFalsyCondition(head)) return true;
          if (kw === "for") {
            const parts = splitForHeaderParts(head);
            if (parts.length === 3 && isStaticallyFalsyCondition(parts[1])) return true;
          }
          cur = closeIdx + 1;
          continue;
        }
        if (kw === "if") {
          const elseMatch = /^\s*else(?![\p{ID_Continue}$])/u.exec(executable.slice(bodyEnd));
          if (elseMatch) {
            const afterElse = bodyEnd + elseMatch[0].length;
            if (pos < afterElse) break;
            const elseEnd = findStatementEnd(executable, afterElse);
            if (pos < elseEnd) {
              cur = afterElse;
              continue;
            }
            cur = elseEnd;
            continue;
          }
        }
        if (bodyEnd <= cur) break;
        cur = bodyEnd;
        continue;
      }
      const nextEnd = findStatementEnd(executable, cur);
      if (nextEnd <= pos && nextEnd > cur) {
        cur = nextEnd;
        continue;
      }
      break;
    }
    const prefix = executable.slice(cur, pos);
    let cursor = 0;
    let inFalsyAnd = false;
    for (let k = cursor, p = 0, br = 0, bc = 0; k < prefix.length; k++) {
      const ch = prefix[k];
      if (ch === "(") p++;
      else if (ch === ")") p--;
      else if (ch === "[") br++;
      else if (ch === "]") br--;
      else if (ch === "{") bc++;
      else if (ch === "}") bc--;
      else if (p === 0 && br === 0 && bc === 0) {
        if (ch === "&" && prefix[k + 1] === "&" && prefix[k + 2] !== "=") {
          if (isStaticallyFalsyCondition(prefix.slice(cursor, k))) inFalsyAnd = true;
          cursor = k + 2;
          k++;
        } else if (
          ch === "," ||
          ch === ":" ||
          (ch === "|" && prefix[k + 1] === "|") ||
          (ch === "?" && !(prefix[k + 1] === "." && !/\d/.test(prefix[k + 2] ?? "")))
        ) {
          inFalsyAnd = false;
          if ((ch === "|" && prefix[k + 1] === "|") || (ch === "?" && prefix[k + 1] === "?")) {
            k++;
          }
          cursor = k + 1;
        } else if (ch === "\r" || ch === "\n") {
          const segBefore = prefix.slice(cursor, k).trimEnd();
          if (
            segBefore !== "" &&
            !/(?:(?<!\+)\+|(?<!-)-|[*/%<>=&|^?:!~.]|\b(?:in|instanceof|typeof|void|delete|new|await|yield))$/.test(segBefore) &&
            !/^\s*(?:[()[\]`.*\/%<>=&|^?:,]|!=|\+(?!\+)|-(?!-)|\b(?:in|instanceof)\b)/.test(executable.slice(cur + k + 1))
          ) {
            inFalsyAnd = false;
            cursor = k + 1;
          }
        }
      }
    }
    return inFalsyAnd;
  };
  const hasUnconditionalExitBetween = (from, to, scopeStart) => {
    if (from >= to) return false;
    const fromPath = blockPathAt(from);
    const toPath = blockPathAt(to);
    let commonLen = 0;
    while (commonLen < fromPath.length && commonLen < toPath.length && fromPath[commonLen] === toPath[commonLen]) {
      commonLen++;
    }
    const nestedFns = functions.filter(fn => fn.body >= scopeStart && fn.body < to);
    const re = /(?<![\w$.])(return|throw)(?![\w$])/g;
    re.lastIndex = from;
    let m;
    while ((m = re.exec(executable)) !== null && m.index < to) {
      const idx = m.index;
      if (nestedFns.some(fn => fn.body < idx && idx < fn.end)) continue;
      if (!isControlKeywordAt(idx, m[0].length)) continue;
      const exitPath = blockPathAt(idx);
      if (isUnbracedOrShortCircuited(idx, exitPath)) continue;
      // Case 1: Exit is in the same block as `to` or an ancestor block of `to`.
      if (isPathPrefix(exitPath, toPath)) {
        const innerBlock = exitPath.at(-1);
        if (innerBlock !== undefined && isSwitchBlock(innerBlock) && hasSwitchClauseBetween(innerBlock, idx + m[0].length, to)) {
          continue;
        }
        return true;
      }
      // Case 2: `from` is inside a deeper block that closes before `to`, and `idx` unconditionally exits that block.
      if (fromPath.length > commonLen && exitPath.length > commonLen && isPathPrefix(exitPath, fromPath)) {
        const exitBlock = exitPath.at(-1);
        const exitClose = findMatchingCloseBrace(exitBlock);
        if (exitClose < 0 || exitClose >= to) continue;
        if (isSwitchBlock(exitBlock) && hasSwitchClauseBetween(exitBlock, from, idx)) continue;
        // A `try` block between `exitPath` and the common ancestor may redirect `throw` to `catch` or `return` to `finally`.
        let interceptedByTry = false;
        for (const anc of exitPath.slice(commonLen)) {
          if (/(?<![\w$.])try$/.test(executable.slice(0, anc).trimEnd())) {
            const closeTry = findMatchingCloseBrace(anc);
            if (closeTry < 0) { interceptedByTry = true; break; }
            const afterTry = executable.slice(closeTry + 1);
            if (m[1] === "throw" && /^\s*catch(?![\w$])/.test(afterTry)) { interceptedByTry = true; break; }
            if (toPath.some(tb => tb > closeTry && /(?<![\w$.])finally$/.test(executable.slice(0, tb).trimEnd()))) {
              interceptedByTry = true;
              break;
            }
          }
        }
        if (!interceptedByTry) return true;
      }
    }
    return false;
  };
  const areMutuallyExclusiveIfElse = (posA, posB, scopeStart) => {
    const pathA = blockPathAt(posA);
    const pathB = blockPathAt(posB);
    let commonLen = 0;
    while (commonLen < pathA.length && commonLen < pathB.length && pathA[commonLen] === pathB[commonLen]) {
      commonLen++;
    }
    if (pathA.length <= commonLen || pathB.length <= commonLen) return false;
    const bA = pathA[commonLen];
    const bB = pathB[commonLen];
    if (bA < scopeStart || bB <= bA) return false;
    // If any loop inside this scope encloses both branches, iteration 1 can run A and iteration 2 can run B.
    if (loops.some(l => l.start >= scopeStart && l.open <= bA && bB < l.end)) return false;
    let cur = bA;
    while (cur < bB) {
      const closeCur = findMatchingCloseBrace(cur);
      if (closeCur < 0 || closeCur >= bB) return false;
      const afterClose = executable.slice(closeCur + 1);
      const elseMatch = /^\s*else(?![\w$])\s*/.exec(afterClose);
      if (!elseMatch) return false;
      let nextPos = closeCur + 1 + elseMatch[0].length;
      if (/^if(?![\w$])\s*\(/.test(executable.slice(nextPos))) {
        const openP = executable.indexOf("(", nextPos);
        let d = 1;
        let closeP = -1;
        for (let k = openP + 1; k < executable.length; k++) {
          if (executable[k] === "(") d++;
          else if (executable[k] === ")" && --d === 0) { closeP = k; break; }
        }
        if (closeP < 0) return false;
        nextPos = closeP + 1;
        while (nextPos < executable.length && /\s/.test(executable[nextPos])) nextPos++;
      }
      if (nextPos === bB) return true;
      if (executable[nextPos] !== "{") return false;
      cur = nextPos;
    }
    return false;
  };
  const canReachPositionInScope = (scopeStart, pos) =>
    !isInFalsyBranch(pos, scopeStart) &&
    !hasUnconditionalExitBetween(scopeStart, pos, scopeStart);
  const isAsyncFunction = fn => /(?<![\p{ID_Continue}$.])async\s*$/u.test(executable.slice(0, fn.start));
  const hasPriorExit = (start, target) => {
    const nestedFns = functions.filter(fn => fn.body >= start && fn.body < target);
    const closedLoops = loops.filter(loop => loop.open >= start && loop.end <= target);
    const re = /(?<![\w$.])(return|throw|break|continue)(?![\w$])/g;
    re.lastIndex = start;
    let m;
    while ((m = re.exec(executable)) !== null && m.index < target) {
      const idx = m.index;
      if (nestedFns.some(fn => fn.body < idx && idx < fn.end)) continue;
      if ((m[1] === "break" || m[1] === "continue") &&
          closedLoops.some(loop => loop.open <= idx && idx < loop.end)) continue;
      if (!isControlKeywordAt(idx, m[0].length)) continue;
      return true;
    }
    return false;
  };
  const hasPriorAwait = (start, target) => {
    if (!canReachPositionInScope(start, target)) return false;
    const nestedFns = functions.filter(fn => fn.body >= start && fn.body < target);
    const re = /(?<![\w$.])await(?![\w$])/g;
    re.lastIndex = start;
    let m;
    while ((m = re.exec(executable)) !== null && m.index < target) {
      const idx = m.index;
      if (nestedFns.some(fn => fn.body < idx && idx < fn.end)) continue;
      if (!isControlKeywordAt(idx, 5)) continue;
      if (!canReachPositionInScope(start, idx)) continue;
      if (hasUnconditionalExitBetween(idx + 5, target, start)) continue;
      if (areMutuallyExclusiveIfElse(idx, target, start)) continue;
      return true;
    }
    return false;
  };
  const isUnwrittenDocumentAddEventListener = () => {
    const re = /(?<![\w$.])(?:(?:window|globalThis|self)\s*\.\s*)?document\s*(?:\.\s*addEventListener(?![\w$])|\[\s*(['"])addEventListener\1\s*\])\s*(?:(?:\*\*|&&|\|\||\?\?|<<|>>>?|[-+*/%&|^])?=(?!=)|\+\+|--)/g;
    for (const m of literalSource.matchAll(re)) {
      if (executable[m.index] === literalSource[m.index]) return false;
    }
    return true;
  };
  const findLifecycleActivationSite = (beforeExec, beforeLit) => {
    const match = /(?<![\w$.])(?:(?:(window|globalThis|self)\s*\.\s*)?(document)\s*\.\s*|(window|globalThis|self)\s*\.\s*)?(addEventListener)\s*\(\s*(['"])(DOMContentLoaded|load)\5\s*,\s*$/.exec(beforeLit);
    if (!match) return -1;
    if (beforeExec[match.index] !== beforeLit[match.index]) return -1;
    if (/\.\s*$/.test(beforeExec.slice(0, match.index))) return -1;
    const [, docOwner, docName, winOwner, methodName, , eventName] = match;
    // `load` fires on window/globalThis/self (or bare global addEventListener), not `document`.
    if (eventName === "load" && docName) return -1;
    if (docOwner && !isUnshadowedGlobalBinding(docOwner)) return -1;
    if (docName) {
      if (!isUnshadowedGlobalBinding(docName) || !isUnwrittenDocumentAddEventListener()) return -1;
    } else {
      if (winOwner && !isUnshadowedGlobalBinding(winOwner)) return -1;
      if (!isUnshadowedGlobalBinding(methodName)) return -1;
    }
    return match.index;
  };
  const segmentOf = idx => selectedScript.segments.findIndex(seg => seg.start <= idx && idx <= seg.end);
  // Verify enclosing functions (named or anonymous) are actually activated via a reachable call,
  // IIFE, timer callback, or DOMContentLoaded/load listener.
  const hasReachableActivation = (pos, certifiedLoopOpen, active = new Set(), seen = new Set()) => {
    // A callable-looking block missing from the function inventory cannot be proven activated.
    if (blockPathAt(pos).some(block => functionHead.test(executable.slice(0, block)) && !functions.some(fn => fn.body === block))) return false;
    const isReachableSite = siteIndex => {
      const sitePath = blockPathAt(siteIndex);
      if (sitePath.some(block => !functionHead.test(executable.slice(0, block)) || !functions.some(fn => fn.body === block))) return false;
      if (isUnbracedOrShortCircuited(siteIndex, sitePath)) return false;
      const enclosingStart = sitePath.length > 0 ? sitePath[sitePath.length - 1] + 1 : 0;
      if (hasPriorExit(enclosingStart, siteIndex)) return false;
      return hasReachableActivation(siteIndex, certifiedLoopOpen, active, seen);
    };
    const findTimerActivationSite = (before, callbackFn = null) => {
      const timerMatch = /(?<![\w$.])(?:(window|globalThis|self)\s*\.\s*)?(setTimeout|requestAnimationFrame|queueMicrotask)\s*\(\s*$/.exec(before);
      if (!timerMatch) return -1;
      // A foreign member access such as `mock . setTimeout(` is not the global scheduler.
      if (/\.\s*$/.test(before.slice(0, timerMatch.index))) return -1;
      if (timerMatch[1] && !isUnshadowedGlobalBinding(timerMatch[1])) return -1;
      if (!isUnshadowedGlobalBinding(timerMatch[2])) return -1;
      // Arguments after the callback are evaluated before scheduling; one that may throw leaves it unscheduled.
      const timerArgs = parseCallArgsWithSpans(timerMatch.index + timerMatch[0].lastIndexOf("("));
      if (!timerArgs) return -1;
      const restSafe = timerArgs.slice(1).every((arg, idx) => {
        const execArg = executable.slice(arg.start, arg.end).trim();
        if (execArg === "" && idx === timerArgs.length - 2) return true;
        const allowBigInt = !(timerMatch[2] === "setTimeout" && idx === 0);
        return isSafeLiteralExpr(execArg, allowBigInt);
      });
      if (!restSafe) return -1;
      const handleMatch = /([A-Za-z_$][\w$]*)(?:\s*\))*\s*=\s*(?:\(\s*)*$/.exec(before.slice(0, timerMatch.index));
      const callbackRange = callbackFn ? { start: callbackFn.body, end: callbackFn.end } : null;
      const cancelled = cancelsSchedulerHandle(
        executable,
        handleMatch?.[1],
        timerMatch[2],
        isUnshadowedGlobalBinding,
        handleMatch?.index ?? -1,
        callbackRange,
        literalSource,
        !selectedScript.classic,
        selectedScript.segments
      );
      return cancelled ? -1 : timerMatch.index;
    };
    // DOMContentLoaded only reaches a listener registered before dispatch: every enclosing
    // function of the registration must run synchronously (IIFE) without suspending on
    // `await` before registration; deferred or unproven registrations (timers, later calls,
    // other listeners, async scripts) are not certified.
    const isLifecycleOrderProven = siteIndex => {
      const eventName = /^(?:[\w$]+\s*\.\s*)*addEventListener\s*\(\s*(['"])(DOMContentLoaded|load)\1/.exec(literalSource.slice(siteIndex))?.[2];
      if (eventName !== "load" && eventName !== "DOMContentLoaded") return false;
      if (eventName === "DOMContentLoaded") {
        // Inline classic scripts ignore async (src scripts are excluded); only async modules defer past dispatch.
        if (!selectedScript.classic && !selectedScript.deferredModule) return false;
      }
      const enclosingFns = functions.filter(f => f.body < siteIndex && siteIndex < f.end);
      if (!selectedScript.classic && hasPriorAwait(0, enclosingFns[0]?.start ?? siteIndex)) return false;
      return enclosingFns.every((f, idx) => {
        if (!isDirectOrCallbackActivation(f, true)) return false;
        const isAsyncFn = /(?<![\w$.])async\s*$/.test(executable.slice(0, f.start));
        const nextTarget = enclosingFns[idx + 1]?.start ?? siteIndex;
        return !isAsyncFn || !hasPriorAwait(f.body + 1, nextTarget);
      });
    };
    const parseCallArgsWithSpans = openParenIndex => {
      const start = openParenIndex + 1;
      let depth = 1;
      let end = -1;
      for (let k = start; k < executable.length; k++) {
        if (executable[k] === "(") depth++;
        else if (executable[k] === ")" && --depth === 0) { end = k; break; }
      }
      if (end < 0) return null;
      const args = [];
      let argStart = start;
      let paren = 0, bracket = 0, brace = 0;
      for (let k = start; k < end; k++) {
        const ch = executable[k];
        if (ch === "(") paren++;
        else if (ch === ")") paren--;
        else if (ch === "[") bracket++;
        else if (ch === "]") bracket--;
        else if (ch === "{") brace++;
        else if (ch === "}") brace--;
        else if (ch === "," && paren === 0 && bracket === 0 && brace === 0) {
          args.push({ start: argStart, end: k, text: literalSource.slice(argStart, k).trim() });
          argStart = k + 1;
        }
      }
      const lastText = literalSource.slice(argStart, end).trim();
      if (lastText !== "" || args.length > 0) {
        args.push({ start: argStart, end, text: lastText });
      }
      return args;
    };
    const extractCaptureOption = argText => {
      if (argText === undefined || argText === "") return false;
      if (argText === "false" || argText === "undefined" || argText === "null" || argText === "0" || argText === '""' || argText === "''") return false;
      if (argText === "true") return true;
      const obj = /^\{([\s\S]*)\}$/.exec(argText);
      if (obj) {
        const inner = obj[1].trim();
        if (inner === "") return false;
        const props = [];
        let propStart = 0;
        let paren = 0, bracket = 0, brace = 0;
        let quote = null;
        for (let k = 0; k < inner.length; k++) {
          const ch = inner[k];
          if (quote) {
            if (ch === "\\") { k++; continue; }
            if (ch === quote) quote = null;
            continue;
          }
          if (ch === "'" || ch === '"' || ch === "`") { quote = ch; continue; }
          if (ch === "(") paren++;
          else if (ch === ")") paren--;
          else if (ch === "[") bracket++;
          else if (ch === "]") bracket--;
          else if (ch === "{") brace++;
          else if (ch === "}") brace--;
          else if (ch === "," && paren === 0 && bracket === 0 && brace === 0) {
            props.push(inner.slice(propStart, k).trim());
            propStart = k + 1;
          }
        }
        props.push(inner.slice(propStart).trim());
        let captureVal;
        let setsPrototype = false;
        for (const prop of props) {
          if (prop === "") continue;
          if (prop.startsWith("...") || prop.startsWith("[")) return "unknown";
          const kv = /^(?:(?:get|set|async)\s+)?(?:'((?:[^'\\\r\n]|\\[\s\S])*)'|"((?:[^"\\\r\n]|\\[\s\S])*)"|([A-Za-z_$][\w$]*))\s*(?:(:)|(\()|$)/.exec(prop);
          if (!kv) return "unknown";
          const keyName = kv[1] !== undefined ? decodeQuotedEntryEscapes(kv[1])
            : kv[2] !== undefined ? decodeQuotedEntryEscapes(kv[2])
            : kv[3];
          if (keyName === "__proto__" && kv[4] === ":") {
            const val = prop.slice(prop.indexOf(":") + 1).trim();
            if (val !== "null") setsPrototype = true;
            continue;
          }
          if (keyName === "capture") {
            if (kv[4] !== ":") { captureVal = "unknown"; continue; }
            const val = prop.slice(prop.indexOf(":") + 1).trim();
            if (val === "true") captureVal = true;
            else if (val === "false" || val === "undefined" || val === "null" || val === "0" || val === '""' || val === "''") captureVal = false;
            else captureVal = "unknown";
          }
        }
        if (captureVal !== undefined) return captureVal;
        if (setsPrototype) return "unknown";
        return false;
      }
      return "unknown";
    };
    const isSafeLiteralExpr = (expr, allowBigInt = true) => {
      const trimmed = expr.trim();
      if (trimmed === "") return false;
      if (trimmed.startsWith("(") && trimmed.endsWith(")")) {
        let depth = 0;
        let wrapsAll = true;
        for (let k = 0; k < trimmed.length - 1; k++) {
          if (trimmed[k] === "(") depth++;
          else if (trimmed[k] === ")" && --depth === 0) { wrapsAll = false; break; }
        }
        if (wrapsAll && depth === 1) return isSafeLiteralExpr(trimmed.slice(1, -1), allowBigInt);
      }
      if (/^(?:true|false|null)$/.test(trimmed)) return true;
      if (trimmed === "undefined") return isUnshadowedGlobalBinding("undefined");
      if (/^(?:[+-]\s*)?(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?)$/.test(trimmed)) return true;
      if (allowBigInt && /^(?:-\s*)?(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*)n$/.test(trimmed)) return true;
      if (/^(?:'[ \n]*'|"[ \n]*"|\x60[ \n]*\x60)$/.test(trimmed)) return true;
      if (/^void\s+/.test(trimmed)) return isSafeLiteralExpr(trimmed.slice(4), true);
      return false;
    };
    const areSafeIifeArgs = openParenIndex => {
      const args = parseCallArgsWithSpans(openParenIndex);
      if (!args) return false;
      return args.every((arg, idx) => {
        const execArg = executable.slice(arg.start, arg.end).trim();
        if (execArg === "" && idx === args.length - 1 && args.length > 1) return true;
        return isSafeLiteralExpr(execArg);
      });
    };
    const isDefinitelyDefinedSafeLiteral = expr => {
      let trimmed = expr.trim();
      while (trimmed.startsWith("(") && trimmed.endsWith(")")) {
        let depth = 0;
        let wrapsAll = true;
        for (let k = 0; k < trimmed.length - 1; k++) {
          if (trimmed[k] === "(") depth++;
          else if (trimmed[k] === ")" && --depth === 0) { wrapsAll = false; break; }
        }
        if (!wrapsAll || depth !== 1) break;
        trimmed = trimmed.slice(1, -1).trim();
      }
      if (trimmed === "undefined" || /^void\s+/.test(trimmed)) return false;
      return isSafeLiteralExpr(trimmed);
    };
    const areSafeCallParams = (fn, callOpenParen) => {
      const header = executable.slice(fn.start, fn.body);
      const openParam = header.indexOf("(");
      if (openParam < 0) return true;
      let depth = 1;
      let closeParam = -1;
      for (let k = openParam + 1; k < header.length; k++) {
        if (header[k] === "(") depth++;
        else if (header[k] === ")" && --depth === 0) { closeParam = k; break; }
      }
      if (closeParam < 0) return false;
      const paramList = header.slice(openParam + 1, closeParam);
      if (paramList.trim() === "") return true;
      const params = [];
      let pStart = 0;
      let paren = 0, bracket = 0, brace = 0;
      for (let k = 0; k < paramList.length; k++) {
        const ch = paramList[k];
        if (ch === "(") paren++;
        else if (ch === ")") paren--;
        else if (ch === "[") bracket++;
        else if (ch === "]") bracket--;
        else if (ch === "{") brace++;
        else if (ch === "}") brace--;
        else if (ch === "," && paren === 0 && bracket === 0 && brace === 0) {
          params.push(paramList.slice(pStart, k).trim());
          pStart = k + 1;
        }
      }
      const lastParam = paramList.slice(pStart).trim();
      if (lastParam !== "") params.push(lastParam);
      let suppliedArgs;
      if (Array.isArray(callOpenParen)) {
        suppliedArgs = callOpenParen;
      } else {
        const rawCallArgs = parseCallArgsWithSpans(callOpenParen);
        if (!rawCallArgs) return false;
        suppliedArgs = rawCallArgs
          .map(arg => executable.slice(arg.start, arg.end).trim())
          .filter((arg, idx, arr) => !(arg === "" && idx === arr.length - 1));
      }
      for (let i = 0; i < params.length; i++) {
        const param = params[i];
        if (param === "") continue;
        if (param.startsWith("...")) {
          return /^\.\.\.\s*[A-Za-z_$][\w$]*$/.test(param);
        }
        let eqIdx = -1;
        let p = 0, b = 0, c = 0;
        for (let k = 0; k < param.length; k++) {
          const ch = param[k];
          if (ch === "(") p++;
          else if (ch === ")") p--;
          else if (ch === "[") b++;
          else if (ch === "]") b--;
          else if (ch === "{") c++;
          else if (ch === "}") c--;
          else if (ch === "=" && p === 0 && b === 0 && c === 0 && param[k + 1] !== "=" && param[k + 1] !== ">") {
            eqIdx = k;
            break;
          }
        }
        const binding = (eqIdx >= 0 ? param.slice(0, eqIdx) : param).trim();
        if (!/^[A-Za-z_$][\w$]*$/.test(binding)) return false;
        if (eqIdx >= 0) {
          if (i < suppliedArgs.length && isDefinitelyDefinedSafeLiteral(suppliedArgs[i])) continue;
          const defaultExpr = param.slice(eqIdx + 1).trim();
          if (!isSafeLiteralExpr(defaultExpr)) return false;
        }
      }
      return true;
    };
    const findIifeInvocation = fn => {
      const beforeFn = executable.slice(0, fn.start).replace(/\basync\s*$/, "");
      const afterFn = executable.slice(fn.end);
      // Immediately invoked function expression: (fn)(), (fn()), !fn(), void fn(), etc.
      // Only parentheses that group an expression count; call-argument parentheses
      // such as `discard(() => {})()` belong to the outer call, not an IIFE wrapper.
      const isGroupingParen = openPos => {
        const beforeOpen = beforeFn.slice(0, openPos).trimEnd();
        if (beforeOpen === "") return true;
        if (/[;:,=+\-*/%&|^!~<>?{[(]$/.test(beforeOpen)) return true;
        return /(?<![\w$.])(?:return|throw|yield|await|typeof|void|delete|in|instanceof|of|new|case|else|do)$/.test(beforeOpen);
      };
      let left = beforeFn.length;
      while (left > 0 && /\s/.test(beforeFn[left - 1])) left--;
      const groupingOpens = [];
      let scan = left;
      while (scan > 0 && beforeFn[scan - 1] === "(") {
        const openPos = scan - 1;
        if (!isGroupingParen(openPos)) break;
        groupingOpens.push(openPos);
        scan = openPos;
        while (scan > 0 && /\s/.test(beforeFn[scan - 1])) scan--;
      }
      let right = 0;
      let closeParens = 0;
      while (closeParens < groupingOpens.length) {
        const ws = /^\s*\)/.exec(afterFn.slice(right));
        if (!ws) break;
        right += ws[0].length;
        closeParens++;
      }
      const isArrowFn = /=>/.test(executable.slice(fn.start, fn.body));
      const groupedCall = /^\s*\(/.exec(afterFn.slice(right));
      if (groupingOpens.length > 0 && (closeParens > 0 || !isArrowFn) && groupedCall !== null) {
        return {
          start: groupingOpens[Math.max(0, closeParens - 1)] ?? fn.start,
          openParen: fn.end + right + groupedCall[0].length - 1,
        };
      }
      const unaryIife = /(?:[!~+-]|\bvoid)\s*$/.exec(beforeFn);
      const unaryCall = /^\s*\(/.exec(afterFn);
      if (unaryIife !== null && !isArrowFn && unaryCall !== null) {
        return {
          start: unaryIife.index,
          openParen: fn.end + unaryCall[0].length - 1,
        };
      }
      return null;
    };
    const hasUnprovenLifecycleSignal = lifecycleSite => {
      const addHead = /^(?:(?:(window|globalThis|self)\s*\.\s*)?(document)\s*\.\s*|(window|globalThis|self)\s*\.\s*)?addEventListener\s*\(/.exec(literalSource.slice(lifecycleSite));
      if (!addHead) return true;
      const addArgs = parseCallArgsWithSpans(lifecycleSite + addHead[0].length - 1);
      if (!addArgs || addArgs.length < 2) return true;
      if (addArgs.length < 3) return false;
      // Extra arguments after the lifecycle option are still evaluated before registration.
      const extraArgs = addArgs.slice(3);
      if (!extraArgs.every((arg, idx) => {
        const execArg = executable.slice(arg.start, arg.end).trim();
        if (execArg === "" && idx === extraArgs.length - 1) return true;
        return isSafeLiteralExpr(execArg);
      })) return true;
      const optArg = addArgs[2];
      const optExec = executable.slice(optArg.start, optArg.end).trim();
      if (optExec === "") return false;
      if (isSafeLiteralExpr(optExec)) return false;
      if (!optExec.startsWith("{") || !optExec.endsWith("}")) return true;
      const optSlice = executable.slice(optArg.start, optArg.end);
      const innerStart = optArg.start + optSlice.indexOf("{") + 1;
      const innerEnd = optArg.start + optSlice.lastIndexOf("}");
      const props = [];
      let propStart = innerStart;
      let paren = 0, bracket = 0, brace = 0;
      for (let k = innerStart; k < innerEnd; k++) {
        const ch = executable[k];
        if (ch === "(") paren++;
        else if (ch === ")") paren--;
        else if (ch === "[") bracket++;
        else if (ch === "]") bracket--;
        else if (ch === "{") brace++;
        else if (ch === "}") brace--;
        else if (ch === "," && paren === 0 && bracket === 0 && brace === 0) {
          props.push({ start: propStart, end: k });
          propStart = k + 1;
        }
      }
      props.push({ start: propStart, end: innerEnd });
      for (const prop of props) {
        const pExec = executable.slice(prop.start, prop.end).trim();
        if (pExec === "") continue;
        if (pExec.startsWith("...") || pExec.startsWith("[")) return true;
        const pLit = literalSource.slice(prop.start, prop.end).trim();
        const kv = /^(?:(?:get|set|async)\s+)?(?:'((?:[^'\\\r\n]|\\[\s\S])*)'|"((?:[^"\\\r\n]|\\[\s\S])*)"|([A-Za-z_$][\w$]*))\s*(?:(:)|(\()|$)/.exec(pLit);
        if (!kv || kv[4] !== ":") return true;
        const keyName = kv[1] !== undefined ? decodeQuotedEntryEscapes(kv[1])
          : kv[2] !== undefined ? decodeQuotedEntryEscapes(kv[2])
          : kv[3];
        const propExecSlice = executable.slice(prop.start, prop.end);
        const valExec = propExecSlice.slice(propExecSlice.indexOf(":") + 1).trim();
        // A non-computed `__proto__:` sets the prototype, which can supply an inherited signal.
        if (keyName === "__proto__") {
          if (valExec === "null") continue;
          return true;
        }
        if (keyName === "signal") {
          if (valExec === "undefined" && isUnshadowedGlobalBinding("undefined")) continue;
          return true;
        }
        // Every option initializer is evaluated before registration; reject unproven values that may throw.
        if (!isSafeLiteralExpr(valExec)) return true;
      }
      return false;
    };
    const isLifecycleListenerRemoved = (lifecycleSite, fn, callableName, callableNameIndex, boundDecl) => {
      const addHead = /^(?:(?:(window|globalThis|self)\s*\.\s*)?(document)\s*\.\s*|(window|globalThis|self)\s*\.\s*)?addEventListener\s*\(/.exec(literalSource.slice(lifecycleSite));
      if (!addHead) return false;
      const addTarget = addHead[2] ? "document" : "window";
      const addArgs = parseCallArgsWithSpans(lifecycleSite + addHead[0].length - 1);
      if (!addArgs || addArgs.length < 2) return false;
      const addEvMatch = /^(['"])(DOMContentLoaded|load)\1$/.exec(addArgs[0].text);
      if (!addEvMatch) return false;
      const addEvent = addEvMatch[2];
      const addCapture = extractCaptureOption(addArgs[2]?.text);
      const hasSyntheticDispatch = () =>
        hasSyntheticDispatchInScope({
          executable,
          literalSource,
          rawSource,
          delimiters: codeDelimiters,
          functions,
          varScopes: callableInventory,
          blockPathAt,
          isPathPrefix,
          isBindingVisibleAt,
          writeIndexes,
          segments: selectedScript.segments,
          isClassic: selectedScript.classic,
        });
      const isPostDispatchLifecycleRegistration = (startPos, endPos, isFnExpr = false) => {
        if (addEvent !== "DOMContentLoaded") return false;
        if (hasSyntheticDispatch()) return false;
        let left = startPos;
        let right = endPos;
        if (isFnExpr) {
          left = executable.slice(0, left).replace(/\basync\s*$/, "").length;
        }
        while (true) {
          let prev = left - 1;
          while (prev >= 0 && /\s/.test(executable[prev])) prev--;
          let next = right;
          while (next < executable.length && /\s/.test(executable[next])) next++;
          if (prev >= 0 && executable[prev] === "(" && executable[next] === ")") {
            left = prev;
            right = next + 1;
            continue;
          }
          break;
        }
        if (!/^\s*[,)]/.test(executable.slice(right))) return false;
        const regSite = findLifecycleActivationSite(executable.slice(0, left), literalSource.slice(0, left));
        if (regSite < 0) return false;
        const regEvent = /^(?:[\w$]+\s*\.\s*)*addEventListener\s*\(\s*(['"])(DOMContentLoaded|load)\1/.exec(literalSource.slice(regSite))?.[2];
        return regEvent === "load";
      };
      const findEnclosingExprArrow = (searchStart, targetIndex) => {
        if (searchStart >= targetIndex) return null;
        let matched = null;
        for (const am of executable.slice(searchStart, targetIndex).matchAll(/=>\s*(?!\{)/g)) {
          const arrowAbs = searchStart + am.index;
          let pEnd = arrowAbs - 1;
          while (pEnd >= searchStart && /\s/.test(executable[pEnd])) pEnd--;
          if (pEnd < searchStart) continue;
          let arrowStart = -1;
          if (executable[pEnd] === ")") {
            const pOpen = codeDelimiters.parenOpen.get(pEnd) ?? findMatchingOpenParen(executable, pEnd);
            if (pOpen < searchStart) continue;
            arrowStart = pOpen;
          } else {
            const idm = /([A-Za-z_$][\w$]*)$/.exec(executable.slice(searchStart, pEnd + 1));
            if (!idm) continue;
            arrowStart = searchStart + idm.index;
          }
          const bodyStart = arrowAbs + am[0].length;
          let depth = 0;
          let closed = false;
          for (let k = bodyStart; k < targetIndex; k++) {
            const ch = executable[k];
            if (ch === "(" || ch === "[" || ch === "{") depth++;
            else if (ch === ")" || ch === "]" || ch === "}") {
              if (depth === 0) { closed = true; break; }
              depth--;
            } else if (depth === 0 && (ch === ";" || ch === ",")) {
              closed = true;
              break;
            } else if (depth === 0 && (ch === "\r" || ch === "\n" || ch === "\u2028" || ch === "\u2029")) {
              const bodyBefore = executable.slice(bodyStart, k).trimEnd();
              if (bodyBefore === "") continue;
              if (/(?:(?<!\+)\+|(?<!-)-|[*/%<>=&|^?:!~.]|\b(?:in|instanceof|typeof|void|delete|new|await|yield))$/.test(bodyBefore)) continue;
              if (/^\s*(?:[([`.*\/%<>=&|^?:]|!=|\+(?!\+)|-(?!-)|\b(?:in|instanceof)\b)/.test(executable.slice(k + 1))) continue;
              closed = true;
              break;
            }
          }
          if (!closed) {
            let bodyEnd = targetIndex;
            for (let k = targetIndex; k < executable.length; k++) {
              const ch = executable[k];
              if (ch === "(" || ch === "[" || ch === "{") depth++;
              else if (ch === ")" || ch === "]" || ch === "}") {
                if (depth === 0) { bodyEnd = k; break; }
                depth--;
              } else if (depth === 0 && (ch === ";" || ch === ",")) {
                bodyEnd = k;
                break;
              } else if (depth === 0 && (ch === "\r" || ch === "\n" || ch === "\u2028" || ch === "\u2029")) {
                const bodyBefore = executable.slice(bodyStart, k).trimEnd();
                if (bodyBefore === "") continue;
                if (/(?:(?<!\+)\+|(?<!-)-|[*/%<>=&|^?:!~.]|\b(?:in|instanceof|typeof|void|delete|new|await|yield))$/.test(bodyBefore)) continue;
                if (/^\s*(?:[([`.*\/%<>=&|^?:]|!=|\+(?!\+)|-(?!-)|\b(?:in|instanceof)\b)/.test(executable.slice(k + 1))) continue;
                bodyEnd = k;
                break;
              }
              bodyEnd = k + 1;
            }
            matched = { start: arrowStart, bodyStart, end: bodyEnd };
          }
        }
        return matched;
      };
      const canRunBeforeDispatch = (siteIndex, visitedFns = new Set(), allowBeforeLifecycle = false) => {
        // Self-removal inside the callback body executes only after dispatch.
        if (fn.body < siteIndex && siteIndex < fn.end) return false;
        // An anonymous callback runs only if the function that creates it does. It may run at any later
        // time, so where that function is called relative to the registration does not matter.
        const canCallbackBeCreated = (start, visited) =>
          !visitedFns.has(visited) && canRunBeforeDispatch(start, new Set(visitedFns).add(visited), true);
        const enclosingFn = functions.filter(f => f.body < siteIndex && siteIndex < f.end).at(-1);
        const scopeStart = enclosingFn ? enclosingFn.body + 1 : 0;
        if (!canReachPositionInScope(scopeStart, siteIndex)) return false;
        const enclosingExprArrow = findEnclosingExprArrow(scopeStart, siteIndex);
        if (enclosingExprArrow) {
          const rawBefore = executable.slice(0, enclosingExprArrow.start).replace(/\basync\s*$/, "");
          const beforeTrimmed = rawBefore.trimEnd();
          if (/(?<![\w$.])export(?:\s+default)?$/.test(beforeTrimmed)) return true;
          const hBoundDecl = /\b((?:const|let|var)\s+)([A-Za-z_$][\w$]*)\s*=\s*$/.exec(rawBefore);
          const isBoundStmt = hBoundDecl !== null && (executable.slice(0, hBoundDecl.index).trimEnd() === "" || /[;{}]$/.test(executable.slice(0, hBoundDecl.index).trimEnd()));
          if (!isBoundStmt) {
            return !isPostDispatchLifecycleRegistration(enclosingExprArrow.start, enclosingExprArrow.end, true) &&
              canCallbackBeCreated(enclosingExprArrow.start, enclosingExprArrow.start);
          }
          const hName = hBoundDecl[2];
          const hNameIndex = hBoundDecl.index + hBoundDecl[1].length;
          const hCanAliasGlobal = /^var\b/.test(hBoundDecl[1]) && !functions.some(f => f.body < hBoundDecl.index && hBoundDecl.index < f.end);
          const arrowFnLike = { start: enclosingExprArrow.start, body: enclosingExprArrow.bodyStart, end: enclosingExprArrow.end, name: undefined, nameIndex: -1 };
          const hRefs = resolveHelperRefs(arrowFnLike, hName, hNameIndex, hBoundDecl, hCanAliasGlobal);
          if (hRefs === null) return true;
          if (visitedFns.has(enclosingExprArrow.start)) return false;
          const nextVisited = new Set(visitedFns);
          nextVisited.add(enclosingExprArrow.start);
          for (const ref of hRefs) {
            const afterRef = executable.slice(ref.index + ref[0].length);
            if (!/^\s*\(/.test(afterRef)) {
              if (isPostDispatchLifecycleRegistration(ref.index, ref.index + ref[0].length)) continue;
              return true;
            }
            if (canRunBeforeDispatch(ref.index, nextVisited, allowBeforeLifecycle)) return true;
          }
          return false;
        }
        if (!enclosingFn) {
          if (allowBeforeLifecycle) return true;
          // A top-level synchronous removal strictly before registration does not affect it.
          const inLoop = loops.some(l => l.open <= siteIndex && siteIndex < l.end);
          return !(siteIndex < lifecycleSite && !inLoop);
        }
        if (visitedFns.has(enclosingFn)) return false;
        const nextVisited = new Set(visitedFns);
        nextVisited.add(enclosingFn);
        const suspendsBeforeSite = isAsyncFunction(enclosingFn) && hasPriorAwait(enclosingFn.body + 1, siteIndex);
        const iife = findIifeInvocation(enclosingFn);
        if (iife) {
          // In the registration's own synchronous IIFE, statement order decides as at top level.
          const registrationFn = functions.filter(f => f.body < lifecycleSite && lifecycleSite < f.end).at(-1);
          if (registrationFn === enclosingFn) {
            if (allowBeforeLifecycle || suspendsBeforeSite) return true;
            const inLoop = loops.some(l => l.open <= siteIndex && siteIndex < l.end);
            return !(siteIndex < lifecycleSite && !inLoop);
          }
          return canRunBeforeDispatch(iife.start, nextVisited, allowBeforeLifecycle || suspendsBeforeSite);
        }
        const rawBefore = executable.slice(0, enclosingFn.start).replace(/\basync\s*$/, "");
        const beforeTrimmed = rawBefore.trimEnd();
        if (/(?<![\w$.])export(?:\s+default)?$/.test(beforeTrimmed)) return true;
        const isFnDecl = Boolean(enclosingFn.name) && (beforeTrimmed === "" || /[;{}]$/.test(beforeTrimmed));
        const hBoundDecl = !enclosingFn.name ? /\b((?:const|let|var)\s+)([A-Za-z_$][\w$]*)\s*=\s*$/.exec(rawBefore) : null;
        const isBoundStmt = hBoundDecl !== null && (executable.slice(0, hBoundDecl.index).trimEnd() === "" || /[;{}]$/.test(executable.slice(0, hBoundDecl.index).trimEnd()));
        if (!isFnDecl && !isBoundStmt) {
          return !isPostDispatchLifecycleRegistration(enclosingFn.start, enclosingFn.end, true) &&
            canCallbackBeCreated(enclosingFn.start, enclosingFn);
        }
        const hName = enclosingFn.name ?? hBoundDecl[2];
        const hNameIndex = enclosingFn.name ? enclosingFn.nameIndex : hBoundDecl.index + hBoundDecl[1].length;
        const hCanAliasGlobal = enclosingFn.name
          ? blockPathAt(enclosingFn.start).length === 0
          : (/^var\b/.test(hBoundDecl[1]) && !functions.some(f => f.body < hBoundDecl.index && hBoundDecl.index < f.end));
        const hRefs = resolveHelperRefs(enclosingFn, hName, hNameIndex, hBoundDecl, hCanAliasGlobal);
        if (hRefs === null) return true;
        for (const ref of hRefs) {
          const afterRef = executable.slice(ref.index + ref[0].length);
          if (!/^\s*\(/.test(afterRef)) {
            if (isPostDispatchLifecycleRegistration(ref.index, ref.index + ref[0].length)) continue;
            return true;
          }
          if (canRunBeforeDispatch(ref.index, nextVisited, allowBeforeLifecycle || suspendsBeforeSite)) return true;
        }
        return false;
      };
      const isUnwrittenDocumentRemoveEventListener = () => {
        const assignRe = /(?<![\w$.])(?:(?:window|globalThis|self)\s*\.\s*)?document\s*(?:\.\s*removeEventListener(?![\w$])|\[\s*(['"])removeEventListener\1\s*\])(?:\s*\))*\s*(?:(?:\*\*|&&|\|\||\?\?|<<|>>>?|[-+*/%&|^])?=(?!=|>)|\+\+|--)/g;
        for (const wm of literalSource.matchAll(assignRe)) {
          if (executable[wm.index] === literalSource[wm.index]) return false;
        }
        const prefixRe = /(?:\+\+|--)\s*(?:\(\s*)*(?:(?:window|globalThis|self)\s*\.\s*)?document\s*(?:\.\s*removeEventListener(?![\w$])|\[\s*(['"])removeEventListener\1\s*\])/g;
        for (const wm of literalSource.matchAll(prefixRe)) {
          if (executable[wm.index] === literalSource[wm.index]) return false;
        }
        return true;
      };
      const isUnreplacedWindowRemoveEventListener = () => {
        const globalAssignRe = /(?<![\w$.])(?:window|globalThis|self)\s*(?:\.\s*removeEventListener(?![\w$])|\[\s*(['"])removeEventListener\1\s*\])(?:\s*\))*\s*(?:(?:\*\*|&&|\|\||\?\?|<<|>>>?|[-+*/%&|^])?=(?!=|>)|\+\+|--)/g;
        for (const wm of literalSource.matchAll(globalAssignRe)) {
          if (executable[wm.index] === literalSource[wm.index]) return false;
        }
        const globalPrefixRe = /(?:\+\+|--)\s*(?:\(\s*)*(?:window|globalThis|self)\s*(?:\.\s*removeEventListener(?![\w$])|\[\s*(['"])removeEventListener\1\s*\])/g;
        for (const wm of literalSource.matchAll(globalPrefixRe)) {
          if (executable[wm.index] === literalSource[wm.index]) return false;
        }
        if (selectedScript.classic) {
          for (const fm of executable.matchAll(/\bfunction(?:\s*\*)?\s+removeEventListener(?![\w$])/g)) {
            if (blockPathAt(fm.index).length === 0) return false;
          }
          for (const vm of executable.matchAll(/\bvar\s+[^;\n{}]*\bremoveEventListener(?![\w$])/g)) {
            if (!functions.some(f => f.body < vm.index && vm.index < f.end)) return false;
          }
          for (const w of writeIndexes("removeEventListener")) {
            const beforeW = executable.slice(0, w).trimEnd();
            if (/\b(?:const|let|var)$/.test(beforeW)) continue;
            const wPath = blockPathAt(w);
            const hasLexicalShadow = Array.from(executable.matchAll(/\b(?:let|const|class)\s+removeEventListener(?![\w$])/g))
              .some(dm => isPathPrefix(blockPathAt(dm.index), wPath)) ||
              functions.some(f => f.body < w && w < f.end && /\bremoveEventListener(?![\w$])/.test(executable.slice(f.start, f.body)));
            if (!hasLexicalShadow) return false;
          }
        }
        return true;
      };
      const unwrapParensWithOffset = (slice, baseOffset) => {
        let lo = 0;
        let hi = slice.length;
        while (lo < hi && /\s/.test(slice[lo])) lo++;
        while (hi > lo && /\s/.test(slice[hi - 1])) hi--;
        while (hi - lo >= 2 && slice[lo] === "(" && slice[hi - 1] === ")") {
          let depth = 0;
          let wrapsAll = true;
          for (let k = lo; k < hi - 1; k++) {
            if (slice[k] === "(") depth++;
            else if (slice[k] === ")" && --depth === 0) { wrapsAll = false; break; }
          }
          if (!wrapsAll || depth !== 1) break;
          lo++;
          hi--;
          while (lo < hi && /\s/.test(slice[lo])) lo++;
          while (hi > lo && /\s/.test(slice[hi - 1])) hi--;
        }
        return { text: slice.slice(lo, hi), offset: baseOffset + lo };
      };
      const canSiteRunAfter = (siteIndex, targetIndex, visitedFns = new Set(), suspended = false) => {
        const siteFn = functions.filter(f => f.body < siteIndex && siteIndex < f.end).at(-1);
        const scopeStart = siteFn ? siteFn.body + 1 : 0;
        if (!canReachPositionInScope(scopeStart, siteIndex)) return false;
        const targetFn = functions.filter(f => f.body < targetIndex && targetIndex < f.end).at(-1);
        const targetScopeStart = targetFn ? targetFn.body + 1 : 0;
        if (!canReachPositionInScope(targetScopeStart, targetIndex)) return false;
        if (siteFn === targetFn) {
          if (areMutuallyExclusiveIfElse(targetIndex, siteIndex, targetScopeStart)) return false;
          if (suspended) return true;
          if (siteIndex >= targetIndex) return true;
          return loops.some(l => l.open <= siteIndex && siteIndex < l.end && l.open <= targetIndex && targetIndex < l.end);
        }
        if (!siteFn) return false;
        if (visitedFns.has(siteFn)) return false;
        const nextVisited = new Set(visitedFns);
        nextVisited.add(siteFn);
        const suspendsBeforeSite = isAsyncFunction(siteFn) && hasPriorAwait(siteFn.body + 1, siteIndex);
        const iife = findIifeInvocation(siteFn);
        if (iife) {
          return canSiteRunAfter(iife.start, targetIndex, nextVisited, suspended || suspendsBeforeSite);
        }
        const rawBefore = executable.slice(0, siteFn.start).replace(/\basync\s*$/, "");
        const beforeTrimmed = rawBefore.trimEnd();
        if (/(?<![\w$.])export(?:\s+default)?$/.test(beforeTrimmed)) return true;
        const isFnDecl = Boolean(siteFn.name) && (beforeTrimmed === "" || /[;{}]$/.test(beforeTrimmed));
        const hBoundDecl = !siteFn.name ? /\b((?:const|let|var)\s+)([A-Za-z_$][\w$]*)\s*=\s*$/.exec(rawBefore) : null;
        const isBoundStmt = hBoundDecl !== null && (executable.slice(0, hBoundDecl.index).trimEnd() === "" || /[;{}]$/.test(executable.slice(0, hBoundDecl.index).trimEnd()));
        if (!isFnDecl && !isBoundStmt) {
          return !isPostDispatchLifecycleRegistration(siteFn.start, siteFn.end, true);
        }
        const hName = siteFn.name ?? hBoundDecl[2];
        const hNameIndex = siteFn.name ? siteFn.nameIndex : hBoundDecl.index + hBoundDecl[1].length;
        const hCanAliasGlobal = siteFn.name
          ? blockPathAt(siteFn.start).length === 0
          : (/^var\b/.test(hBoundDecl[1]) && !functions.some(f => f.body < hBoundDecl.index && hBoundDecl.index < f.end));
        const hRefs = resolveHelperRefs(siteFn, hName, hNameIndex, hBoundDecl, hCanAliasGlobal);
        if (hRefs === null) return true;
        for (const ref of hRefs) {
          const afterRef = executable.slice(ref.index + ref[0].length);
          if (!/^\s*\(/.test(afterRef)) {
            if (isPostDispatchLifecycleRegistration(ref.index, ref.index + ref[0].length)) continue;
            return true;
          }
          if (canSiteRunAfter(ref.index, targetIndex, nextVisited, suspended || suspendsBeforeSite)) return true;
        }
        return false;
      };
      const isFreshFunctionOrArrowExpr = text => {
        const s = text.trim();
        const fnHead = /^(?:async\s+)?function(?:\s*\*)?(?:\s+[A-Za-z_$][\w$]*)?\s*\(/.exec(s);
        if (fnHead) {
          const closeP = findMatchingClose(s, fnHead[0].length - 1, "(", ")");
          if (closeP < 0) return false;
          let b = closeP + 1;
          while (b < s.length && /\s/.test(s[b])) b++;
          return s[b] === "{" && findMatchingClose(s, b, "{", "}") === s.length - 1;
        }
        const noAsync = s.replace(/^async\s+/, "");
        let afterParams = -1;
        if (noAsync.startsWith("(")) {
          const closeP = findMatchingClose(noAsync, 0, "(", ")");
          if (closeP >= 0) afterParams = closeP + 1;
        } else {
          const idm = /^[A-Za-z_$][\w$]*/.exec(noAsync);
          if (idm) afterParams = idm[0].length;
        }
        if (afterParams < 0) return false;
        const arrow = /^\s*=>\s*/.exec(noAsync.slice(afterParams));
        if (!arrow) return false;
        const bodyStart = afterParams + arrow[0].length;
        if (bodyStart >= noAsync.length) return false;
        if (noAsync[bodyStart] === "{") {
          return findMatchingClose(noAsync, bodyStart, "{", "}") === noAsync.length - 1;
        }
        return true;
      };
      const splitTopLevelTernary = (text, baseOffset) => {
        let paren = 0, bracket = 0, brace = 0;
        let qIdx = -1;
        for (let k = 0; k < text.length; k++) {
          const ch = text[k];
          if (ch === "(") paren++;
          else if (ch === ")") paren--;
          else if (ch === "[") bracket++;
          else if (ch === "]") bracket--;
          else if (ch === "{") brace++;
          else if (ch === "}") brace--;
          else if (paren === 0 && bracket === 0 && brace === 0 && ch === "?") {
            if (text[k + 1] === "." || text[k + 1] === "?" || text[k - 1] === "?") continue;
            qIdx = k;
            break;
          }
        }
        if (qIdx < 0) return null;
        let ternDepth = 0;
        paren = 0; bracket = 0; brace = 0;
        for (let k = qIdx + 1; k < text.length; k++) {
          const ch = text[k];
          if (ch === "(") paren++;
          else if (ch === ")") paren--;
          else if (ch === "[") bracket++;
          else if (ch === "]") bracket--;
          else if (ch === "{") brace++;
          else if (ch === "}") brace--;
          else if (paren === 0 && bracket === 0 && brace === 0) {
            if (ch === "?" && text[k + 1] !== "." && text[k + 1] !== "?" && text[k - 1] !== "?") {
              ternDepth++;
            } else if (ch === ":") {
              if (ternDepth === 0) {
                return {
                  consText: text.slice(qIdx + 1, k),
                  consOffset: baseOffset + qIdx + 1,
                  altText: text.slice(k + 1),
                  altOffset: baseOffset + k + 1,
                };
              }
              ternDepth--;
            }
          }
        }
        return null;
      };
      const extractRhsSpan = rhsStart => {
        let rhsEnd = rhsStart;
        let paren = 0, bracket = 0, brace = 0;
        for (; rhsEnd < executable.length; rhsEnd++) {
          const ch = executable[rhsEnd];
          if (ch === "(") paren++;
          else if (ch === ")") { if (paren === 0) break; paren--; }
          else if (ch === "[") bracket++;
          else if (ch === "]") { if (bracket === 0) break; bracket--; }
          else if (ch === "{") brace++;
          else if (ch === "}") { if (brace === 0) break; brace--; }
          else if (paren === 0 && bracket === 0 && brace === 0 && (ch === ";" || ch === ",")) break;
          else if (paren === 0 && bracket === 0 && brace === 0 && (ch === "\r" || ch === "\n" || ch === "\u2028" || ch === "\u2029")) {
            if (executable.slice(rhsStart, rhsEnd).trim() === "") continue;
            if (/^\s*(?:[([`.*\/%<>=&|^?:]|!=|\+(?!\+)|-(?!-)|\b(?:in|instanceof)\b)/.test(executable.slice(rhsEnd + 1))) continue;
            break;
          }
        }
        return rhsEnd;
      };
      const isUnwrittenBindMethod = () => {
        if (!isUnshadowedGlobalBinding("Function")) return false;
        if (hasDirectPropertyMutation("bind", memberStart =>
          isProvenUnrelatedReceiver(memberStart, { allowObjectCreate: true, disallowSetters: true })
        )) return false;
        return !/(?<![\w$.])(?:Object|Reflect)\s*(?:\??\.\s*(?:definePropert(?:y|ies)|assign|set|deleteProperty|setPrototypeOf)|\[)/g.test(executable);
      };
      const parseSimpleFunctionParams = enc => {
        const head = executable.slice(enc.start, enc.body);
        const closeP = head.lastIndexOf(")");
        if (closeP >= 0) {
          const openP = findMatchingOpenParen(head, closeP);
          if (openP < 0) return null;
          const inner = head.slice(openP + 1, closeP);
          const params = [];
          let start = 0;
          let depth = 0;
          for (let k = 0; k <= inner.length; k++) {
            const ch = inner[k];
            if (k === inner.length || (ch === "," && depth === 0)) {
              const part = inner.slice(start, k).trim();
              if (part !== "" || k < inner.length) {
                const simple = /^([A-Za-z_$][\w$]*)(?:\s*=(?![=>])([\s\S]*))?$/.exec(part);
                if (!simple) return null;
                params.push({
                  name: simple[1],
                  hasDefault: simple[2] !== undefined,
                  defaultText: simple[2] ?? "",
                  defaultOffset: enc.start + openP + 1 + start + (simple[2] !== undefined ? inner.slice(start, k).indexOf("=") + 1 : 0),
                });
              }
              start = k + 1;
            } else if (ch === "(" || ch === "[" || ch === "{") depth++;
            else if (ch === ")" || ch === "]" || ch === "}") depth--;
          }
          return params;
        }
        const single = /^\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*=>\s*$/.exec(head);
        return single ? [{ name: single[1], hasDefault: false, defaultText: "", defaultOffset: -1 }] : null;
      };
      const isDirectDomEventListenerCallback = enc => {
        if (enc.name) return false;
        const beforeEnc = executable.slice(0, enc.start).replace(/\basync\s*$/, "");
        const beforeLit = literalSource.slice(0, enc.start).replace(/\basync\s*$/, "");
        if (!/^\s*[,)]/.test(executable.slice(enc.end))) return false;
        const m = /(?<![\w$.])(?:(?:(window|globalThis|self)\s*\.\s*)?(document)\s*\.\s*|(window|globalThis|self)\s*\.\s*)?(addEventListener)\s*\(\s*(['"])(?:[^'"\\\r\n]|\\[\s\S])*\5\s*,\s*$/.exec(beforeLit);
        if (!m) return false;
        const matchStart = beforeLit.length - m[0].length;
        if (executable[matchStart] !== literalSource[matchStart]) return false;
        if (/\.\s*$/.test(beforeEnc.slice(0, matchStart))) return false;
        if (m[1] && !isUnshadowedGlobalBinding(m[1])) return false;
        if (m[2] && !m[1] && !isUnshadowedGlobalBinding(m[2])) return false;
        if (m[3] && !isUnshadowedGlobalBinding(m[3])) return false;
        if (!m[1] && !m[2] && !m[3] && !isUnshadowedGlobalBinding(m[4])) return false;
        return !hasDirectPropertyMutation("addEventListener", memberStart =>
          isProvenUnrelatedReceiver(memberStart, { allowObjectCreate: true, disallowSetters: true })
        );
      };
      const removalCallbackMemo = new Map();
      const MAX_REMOVAL_CB_STEPS = 128;
      const MAX_REMOVAL_CB_DEPTH = 32;
      const classifyRemovalCallback = (
        exprText,
        refIndex,
        seen = new Set(),
        budget = { steps: 0, exhausted: false, cycleHit: false },
        depth = 0
      ) => {
        if (budget.exhausted || depth > MAX_REMOVAL_CB_DEPTH || ++budget.steps > MAX_REMOVAL_CB_STEPS) {
          budget.exhausted = true;
          return "unresolved";
        }
        const { text, offset } = unwrapParensWithOffset(exprText, refIndex);
        if (!text) return "unresolved";
        if (
          /^(?:null|true|false)$/.test(text) ||
          /^(?:'[ \t\r\n]*'|"[ \t\r\n]*"|\x60[ \t\r\n]*\x60)$/.test(text) ||
          /^(?:0[xX][0-9a-fA-F_]+n?|0[bB][01_]+n?|0[oO][0-7_]+n?|\d[\d_]*n|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?\d[\d_]*)?|\.\d[\d_]*(?:[eE][+-]?\d[\d_]*)?)$/.test(text) ||
          (text.startsWith("{") && text.endsWith("}") && findMatchingClose(text, 0, "{", "}") === text.length - 1) ||
          (text.startsWith("[") && text.endsWith("]") && findMatchingClose(text, 0, "[", "]") === text.length - 1) ||
          isFreshFunctionOrArrowExpr(text)
        ) {
          return "different";
        }
        const ternary = splitTopLevelTernary(text, offset);
        if (ternary) {
          const cons = classifyRemovalCallback(ternary.consText, ternary.consOffset, seen, budget, depth + 1);
          if (cons === "unresolved" || budget.exhausted) return "unresolved";
          const alt = classifyRemovalCallback(ternary.altText, ternary.altOffset, seen, budget, depth + 1);
          if (cons === "different" && alt === "different") return "different";
          if (cons === "same" && alt === "same") return "same";
          return "unresolved";
        }
        if (text.endsWith(")")) {
          const openP = findMatchingOpenParen(text, text.length - 1);
          if (openP > 0) {
            const beforeCall = text.slice(0, openP).trimEnd();
            const bindMatch = /\.\s*bind$/.exec(beforeCall);
            if (bindMatch && isUnwrittenBindMethod()) {
              const calleeRaw = beforeCall.slice(0, bindMatch.index);
              const { text: calleeText, offset: calleeOffset } = unwrapParensWithOffset(calleeRaw, offset);
              if (/^[A-Za-z_$][\w$]*$/.test(calleeText)) {
                const calleeClass = classifyRemovalCallback(calleeText, calleeOffset, seen, budget, depth + 1);
                if (calleeClass === "same" || calleeClass === "different") {
                  // Only proven function targets inherit Function.prototype.bind and return a fresh bound function.
                  if (calleeClass === "same" ||
                      functions.some(f => f.name === calleeText && isDeclarationPosition(executable, f.start) && isBindingVisibleAt(calleeText, f.nameIndex, blockPathAt(f.start), calleeOffset))) {
                    return "different";
                  }
                }
              } else if (isFreshFunctionOrArrowExpr(calleeText)) {
                return "different";
              }
            }
          }
        }
        if (!/^[A-Za-z_$][\w$]*$/.test(text)) return "unresolved";
        const ident = text;
        const candidates = collectCallbackBindings(ident, offset);
        if (candidates.length === 0) {
          if (hasEnclosingWith(offset, [])) return "unresolved";
          return ident === "undefined" && isUnshadowedGlobalBinding("undefined") ? "different" : "unresolved";
        }
        const best = candidates[0];
        if (hasEnclosingWith(offset, best.path)) return "unresolved";
        // Check if this binding resolves directly to the registered callback `fn`.
        if (ident === callableName && resolvesToCallableBinding(fn, callableName, callableNameIndex, boundDecl, offset)) {
          return "same";
        }
        if (best.kind === "fn-expr-name") {
          return best.enc === fn ? "same" : "different";
        }
        if (best.kind === "function" || best.kind === "class") {
          const sameScopeDecls = candidates.filter(c => c.depth === best.depth && (c.kind === "function" || c.kind === "class" || c.kind === "var-decl"));
          if (sameScopeDecls.length > 1) return "unresolved";
          if (best.kind === "function" && best.kwIndex === fn.start) return "same";
          const canAliasGlobal = best.kind === "function" && best.path.length === 0;
          return mayWriteBinding(ident, best, canAliasGlobal) ? "unresolved" : "different";
        }
        if (best.kind === "var-decl") {
          const sameScopeOther = candidates.filter(c => c.depth === best.depth && c !== best && (c.kind === "function" || c.kind === "class"));
          if (sameScopeOther.length > 0) return "unresolved";
          const cacheKey = `${ident}@${best.path.join(",")}`;
          if (seen.has(cacheKey)) {
            budget.cycleHit = true;
            return "unresolved";
          }
          // A for head assigns its `var` from the initializer or each `of`/`in` step, and a destructuring
          // pattern from part of its source, so neither the initializer nor a default proves the value.
          if (best.decls.some(d => d.hasOpaqueValue && canSiteRunAfter(offset, d.kwIndex))) return "unresolved";
          const reachableInits = best.decls.filter(d => d.hasInit && canSiteRunAfter(offset, d.kwIndex));
          const memoKey = `var:${cacheKey}:${reachableInits.map(d => d.kwIndex).join(",")}`;
          if (removalCallbackMemo.has(memoKey)) return removalCallbackMemo.get(memoKey);
          const nextSeen = new Set(seen).add(cacheKey);
          const cbCanAliasGlobal = best.decls.some(d => d.kind === "var") && best.path.length === 0;
          const declNameSet = new Set(best.decls.map(d => d.namePos));
          if (mayWriteBinding(ident, best, cbCanAliasGlobal, declNameSet)) {
            removalCallbackMemo.set(memoKey, "unresolved");
            return "unresolved";
          }
          if (reachableInits.length === 0) {
            const emptyRes = candidates.some(c => c.depth === best.depth && c.kind === "param") ? "unresolved" : "different";
            removalCallbackMemo.set(memoKey, emptyRes);
            return emptyRes;
          }
          const prevCycleHit = budget.cycleHit;
          budget.cycleHit = false;
          const results = [];
          for (const d of reachableInits) {
            const rhsEnd = extractRhsSpan(d.rhsStart);
            const rhsUnwrapped = unwrapParensWithOffset(executable.slice(d.rhsStart, rhsEnd), d.rhsStart);
            const r = classifyRemovalCallback(rhsUnwrapped.text, rhsUnwrapped.offset, nextSeen, budget, depth + 1);
            results.push(r);
            if (r === "unresolved" || budget.exhausted) break;
          }
          const myCycleHit = budget.cycleHit;
          budget.cycleHit = prevCycleHit || myCycleHit;
          const res =
            !budget.exhausted && results.length === reachableInits.length && results.every(r => r === "different")
              ? "different"
              : !budget.exhausted && results.length === reachableInits.length && results.every(r => r === "same")
                ? "same"
                : "unresolved";
          if (!budget.exhausted && !myCycleHit) {
            removalCallbackMemo.set(memoKey, res);
          }
          return res;
        }
        if (best.kind === "param") {
          const enc = best.enc;
          const paramKey = `param:${ident}@${enc.start}`;
          if (seen.has(paramKey)) {
            budget.cycleHit = true;
            return "unresolved";
          }
          if (removalCallbackMemo.has(paramKey)) return removalCallbackMemo.get(paramKey);
          if (mayWriteBinding(ident, best, false)) {
            removalCallbackMemo.set(paramKey, "unresolved");
            return "unresolved";
          }
          const params = parseSimpleFunctionParams(enc);
          if (!params) {
            removalCallbackMemo.set(paramKey, "unresolved");
            return "unresolved";
          }
          const paramIdx = params.findIndex(p => p.name === ident);
          if (paramIdx < 0) {
            removalCallbackMemo.set(paramKey, "unresolved");
            return "unresolved";
          }
          const param = params[paramIdx];
          const iife = findIifeInvocation(enc);
          if (iife) {
            const iifeArgs = parseCallArgsWithSpans(iife.openParen);
            if (!iifeArgs || iifeArgs.slice(0, paramIdx + 1).some(a => executable.slice(a.start, a.end).trimStart().startsWith("..."))) {
              removalCallbackMemo.set(paramKey, "unresolved");
              return "unresolved";
            }
            const nextSeen = new Set(seen).add(paramKey);
            const prevCycleHit = budget.cycleHit;
            budget.cycleHit = false;
            let res;
            if (paramIdx < iifeArgs.length) {
              const argSlice = executable.slice(iifeArgs[paramIdx].start, iifeArgs[paramIdx].end);
              const argRes = classifyRemovalCallback(argSlice, iifeArgs[paramIdx].start, nextSeen, budget, depth + 1);
              if (!param.hasDefault) {
                res = argRes;
              } else if (argRes !== "different" || budget.exhausted) {
                res = "unresolved";
              } else {
                const defRes = classifyRemovalCallback(param.defaultText, param.defaultOffset, nextSeen, budget, depth + 1);
                res = defRes === "different" ? "different" : "unresolved";
              }
            } else if (!param.hasDefault) {
              res = "different";
            } else {
              res = classifyRemovalCallback(param.defaultText, param.defaultOffset, nextSeen, budget, depth + 1);
            }
            const myCycleHit = budget.cycleHit;
            budget.cycleHit = prevCycleHit || myCycleHit;
            if (!budget.exhausted && !myCycleHit) {
              removalCallbackMemo.set(paramKey, res);
            }
            return res;
          }
          const res = !param.hasDefault && isDirectDomEventListenerCallback(enc) ? "different" : "unresolved";
          removalCallbackMemo.set(paramKey, res);
          return res;
        }
        return "unresolved";
      };
      const removeRe = /(?<![\w$.])(?:(?:(window|globalThis|self)\s*\.\s*)?(document)\s*\.\s*|(window|globalThis|self)\s*\.\s*)?(removeEventListener)\s*\(/g;
      for (const m of literalSource.matchAll(removeRe)) {
        if (executable[m.index] !== literalSource[m.index]) continue;
        if (/\.\s*$/.test(executable.slice(0, m.index))) continue;
        const [, docOwner, docName, winOwner, methodName] = m;
        const remTarget = docName ? "document" : "window";
        if (remTarget !== addTarget) continue;
        if (docOwner && !isUnshadowedGlobalBinding(docOwner)) continue;
        if (docName) {
          if (!docOwner && !isUnshadowedGlobalBinding(docName)) continue;
          if (!isUnwrittenDocumentRemoveEventListener()) continue;
        } else if (winOwner) {
          if (!isUnshadowedGlobalBinding(winOwner)) continue;
          if (!isUnreplacedWindowRemoveEventListener()) continue;
        } else {
          if (!isUnshadowedGlobalBinding(methodName)) continue;
        }
        const remArgs = parseCallArgsWithSpans(m.index + m[0].length - 1);
        if (!remArgs || remArgs.length < 2) continue;
        const remEvMatch = /^(['"])((?:[^\\]|\\.)*)\1$/.exec(remArgs[0].text);
        if (!remEvMatch) continue;
        if (decodeQuotedEntryEscapes(remEvMatch[2]) !== addEvent) continue;
        const cbSlice = executable.slice(remArgs[1].start, remArgs[1].end);
        const { text: unwrappedCb, offset: remCbIndex } = unwrapParensWithOffset(cbSlice, remArgs[1].start);
        const cbMatch = classifyRemovalCallback(unwrappedCb, remCbIndex);
        if (cbMatch === "different") continue;
        const remCapture = extractCaptureOption(remArgs[2]?.text);
        if (addCapture !== "unknown" && remCapture !== "unknown" && addCapture !== remCapture) continue;
        if (!canRunBeforeDispatch(m.index)) continue;
        return true;
      }
      return false;
    };
    const getTimerSuppliedArgs = timerSite => {
      if (timerSite < 0) return [];
      const head = /^(?:(?:window|globalThis|self)\s*\.\s*)?(setTimeout|requestAnimationFrame|queueMicrotask)\s*\(/.exec(executable.slice(timerSite));
      if (!head) return [];
      if (head[1] === "requestAnimationFrame") return ["0"];
      if (head[1] !== "setTimeout") return [];
      const timerArgs = parseCallArgsWithSpans(timerSite + head[0].length - 1);
      if (!timerArgs || timerArgs.length <= 2) return [];
      return timerArgs
        .slice(2)
        .map(arg => executable.slice(arg.start, arg.end).trim())
        .filter((arg, idx, arr) => !(arg === "" && idx === arr.length - 1));
    };
    const isDirectOrCallbackActivation = (fn, iifeOnly = false) => {
      const rawBefore = executable.slice(0, fn.start);
      const beforeFn = rawBefore.replace(/\basync\s*$/, "");
      const beforeFnLit = literalSource.slice(0, fn.start).replace(/\basync\s*$/, "");
      const afterFn = executable.slice(fn.end);
      const iife = findIifeInvocation(fn);
      if (iife && areSafeIifeArgs(iife.openParen) && areSafeCallParams(fn, iife.openParen) && isReachableSite(iife.start)) return true;
      if (iifeOnly) return false;
      // Timer callback: setTimeout/requestAnimationFrame/queueMicrotask with unshadowed scheduler.
      const endsAtArgument = /^\s*[,)]/.test(afterFn);
      const timerSite = endsAtArgument ? findTimerActivationSite(beforeFn, fn) : -1;
      const timerSuppliedArgs = getTimerSuppliedArgs(timerSite);
      if (timerSite >= 0 && areSafeCallParams(fn, timerSuppliedArgs) && isReachableSite(timerSite)) return true;
      // Document/window load lifecycle callback on a supported, unshadowed receiver.
      const lifecycleSite = endsAtArgument ? findLifecycleActivationSite(beforeFn, beforeFnLit) : -1;
      if (lifecycleSite >= 0 && areSafeCallParams(fn, ["0"]) && isReachableSite(lifecycleSite) && isLifecycleOrderProven(lifecycleSite) && !hasUnprovenLifecycleSignal(lifecycleSite)) {
        return true;
      }
      return false;
    };
    const callableInventory = callableScopes(executable, functions, codeDelimiters);
    const isBindingVisibleAt = createIsBindingVisibleAt(executable, functions, blockPathAt, isPathPrefix, callableInventory, codeDelimiters);
    let withStatementsCache = null;
    const getWithStatements = () => {
      if (withStatementsCache === null) {
        const fnBodySet = new Set(callableInventory.map(f => f.body));
        withStatementsCache = collectWithStatements(executable, fnBodySet, blockPathAt, codeDelimiters);
      }
      return withStatementsCache;
    };
    const hasEnclosingWith = (offset, bindingPath) => {
      for (const ws of getWithStatements()) {
        if (ws.bodyStart <= offset && offset < ws.end && bindingPath.length <= ws.outerPath.length && isPathPrefix(bindingPath, ws.outerPath)) {
          return true;
        }
      }
      return false;
    };
    const parameterBindingsOf = enc => {
      const head = executable.slice(enc.start, enc.body);
      const closeP = head.lastIndexOf(")");
      if (closeP >= 0) {
        const openP = findMatchingOpenParen(head, closeP);
        if (openP < 0) return [];
        return collectDeclaredBindings(head.slice(openP + 1, closeP), 0, false, false)
          .map(b => ({ name: b.name, pos: enc.start + openP + 1 + b.pos }));
      }
      const singleParam = /^\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*=>/.exec(head);
      return singleParam ? [{ name: singleParam[1], pos: enc.start + singleParam[0].indexOf(singleParam[1]) }] : [];
    };
    // Gather all statically enclosing bindings for `ident` at `offset`, innermost lexical binding first.
    // Precedence at equal path depth: block/fn-body decls > params > named fn expr self-name.
    const collectCallbackBindings = (ident, offset) => {
      const refPath = blockPathAt(offset);
      const candidates = [];
      for (const enc of callableInventory) {
        if (!(enc.start < offset && offset < enc.end)) continue;
        const fnBodyPath = [...blockPathAt(enc.start), enc.body];
        if (enc.body < offset) {
          if (parameterBindingsOf(enc).some(b => b.name === ident)) {
            candidates.push({ kind: "param", path: fnBodyPath, depth: fnBodyPath.length, rank: 2, enc });
          }
        }
        if (enc.name === ident && offset !== enc.nameIndex && !isDeclarationPosition(executable, enc.start)) {
          const fnExprPath = blockPathAt(enc.start);
          candidates.push({ kind: "fn-expr-name", path: fnExprPath, depth: fnBodyPath.length, rank: 1, enc });
        }
      }
      for (let idx = 0; idx < refPath.length; idx++) {
        const block = refPath[idx];
        const beforeBlock = executable.slice(0, block);
        const subPath = refPath.slice(0, idx + 1);
        if (catchHeaderBindsName(beforeBlock, ident)) {
          candidates.push({ kind: "catch-param", path: subPath, depth: subPath.length, rank: 2 });
        }
        if (forHeaderDeclares(beforeBlock, ident, false)) {
          candidates.push({ kind: "for-header", path: subPath, depth: subPath.length, rank: 2 });
        }
      }
      const declGroupsByPathKey = new Map();
      const esc = ident.replace(/\$/g, "\\$");
      for (const kw of matchDeclarationKeywords(executable, true)) {
        const kind = kw[1];
        const afterKw = kw.index + kw[0].length;
        if (kind.startsWith("function") || kind === "class") {
          const idMatch = /^\s+([A-Za-z_$][\w$]*)/.exec(executable.slice(afterKw));
          if (!idMatch || idMatch[1] !== ident) continue;
          if (!isDeclarationPosition(executable, kw.index)) continue;
          const declPath = blockPathAt(kw.index);
          if (!isPathPrefix(declPath, refPath)) continue;
          const namePos = afterKw + idMatch[0].length - ident.length;
          candidates.push({ kind: kind.startsWith("function") ? "function" : "class", path: declPath, depth: declPath.length, rank: 3, kwIndex: kw.index, namePos });
          continue;
        }
        if (kind === "import") {
          const semi = executable.indexOf(";", afterKw);
          const nl = executable.indexOf("\n", afterKw);
          const endPos = Math.min(semi < 0 ? executable.length : semi, nl < 0 ? executable.length : nl);
          if (new RegExp(`(?<![\\w$.])${esc}(?![\\w$])`).test(executable.slice(afterKw, endPos))) {
            const declPath = blockPathAt(kw.index);
            if (isPathPrefix(declPath, refPath)) {
              candidates.push({ kind: "import", path: declPath, depth: declPath.length, rank: 3 });
            }
          }
          continue;
        }
        const forHead = /(?<![\w$.])for(?:\s+await)?\s*\(\s*$/.exec(executable.slice(0, kw.index));
        for (const binding of collectDeclaredBindings(executable, afterKw, forHead !== null)) {
          if (binding.name !== ident) continue;
          const rawDeclPath = blockPathAt(kw.index);
          if (forHead !== null && (kind === "let" || kind === "const")) {
            const ext = findForLoopExtent(executable, forHead.index);
            if (ext && ext.openParen < offset && offset < ext.end && isPathPrefix(rawDeclPath, refPath)) {
              candidates.push({ kind: "for-header", path: rawDeclPath, depth: rawDeclPath.length + 0.5, rank: 3 });
            }
            continue;
          }
          let declPath = rawDeclPath;
          if (kind === "var") {
            const encFn = callableInventory.filter(f => f.body < kw.index && kw.index < f.end).at(-1);
            declPath = encFn ? rawDeclPath.slice(0, rawDeclPath.indexOf(encFn.body) + 1) : [];
          }
          if (!isPathPrefix(declPath, refPath)) continue;
          const eqMatch = /^\s*=(?![=>])/.exec(executable.slice(binding.pos + ident.length));
          const key = declPath.join(",");
          let group = declGroupsByPathKey.get(key);
          if (!group) {
            group = { kind: "var-decl", path: declPath, depth: declPath.length, rank: 3, decls: [] };
            declGroupsByPathKey.set(key, group);
            candidates.push(group);
          }
          group.decls.push({
            kind,
            kwIndex: kw.index,
            namePos: binding.pos,
            hasInit: eqMatch !== null && forHead === null,
            hasOpaqueValue: forHead !== null || binding.inPattern,
            rhsStart: eqMatch !== null ? binding.pos + ident.length + eqMatch[0].length : -1,
          });
        }
      }
      // `var cb;` beside `function cb() {}` keeps the function as the value, so it is not a second binding.
      const isBareRedeclaration = c =>
        c.kind === "var-decl" &&
        c.decls.every(d => d.kind === "var" && !d.hasInit && !d.hasOpaqueValue) &&
        candidates.some(other => other.kind === "function" && other.depth === c.depth);
      return candidates
        .filter(c => !isBareRedeclaration(c))
        .sort((a, b) => (b.depth - a.depth) || (b.rank - a.rank));
    };
    // `run()` followed by a block on the next line looks like a method body, so its scope is not proven.
    const isAmbiguousCallable = enc =>
      executable[enc.start] === "(" && /\)\s*[\r\n\u2028\u2029]\s*$/.test(executable.slice(enc.start, enc.body));
    // False only when every write outside `ignored` provably targets a binding nested inside `best`.
    const mayWriteBinding = (ident, best, canAliasGlobal, ignored = new Set()) => {
      const writes = writeIndexes(ident, canAliasGlobal);
      if (writes.exhausted) return true;
      const candidates = Array.from(writes).filter(w => !ignored.has(w));
      if (candidates.length === 0) return false;
      // If the scope of `best` is not proven, a write outside it may reach the same binding.
      if (callableInventory.some(enc => best.path.includes(enc.body) && isAmbiguousCallable(enc))) return true;
      // Writes through the global object (`window.cb = …`) ignore lexical shadowing.
      const bareWrites = canAliasGlobal ? writeIndexes(ident, false) : writes;
      return candidates.some(w => {
        if (!isPathPrefix(best.path, blockPathAt(w))) return false;
        if (!bareWrites.has(w)) return true;
        const inner = callableInventory.filter(enc => enc.start < w && w < enc.end && !best.path.includes(enc.body));
        if (inner.some(isAmbiguousCallable)) return true;
        // `(cb = draw) => {}` writes the parameter itself, ahead of the body that `best` lookups start from.
        if (inner.some(enc => w < enc.body && parameterBindingsOf(enc).some(b => b.name === ident && b.pos === w))) return false;
        const target = collectCallbackBindings(ident, w)[0];
        if (!target || target.depth <= best.depth) return true;
        // `with (window) { cb = draw; }` can reach the global binding past an inner `cb`.
        if (hasEnclosingWith(w, target.path)) return true;
        // Sloppy mode copies a function declared in a block to the enclosing var binding.
        return target.kind === "function" && !callableInventory.some(enc => enc.body === target.path.at(-1));
      });
    };
    const mayReassignCallable = (name, nameIndex, canAliasGlobal) => {
      const binding = collectCallbackBindings(name, nameIndex)[0];
      return !binding || mayWriteBinding(name, binding, canAliasGlobal, new Set([nameIndex]));
    };
    const resolvesToCallableBinding = (fn, callableName, callableNameIndex, boundDecl, refIndex) => {
      const refPath = blockPathAt(refIndex);
      let declPath;
      if (fn.name) {
        const beforeDecl = executable.slice(0, fn.start).replace(/\basync\s*$/, "").trimEnd();
        const isFnDecl = beforeDecl === "" || /[;{}]$/.test(beforeDecl) || /(?<![\w$.])export(?:\s+default)?$/.test(beforeDecl);
        if (!isFnDecl) return false;
        declPath = blockPathAt(fn.start);
        if (!isPathPrefix(declPath, refPath)) return false;
        // Reassignment to the function declaration binding makes the resolved target unproven.
        if (mayReassignCallable(callableName, callableNameIndex, declPath.length === 0)) return false;
      } else {
        const declKind = boundDecl[1].trim();
        const rawDeclPath = blockPathAt(boundDecl.index);
        if (declKind === "var") {
          const enclosingFn = functions.filter(f => f.body < boundDecl.index && boundDecl.index < f.end).at(-1);
          declPath = enclosingFn ? rawDeclPath.slice(0, rawDeclPath.indexOf(enclosingFn.body) + 1) : [];
        } else {
          declPath = rawDeclPath;
        }
        if (!isPathPrefix(declPath, refPath)) return false;
      }
      return isBindingVisibleAt(callableName, callableNameIndex, declPath, refIndex);
    };
    // References that resolve to a named helper, or null when a write or a `with` leaves them unproven.
    const resolveHelperRefs = (helper, name, nameIndex, boundDecl, canAliasGlobal) => {
      if (mayReassignCallable(name, nameIndex, canAliasGlobal)) return null;
      const bindingPath = collectCallbackBindings(name, nameIndex)[0].path;
      const refs = [];
      for (const ref of executable.matchAll(new RegExp(`(?<![\\w$]|\\.\\s*)${name.replace(/\$/g, "\\$")}(?![\\w$])`, "g"))) {
        if (ref.index === nameIndex) continue;
        if (resolvesToCallableBinding(helper, name, nameIndex, boundDecl, ref.index)) refs.push(ref);
        else if (hasEnclosingWith(ref.index, bindingPath)) return null;
      }
      return refs;
    };
    for (const fn of functions.filter(fn => fn.body < pos && pos < fn.end)) {
      if (hasPriorExit(fn.body + 1, pos)) return false;
      if (certifiedLoopOpen !== undefined && fn.body > certifiedLoopOpen) {
        const beforeFn = executable.slice(0, fn.start).replace(/\basync\s*$/, "");
        const afterFn = executable.slice(fn.end);
        const timerSite = /^\s*[,)]/.test(afterFn) ? findTimerActivationSite(beforeFn, fn) : -1;
        if (timerSite < 0 || !areSafeCallParams(fn, getTimerSuppliedArgs(timerSite))) return false;
        continue;
      }
      if (seen.has(fn)) continue;
      if (active.has(fn)) return false;
      active.add(fn);
      const isGenerator = /^function\s*\*/.test(executable.slice(fn.start, fn.body));
      let invoked = !isGenerator && isDirectOrCallbackActivation(fn);
      const rawBeforeFn = executable.slice(0, fn.start).replace(/\basync\s*$/, "");
      const isCompleteFnInitializer = /^[ \t]*(?:[;,}]|$|[\r\n](?!\s*(?:[([`.+\-*/%<>=!&|^?:]|\b(?:in|instanceof)\b)))/.test(executable.slice(fn.end));
      const boundDecl = !fn.name && isCompleteFnInitializer ? /\b((?:const|let|var)\s+)([A-Za-z_$][\w$]*)\s*=\s*$/.exec(rawBeforeFn) : null;
      const boundName = boundDecl?.[2];
      const boundNameIndex = boundDecl ? boundDecl.index + boundDecl[1].length : -1;
      const boundCanAliasGlobal = Boolean(boundDecl) && /^var\b/.test(boundDecl[1]) && !functions.some(f => f.body < boundDecl.index && boundDecl.index < f.end);
      const callableName = fn.name ?? (boundName && !mayReassignCallable(boundName, boundNameIndex, boundCanAliasGlobal) ? boundName : undefined);
      const callableNameIndex = fn.name ? fn.nameIndex : boundNameIndex;
      if (!invoked && !isGenerator && callableName) {
        const fnSegment = segmentOf(fn.start);
        const refs = executable.matchAll(new RegExp(`(?<![\\w$]|\\.\\s*)${callableName.replace(/\$/g, "\\$")}(?![\\w$])`, "g"));
        for (const ref of refs) {
          if (ref.index === callableNameIndex) continue;
          if (!fn.name && ref.index < fn.end) continue;
          const refSegment = segmentOf(ref.index);
          if (fnSegment >= 0 && refSegment >= 0 && refSegment < fnSegment) continue;
          const afterRef = executable.slice(ref.index + ref[0].length);
          const isConstructed = /(?<![\w$.])new\s*$/.test(executable.slice(0, ref.index));
          const nonConstructible = isGenerator || /=>/.test(executable.slice(fn.start, fn.body));
          const callOpenMatch = /^\s*\(/.exec(afterRef);
          const callOpenParen = callOpenMatch ? ref.index + ref[0].length + callOpenMatch[0].length - 1 : -1;
          const isCall = callOpenParen >= 0 && !(isConstructed && nonConstructible) && areSafeIifeArgs(callOpenParen) && areSafeCallParams(fn, callOpenParen);
          const lifecycleSite = /^\s*[,)]/.test(afterRef)
            ? findLifecycleActivationSite(executable.slice(0, ref.index), literalSource.slice(0, ref.index))
            : -1;
          const timerSite = /^\s*[,)]/.test(afterRef) ? findTimerActivationSite(executable.slice(0, ref.index), fn) : -1;
          const isLifecycle = lifecycleSite >= 0 && areSafeCallParams(fn, ["0"]);
          const timerSuppliedArgs = getTimerSuppliedArgs(timerSite);
          const isTimer = timerSite >= 0 && areSafeCallParams(fn, timerSuppliedArgs);
          if (!isCall && !isLifecycle && !isTimer) continue;
          if (!resolvesToCallableBinding(fn, callableName, callableNameIndex, boundDecl, ref.index)) continue;
          const siteIndex = isCall ? ref.index : (isLifecycle ? lifecycleSite : timerSite);
          if (isReachableSite(siteIndex) && (isCall || !isLifecycle || (isLifecycleOrderProven(lifecycleSite) && !hasUnprovenLifecycleSignal(lifecycleSite) && !isLifecycleListenerRemoved(lifecycleSite, fn, callableName, callableNameIndex, boundDecl)))) {
            invoked = true;
            break;
          }
        }
      }
      active.delete(fn);
      if (!invoked) return false;
      seen.add(fn);
    }
    return true;
  };
  if (renderUses.length === 0) {
    if (suffixFreeCalls.length === 0) return undefined;
    const targets = new Set(suffixFreeCalls.map(entry => entry.call));
    const paths = new Map();
    const blocks = [];
    for (let index = 0; index < executable.length; index++) {
      if (targets.has(index)) paths.set(index, [...blocks]);
      if (executable[index] === "{") blocks.push(index);
      else if (executable[index] === "}") {
        if (blocks.length === 0) return null;
        blocks.pop();
      }
    }
    if (blocks.length > 0) return null;
    for (const { call: callIndex, certifiedLoopOpen } of suffixFreeCalls) {
      const callPath = paths.get(callIndex);
      const uncertifiedBlocks = certifiedLoopOpen === undefined
        ? callPath
        : callPath.filter(block => block < certifiedLoopOpen);
      if (uncertifiedBlocks.some(block => !functionHead.test(executable.slice(0, block)))) return null;
      if (!hasReachableActivation(callIndex, certifiedLoopOpen)) return null;
      let depth = 0;
      for (let i = 0; i < callIndex; i++) {
        if (executable[i] === "{") depth++;
        else if (executable[i] === "}") depth--;
        else if (depth === 0 && !/[\w$]/.test(executable[i - 1] ?? "")) {
          exitKeyword.lastIndex = i;
          if (exitKeyword.test(executable)) return null;
        }
      }
      if (certifiedLoopOpen === undefined && isUnbracedOrShortCircuited(callIndex, callPath)) return null;
    }
    return undefined;
  }
  // Selector collection is scope-wide: it cannot associate mixed calls with
  // individual cards. Preserve the ambiguity instead of applying one suffix to all.
  if (suffixFreeCalls.length > 0 || renderUses.some(use => use.base !== renderUses[0].base)) return null;
  // Locate the declaration in code, then read its literal from the offset-aligned view.
  const declaration = /\b(?:var|let|const)\s+CLASSDEFS\s*=/.exec(executable);
  if (!declaration) return null;
  const declarationName = declaration.index + declaration[0].indexOf("CLASSDEFS");
  const allowedNames = new Set([declarationName, ...renderUses.map(use => use.index)]);
  // Parameters, destructuring, catch bindings and other references require
  // lexical analysis beyond this literal-only evaluator. Never guess an outer binding.
  if (Array.from(executable.matchAll(/\bCLASSDEFS\b/g)).some(name => !allowedNames.has(name.index))) return null;
  const targets = new Set([declaration.index, ...renderUses.map(use => use.call)]);
  const paths = new Map();
  const blocks = [];
  for (let index = 0; index < executable.length; index++) {
    if (targets.has(index)) paths.set(index, [...blocks]);
    if (executable[index] === "{") blocks.push(index);
    else if (executable[index] === "}") {
      if (blocks.length === 0) return null;
      blocks.pop();
    }
  }
  if (blocks.length > 0) return null;
  const declarationPath = paths.get(declaration.index);
  if (renderUses.some(use => declaration.index > use.call || !declarationPath.every((block, index) => paths.get(use.call)?.[index] === block))) return null;
  if (declaration) {
    const initialWrite = declaration.index + declaration[0].indexOf("CLASSDEFS");
    // Additional writes (including global object property writes in classic scripts) may run
    // under control flow or in callbacks. Do not certify an initializer without establishing
    // the value at render time.
    const classDefsCanAliasGlobal = /^var\b/.test(declaration[0]) && !functions.some(fn => fn.body < declaration.index && declaration.index < fn.end);
    if (Array.from(writeIndexes("CLASSDEFS", classDefsCanAliasGlobal)).some(write => write !== initialWrite)) return null;
  }
  const initializerSource = declaration && literalSource.slice(declaration.index);
  const initializer = initializerSource && /^(?:var|let|const)\s+CLASSDEFS\s*=\s*((?:'(?:[^'\\\r\n]|\\.)*'|"(?:[^"\\\r\n]|\\.)*")(?:\s*\+\s*(?:'(?:[^'\\\r\n]|\\.)*'|"(?:[^"\\\r\n]|\\.)*"))*)/.exec(initializerSource);
  // Check the remainder separately so a failed terminator cannot backtrack to a
  // partial concatenation. A newline permits ASI only without an expression continuation.
  const complete = initializer && /^[ \t]*(?:;|$|[\r\n](?!\s*(?:[([`.+\-*/%<>=!&|^?:,\\]|\b(?:in|instanceof)\b)))/.test(initializerSource.slice(initializer[0].length));
  const literal = complete && initializer[1];
  if (!literal) return null;
  const initializedAt = declaration.index + initializer[0].length;
  // Textual order is not reachability. Certify CLASSDEFS only when each render call is
  // established as reachable: no unconditional exit at the declaration's block level before
  // the call, and every uncertified block entered beyond the declaration is a function body
  // (if/else/switch/try and unproven loops may skip the call). Anything else stays unresolved.
  for (const use of renderUses) {
    const callPath = paths.get(use.call);
    const uncertifiedBlocks = use.certifiedLoopOpen === undefined
      ? callPath.slice(declarationPath.length)
      : callPath.slice(declarationPath.length).filter(block => block < use.certifiedLoopOpen);
    if (uncertifiedBlocks.some(block => !functionHead.test(executable.slice(0, block)))) return null;
    if (!hasReachableActivation(use.call, use.certifiedLoopOpen)) return null;
    let depth = 0;
    for (let i = initializedAt; i < use.call; i++) {
      if (executable[i] === "{") depth++;
      else if (executable[i] === "}") depth--;
      else if (depth === 0 && !/[\w$]/.test(executable[i - 1] ?? "")) {
        exitKeyword.lastIndex = i;
        if (exitKeyword.test(executable)) return null;
      }
    }
    if (use.certifiedLoopOpen === undefined && isUnbracedOrShortCircuited(use.call, callPath)) return null;
  }
  if (!initializerRunsBefore(executable, declaration.index, initializedAt, declarationPath, renderUses.map(use => use.call), selectedScript.segments)) return null;
  const parts = Array.from(literal.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g), m => decodeQuotedEntryEscapes(m[1] ?? m[2], true));
  return parts.some(part => part === undefined) ? null : renderUses[0].base + parts.join("");
}

/** HTML class tokens are separated by ASCII whitespace only (not NBSP or other Unicode spaces). */
function classTokens(value) {
  return (value ?? "").split(/[ \t\n\r\f]+/).filter(Boolean);
}

/**
 * Determine the HTML document's compatibility mode from its leading DOCTYPE:
 * - "standards" for standards/almost-standards DOCTYPEs (exact-case ID/class matching)
 * - "quirks" for full HTML documents without a DOCTYPE or known quirks DOCTYPEs (ASCII case-insensitive)
 * - "unknown" for fragments or unrecognized DOCTYPEs whose mode cannot be proven
 */
function detectDocumentMode(src) {
  const leading = src.replace(/^\uFEFF/, "").replace(/^(?:[ \t\n\r\f]|<!--[\s\S]*?-->)*/g, "");
  const doctype = /^<!DOCTYPE\s+([^>]*)>/i.exec(leading);
  if (!doctype) {
    return /^<(?:html|head|body)(?=[\s/>])/i.test(leading) ? "quirks" : "unknown";
  }
  const body = doctype[1].trim();
  if (/^html(?:\s+SYSTEM\s+(?:"about:legacy-compat"|'about:legacy-compat'))?$/i.test(body)) {
    return "standards";
  }
  if (/^html\s+PUBLIC\s+["']-\/\/W3C\/\/DTD\s+(?:HTML\s+4\.01(?:\s+Strict)?|XHTML\s+1\.[01])\/\/EN["'](?:\s+["'][^"']+["'])?$/i.test(body)) {
    return "standards";
  }
  if (/^html\s+PUBLIC\s+["']-\/\/W3C\/\/DTD\s+HTML\s+4\.01\s+(?:Transitional|Frameset)\/\/EN["']\s+["'][^"']+["']$/i.test(body)) {
    return "standards";
  }
  if (/^html\s+PUBLIC\s+["']-\/\/(?:W3C|IETF)\/\/DTD\s+HTML\s+(?:4\.0(?:1)?\s+(?:Transitional|Frameset)|3\.2|2\.0)/i.test(body)) {
    return "quirks";
  }
  if (!/^html(?:\s|$)/i.test(body)) return "quirks";
  return "unknown";
}

/** Match static card selectors; returns true, false, or "ambiguous" when mode-dependent case folding is unproven. */
function matchesCardSelector(tag, selector, docMode = "unknown") {
  if (!/^(?:[A-Za-z][\w-]*)?(?:[.#]-?[A-Za-z_][\w-]*)*$/.test(selector) || !selector) return false;
  const element = /^([A-Za-z][\w-]*)/.exec(selector)?.[1];
  if (element && /^<([\w-]+)/.exec(tag)?.[1].toLowerCase() !== element.toLowerCase()) return false;
  const idAttr = readHtmlAttribute(tag, "id");
  const classes = classTokens(readHtmlAttribute(tag, "class"));
  const asciiLower = s => s.replace(/[A-Z]/g, c => c.toLowerCase());
  let ambiguous = false;
  for (const [, kind, value] of selector.matchAll(/([.#])([\w-]+)/g)) {
    const exact = kind === "#" ? idAttr === value : classes.includes(value);
    if (exact) continue;
    if (docMode === "standards") return false;
    const ci = kind === "#"
      ? idAttr !== undefined && asciiLower(idAttr) === asciiLower(value)
      : classes.some(c => asciiLower(c) === asciiLower(value));
    if (!ci) return false;
    if (docMode !== "quirks") ambiguous = true;
  }
  return ambiguous ? "ambiguous" : true;
}

/**
 * Materialize display-only payloads scoped to their owning code/diagram card.
 * Scripts and comments are opaque while finding nested div boundaries; no source JS is executed.
 * @param {string} src - Original HTML.
 * @returns {{html: string, unresolvedMermaidSources: string[]}} Restored HTML and blocking unresolved contributions.
 */
function materializePlainTextCards(src) {
  const docMode = detectDocumentMode(src);
  const scripts = [];
  const opaqueElements = [];
  const documentElements = [];
  const unresolvedMermaidSources = [];
  // <template> content is inert until a script instantiates it; its scripts never run in place.
  let templateDepth = 0;
  const stashed = src.replace(/<!--[\s\S]*?-->|<(style|xmp|iframe|noembed|noframes|noscript|textarea|title)(?=[\s/>])((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)(?:<\/\1\s*>|$)|<script(?=[\s/>])((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/script\s*>|<\/?[A-Za-z](?:[^>"']|"[^"]*"|'[^']*')*>/gi,
    (full, opaqueTag, opaqueAttrs, opaqueContent, attributes, payload) => {
      if (opaqueTag !== undefined) {
        if (templateDepth === 0) documentElements.push(`<${opaqueTag}${opaqueAttrs}>`);
        // Retain the opaque element's tag identity and document position while hiding its
        // raw-text contents so selector scans see the element without parsing its inner text.
        const content = /^(?:textarea|title)$/i.test(opaqueTag) ? opaqueContent : opaqueContent.replace(/&/g, "&amp;");
        opaqueElements.push(content.replace(/</g, "&lt;").replace(/>/g, "&gt;"));
        return `<${opaqueTag}${opaqueAttrs}>\u0000AUDITOPAQUE${opaqueElements.length - 1}\u0000</${opaqueTag}>`;
      }
      if (attributes === undefined) {
        // Template content is a separate fragment: keep the <template> element itself but do not
        // count its descendants as document elements for selector uniqueness.
        if (/^<[A-Za-z]/.test(full) && templateDepth === 0) documentElements.push(full);
        const template = /^<(\/?)template(?![\w:-])/i.exec(full);
        if (template) templateDepth = template[1] ? Math.max(0, templateDepth - 1) : templateDepth + 1;
        return full.startsWith("<!--") ? "" : full;
      }
      if (templateDepth === 0) documentElements.push(`<script${attributes}>`);
      scripts.push({ full, attributes, payload: payload.replace(/\r\n?/g, "\n"), index: scripts.length, inTemplate: templateDepth > 0 });
      return `<script data-audit-payload="${scripts.length - 1}"></script>`;
    });
  const executableScripts = scripts.filter(script => {
    // Scripts inside uninstantiated template content are not renderers for document cards.
    if (script.inTemplate) return false;
    const rawType = readHtmlAttribute(script.attributes, "type");
    // HTML spec: "module" is matched ASCII case-insensitively without trimming whitespace.
    script.isModule = rawType?.toLowerCase() === "module";
    // nomodule only suppresses classic scripts; module scripts run regardless.
    if (readHtmlAttribute(script.attributes, "nomodule") !== undefined && !script.isModule) return false;
    // The HTML standard's JavaScript MIME type essences (ASCII-whitespace-trimmed; text/plain payloads stay excluded).
    const isJsMime = mime => /^(?:(?:text|application)\/(?:x-)?(?:java|ecma)script|text\/javascript1\.[0-5]|text\/(?:jscript|livescript))$/.test(mime);
    const mimeType = rawType?.replace(/^[ \t\n\r\f]+|[ \t\n\r\f]+$/g, "").toLowerCase();
    const rawLang = readHtmlAttribute(script.attributes, "language");
    // HTML spec: an empty type is classic JavaScript; language ("text/" + language, so VBScript
    // does not execute) is consulted only when type is absent.
    const isExecutableType = script.isModule ||
      (rawType === undefined
        ? (rawLang === undefined || rawLang === "" || isJsMime(`text/${rawLang.toLowerCase()}`))
        : rawType === "" || isJsMime(mimeType));
    if (!isExecutableType) return false;
    // A script with src ignores its child text; external renderer code is not inspectable here.
    if (readHtmlAttribute(script.attributes, "src") !== undefined) {
      const src = readHtmlAttribute(script.attributes, "src").trim();
      if (!/^(?:https?:)?\/\//i.test(src) && src !== "" && !unresolvedMermaidSources.includes(`external-script:${src}`)) {
        unresolvedMermaidSources.push(`external-script:${src}`);
      }
      return false;
    }
    return true;
  });
  // Classic scripts share the global scope; each module has its own CLASSDEFS.
  const allScopes = [
    executableScripts.filter(script => !script.isModule),
    ...executableScripts.filter(script => script.isModule).map(script => [script]),
  ].map(group => {
    const rawSource = group.map(script => script.payload).join("\n;\n");
    // Classic scripts run while the parser reaches them; module scripts run after parsing.
    const classic = group.every(script => !script.isModule);
    // Each classic script's span in the joined source and its document position, so the
    // script that performs a given read can be found from the read's offset.
    let offset = 0;
    const segments = group.map(script => {
      const segment = { start: offset, end: offset + script.payload.length,
        documentPosition: stashed.indexOf(`<script data-audit-payload="${script.index}"></script>`) };
      offset = segment.end + "\n;\n".length;
      return segment;
    });
    const resolution = {};
    const executable = blankNonCodeText(rawSource, false, resolution, false, !classic);
    const literalSource = group.map(script => blankNonCodeText(script.payload, true, {}, false, script.isModule)).join("\n;\n");
    const selectors = [];
    let hasDynamicSelection = false;
    const selectionCalls = Array.from(executable.matchAll(/\bdocument\.querySelector(?:All)?\s*\(/g));
    for (const call of selectionCalls) {
      const argument = /^\s*(['"])((?:[^\\]|\\.)*?)\1\s*\)/.exec(literalSource.slice(call.index + call[0].length));
      const decoded = argument ? decodeQuotedEntryEscapes(argument[2]) : undefined;
      if (decoded !== undefined) selectors.push(decoded);
      else hasDynamicSelection = true;
    }
    // An uncertain slash may have masked a renderer as a string/regex. Keep the
    // scope so rendererSuffix reports it unresolved instead of dropping it.
    const maskedRenderer = resolution.uncertain && /\bmermaid(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n\r\u2028\u2029]*)*\.(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n\r\u2028\u2029]*)*render\b/.test(rawSource);
    // Computed member calls (mermaid['render'](…), mermaid[name](…), mermaid?.render) and
    // aliased/bound references (const r = mermaid.render; mermaid.render.bind(mermaid);
    // const { render } = mermaid; const m = mermaid) are not traced by rendererSuffix;
    // keep them as an unresolved renderer instead of certifying the base.
    const aliasedRenderer = /\bmermaid\s*\.\s*render\b(?!\s*\()|\{\s*[^}]*\brender\b[^}]*\}\s*=\s*mermaid\b|(?<![!=])=\s*(?:window\s*\.\s*)?mermaid\s*(?:[;,)\r\n]|$)/.test(executable);
    // Identifier names may use unicode escapes (mermaid.\u0072ender(...)); string contents are already
    // blanked, so any escape left in `executable` belongs to an identifier. The resolver only reads
    // plain spellings, so an extra decoded call is kept as an unresolved renderer.
    const decodedExecutable = executable.replace(/\\u(?:\{([0-9a-fA-F]{1,6})\}|([0-9a-fA-F]{4}))/g,
      (whole, long, short) => { try { return String.fromCodePoint(parseInt(long ?? short, 16)); } catch { return whole; } });
    const renderCall = /\bmermaid\s*\.\s*render\s*\(/g;
    const escapedRenderer = decodedExecutable !== executable &&
      (decodedExecutable.match(renderCall) ?? []).length > (executable.match(renderCall) ?? []).length;
    const computedRenderer = /\bmermaid\s*(?:\?\.\s*)?\[|\bmermaid\s*\?\.\s*render\b/.test(executable) || aliasedRenderer || escapedRenderer;
    // Writes to any element's textContent/text (static or computed key) or structural/attribute
    // edits that can alter script selection or remove a queried host across scopes.
    const writesTextContent = /\.\s*(?:textContent|text)\s*(?:[-+*/%&|^]|\*\*|<<|>>>?|&&|\|\||\?\?)?=(?!=)/.test(executable) ||
      Array.from(literalSource.matchAll(new RegExp(String.raw`\[\s*(?:'(?:[^'\\\r\n]|\\[\s\S])*'|"(?:[^"\\\r\n]|\\[\s\S])*"|${TEMPLATE_TEXT_CONTENT_KEY})\s*\]\s*(?:[-+*/%&|^]|\*\*|<<|>>>?|&&|\|\||\?\?)?=(?!=)`, "g")))
        .some(write => executable[write.index] === "[" && isTextContentKey(write, rawSource));
    const editsDomStructure = /\.\s*(?:(?:remove|replaceWith|before|after|insertAdjacent(?:HTML|Element|Text)|removeChild|replaceChild|insertBefore|prepend|append|appendChild|replaceChildren|setAttribute(?:NS|Node|NodeNS)?|removeAttribute(?:NS|Node)?|toggleAttribute)\s*\(|(?:outerHTML|innerHTML|innerText|type|className)\s*=(?!=)|classList\s*\.\s*(?:add|remove|replace|toggle)\s*\()/.test(executable);
    const writesId = /\.\s*id\s*(?:[-+*/%&|^]|\*\*|<<|>>>?|&&|\|\||\?\?)?=(?!=)/.test(executable) ||
      Array.from(literalSource.matchAll(/\[\s*(['"])id\1\s*\]\s*(?:[-+*/%&|^]|\*\*|<<|>>>?|&&|\|\||\?\?)?=(?!=)/g))
        .some(write => executable[write.index] === "[");
    const writesDom = writesTextContent || editsDomStructure;
    // Inline module scripts without async run after the document is parsed.
    const deferredModule = !classic && group.every(script => readHtmlAttribute(script.attributes, "async") === undefined);
    // Inspect interpolation content so inert expressions (e.g. constant-only templates) do not
    // classify unrelated scripts as renderers, while calls/mermaid references remain unresolved.
    const executableInterpolation = (resolution.interpolations ?? []).some(expr =>
      /\bmermaid\b|(?:[\w$)\]]|\?\.)\s*\(|[\w$)\]]\s*`|\bnew\b/.test(expr)
    );
    return { literalSource, rawSource, selectors, hasDynamicSelection, computedRenderer, classic, deferredModule, segments, writesDom, writesId, hasSelection: selectionCalls.length > 0,
      hasRenderer: /\bmermaid\s*\.\s*render\s*\(/.test(executable) || executableInterpolation || maskedRenderer || computedRenderer };
  });
  const scopes = allScopes.filter(scope => scope.hasRenderer);
  const escape = value => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const templateRanges = extractElementContents(stashed, tag => /^<template(?![\w:-])/i.test(tag), true, false, null, true)
    .map(template => ({ start: template.index, end: template.end }));
  const unsupportedCardBoundaries = [];
  const cards = extractElementContents(stashed, tag => {
    return classTokens(readHtmlAttribute(tag, "class")).some(c => c === "code-block" || c === "diagram-card");
  }, true, false, unsupportedCardBoundaries, true);
  for (const unclosed of unsupportedCardBoundaries) {
    if (templateRanges.some(range => range.start < unclosed.index && unclosed.index < range.end)) continue;
    const payloadMarker = Array.from(unclosed.content.matchAll(/<script data-audit-payload="(\d+)"><\/script>/g)).find(match => {
      const script = scripts[Number(match[1])];
      return !script.inTemplate && readHtmlAttribute(script.attributes, "type")?.toLowerCase() === "text/plain" && readHtmlAttribute(script.attributes, "data-for") === undefined;
    });
    if (payloadMarker) {
      const cardId = readHtmlAttribute(unclosed.openingTag, "id") ?? `card-${payloadMarker[1]}`;
      unresolvedMermaidSources.push(`boundary:${cardId}`);
    }
  }
  const edits = [];
  for (const card of cards.reverse()) {
    const start = card.index + card.openingTag.length;
    let ownedContent = card.content;
    // Hide descendants without shifting offsets. Each payload belongs only to
    // its nearest card, even when a matching wrapper also contains child cards.
    for (const child of cards.filter(child => child.index >= start && child.end <= card.end)) {
      const from = child.index - start;
      const to = child.end - start;
      ownedContent = ownedContent.slice(0, from) + ownedContent.slice(from, to).replace(/[^\n]/g, " ") + ownedContent.slice(to);
    }
    const marker = Array.from(ownedContent.matchAll(/<script data-audit-payload="(\d+)"><\/script>/g)).find(match => {
      const script = scripts[Number(match[1])];
      // Template content is an inert fragment: it is neither shown nor reachable by querySelector.
      return !script.inTemplate && readHtmlAttribute(script.attributes, "type")?.toLowerCase() === "text/plain" && readHtmlAttribute(script.attributes, "data-for") === undefined;
    });
    if (!marker) continue;
    const script = scripts[Number(marker[1])];
    const rawLines = script.payload.replace(/^\n+/, "").replace(/\s+$/, "").split("\n");
    const indent = Math.min(...rawLines.filter(l => l.trim()).map(l => l.match(/^[ \t]*/)[0].length));
    const payload = rawLines.map(l => l.slice(Number.isFinite(indent) ? indent : 0)).join("\n");
    if (classTokens(readHtmlAttribute(card.openingTag, "class")).includes("code-block")) {
      // Consume every opening tag as a unit before looking for empty code,
      // so a span's quoted title cannot supply a fake <code></code> target,
      // and skip inert <template> contents just like script selection.
      const emptyCodeOrTag = new RegExp(String.raw`<code\b${htmlAttributesPattern}>\s*<\/code\s*>|<!--[\s\S]*?-->|<\/?[A-Za-z](?:[^>"']|"[^"]*"|'[^']*')*>`, "gi");
      let codeTemplateDepth = 0;
      let code;
      for (const match of ownedContent.matchAll(emptyCodeOrTag)) {
        if (match[1] !== undefined) {
          if (codeTemplateDepth === 0) { code = match; break; }
          continue;
        }
        const template = /^<(\/?)template(?![\w:-])/i.exec(match[0]);
        if (template) codeTemplateDepth = template[1] ? Math.max(0, codeTemplateDepth - 1) : codeTemplateDepth + 1;
      }
      if (code) {
        // Code blocks are inventoried by <pre>. A card that shows its code without a
        // <pre> still displays a block, so wrap it once; cards already using <pre> are not wrapped.
        const before = ownedContent.slice(0, code.index);
        // Count real pre tags only: comments and whole tags (with quoted attributes) are
        // consumed as units, so tag-like text in attribute values cannot change the depth.
        let preDepth = 0;
        for (const tag of before.matchAll(/<!--[\s\S]*?-->|<(\/?)([A-Za-z][\w:-]*)(?:[^>"']|"[^"]*"|'[^']*')*>/g)) {
          if (tag[2]?.toLowerCase() !== "pre") continue;
          preDepth = tag[1] ? Math.max(0, preDepth - 1) : preDepth + 1;
        }
        const insidePre = /^<pre\b/i.test(card.openingTag) || preDepth > 0;
        const filled = `<code${code[1]}>${escape(payload)}</code>`;
        edits.push({ index: start + code.index, length: code[0].length, value: insidePre ? filled : `<pre>${filled}</pre>` });
        // A selected data-code script must not be materialized again by inventoryHtml.
        edits.push({ index: start + marker.index, length: marker[0].length, value: "" });
      }
    } else {
      const matching = scopes.filter(scope =>
        scope.hasDynamicSelection || scope.selectors.some(selector => matchesCardSelector(card.openingTag, selector, docMode) !== false)
      );
      const renderer = matching.length === 1 && !matching[0].hasDynamicSelection ? matching[0]
        : (matching.length === 0 && scopes.length === 1 && !scopes[0].hasSelection ? scopes[0] : undefined);
      const cardId = readHtmlAttribute(card.openingTag, "id") ?? `card-${marker[1]}`;
      if (!renderer && scopes.length > 0) unresolvedMermaidSources.push(`renderer:${cardId}`);
      // querySelector searches all descendants; ownership masking is only for payload selection.
      // Scripts inside <template> content are not descendants that querySelector can return.
      const queryableScripts = Array.from(card.content.matchAll(/<script data-audit-payload="(\d+)"><\/script>/g))
        .filter(match => !scripts[Number(match[1])].inTemplate);
      const firstScript = queryableScripts[0];
      const firstPlain = queryableScripts
        .find(match => readHtmlAttribute(scripts[Number(match[1])].attributes, "type")?.toLowerCase() === "text/plain");
      // Cross-scope DOM/text writes only invalidate DOM-backed (payload-reading) sources.
      // An `.id = ...` mutation only affects another scope when that scope queries by `#id`
      // (or uses a dynamic selector whose target cannot be ruled out).
      const usesIdSelector = renderer ? renderer.selectors.some(selector => selector.includes("#")) || (renderer.hasSelection && renderer.selectors.length === 0) : false;
      const foreignWriters = renderer ? allScopes.filter(scope => scope !== renderer && (scope.writesDom || (usesIdSelector && scope.writesId))) : [];
      // Deferred module writers run after parsing, and async modules after a classic
      // capture's script tag have not been parsed yet; only an earlier async module
      // can race a proven synchronous classic capture.
      const foreignWrite = foreignWriters.length === 0 ? false
        : renderer.classic ? (at, isDeferredRead, captureAt = at, isDeferredCapture = isDeferredRead) => {
          if (isDeferredRead) return true;
          const readSegment = renderer.segments.find(seg => seg.start <= at && at <= seg.end);
          if (!readSegment) return true;
          const captureSegment = !isDeferredCapture
            ? renderer.segments.find(seg => seg.start <= captureAt && captureAt <= seg.end)
            : undefined;
          return foreignWriters.some(scope => {
            if (scope.writesDom) {
              return !scope.deferredModule &&
                scope.segments.some(writerSeg => writerSeg.documentPosition < readSegment.documentPosition);
            }
            if (isDeferredCapture || !captureSegment) return true;
            return !scope.deferredModule &&
              scope.segments.some(writerSeg => writerSeg.documentPosition < captureSegment.documentPosition);
          });
        } : true;
      const resolvedSource = renderer && (renderer.computedRenderer ? null : rendererSuffix(renderer.literalSource, renderer.rawSource, script.payload, payload, card.openingTag,
        { any: firstScript?.[1] === marker[1], plain: firstPlain?.[1] === marker[1],
          classic: renderer.classic,
          deferredModule: renderer.deferredModule,
          docMode,
          segments: renderer.segments,
          // Non-async module scripts run after the document is parsed; classic scripts and
          // async modules must follow this payload in document order to prove availability.
          availableAt: at => renderer.deferredModule || renderer.segments.some(segment =>
            segment.start <= at && at <= segment.end && segment.documentPosition > start + marker.index),
          cardAvailableAt: at => renderer.deferredModule || renderer.segments.some(segment =>
            segment.start <= at && at <= segment.end && segment.documentPosition >= start),
          priorMatchesComplete: (selector, anyScript) => {
            const matches = extractElementContents(stashed, tag => matchesCardSelector(tag, selector, docMode) !== false, true, true, null, true);
            for (const el of matches) {
              if (el.index === card.index) continue;
              if (templateRanges.some(range => range.start < el.index && el.index < range.end)) continue;
              const elTag = /^<([A-Za-z][\w.-]*)/.exec(el.openingTag)?.[1].toLowerCase() ?? "";
              const isVoidElement = HTML_VOID_ELEMENTS.has(elTag);
              // A void element after the captured card cannot contain a script descendant to render.
              if (el.index > card.index && isVoidElement) continue;
              // Any selected element outside the chart inventory (prior or trailing)
              // may render a diagram the audit never compares: unresolved.
              if (!cards.some(inventoried => inventoried.index === el.index)) return false;
              const elScripts = Array.from(el.content.matchAll(/<script data-audit-payload="(\d+)"><\/script>/g))
                .filter(m => !scripts[Number(m[1])].inTemplate);
              const found = anyScript
                ? elScripts[0]
                : elScripts.find(m => readHtmlAttribute(scripts[Number(m[1])].attributes, "type")?.toLowerCase() === "text/plain");
              if (el.index < card.index) {
                if (!found) return false;
              } else if (found) {
                const foundScript = scripts[Number(found[1])];
                const isInventoriedPayload =
                  readHtmlAttribute(foundScript.attributes, "type")?.toLowerCase() === "text/plain" &&
                  readHtmlAttribute(foundScript.attributes, "data-for") === undefined;
                if (!isInventoriedPayload) return false;
              }
            }
            return true;
          },
          unique: selector => matchesCardSelector(card.openingTag, selector, docMode) === true && documentElements.filter(tag => matchesCardSelector(tag, selector, docMode) !== false).length === 1,
          // Whether an element matched by `selector` inside the card can contain the selected
          // script or precede it (so an edit could insert a matching script before it).
          mayContainScript: (selector, onlyContaining = false) => {
            if (!/^(?:[A-Za-z][\w-]*)?(?:[.#]-?[A-Za-z_][\w-]*)*$/.test(selector) || !selector) return true;
            const matches = extractElementContents(card.content, tag => matchesCardSelector(tag, selector, docMode) !== false, true, true, null, true);
            return matches.some(el =>
              /<script data-audit-payload="\d+"><\/script>/.test(el.content) ||
              (!onlyContaining && el.index < marker.index)
            );
          },
          // Whether the card contains an element for a single-class selector outside inert
          // <template> contents, so a per-card query for it is never null (`!host` cannot skip).
          cardHas: (selector, at) => {
            const wanted = /^\.([A-Za-z_-][\w-]*)$/.exec(selector);
            if (!wanted) return false;
            let depth = 0;
            for (const tag of card.content.matchAll(new RegExp(`<(\\/?)([A-Za-z][\\w:-]*)${htmlAttributesPattern}>`, "g"))) {
              const isTemplate = tag[2].toLowerCase() === "template";
              if (tag[1]) {
                if (isTemplate) depth = Math.max(0, depth - 1);
                continue;
              }
              if (depth === 0 && matchesCardSelector(tag[0], selector, docMode) === true) {
                // A classic script only sees hosts parsed before it; a later host leaves `!host` reachable.
                if (at === undefined || renderer.deferredModule || renderer.segments.some(segment =>
                  segment.start <= at && at <= segment.end && segment.documentPosition > start + tag.index)) return true;
              }
              if (isTemplate) depth += 1;
            }
            return false;
          } },
        foreignWrite));
      if (resolvedSource === null) unresolvedMermaidSources.push(`CLASSDEFS:${cardId}`);
      // Serialize the entity-decoded chart: inventory decodes the HTML escape layer once, so the
      // result equals normalizeMermaidSource's decoding of the raw chart, as for TSX charts.
      edits.push({ index: start + marker.index, length: marker[0].length, value: `<div class="mermaid" data-audit-materialized="1">${escape(decodeEntities(resolvedSource ?? script.payload))}</div>` });
    }
  }
  let result = stashed;
  for (const edit of edits.sort((a, b) => b.index - a.index)) result = result.slice(0, edit.index) + edit.value + result.slice(edit.index + edit.length);
  return {
    html: result.replace(/<script data-audit-payload="(\d+)"><\/script>/g, (_full, index) => scripts[Number(index)].full)
      .replace(/\u0000AUDITOPAQUE(\d+)\u0000/g, (_full, index) => opaqueElements[Number(index)]),
    unresolvedMermaidSources: unresolvedMermaidSources.reverse(),
  };
}

function inventoryHtml(src) {
  const materialized = materializePlainTextCards(src);
  src = materialized.html;
  // Detached text/plain payloads are displayed via code.textContent, not HTML parsing.
  // Resolve by data-for/id rather than script order and escape literal markup before inventorying.
  // 開始タグの属性部は引用値を 1 単位で消費する。`[^>]*` だと title="a>b" の `>` で
  // タグが閉じたと誤認し、後続の data-for / id を読めず本文が監査から外れる。
  const attrs = htmlAttributesPattern;
  // payload の収集と差し込みは同じ走査を使う。別々に走査すると、コメントアウトされた script を
  // 実 script として拾い、後勝ちの Map で本物の payload を上書きしてしまう。
  // script 要素は先頭の分岐で丸ごと消費する。payload 内の未閉じ <code> から一致が始まると、
  // 後続の表示ブロックの </code> まで食ってそのブロックへの差し込みを取りこぼす。
  // それ以外のタグ・コメントも末尾の分岐で 1 単位として消費する。走査が title="<code>x" のような
  // 引用値の内側へ進むと、そこから一致が始まって表示ブロックの開始タグを本文として食ってしまう。
  const scriptOrCodeRe = new RegExp(
    String.raw`<script(?=[\s/>])${attrs}>([\s\S]*?)<\/script\s*>|<code(?=[\s/>])${attrs}>([\s\S]*?)<\/code\s*>|<!--[\s\S]*?-->|<\/?[A-Za-z](?:[^>"']|"[^"]*"|'[^']*')*>`,
    "gi"
  );
  const detachedCode = new Map();
  let detachedTemplateDepth = 0;
  for (const [whole, scriptAttrs, payload] of src.matchAll(scriptOrCodeRe)) {
    if (scriptAttrs === undefined) {
      // Template content is inert: its text/plain scripts never supply a card payload.
      const template = /^<(\/?)template(?![\w:-])/i.exec(whole);
      if (template) detachedTemplateDepth = template[1] ? Math.max(0, detachedTemplateDepth - 1) : detachedTemplateDepth + 1;
      continue;
    }
    if (detachedTemplateDepth > 0) continue;
    if (readHtmlAttribute(scriptAttrs ?? "", "type")?.toLowerCase() !== "text/plain") continue;
    const target = readHtmlAttribute(scriptAttrs, "data-for");
    if (target) detachedCode.set(target, payload);
  }
  src = src.replace(scriptOrCodeRe, (full, _scriptAttrs, _payload, codeAttrs) => {
    if (codeAttrs === undefined) return full;
    const id = readHtmlAttribute(codeAttrs, "id");
    if (!detachedCode.has(id)) return full;
    const value = detachedCode.get(id).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return `<code${codeAttrs}>${value}</code>`;
  });
  // data-code スクリプトの中身は「表示されるコードブロック」なので保存する。
  // ただし中身自体が <style> 等を含みうるため、いったん不透明なプレースホルダへ退避し、
  // script/style/link の除去が終わってから <code> として復元する。
  const preservedCode = [];
  const stashed = src.replace(
    /<script(?=[\s/>])[^>]*\bdata-code\b[^>]*>([\s\S]*?)<\/script\s*>/gi,
    (_match, content) => {
      preservedCode.push(content);
      return `\u0000DATACODE${preservedCode.length - 1}\u0000`;
    }
  );
  const body = stashed
    .replace(/<head(?=[\s/>])[\s\S]*?<\/head\s*>/gi, "")
    .replace(/<(script|style)(?=[\s/>])[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<link(?=[\s/>])[^>]*\/?>/gi, "")
    .replace(
      /\u0000DATACODE(\d+)\u0000/g,
      // 中身のタグは「表示されるコード」なので < > をエンティティ化して除去から守る。
      // page 側の {"<style>…"} が復元されるのに合わせ、復号後に同じ文字列へ落ちる。
      // & は触らない（原本が既に持つ &lt; を二重符号化しないため）。
      (_match, index) =>
        `<code>${preservedCode[Number(index)].replace(/</g, "&lt;").replace(/>/g, "&gt;")}</code>`
    );
  const headings = [];
  const headingRe = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  let match = headingRe.exec(body);
  while (match !== null) {
    headings.push({ level: Number(match[1]), text: normalize(stripMarkup(match[2], false)) });
    match = headingRe.exec(body);
  }

  const listTexts = [];
  const liRe = /<li\b(?:[^>"']|"[^"]*"|'[^']*')*>([\s\S]*?)<\/li>/gi;
  let li = liRe.exec(body);
  while (li !== null) {
    const liContent = removeMaterializedCharts(li[1]);
    const text = normalize(stripMarkup(liContent, false));
    if (text) listTexts.push(text);
    li = liRe.exec(body);
  }

  const codeBlockTexts = extractElementContents(body, (openingTag) =>
    /^<pre\b/i.test(openingTag) && !/\bclass=["'][^"']*\bmermaid\b/i.test(openingTag),
    false,
    false,
    null,
    true
  ).map(({ content }) => normalizeElementContent(content, false));
  const tableRowTexts = extractTagContents(body, "tr", false).map(({ content }) =>
    normalizeElementContent(content, false)
  );
  const paragraphTexts = extractTagContents(body, "p", false)
    .map(({ content }) =>
      normalizeElementContent(
        removeMaterializedCharts(content),
        false
      )
    )
    .filter(Boolean);

  return {
    headings,
    listTexts,
    listItems: countMatches(body, /<li\b/gi),
    codeBlocks: codeBlockTexts.length,
    tableRows: tableRowTexts.length,
    codeBlockTexts,
    tableRowTexts,
    paragraphTexts,
    mermaidSources: collectHtmlMermaidSources(src),
    unresolvedMermaidSources: materialized.unresolvedMermaidSources,
    svgElements: collectSvgElements(body),
    calloutElements: collectMarkupCalloutElements(body, true),
    externalLinks: collectUrls(body),
  };
}

/**
 * Builds a normalized content inventory from TSX source for migration comparison.
 * @param {string} src - The complete contents of the `page.tsx` file.
 * @returns {Object} The inventory of headings, lists, code blocks, table rows, paragraphs, Mermaid sources, SVGs, callouts, and external links.
 */
function inventoryTsx(src) {
  const headings = [];
  // h1 も採取する。原本の h2 タイトルがページの h1 になるのは正当な移植であり、
  // h2/h3 だけを見ると偽陽性になるため。
  const headingRe = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g;
  let match = headingRe.exec(src);
  while (match !== null) {
    headings.push({ level: Number(match[1]), text: normalize(stripMarkup(match[2])) });
    match = headingRe.exec(src);
  }

  const constants = collectStringConstants(src);
  const preBlocks = extractTagContents(src, "pre");
  const styledBlocks = extractElementContents(src, (openingTag) =>
    /className=\{\s*styles\.code(?:Block|Wrap|Card)\s*\}/.test(openingTag)
  ).filter(
    ({ content }) =>
      !/<pre\b/.test(content) &&
      !/className=\{\s*styles\.code(?:Block|Wrap|Card)\s*\}/.test(content)
  );
  const codeBlockTexts = [...preBlocks, ...styledBlocks]
    .sort((a, b) => a.index - b.index)
    .map(({ content }) => normalizeElementContent(resolveStringConstants(content, constants, true), true, true));
  const tableRowTexts = extractTagContents(src, "tr").map(({ content }) =>
    normalizeElementContent(content)
  );
  const paragraphTexts = extractTagContents(src, "p").map(({ content }) =>
    normalizeElementContent(resolveStringConstants(content, constants))
  );

  return {
    headings,
    // ページ側は <li> を使わずカード / div で組むことがあるため、
    // 本文全体の平坦化テキストを照合対象にする（マークアップ非依存の漏れ検知）。
    flatText: matchKey(stripMarkup(src)),
    listItems: countMatches(src, /<li\b/g),
    codeBlocks: codeBlockTexts.length,
    tableRows: tableRowTexts.length,
    codeBlockTexts,
    tableRowTexts,
    paragraphTexts,
    mermaidSources: collectTsxMermaidSources(src),
    svgElements: collectSvgElements(src),
    calloutElements: collectMarkupCalloutElements(src),
    externalLinks: collectUrls(`${src}\n${stripMarkup(src.replace(/>\s+</g, "><").replace(/\}\s*(?=<|\{)/g, "}").replace(/>\s*(?=\{)/g, ">"))}`),
  };
}

/**
 * Counts the matches found by a regular expression in a string.
 * @param {string} src - The string to search.
 * @param {RegExp} re - The regular expression used for matching.
 * @returns {number} The number of matches.
 */
function countMatches(src, re) {
  return (src.match(re) ?? []).length;
}

/**
 * Collects unique external URLs from text.
 *
 * @param {string} src - The text to scan.
 * @returns {Set<string>} The normalized URLs found in the text.
 */
function collectUrls(src) {
  const decoded = decodeEntities(src);
  const urls = new Set();
  const re = /https?:\/\/[^\s"'`)<>\]}\\]+/g;
  let match = re.exec(decoded);
  while (match !== null) {
    urls.add(normalizeUrl(match[0]));
    match = re.exec(decoded);
  }
  return urls;
}

/**
 * Identifies source values that occur more often than their corresponding page values.
 *
 * @param {Array} sourceValues - Source values in occurrence order.
 * @param {Array} pageValues - Values found in the destination page.
 * @param {Function} [key=(value) => value] - Function that derives the comparison key for each value.
 * @return {Array} Source values missing from the destination, preserving duplicate occurrences and source order.
 */
function missingOccurrences(sourceValues, pageValues, key = (value) => value) {
  const remaining = new Map();
  for (const value of pageValues) {
    const valueKey = key(value);
    remaining.set(valueKey, (remaining.get(valueKey) ?? 0) + 1);
  }
  return sourceValues.filter((value) => {
    const valueKey = key(value);
    const count = remaining.get(valueKey) ?? 0;
    if (count === 0) return true;
    remaining.set(valueKey, count - 1);
    return false;
  });
}

// --------------------------------------------------------------------------
// 照合
// --------------------------------------------------------------------------

/**
 * Compares source and migrated-page inventories and reports migration discrepancies.
 *
 * @param {object} source - Inventory extracted from the source document.
 * @param {object} page - Inventory extracted from the migrated page.
 * @returns {object} Comparison results, including missing elements, extra headings, count differences, Mermaid matches, and the blocking status.
 */
function compare(source, page) {
  const consumedPageHeadings = new Set();
  const missingHeadings = source.headings.filter((sourceHeading) => {
    const key = matchKey(sourceHeading.text);
    let pageIndex = page.headings.findIndex(
      (pageHeading, index) =>
        !consumedPageHeadings.has(index) &&
        pageHeading.level === sourceHeading.level &&
        matchKey(pageHeading.text) === key
    );
    // 原本の h2 ページタイトルを移植先の h1 に昇格するケースだけを許可する。
    if (pageIndex === -1 && sourceHeading.level === 2) {
      pageIndex = page.headings.findIndex(
        (pageHeading, index) =>
          !consumedPageHeadings.has(index) && pageHeading.level === 1 && matchKey(pageHeading.text) === key
      );
    }
    if (pageIndex === -1) return true;
    consumedPageHeadings.add(pageIndex);
    return false;
  });
  const extraHeadings = page.headings.filter((_, index) => !consumedPageHeadings.has(index));

  const missingLinks = [...source.externalLinks].filter((u) => !page.externalLinks.has(u));

  // リスト項目は平坦化テキストへの包含で判定する（ページ側が <li> でなくカードでもよい）。
  //  - 8 文字未満の項目は偶然一致しやすいため照合対象から外す。
  //  - 長大な <li>（コード例や複数段落を含む項目）は全文一致を求めると必ず外れるため、
  //    先頭 LIST_ITEM_PROBE 文字だけを照合する。項目の存在確認にはこれで十分に特異である。
  const missingListItems = source.listTexts.filter((text) => {
    const key = matchKey(text);
    if (key.length < 8) return false;
    return !page.flatText.includes(key.slice(0, LIST_ITEM_PROBE));
  });
  const missingCodeBlocks = missingOccurrences(source.codeBlockTexts, page.codeBlockTexts, matchKey);
  const missingTableRows = missingOccurrences(source.tableRowTexts, page.tableRowTexts, matchKey);
  const missingParagraphs = missingOccurrences(source.paragraphTexts, page.paragraphTexts, matchKey);
  const missingSvgElements = missingOccurrences(source.svgElements, page.svgElements);
  const missingCalloutElements = missingOccurrences(source.calloutElements, page.calloutElements);
  const mermaidSourcesMatch =
    source.mermaidSources.length === page.mermaidSources.length &&
    source.mermaidSources.every((value, index) => value === page.mermaidSources[index]);
  const unresolvedMermaidSources = source.unresolvedMermaidSources ?? [];

  const counts = {
    listItems: { source: source.listItems, page: page.listItems },
    codeBlocks: { source: source.codeBlocks, page: page.codeBlocks },
    tableRows: { source: source.tableRows, page: page.tableRows },
    paragraphs: { source: source.paragraphTexts.length, page: page.paragraphTexts.length },
    headings: { source: source.headings.length, page: page.headings.length },
    externalLinks: { source: source.externalLinks.size, page: page.externalLinks.size },
    mermaidSources: { source: source.mermaidSources.length, page: page.mermaidSources.length },
    svgElements: { source: source.svgElements.length, page: page.svgElements.length },
    calloutElements: { source: source.calloutElements.length, page: page.calloutElements.length },
  };

  const blocking =
    missingHeadings.length > 0 ||
    missingLinks.length > 0 ||
    missingListItems.length > 0 ||
    missingCodeBlocks.length > 0 ||
    missingTableRows.length > 0 ||
    missingParagraphs.length > 0 ||
    missingSvgElements.length > 0 ||
    missingCalloutElements.length > 0 ||
    unresolvedMermaidSources.length > 0 ||
    !mermaidSourcesMatch;

  return {
    missingHeadings,
    extraHeadings,
    missingLinks,
    missingListItems,
    missingCodeBlocks,
    missingTableRows,
    missingParagraphs,
    missingSvgElements,
    missingCalloutElements,
    mermaidSourcesMatch,
    unresolvedMermaidSources,
    sourceMermaidSources: source.mermaidSources,
    pageMermaidSources: page.mermaidSources,
    counts,
    blocking,
  };
}

export { blankNonCodeText, collectBracketPairsWithPrevToken, hasSyntheticDispatchInScript };

// --------------------------------------------------------------------------
// エントリポイント
// --------------------------------------------------------------------------

const isMain = (() => {
  if (!process.argv[1]) return false;
  const selfPath = fileURLToPath(import.meta.url);
  const entryPath = resolve(process.argv[1]);
  if (entryPath === selfPath) return true;
  try {
    return realpathSync(entryPath) === realpathSync(selfPath);
  } catch {
    return false;
  }
})();

if (isMain) {
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const positional = args.filter((a) => !a.startsWith("--"));

if (positional.length < 2) {
  console.error(
    "usage: audit_source_parity.mjs <source.(md|html)> <page.tsx> [--json] [--emit-headings]"
  );
  process.exit(2);
}

const [sourcePath, pagePath] = positional;

let sourceText;
try {
  sourceText = readFileSync(sourcePath, "utf8");
} catch (error) {
  console.error(`読み込み失敗: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
}

// process.exit() は stdout/stderr がパイプ先の場合に非同期フラッシュを打ち切ることがある。
// 以降の処理は exitCode 未設定（＝上の読み込みに成功した）場合のみ続行し、
// 自然終了に委ねることでバッファを確実にフラッシュする。
if (process.exitCode === undefined) {
  const sourceInventory = /\.(?:md|markdown)$/i.test(sourcePath)
    ? inventoryMarkdown(sourceText)
    : inventoryHtml(sourceText);

  if (flags.has("--emit-headings")) {
    // 契約テスト S-1 に貼り付ける期待値配列を出力する。
    // page.tsx がまだ存在しない Phase 1（見出し抽出）でも動くよう、
    // page 側の読み込みより前に判定して抜ける。
    for (let level = 1; level <= 6; level += 1) {
      const headings = sourceInventory.headings.filter((h) => h.level === level).map((h) => h.text);
      console.log(`const EXPECTED_H${level} = [`);
      for (const text of headings) console.log(`  ${JSON.stringify(text)},`);
      console.log(`] as const;${level < 6 ? "\n" : ""}`);
    }
    process.exitCode = 0;
  } else {
    let pageText;
    try {
      const pageModulePath = resolve(pagePath);
      // 相対 import はモジュールごとのディレクトリを基準に解決する。
      // page.tsx の dir を使い回すとネストした相対 import を取り違え、
      // 同一文字列を再走査すると循環 import で無限ループになるため、
      // 解決済みパスの visited Set を持つワークキューで辿る。
      const visited = new Set([pageModulePath]);
      const queue = [pageModulePath];
      const collected = [];
      // 実 import の収集は collectLocalImportSpecifiers が担う（module の prelude だけを走査する）。
      // ガイドページはコード例として import 文そのものを描画するため、描画テキストを実 import と
      // 取り違えると未転写の本文が page 側の照合材料に混ざり「漏れなし」と誤判定する。
      while (queue.length > 0) {
        const modulePath = queue.shift();
        const moduleText = readFileSync(modulePath, "utf8");
        collected.push(moduleText);

        const moduleDir = dirname(modulePath);
        for (const relPath of collectLocalImportSpecifiers(moduleText)) {
          const candidatePaths = [
            resolve(moduleDir, `${relPath}.tsx`),
            resolve(moduleDir, `${relPath}.ts`),
            resolve(moduleDir, `${relPath}/index.tsx`),
            resolve(moduleDir, `${relPath}/index.ts`),
          ];
          for (const cp of candidatePaths) {
            if (!existsSync(cp)) continue;
            if (!visited.has(cp)) {
              visited.add(cp);
              queue.push(cp);
            }
            break;
          }
        }
      }
      pageText = collected.join("\n");
    } catch (error) {
      console.error(`読み込み失敗: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 2;
    }

    // 上の読み込みが失敗した場合（exitCode 設定済み）は後続の照合処理を行わず、
    // 自然終了に委ねて stderr のフラッシュを保証する（トップレベルと同じ理由）。
    if (process.exitCode === undefined) {
      const pageInventory = inventoryTsx(pageText);
      const result = compare(sourceInventory, pageInventory);

      if (flags.has("--json")) {
        console.log(
          JSON.stringify(
            {
              source: sourcePath,
              page: pagePath,
              ...result,
              missingHeadings: result.missingHeadings,
              extraHeadings: result.extraHeadings,
            },
            null,
            2
          )
        );
        process.exitCode = result.blocking ? 1 : 0;
      } else {
        console.log(`source: ${sourcePath}`);
        console.log(`page  : ${pagePath}\n`);
        console.log("要素              原本    page.tsx  （参考値。判定は下の照合結果で行う）");
        for (const [key, value] of Object.entries(result.counts)) {
          console.log(
            `${key.padEnd(16)}  ${String(value.source).padStart(5)}  ${String(value.page).padStart(8)}`
          );
        }

        if (result.missingHeadings.length > 0) {
          console.log(`\n❌ page.tsx に存在しない原本の見出し (${result.missingHeadings.length} 件):`);
          for (const h of result.missingHeadings) console.log(`  h${h.level}: ${h.text}`);
        }
        if (result.missingLinks.length > 0) {
          console.log(`\n❌ page.tsx に存在しない原本の外部リンク (${result.missingLinks.length} 件):`);
          for (const u of result.missingLinks) console.log(`  ${u}`);
        }
        if (result.missingListItems.length > 0) {
          console.log(`\n❌ page.tsx 本文に見当たらない原本のリスト項目 (${result.missingListItems.length} 件):`);
          for (const t of result.missingListItems) console.log(`  - ${t}`);
        }
        if (result.missingCodeBlocks.length > 0) {
          console.log(`\n❌ page.tsx に存在しない原本のコードブロック (${result.missingCodeBlocks.length} 件):`);
          for (const text of result.missingCodeBlocks) console.log(`  ${JSON.stringify(text)}`);
        }
        if (result.missingTableRows.length > 0) {
          console.log(`\n❌ page.tsx に存在しない原本の表行 (${result.missingTableRows.length} 件):`);
          for (const text of result.missingTableRows) console.log(`  ${JSON.stringify(text)}`);
        }
        if (result.missingParagraphs.length > 0) {
          console.log(`\n❌ page.tsx に存在しない原本の段落 (${result.missingParagraphs.length} 件):`);
          for (const text of result.missingParagraphs) console.log(`  ${JSON.stringify(text)}`);
        }
        if (result.missingSvgElements.length > 0) {
          console.log(`\n❌ page.tsx に存在しないか改変された原本の SVG (${result.missingSvgElements.length} 件)`);
        }
        if (result.missingCalloutElements.length > 0) {
          console.log(
            `\n❌ page.tsx に存在しないか改変された原本の callout/alert (${result.missingCalloutElements.length} 件)`
          );
        }
        // 未解決は原本の描画スクリプト（mermaid.render 周辺）を静的に追えないことを表し、内容の欠落ではない。
        // ただし図の件数自体が不一致であれば、未解決の解析と併せて件数不一致も報告する。
        const otherMissing = [
          result.missingHeadings, result.missingLinks, result.missingListItems, result.missingCodeBlocks,
          result.missingTableRows, result.missingParagraphs, result.missingSvgElements, result.missingCalloutElements,
        ].some(list => list.length > 0);
        const mermaidCountMismatch = result.counts.mermaidSources.source !== result.counts.mermaidSources.page;
        const unresolvedOnly = result.unresolvedMermaidSources.length > 0 && !otherMissing && !mermaidCountMismatch;
        const unresolvedWithCountMismatch = result.unresolvedMermaidSources.length > 0 && !otherMissing && mermaidCountMismatch;
        const mermaidCountMismatchOnly = !otherMissing && result.unresolvedMermaidSources.length === 0 && mermaidCountMismatch && !result.mermaidSourcesMatch;
        const mermaidMismatchOnly = !otherMissing && result.unresolvedMermaidSources.length === 0 && !mermaidCountMismatch && !result.mermaidSourcesMatch;
        const boundaryMarkers = result.unresolvedMermaidSources.filter(marker => marker.startsWith("boundary:"));
        const rendererMarkers = result.unresolvedMermaidSources.filter(marker => !marker.startsWith("boundary:"));
        if (boundaryMarkers.length > 0) {
          console.log(`\n❌ 図カードのマークアップ境界が未解決: ${boundaryMarkers.join(", ")}`);
          console.log("  対象カードのマークアップ（.diagram-card 周辺の閉じタグ・入れ子構造）を確認すること。");
        }
        if (rendererMarkers.length > 0) {
          console.log(`\n❌ 描画スクリプトの静的解析が未解決（描画スクリプトの特定・図ソース・CLASSDEFS）: ${rendererMarkers.join(", ")}`);
          console.log("  図の内容を転写するのではなく、原本の描画スクリプト（mermaid.render の呼び出しと図ソースの読み取り）を確認すること。");
        }
        if (result.unresolvedMermaidSources.length > 0 && !result.mermaidSourcesMatch) {
          console.log("  下記の Mermaid 不一致は、未解決の図が実行時の補完なしで比較されたことによる可能性がある。");
        }
        if (!result.mermaidSourcesMatch) {
          console.log("\n❌ Mermaid ソースが原本と順序・出現回数込みで一致しません:");
          console.log(`  原本: ${JSON.stringify(result.sourceMermaidSources)}`);
          console.log(`  page: ${JSON.stringify(result.pageMermaidSources)}`);
        }
        if (result.extraHeadings.length > 0) {
          console.log(`\n⚠️ 原本に存在しない page.tsx の見出し (${result.extraHeadings.length} 件、要確認):`);
          for (const h of result.extraHeadings) console.log(`  h${h.level}: ${h.text}`);
        }

        console.log(
          !result.blocking
            ? "\n判定: ✅ 漏れなし — Green 判定に進んでよい。"
            : unresolvedOnly
              ? "\n判定: ❌ 描画スクリプトの静的解析が未解決 — Green コミット禁止。描画スクリプトを確認してから再実行すること。"
              : unresolvedWithCountMismatch
                ? "\n判定: ❌ 描画スクリプトの静的解析が未解決かつ Mermaid 図の件数が不一致 — Green コミット禁止。描画スクリプトと図の過不足を確認してから再実行すること。"
                : mermaidCountMismatchOnly
                  ? "\n判定: ❌ Mermaid 図の件数不一致 — Green コミット禁止。Mermaid 図の過不足・内容を確認してから再実行すること。"
                  : mermaidMismatchOnly
                    ? "\n判定: ❌ Mermaid ソース不一致 — Green コミット禁止。Mermaid 図の順序・内容を確認してから再実行すること。"
                    : otherMissing && result.unresolvedMermaidSources.length > 0
                      ? "\n判定: ❌ 移行漏れがあり、描画スクリプトの静的解析も未解決 — Green コミット禁止。漏れを転写し、あわせて描画スクリプトを確認してから再実行すること。"
                      : "\n判定: ❌ 移行漏れあり — Green コミット禁止。漏れを転写してから再実行すること。"
        );
        process.exitCode = result.blocking ? 1 : 0;
      }
    }
  }
}
}
