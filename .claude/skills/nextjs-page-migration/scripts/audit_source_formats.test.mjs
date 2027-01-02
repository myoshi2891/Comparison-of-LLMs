import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
	blankNonCodeText,
	collectBracketPairsWithPrevToken,
	hasSyntheticDispatchInScript,
} from "./audit_source_parity.mjs";

const script = fileURLToPath(new URL("./audit_source_parity.mjs", import.meta.url));
function audit(source, page) {
	const dir = mkdtempSync(join(tmpdir(), "source-formats-"));
	try {
		writeFileSync(join(dir, "source.html"), source);
		writeFileSync(join(dir, "page.tsx"), page);
		const result = spawnSync(
			process.execPath,
			[script, join(dir, "source.html"), join(dir, "page.tsx"), "--json"],
			{ encoding: "utf8" },
		);
		assert.ifError(result.error);
		return { status: result.status, data: JSON.parse(result.stdout) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("compares escaped Mermaid array entries in exact order and occurrence count", () => {
	const charts = [
		'flowchart TD\nA["Start"] --> B["End"]',
		"flowchart LR\nC --> D",
		'flowchart TD\nA["Start"] --> B["End"]',
	];
	const source = `<script>const DIAGRAMS = ${JSON.stringify(charts)};</script>`;
	const page =
		charts
			.map((chart, i) => `const D${i} = ${JSON.stringify(chart)};`)
			.join("\n") +
		charts.map((_, i) => `<MermaidDiagram chart={D${i}} />`).join("");
	const match = audit(source, page);
	assert.equal(match.status, 0);
	assert.deepEqual(match.data.counts.mermaidSources, { source: 3, page: 3 });
	assert.equal(
		audit(source, page.replace("<MermaidDiagram chart={D2} />", "")).status,
		1,
	);
	assert.equal(
		audit(source, page.replace("chart={D0}", "chart={D1}")).status,
		1,
	);
});
test("compares numeric HTML entities and escaped JSX quotes without removing code placeholders", () => {
	const value = `PROMPT = "{schema} says 'hello'"\nprint("a\\nb", {"key": "value"})`;
	const html = value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/'/g, "&#x27;");
	const match = audit(
		`<pre><code>${html}</code></pre>`,
		`<pre><code>{${JSON.stringify(value)}}</code></pre>`,
	);
	assert.equal(match.status, 0);
	assert.deepEqual(match.data.missingCodeBlocks, []);
	assert.equal(
		audit(
			`<pre><code>${html}</code></pre>`,
			`<pre><code>{${JSON.stringify(value.replace("{schema}", ""))}}</code></pre>`,
		).status,
		1,
	);
});
test("finds displayed URLs split by syntax highlighting", () => {
	const url = "https://example.com/graphs-in-action.git";
	const match = audit(
		`<pre>${url}</pre>`,
		'<pre>{"https://example.com/graphs-"}<span>{"in"}</span>{"-action.git"}</pre>',
	);
	assert.equal(match.status, 0);
	assert.equal(
		audit(
			`<pre>${url}</pre>`,
			'<pre>{"https://example.com/graphs-"}<span>{"in"}</span>{"-action"}</pre>',
		).status,
		1,
	);
});
test("preserves literal backslash-n versus actual line breaks", () => {
	const chart = 'flowchart TD\nA["literal \\n"] --> B';
	assert.equal(
		audit(
			`<script>const DIAGRAMS = ${JSON.stringify([chart])};</script>`,
			`const D = ${JSON.stringify(chart)};<MermaidDiagram chart={D}/>`,
		).status,
		0,
	);
});
test("reports a missing diagram when the DIAGRAMS array omits its trailing semicolon", () => {
	const chart = "flowchart TD\nA --> B";
	const source = `<script>const DIAGRAMS = ${JSON.stringify([chart])}\n</script>`;
	const missing = audit(source, "<div></div>");
	assert.equal(missing.status, 1);
	assert.deepEqual(missing.data.counts.mermaidSources, { source: 1, page: 0 });
	assert.equal(
		audit(source, `const D = ${JSON.stringify(chart)};<MermaidDiagram chart={D}/>`).status,
		0,
	);
});
test("reads JSX string expressions that carry an inline block comment", () => {
	const value = "http://purl.obolibrary.org/obo/HP_";
	const source = `<p>prefix <code>${value}</code> suffix</p>`;
	const page = `<p>prefix <code>{\n  ${JSON.stringify(value)} /* NOSONAR: identifier */\n}</code> suffix</p>`;
	assert.equal(audit(source, page).status, 0);
	assert.equal(audit(source, page.replace(value, "http://example.com/other")).status, 1);
});
test("reads every DIAGRAMS entry when comments sit between entries", () => {
	const first = 'flowchart TD\nA["http://example.com/*x*/"] --> B';
	const second = "flowchart LR\nC --> D";
	const source = `<script>const DIAGRAMS = [\n  // 図1 "not a diagram"\n  ${JSON.stringify(first)},\n  /* 図2 */ ${JSON.stringify(second)}, // 末尾\n];</script>`;
	const page = (charts) =>
		charts.map((chart, i) => `const D${i} = ${JSON.stringify(chart)};`).join("\n") +
		charts.map((_, i) => `<MermaidDiagram chart={D${i}} />`).join("");
	const match = audit(source, page([first, second]));
	assert.equal(match.status, 0);
	assert.deepEqual(match.data.counts.mermaidSources, { source: 2, page: 2 });
	assert.equal(audit(source, page([first])).status, 1);
});

test("resolves text/plain data-for scripts into their target code blocks", () => {
 const first = 'if ready:\n    print("<schema>", {"x": 1})';
 const second = 'print("second")';
 const source = `<pre><code id="a"></code></pre><pre><code id="b"></code></pre><script type="text/plain" data-for="b">${second}</script><script data-for="a" type="text/plain">${first}</script>`;
 const page = `<pre><code>{${JSON.stringify(first)}}</code></pre><pre><code>{${JSON.stringify(second)}}</code></pre>`;
 const match = audit(source, page);
 assert.equal(match.status, 0);
 assert.deepEqual(match.data.counts.codeBlocks, {source:2,page:2});
 assert.equal(audit(source, page.replace('schema', 'missing')).status, 1);
 assert.equal(audit(source, page.replace(JSON.stringify(second), '""')).status, 1);
});

test("treats good and tip callout markers as the same semantic variant", () => {
 const source='<div class="callout tip"><p>Keep the complete explanation.</p></div>';
 const page='<div className={styles.callout + styles.tip} data-variant="good"><p>Keep the complete explanation.</p></div>';
 assert.equal(audit(source,page).status,0);
 assert.equal(audit(source,page.replace('complete explanation','summary')).status,1);
 assert.equal(audit(source,page.replace('styles.tip','styles.warn')).status,1);
});

test("detects styles.good inside a template-literal className", () => {
 const source='<div class="callout good"><p>Keep the complete explanation.</p></div>';
 const page='<div className={`${styles.callout} ${styles.good}`}><p>Keep the complete explanation.</p></div>';
 assert.equal(audit(source,page).status,0);
 assert.equal(audit(source,page.replace('styles.good','styles.warn')).status,1);
});

test("plain callouts use the default info variant without accepting missing content", () => {
 const source='<div class="callout"><p>Full original explanation.</p></div>';
 const page='<div className={styles.callout} data-variant="info"><p>Full original explanation.</p></div>';
 assert.equal(audit(source,page).status,0);
 assert.equal(audit(source,page.replace('Full original explanation.','Short.')).status,1);
 assert.equal(audit(source,page.replace('data-variant="info"','data-variant="warn"')).status,1);
});

test("does not infer a good variant from unrelated attributes such as id", () => {
 const source='<div class="callout" id="good-practices"><p>Original guidance text.</p></div>';
 const page='<div className={styles.callout}><p>Original guidance text.</p></div>';
 assert.equal(audit(source,page).status,0);
 assert.equal(audit(source,page.replace('styles.callout}','styles.callout} data-variant="warn"')).status,1);
});

test("does not infer a good variant from text inside another attribute's value", () => {
 const page='<div className={styles.callout}><p>Original guidance text.</p></div>';
 for (const attribute of [`title='see class="good"'`,`title="see data-variant='good'"`]) {
  assert.equal(audit(`<div class="callout" ${attribute}><p>Original guidance text.</p></div>`,page).status,0,attribute);
 }
 const source='<div class="callout"><p>Original guidance text.</p></div>';
 for (const attribute of [`title={"see className='good'"}`,`title={"a}b className='good'"}`,`{...{ title: "see className='good'" }}`]) {
  assert.equal(audit(source,page.replace('styles.callout}',`styles.callout} ${attribute}`)).status,0,attribute);
 }
});

test("still reads a good variant declared after other attributes", () => {
 const source='<div class="callout tip"><p>Keep the complete explanation.</p></div>';
 const page='<div className={styles.callout}><p>Keep the complete explanation.</p></div>';
 for (const attributes of [`title="plain" data-variant="good"`,`title={"a}b"} data-variant='good'`,`{...rest} class=good`]) {
  assert.equal(audit(source,page.replace('styles.callout}',`styles.callout} ${attributes}`)).status,0,attributes);
 }
});

test("resolves text/plain data-for scripts whose attributes are unquoted", () => {
 const source='<pre><code id="demo"></code></pre><script type=text/plain data-for=demo>print("payload")</script>';
 const page='<pre><code>{"print(\\"payload\\")"}</code></pre>';
 assert.equal(audit(source,page).status,0);
 assert.equal(audit(source,page.replace('payload','other')).status,1);
});

test("matches a code id only for the id attribute, not data-id", () => {
 const source='<pre><code data-id="demo">kept text</code></pre><script type="text/plain" data-for="demo">replaced</script>';
 const page='<pre><code>kept text</code></pre>';
 assert.equal(audit(source,page).status,0);
});

test("keeps JSX comment syntax that is displayed text inside string expressions", () => {
	const source = "<pre><code>{/* keep */}</code></pre>";
	const viaConstant = 'const CODE = "{/* keep */}";\n<pre>{CODE}</pre>';
	const viaExpression = '<pre>{"{/* keep */}"}</pre>';
	assert.equal(audit(source, viaConstant).status, 0);
	assert.equal(audit(source, viaExpression).status, 0);
	// 文字列を守っても、本物の JSX コメントは従来どおり表示されない。
	assert.equal(audit("<pre><code>a</code></pre>", '<pre>{/* hide */}{"a"}</pre>').status, 0);
	assert.equal(audit(source, '<pre>{/* {"{/* keep */}"}</pre>').status, 1);
	assert.equal(audit(source, 'const CODE = "";\n<pre>{CODE}</pre>').status, 1);
});

test("keeps literal entities in JSX strings equal to detached textContent payloads", () => {
 const source='<pre><code id="e"></code></pre><script type="text/plain" data-for="e">a &lt; b &amp;&amp; c</script>';
 const page='<pre><code>{"a &lt; b &amp;&amp; c"}</code></pre>';
 assert.equal(audit(source,page).status,0);
 assert.equal(audit(source,'<pre><code>{"a < b && c"}</code></pre>').status,1);
});

test("resolves data-for on a script whose earlier quoted attribute value contains >", () => {
 const source='<pre><code id="demo"></code></pre><script data-note="x>y" title=\'a>b\' type="text/plain" data-for="demo">print("payload")</script>';
 const page='<pre><code>{"print(\\"payload\\")"}</code></pre>';
 assert.equal(audit(source,page).status,0);
 assert.equal(audit(source,page.replace('payload','other')).status,1);
});

test("resolves a code id after an earlier quoted attribute value containing >", () => {
 const source='<pre><code title="a>b" id="demo"></code></pre><script type="text/plain" data-for="demo">print("payload")</script>';
 // id 解決に加え、本文抽出のタグ除去も引用値内の > で開始タグを打ち切らないこと。
 assert.deepEqual(audit(source,"").data.missingCodeBlocks,['print("payload")']);
});

test("reads the real id attribute, not id=… text inside another attribute's quoted value", () => {
 const source='<pre><code title="x id=other" id="demo"></code></pre><script type="text/plain" data-for="demo">print("payload")</script>';
 assert.deepEqual(audit(source,"").data.missingCodeBlocks,['print("payload")']);
 const decoy='<pre><code title="x id=demo">kept text</code></pre><script type="text/plain" data-for="demo">replaced</script>';
 assert.equal(audit(decoy,'<pre><code>kept text</code></pre>').status,0);
});

test("matches data-for and id after decoding differently encoded character references", () => {
 // data-for="a&amp;b" と id="a&#38;b" はどちらもブラウザ上で "a&b" に復号され、同じ要素を指す。
 const source='<pre><code id="a&#38;b"></code></pre><script type="text/plain" data-for="a&amp;b">print("payload")</script>';
 assert.deepEqual(audit(source,"").data.missingCodeBlocks,['print("payload")']);
 const page='<pre><code>{"print(\\"payload\\")"}</code></pre>';
 assert.equal(audit(source,page).status,0);
 assert.equal(audit(source,page.replace('payload','other')).status,1);
 const hex='<pre><code id="a&#x26;b"></code></pre><script type="text/plain" data-for="a&amp;b">print("payload")</script>';
 assert.deepEqual(audit(hex,"").data.missingCodeBlocks,['print("payload")']);
});

test("does not let an unclosed <code> inside a detached script payload consume a later displayed block", () => {
 // 置換の一致が script 内の "<code>" から始まると、後続の表示ブロックの </code> まで食い、
 // そのブロックへ payload が差し込まれず空のまま残る。空ページとの照合が通ってしまう。
 const source='<script type="text/plain" data-for="demo">Use <code>x to start</script><pre><code id="demo"></code></pre>';
 assert.deepEqual(audit(source,"").data.missingCodeBlocks,["Use <code>x to start"]);
 assert.equal(audit(source,"").status,1);
 assert.equal(audit(source,'<pre><code></code></pre>').status,1);
 assert.equal(audit(source,'<pre><code>{"Use <code>x to start"}</code></pre>').status,0);
});

test("ignores <code> text inside a quoted attribute when inserting a detached payload into the displayed block", () => {
 // 引用属性値の中の "<code>" から一致が始まると、後続の表示ブロックの開始タグを本文として食い、
 // そのブロックへ payload が差し込まれず空のまま残る。
 const source='<span title="<code>x">intro</span><pre><code id="demo"></code></pre><script type="text/plain" data-for="demo">print("payload")</script>';
 assert.deepEqual(audit(source,"").data.missingCodeBlocks,['print("payload")']);
 assert.equal(audit(source,'<pre><code></code></pre>').status,1);
 assert.equal(audit(source,'<pre><code>{"print(\\"payload\\")"}</code></pre>').status,0);
});

test("keeps a literal <br> in detached and page-side code blocks", () => {
	// コード本文の <br> は改行指示ではなく表示される文字列。消すと同一ブロックが不一致になる。
	const code = 'const html = "a<br>b<br/>c";';
	const detached = `<pre><code id="demo"></code></pre><script type="text/plain" data-for="demo">${code}</script>`;
	const page = `<pre><code>{${JSON.stringify(code)}}</code></pre>`;
	const match = audit(detached, page);
	assert.deepEqual(match.data.missingCodeBlocks, []);
	assert.equal(match.status, 0);

	const inline = '<pre><code>a&lt;br&gt;b</code></pre>';
	assert.equal(audit(inline, '<pre><code>{"a<br>b"}</code></pre>').status, 0);
});

test("detects a literal <br> dropped from a page-side code block", () => {
	const source = '<pre><code>a&lt;br&gt;b</code></pre>';
	for (const page of ['<pre><code>{"ab"}</code></pre>', '<pre><code>{"a b"}</code></pre>']) {
		const result = audit(source, page);
		assert.equal(result.status, 1);
		assert.equal(result.data.missingCodeBlocks.length, 1);
	}
});

test("keeps replacing <br> in non-code diagram labels", () => {
	const result = audit("<p>Step9 cost</p>", '<p>{"Step9<br/>cost"}</p>');
	assert.deepEqual(result.data.missingParagraphs, []);
	assert.equal(result.status, 0);
});

test("ignores a commented-out detached script that follows the real one", () => {
	const source = '<pre><code id="demo"></code></pre><script type="text/plain" data-for="demo">real payload</script><!-- <script type="text/plain" data-for="demo">stale payload</script> -->';
	const match = audit(source, '<pre><code>{"real payload"}</code></pre>');
	assert.deepEqual(match.data.missingCodeBlocks, []);
	assert.equal(match.status, 0);
	assert.equal(audit(source, '<pre><code>{"stale payload"}</code></pre>').status, 1);
});

test("does not inject a detached script that exists only in a comment", () => {
	const source = '<pre><code id="demo">kept text</code></pre><!-- <script type="text/plain" data-for="demo">stale payload</script> -->';
	assert.equal(audit(source, '<pre><code>{"kept text"}</code></pre>').status, 0);
	assert.equal(audit(source, '<pre><code>{"stale payload"}</code></pre>').status, 1);
});

test("finds a real detached script after a comment holding an unclosed script tag", () => {
	const source = '<pre><code id="demo"></code></pre><!-- <script> --><script type="text/plain" data-for="demo">real payload</script>';
	const match = audit(source, '<pre><code>{"real payload"}</code></pre>');
	assert.deepEqual(match.data.missingCodeBlocks, []);
	assert.equal(match.status, 0);
});

test("keeps literal markup in code blocks rendered from a string constant", () => {
	const source = '<pre><code id="demo"></code></pre><script type="text/plain" data-for="demo">a<br>b <div>c</div></script>';
	const page = 'const CODE = "a<br>b <div>c</div>";\n<pre><code>{CODE}</code></pre>';
	const match = audit(source, page);
	assert.deepEqual(match.data.missingCodeBlocks, []);
	assert.equal(match.status, 0);
	assert.equal(audit(source, 'const CODE = "ab c";\n<pre><code>{CODE}</code></pre>').status, 1);
});

test("materializes sibling text/plain code payloads without parsing literal markup", () => {
 const value = 'print("<schema>{value}</schema> &lt;")\n  nested()';
 const source = `<div class="code-block"><div>python</div><pre><code></code></pre><script type="text/plain">\n    ${value.replace(/\n/g,'\n    ')}\n </script></div>`;
 const page = `<div>python<pre><code>{${JSON.stringify(value)}}</code></pre></div>`;
 assert.equal(audit(source,page).status,0);
 assert.equal(audit(source,page.replace('nested()','omitted()')).status,1);
 assert.equal(audit(source,'').status,1);
});

test("collects sibling diagram payloads and concatenated runtime CLASSDEFS in document order", () => {
 const charts=['flowchart LR\nA --> B','flowchart TD\nB --> C','flowchart LR\nA --> B'];
 const suffix='\nclassDef hub fill:#fff;\nclassDef box color:#000;';
 const source=charts.map(s=>`<div class="diagram-card"><div class="diagram-wrap"></div><script type="text/plain">${s}</script></div>`).join('')+`<script>var CLASSDEFS = '\\nclassDef hub fill:#fff;' + '\\nclassDef box color:#000;'; var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; var src = card.querySelector('script').textContent; mermaid.render('x', src + CLASSDEFS); }</script>`;
 const page=charts.map((s,i)=>`const D${i} = ${JSON.stringify(s+suffix)};`).join('\n')+charts.map((_,i)=>`<MermaidDiagram chart={D${i}} />`).join('');
 const result=audit(source,page);
 assert.equal(result.status,0);
 assert.deepEqual(result.data.counts.mermaidSources,{source:3,page:3});
 assert.equal(audit(source,page.replace('<MermaidDiagram chart={D1} />','')).status,1);
 assert.equal(audit(source,page.replace('chart={D0}','chart={D1}')).status,1);
});

test("ignores commented cards and does not apply unrelated CLASSDEFS to diagrams", () => {
 const chart='flowchart LR\nA --> B';
 const source=`<!-- <div class="diagram-card"><script type="text/plain">flowchart TD\nWRONG --> WRONG</script></div> --><div class="diagram-card"><div class="diagram-wrap"></div><script type="text/plain">${chart}</script></div><script>const src = ${JSON.stringify(chart)}; var CLASSDEFS = 'unused'; mermaid.render('id',src);</script>`;
 const page=`const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 assert.equal(audit(source,page).status,0);
 assert.equal(audit(source,'').status,1);
});

test("keeps literal dollar replacement sequences in diagram payloads and suffixes", () => {
 const chart = 'flowchart LR\nA["$$x$$ $& $` $\u0027"] --> B';
 const suffix = '\nclassDef box fill:#fff; %% $$suffix$$ $& $` $\u0027';
 const source = `<div class="diagram-card"><script type="text/plain">${chart}</script></div><script>const src = ${JSON.stringify(chart)}; const CLASSDEFS = ${JSON.stringify(suffix)}; mermaid.render('id', src + CLASSDEFS);</script>`;
 const page = `const D = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={D} />`;
 assert.equal(audit(source, page).status, 0);
 assert.equal(audit(source, page.replace('$$x$$', '$x$')).status, 1);
});

test("does not classify alert icon names as callout content",()=>{
 const result=audit('<i class="ti ti-alert-triangle"></i><div class="callout">Keep warning</div>','<i className={styles.icon}></i><div className={styles.callout}>Keep warning</div>');
 assert.equal(result.status,0);
 assert.deepEqual(result.data.counts.calloutElements,{source:1,page:1});
 assert.equal(audit('<div class="callout">Keep warning</div>','<div>Keep warning</div>').status,1);
});

test("keeps i elements with explicit callout classes or variants as callouts",()=>{
 const source='<i class="ti ti-alert-triangle"></i><i class="callout warning">Mind the gap</i><i data-variant="warning">Check twice</i>';
 const page='<i className={styles.icon}></i><i className={`${styles.callout} ${styles.warning}`}>Mind the gap</i><i data-variant="warning">Check twice</i>';
 const result=audit(source,page);
 assert.equal(result.status,0);
 assert.deepEqual(result.data.counts.calloutElements,{source:2,page:2});
 assert.equal(audit(source,'<i className={styles.icon}></i><i>Mind the gap</i><i data-variant="warning">Check twice</i>').status,1);
});

test("classifies i callouts without variants taken from icon class tokens",()=>{
 const source='<i class="callout ti ti-alert-triangle">Mind the gap</i>';
 assert.equal(audit(source,'<i className={styles.callout}>Mind the gap</i>').status,0);
 assert.equal(audit(source,'<i className={`${styles.callout} ${styles.warning}`}>Mind the gap</i>').status,1);
});

test("restores CLASSDEFS only from uncommented executable scripts", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const declaration = "const CLASSDEFS = '\\nclassDef box fill:#fff;';";
 const render = `const src = ${JSON.stringify(chart)}; mermaid.render('id', src + CLASSDEFS);`;
 const page = value => `const D = ${JSON.stringify(value)}; <MermaidDiagram chart={D} />`;
 for (const example of [
  `<!-- <script>${render}</script> -->`,
  `<script>/* ${render} */</script>`,
  `<script>// ${render}\n</script>`,
  `<script type="text/plain">${render}</script>`,
 ]) {
  const source = `${card}<script>${declaration}</script>${example}`;
  assert.equal(audit(source, page(chart)).status, 0);
  assert.equal(audit(source, page(chart + '\nclassDef box fill:#fff;')).status, 1);
 }
 for (const decoy of [
  "<!-- <script>const CLASSDEFS = 'wrong';</script> -->",
  "<script>/* const CLASSDEFS = 'wrong'; */</script>",
  "<script>// const CLASSDEFS = 'wrong';\n</script>",
  `<script type="text/plain">const CLASSDEFS = 'wrong';</script>`,
 ]) {
  const source = `${card}${decoy}<script type="module">${declaration}${render}</script>`;
  assert.equal(audit(source, page(chart + '\nclassDef box fill:#fff;')).status, 0);
  assert.equal(audit(source, page(chart)).status, 1);
 }
});

test("selects the first qualifying payload after unrelated scripts in each card", () => {
 for (const kind of ['code-block', 'diagram-card']) {
  const value = kind === 'code-block' ? 'print("kept")' : 'flowchart LR\nA --> B';
  const display = kind === 'code-block' ? '<pre><code></code></pre>' : '';
  const page = kind === 'code-block'
   ? `<pre><code>{${JSON.stringify(value)}}</code></pre>`
   : `const D = ${JSON.stringify(value)}; <MermaidDiagram chart={D} />`;
  const source = `<div class="${kind}">${display}<script>setup();</script><script type="text/plain" data-for="elsewhere">wrong</script><script type="text/plain" data-for="">also wrong</script><script type="text/plain">${value}</script><script type="text/plain">last payload</script></div>`;
  assert.equal(audit(source, page).status, 0);
  assert.equal(audit(source, '').status, 1);
  assert.equal(audit(source, page.replace('kept', 'lost').replace('A --> B', 'A --> C')).status, 1);
 }
});

test("ignores quoted render examples and quoted CLASSDEFS declarations", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const declaration = `const CLASSDEFS = ${JSON.stringify(suffix)};`;
 const render = `const src = ${JSON.stringify(chart)}; mermaid.render('id', src + CLASSDEFS);`;
 const page = value => `const D = ${JSON.stringify(value)}; <MermaidDiagram chart={D} />`;
 for (const example of [JSON.stringify(render), "'mermaid.render(id, src + CLASSDEFS)'", '`mermaid.render(id, src + CLASSDEFS)`']) {
  const source = `${card}<script>${declaration}${example};</script>`;
  assert.equal(audit(source, page(chart)).status, 0, example);
  assert.equal(audit(source, page(chart + suffix)).status, 1, example);
 }
 const source = `${card}<script>const example = "const CLASSDEFS = 'wrong';"; ${declaration}${render}</script>`;
 assert.equal(audit(source, page(chart + suffix)).status, 0);
 assert.equal(audit(source, page(chart + 'wrong')).status, 1);
});

test("materializes a card's data-code payload exactly once and keeps other code blocks", () => {
 const value = 'print("<schema> &lt;")';
 for (const attribute of ['data-code', 'data-code-src="1"']) {
  const source = `<div class="code-block"><pre><code></code><script type="text/plain" ${attribute}>${value}</script></pre></div><pre><code>other block</code></pre>`;
  const page = `<pre><code>{${JSON.stringify(value)}}</code></pre><pre><code>other block</code></pre>`;
  const result = audit(source, page);
  assert.equal(result.status, 0, attribute);
  assert.deepEqual(result.data.counts.codeBlocks, {source: 2, page: 2});
  assert.equal(audit(source, page.replace('other block', 'omitted')).status, 1);
  assert.equal(audit(source, page.replace('schema', 'omitted')).status, 1);
 }
});


test("accepts complete CLASSDEFS literals terminated by semicolons or ASI", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = value => `const D = ${JSON.stringify(value)}; <MermaidDiagram chart={D} />`;
 for (const initializer of [JSON.stringify(suffix), `'\\nclassDef box ' +\n'fill:#fff;'`]) {
  for (const end of [';', '\n', ' // ASI\n']) {
   const source = `${card}<script>const src = ${JSON.stringify(chart)}; const CLASSDEFS = ${initializer}${end}mermaid.render('id', src + CLASSDEFS);</script>`;
   assert.equal(audit(source, page(chart + suffix)).status, 0, initializer + end);
   assert.equal(audit(source, page(chart)).status, 1, initializer + end);
  }
 }
 for (const tail of [' + dynamic;', '\n+ dynamic;', '\n.trim();', '\n[0];', '\n`tagged`;', '\n? "yes" : "no";', '\ninstanceof String;']) {
  const source = `${card}<script>const src = ${JSON.stringify(chart)}; const CLASSDEFS = ${JSON.stringify(suffix)}${tail}mermaid.render('id', src + CLASSDEFS);</script>`;
  const result = audit(source, page(chart));
  assert.equal(result.status, 1, tail);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:card-0']);
  assert.equal(audit(source, page(chart + suffix)).status, 1, tail);
 }
});

test("distinguishes an empty CLASSDEFS literal from an unresolved runtime initializer", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 assert.equal(audit(`${card}<script>const src = ${JSON.stringify(chart)}; const CLASSDEFS = ''; mermaid.render('id', src + CLASSDEFS);</script>`, page).status, 0);
 for (const declaration of ['', 'const CLASSDEFS = dynamic;', 'const CLASSDEFS = buildStyles();', 'const CLASSDEFS = `dynamic ${value}`;']) {
  const result = audit(`${card}<script>const src = ${JSON.stringify(chart)}; ${declaration} mermaid.render('id', src + CLASSDEFS);</script>`, page);
  assert.equal(result.status, 1, declaration);
  assert.equal(result.data.blocking, true);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 }
});

test("masks regex literals before their quotes can hide CLASSDEFS or render calls", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = value => `const D = ${JSON.stringify(value)}; <MermaidDiagram chart={D} />`;
 for (const prefix of ['const quote = /"/;', "const quote = /'/;", 'const quote = /["/]/g;', String.raw`const quote = /\/'/;`, 'const ratio = total / count; const quote = /"/;', 'const ratio = {} / total / count; const quote = /"/;', 'if (ready) {} /"/.test(text);', 'const quote = /mermaid.render(id, src + CLASSDEFS)/;']) {
  const source = `${card}<script>const src = ${JSON.stringify(chart)}; ${prefix} const CLASSDEFS = ${JSON.stringify(suffix)}; mermaid.render('id', src + CLASSDEFS);</script>`;
  assert.equal(audit(source, page(chart + suffix)).status, 0, prefix);
  assert.equal(audit(source, page(chart)).status, 1, prefix);
 }
 const decoy = `${card}<script>const src = ${JSON.stringify(chart)}; const CLASSDEFS = ${JSON.stringify(suffix)}; const example = /mermaid.render(id, src + CLASSDEFS)/;</script>`;
 assert.equal(audit(decoy, page(chart)).status, 0);
 for (const expression of ['{} / (CLASSDEFS = "changed") / 2', 'function () {} / (CLASSDEFS = "changed") / 2']) {
  const source = `${card}<script>const src = ${JSON.stringify(chart)}; let CLASSDEFS = ''; const ratio = ${expression}; mermaid.render('id', src + CLASSDEFS);</script>`;
  const result = audit(source, page(chart));
  assert.equal(result.status, 1, expression);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:card-0']);
 }
});

test("does not classify a block after a label colon as an object expression", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = value => `const D = ${JSON.stringify(value)}; <MermaidDiagram chart={D} />`;
 // ラベル後の {} は文ブロック。後続の /"/ を除算と見なすと引用符が render を隠す。
 for (const body of [
  `outer: {} /"/.test(s); mermaid.render('id', src + CLASSDEFS); "x";`,
  `outer: {} /'/.test(s); mermaid.render("id", src + CLASSDEFS); 'x';`,
 ]) {
  const source = `${card}<script>const src = ${JSON.stringify(chart)}; const CLASSDEFS = ${JSON.stringify(suffix)}; ${body}</script>`;
  const result = audit(source, page(chart));
  assert.equal(result.status, 1, body);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:card-0'], body);
 }
});

test("materializes selected card payloads through quoted angle brackets in empty code attributes", () => {
 const value = 'print("<kept> &lt;")';
 for (const attributes of ['title="a>b"', "title='a>b'", 'title="<code>x>y"']) {
  const source = `<div class="code-block"><pre><code ${attributes}></code></pre><script type="text/plain" data-for="elsewhere">wrong</script><script type="text/plain">${value}</script><script type="text/plain">last payload</script></div>`;
  const page = `<pre><code>{${JSON.stringify(value)}}</code></pre>`;
  assert.equal(audit(source, page).status, 0, attributes);
  assert.deepEqual(audit(source, '').data.missingCodeBlocks, [value]);
  assert.equal(audit(source, page.replace('kept', 'lost')).status, 1, attributes);
 }
});


test("does not infer CLASSDEFS from code after a semicolon-free render call", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const source = `${card}<script>const src = ${JSON.stringify(chart)}; const CLASSDEFS = '\\nclassDef box fill:#fff;'; mermaid.render('id', src)\nconsume(src + CLASSDEFS)</script>`;
 assert.equal(audit(source, page).status, 0);
 assert.equal(audit(source, '').status, 1);
});

test("ignores script-like text inside ordinary quoted tag attributes", () => {
 for (const quote of ['"', "'"]) {
  const source = `<div class="code-block"><span title=${quote}<script type=text/plain>wrong</script>${quote}></span><pre><code></code></pre><script type="text/plain">real payload</script></div>`;
  assert.equal(audit(source, '<pre><code>real payload</code></pre>').status, 0);
  assert.equal(audit(source, '<pre><code>wrong</code></pre>').status, 1);
 }
});

test("discovers owning cards through quoted greater-than attributes", () => {
 for (const quote of ['"', "'"]) {
  for (const kind of ['code-block', 'diagram-card']) {
   const value = kind === 'code-block' ? 'kept payload' : 'flowchart LR\nA --> B';
   const display = kind === 'code-block' ? '<pre><code></code></pre>' : '';
   const source = `<div title=${quote}a>b${quote} class="${kind}">${display}<script type="text/plain">${value}</script></div>`;
   const page = kind === 'code-block' ? '<pre><code>kept payload</code></pre>' : `const D = ${JSON.stringify(value)}; <MermaidDiagram chart={D} />`;
   assert.equal(audit(source, page).status, 0);
   assert.equal(audit(source, '').status, 1);
   if (kind === 'code-block') assert.deepEqual(audit(source, '').data.missingCodeBlocks, [value]);
  }
 }
});

test("resolves CLASSDEFS separately for renderer modules targeting different cards", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffixes = ['\nclassDef box fill:#fff;', '\nclassDef box fill:#000;'];
 const cards = [0, 1].map(i => `<div id="card-${i}" class="diagram-card"><script type="text/plain">${chart}</script></div>`).join('');
 const modules = suffixes.map((suffix, i) => `<script type="module">const CLASSDEFS = ${JSON.stringify(suffix)}; const card = document.querySelector('#card-${i}'); const src = card.querySelector('script').textContent; mermaid.render('id', src + CLASSDEFS);</script>`).join('');
 const page = values => values.map((value, i) => `const D${i} = ${JSON.stringify(chart + value)}; <MermaidDiagram chart={D${i}} />`).join('\n');
 assert.equal(audit(cards + modules, page(suffixes)).status, 0);
 assert.equal(audit(cards + modules, page([suffixes[0], suffixes[0]])).status, 1);
 assert.equal(audit(cards + modules, page([...suffixes].reverse())).status, 1);
});

test("blocks unestablished renderer associations including unsupported card selectors", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card" data-chart><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 for (const selector of ["'.diagram-card[data-chart]'", 'selector']) {
  const source = `${card}<script>const src = ${JSON.stringify(chart)}; const CLASSDEFS = '\\nclassDef box fill:#fff;'; document.querySelectorAll(${selector}); mermaid.render('id', src + CLASSDEFS);</script>`;
  const result = audit(source, page);
  assert.equal(result.status, 1);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['renderer:chart']);
 }
 const noSuffix = `${card}<script>const src = ${JSON.stringify(chart)}; document.querySelector('#chart'); mermaid.render('id', src);</script>`;
 assert.equal(audit(noSuffix, page).status, 0);
});

test("inserts card payload only into a real empty code element after a span title", () => {
 for (const quote of ['"', "'"]) {
  const source = `<div class="code-block"><span title=${quote}<code></code>${quote}></span><pre><code></code></pre><script type="text/plain">kept payload</script></div>`;
  const result = audit(source, '<pre><code>kept payload</code></pre>');
  assert.equal(result.status, 0);
  assert.deepEqual(audit(source, '').data.missingCodeBlocks, ['kept payload']);
 }
});

test("does not certify the initializer when CLASSDEFS is later reassigned", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={D} />`;
 for (const assignment of ["CLASSDEFS = 'different';", 'CLASSDEFS = dynamic;', "CLASSDEFS += 'extra';"]) {
  const source = `${card}<script>const src = ${JSON.stringify(chart)}; let CLASSDEFS = ${JSON.stringify(suffix)}; ${assignment} mermaid.render('id', src + CLASSDEFS);</script>`;
  const result = audit(source, page);
  assert.equal(result.status, 1, assignment);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 }
});

test("inventories both child cards inside a matching wrapper with nearest payload ownership", () => {
 for (const kind of ['code-block', 'diagram-card']) {
  const values = kind === 'code-block' ? ['first payload', 'second payload'] : ['flowchart LR\nA --> B', 'flowchart LR\nC --> D'];
  const child = value => `<div class="${kind}">${kind === 'code-block' ? '<pre><code></code></pre>' : ''}<script type="text/plain">${value}</script></div>`;
  const source = `<div class="${kind}">${values.map(child).join('')}</div>`;
  const page = kind === 'code-block' ? values.map(v => `<pre><code>${v}</code></pre>`).join('') : values.map((v,i) => `const D${i} = ${JSON.stringify(v)}; <MermaidDiagram chart={D${i}} />`).join('\n');
  assert.equal(audit(source, page).status, 0, kind);
  assert.equal(audit(source, page.replace('second payload', 'omitted').replace('C --> D', 'C --> E')).status, 1, kind);
  if (kind === 'code-block') assert.deepEqual(audit(source, '').data.missingCodeBlocks, values);
  const parent = kind === 'code-block' ? 'parent payload' : 'flowchart LR\nE --> F';
  const parentSource = `<div class="${kind}">${kind === 'code-block' ? '<pre><code></code></pre>' : ''}${values.map(child).join('')}<script type="text/plain">${parent}</script></div>`;
  const parentPage = kind === 'code-block' ? `<pre><code>${parent}</code></pre>${page}` : `${page}\nconst P = ${JSON.stringify(parent)}; <MermaidDiagram chart={P} />`;
  assert.equal(audit(parentSource, parentPage).status, 0, `nearest owner: ${kind}`);
 }
});

test("decodes hexadecimal and Unicode CLASSDEFS escapes to runtime characters", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = value => `const D = ${JSON.stringify(value)}; <MermaidDiagram chart={D} />`;
 for (const [raw, suffix] of [
  [String.raw`\nclassDef box fill:\x23fff;`, '\nclassDef box fill:#fff;'],
  [String.raw`\nclassDef \u0062ox fill:#fff;`, '\nclassDef box fill:#fff;'],
  [String.raw`\nclassDef \u{62}ox fill:#fff;`, '\nclassDef box fill:#fff;'],
  [String.raw`\nclassDef box fill:#fff; %% \uD83D\uDE80`, '\nclassDef box fill:#fff; %% 🚀'],
 ]) {
  const source = `${card}<script>const src = ${JSON.stringify(chart)}; const CLASSDEFS = '${raw}'; mermaid.render('id', src + CLASSDEFS);</script>`;
  assert.equal(audit(source, page(chart + suffix)).status, 0, raw);
  assert.equal(audit(source, page(chart + raw)).status, 1, raw);
 }
 for (const raw of [String.raw`\xG1`, String.raw`\uZZZZ`, String.raw`\u{110000}`, String.raw`\1`]) {
  const source = `${card}<script>const src = ${JSON.stringify(chart)}; const CLASSDEFS = '${raw}'; mermaid.render('id', src + CLASSDEFS);</script>`;
  const result = audit(source, page(chart + raw));
  assert.equal(result.status, 1, raw);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 }
});

test("ignores tag-like attribute text while locating a card's sibling payload", () => {
 for (const quote of ['"', "'"]) {
  for (const text of ['</div>', '<div>']) {
   const source = `<div class="code-block"><span title=${quote}${text}${quote}></span><pre><code></code></pre><script type="text/plain">kept example</script></div>`;
   assert.equal(audit(source, '<pre><code>kept example</code></pre>').status, 0);
   assert.deepEqual(audit(source, '').data.missingCodeBlocks, ['kept example']);
  }
 }
});

test("does not certify an outer CLASSDEFS when a render binding is shadowed or out of scope", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const declaration = `const CLASSDEFS = ${JSON.stringify(suffix)};`;
 const render = `const src = ${JSON.stringify(chart)}; mermaid.render('id', src + CLASSDEFS);`;
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={D} />`;
 for (const body of [
  `${declaration} function draw(CLASSDEFS) { ${render} }`,
  `${declaration} const draw = CLASSDEFS => { ${render} };`,
  `${declaration} try { run(); } catch (CLASSDEFS) { ${render} }`,
  `function unrelated() { ${declaration} } ${render}`,
 ]) {
  const result = audit(`${card}<script>${body}</script>`, page);
  assert.equal(result.status, 1, body);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 }
 assert.equal(audit(`${card}<script>${declaration} function draw() { ${render} } draw();</script>`, page).status, 0);
 // 呼ばれない名前付き関数は初期化後の実行が証明できないため未解決のままにする。
 const uncalled = audit(`${card}<script>${declaration} function draw() { ${render} }</script>`, page);
 assert.equal(uncalled.status, 1);
 assert.deepEqual(uncalled.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
});

test("keeps separately parsed scripts apart before a following IIFE", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const declaration = `const src = ${JSON.stringify(chart)}; const CLASSDEFS = ${JSON.stringify(suffix)}`;
 const iife = "(() => { mermaid.render('id', src + CLASSDEFS); })();";
 const page = `const D = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={D} />`;
 assert.equal(audit(`${card}<script>${declaration}</script><script>${iife}</script>`, page).status, 0);
 assert.equal(audit(`${card}<script>${declaration}\n${iife}</script>`, page).status, 1);
});

test("only the diagram-source argument can contribute CLASSDEFS", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const source = `${card}<script>const src = ${JSON.stringify(chart)}; const CLASSDEFS = ${JSON.stringify(suffix)}; mermaid.render(src + CLASSDEFS, src);</script>`;
 const page = value => `const D = ${JSON.stringify(value)}; <MermaidDiagram chart={D} />`;
 assert.equal(audit(source, page(chart)).status, 0);
 assert.equal(audit(source, page(chart + suffix)).status, 1);
});

test("handles parenthesized source contributions and blocks unsupported CLASSDEFS expressions", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const source = expression => `${card}<script>const src = ${JSON.stringify(chart)}; const CLASSDEFS = ${JSON.stringify(suffix)}; mermaid.render(makeId('a', 'b'), ${expression});</script>`;
 const page = value => `const D = ${JSON.stringify(value)}; <MermaidDiagram chart={D} />`;
 for (const expression of ['src + (CLASSDEFS)', '((src) + ((CLASSDEFS)))']) {
  assert.equal(audit(source(expression), page(chart + suffix)).status, 0);
  assert.equal(audit(source(expression), page(chart)).status, 1);
 }
 for (const expression of ['src.concat(CLASSDEFS)', 'src + transform(CLASSDEFS)']) {
  const result = audit(source(expression), page(chart));
  assert.equal(result.status, 1);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 }
});

test("does not certify CLASSDEFS before an invocation initializes it", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const declaration = `var CLASSDEFS = ${JSON.stringify(suffix)};`;
 const render = `const src = ${JSON.stringify(chart)}; mermaid.render('id', src + CLASSDEFS);`;
 const page = `const D = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={D} />`;
 // 対照: start() より前に CLASSDEFS を初期化すれば、同じアロー関数の描画を認定する。
 const control = audit(`${card}<script>${declaration} start(); function start() { const draw = () => { ${render} }; draw(); }</script>`, page);
 assert.equal(control.status, 0);
 assert.deepEqual(control.data.unresolvedMermaidSources, []);
 for (const body of [
  `draw(); ${declaration} function draw() { ${render} }`,
  `const early = draw; early(); ${declaration} function draw() { ${render} }`,
  `start(); ${declaration} function draw() { ${render} } function start() { draw(); }`,
  // ブロック本体のアロー関数にして、構文ではなく初期化順の判定まで到達させる。
  `start(); ${declaration} function start() { const draw = () => { ${render} }; draw(); }`,
  `if (enabled) ${declaration} ${render}`,
  `function draw() { ${declaration} ${render} } draw();`,
 ]) {
  // The last case initializes within draw before rendering and is established.
  const result = audit(`${card}<script>${body}</script>`, page);
  assert.equal(result.status, body.startsWith('function draw') ? 0 : 1, body);
  assert.deepEqual(result.data.unresolvedMermaidSources, body.startsWith('function draw') ? [] : ['CLASSDEFS:chart']);
 }
});

test("rejects omitted runtime suffixes passed through source aliases", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 for (const body of [
  'const chart = src + CLASSDEFS; mermaid.render("id", chart);',
  'const first = src + CLASSDEFS; const chart = first; mermaid.render("id", chart);',
  'src += CLASSDEFS; mermaid.render("id", src);',
  'src += "changed"; mermaid.render("id", src + CLASSDEFS);',
  'let src = base; src = other; mermaid.render("id", src + CLASSDEFS);',
  '++src; mermaid.render("id", src + CLASSDEFS);',
  'const src = base + CLASSDEFS; mermaid.render("id", src);',
  'mermaid.render("id", buildChart());',
 ]) {
  const source = `${card}<script>const CLASSDEFS = ${JSON.stringify(suffix)}; ${body}</script>`;
  const result = audit(source, `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`);
  assert.equal(result.status, 1, body);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 }
});

test("keeps raw-text and RCDATA decoy scripts and cards opaque", () => {
 for (const tag of ['textarea', 'title', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript']) {
  for (const decoy of [
   '<script type="text/plain">wrong</script>',
   '</div><div class="code-block"><pre><code></code></pre><script type="text/plain">wrong</script>',
   '<code></code><script type="text/plain" data-for="real">wrong</script>',
  ]) {
   const source = `<div class="code-block"><${tag}>${decoy}</${tag}><pre><code id="real"></code></pre><script type="text/plain">real payload</script></div>`;
   const result = audit(source, '<pre><code>real payload</code></pre>');
   assert.equal(result.status, 0, tag + decoy);
   assert.deepEqual(result.data.counts.codeBlocks, {source: 1, page: 1});
   assert.deepEqual(audit(source, '').data.missingCodeBlocks, ['real payload']);
   assert.equal(audit(source, '<pre><code>wrong</code></pre>').status, 1);
  }
 }
});

test("discovers mixed-case HTML card boundaries and inventories the payload", () => {
 const source = '<DiV class="code-block"><pre><code></code></PRE><script type="text/plain">mixed case example</script></dIv>';
 assert.equal(audit(source, '<pre><code>mixed case example</code></pre>').status, 0);
 assert.deepEqual(audit(source, '').data.missingCodeBlocks, ['mixed case example']);
});

test("rejects the base chart when a render template interpolates nonempty CLASSDEFS", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 for (const expression of ['`${src}${CLASSDEFS}`', 'src + `${CLASSDEFS}`', '`${src}${(CLASSDEFS)}`']) {
  const source = `${card}<script>const CLASSDEFS = ${JSON.stringify(suffix)}; mermaid.render('id', ${expression});</script>`;
  for (const value of [chart, chart + suffix]) {
   const result = audit(source, `const D = ${JSON.stringify(value)}; <MermaidDiagram chart={D} />`);
   assert.equal(result.status, 1, expression);
   assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
  }
 }
});

test("materializes empty code with whitespace before the closing tag delimiter", () => {
 for (const closing of ['</code >', '</CODE\t>', '</code\n>']) {
  const source = `<div class="code-block"><pre><code>${closing}</pre><script type="text/plain">print("kept")</script></div>`;
  const empty = audit(source, '<pre><code></code></pre>');
  assert.equal(empty.status, 1);
  assert.deepEqual(empty.data.missingCodeBlocks, ['print("kept")']);
  assert.equal(audit(source, '<pre><code>{\'print("kept")\'}</code></pre>').status, 0);
 }
});

test("verifies render literals against the owning card payload", () => {
 const chart = 'flowchart LR\nA --> B';
 const other = 'flowchart LR\nX --> Y';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const unrelated = audit(`${card}<script>const src = ${JSON.stringify(chart)}; mermaid.render('id', 'src + CLASSDEFS');</script>`, page);
 assert.equal(unrelated.status, 1);
 assert.deepEqual(unrelated.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 for (const quote of ['"', "'", '`']) {
  const literal = value => quote + value.replace(/\n/g, '\\n') + quote;
  assert.equal(audit(`${card}<script>mermaid.render('id', ${literal(chart)});</script>`, page).status, 0);
  const result = audit(`${card}<script>mermaid.render('id', ${literal(other)});</script>`, page);
  assert.equal(result.status, 1);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 }
});

test("does not apply a suffixed call to suffix-free calls in the same scope", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const cards = ['one', 'two'].map(id => `<div id="${id}" class="diagram-card"><script type="text/plain">${chart}</script></div>`).join('');
 for (const calls of [
  'mermaid.render("a", src); mermaid.render("b", src + CLASSDEFS);',
  'mermaid.render("b", src + CLASSDEFS); mermaid.render("a", src);',
 ]) {
  const source = `${cards}<script>const CLASSDEFS = ${JSON.stringify(suffix)}; const src = ${JSON.stringify(chart)}; document.querySelector('#one'); document.querySelector('#two'); ${calls}</script>`;
  const page = ['D1', 'D2'].map(id => `const ${id} = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={${id}} />`).join('');
  const result = audit(source, page);
  assert.equal(result.status, 1);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:one', 'CLASSDEFS:two']);
 }
});

test("keeps executable template interpolations unresolved through scope discovery", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 for (const expression of [
  '`text ${mermaid.render("id", src + CLASSDEFS)}`',
  '`text ${`nested ${mermaid.render("id", src + CLASSDEFS)}`}`',
  '`text ${renderChart()}`',
  '`text ${({ key: "}" }, mermaid.render("id", src + CLASSDEFS))}`',
 ]) {
  const result = audit(`${card}<script>const CLASSDEFS = '\\nclassDef box fill:#fff;'; const result = ${expression};</script>`, page);
  assert.equal(result.status, 1, expression);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 }
 const literal = `${card}<script>const src = ${JSON.stringify(chart)}; const example = \`literal mermaid.render("id", src + CLASSDEFS)\`;</script>`;
 assert.equal(audit(literal, page).status, 0);
});

test("rejects comment-only migrated code instead of accepting an undisplayed card payload", () => {
 const payload = 'print("kept")';
 for (const comment of ['<!-- placeholder -->', '<!-- <code></code> -->', '<!-- first -->\n<!-- second -->']) {
  const source = `<div class="code-block"><pre><code>${comment}</code></pre><script type="text/plain">${payload}</script></div>`;
  const result = audit(source, `<pre><code>${comment}</code></pre>`);
  assert.equal(result.status, 1, comment);
  assert.deepEqual(result.data.missingCodeBlocks, [payload]);
  assert.equal(audit(source, `<pre><code>{${JSON.stringify(payload)}}</code></pre>`).status, 0);
 }
});

test("rejects shadowed or unestablished src bindings and accepts the selected script initializer", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 for (const addition of ['', ' + CLASSDEFS']) {
  const page = `const D = ${JSON.stringify(chart + (addition ? suffix : ''))}; <MermaidDiagram chart={D} />`;
  for (const body of [
   `mermaid.render('id', src${addition});`,
   `function draw(src) { mermaid.render('id', src${addition}); } draw('other');`,
   `const draw = (src) => { mermaid.render('id', src${addition}); }; draw('other');`,
   `const draw = src => { mermaid.render('id', src${addition}); }; draw('other');`,
   `const src = 'other'; mermaid.render('id', src${addition});`,
   `const src = readUnknown(); mermaid.render('id', src${addition});`,
   `const src = ${JSON.stringify(chart)}; function draw(src) { mermaid.render('id', src${addition}); }`,
   `function unrelated() { const src = ${JSON.stringify(chart)}; } mermaid.render('id', src${addition});`,
   `const card = document.querySelector('#other'); const src = card.querySelector('script').textContent; mermaid.render('id', src${addition});`,
   `const card = document.querySelector('#chart'); function draw(card) { const src = card.querySelector('script').textContent; mermaid.render('id', src${addition}); }`,
   `const card = document.querySelector('#chart'); card = other; const src = card.querySelector('script').textContent; mermaid.render('id', src${addition});`,
  ]) {
   const result = audit(`${card}<script>const CLASSDEFS = ${JSON.stringify(suffix)}; ${body}</script>`, page);
   assert.equal(result.status, 1, body);
   assert.deepEqual(result.data.unresolvedMermaidSources, [body.includes("querySelector('#other')") ? 'renderer:chart' : 'CLASSDEFS:chart']);
  }
  const source = `${card}<script>const CLASSDEFS = ${JSON.stringify(suffix)}; const card = document.querySelector('#chart'); const src = card.querySelector('script[type="text/plain"]').textContent; mermaid.render('id', src${addition});</script>`;
  assert.equal(audit(source, page).status, 0, addition);
  const wrongScript = source.replace('<script type="text/plain">', '<script type="text/plain" data-for="other">flowchart LR\nX --> Y</script><script type="text/plain">');
  const result = audit(wrongScript, page);
  assert.equal(result.status, 1);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 }
});

test("requires src initialization to execute before rendering", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const init = `var src = ${JSON.stringify(chart)};`;
 for (const suffix of ['', ' + CLASSDEFS']) {
  const render = `mermaid.render('id', src${suffix});`;
  const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
  for (const body of [
   `if (enabled) ${init} ${render}`,
   `while (enabled) ${init} ${render}`,
   `draw(); ${init} function draw() { ${render} }`,
   `const early = draw; early(); ${init} function draw() { ${render} }`,
  ]) {
   const result = audit(`${card}<script>const CLASSDEFS = ''; ${body}</script>`, page);
   assert.equal(result.status, 1, body);
   assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
  }
  for (const body of [
   `${init} ${render}`,
   `function draw() { ${init} ${render} } draw();`,
   `${init} function draw() { ${render} } draw();`,
  ]) assert.equal(audit(`${card}<script>const CLASSDEFS = ''; ${body}</script>`, page).status, 0, body);
  // A conditional block may skip the render, so reachability is not established for CLASSDEFS or suffix-free calls.
  const conditional = audit(`${card}<script>const CLASSDEFS = ''; if (enabled) { ${init} ${render} }</script>`, page);
  assert.equal(conditional.status, 1, `conditional:${suffix}`);
  assert.deepEqual(conditional.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
  // Straight-line rendering stays eligible, but an unconditional exit before it does not.
  assert.equal(audit(`${card}<script>const CLASSDEFS = ''; ${init} ${render}</script>`, page).status, 0);
  assert.deepEqual(audit(`${card}<script>const CLASSDEFS = ''; ${init} return; ${render}</script>`, page).data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 }
});

test("uses descendant script order for runtime selection while retaining nearest-card ownership", () => {
 const parent = 'flowchart LR\nP --> Q';
 const child = 'flowchart LR\nA --> B';
 const page = [child, parent].map((s,i) => `const D${i} = ${JSON.stringify(s)}; <MermaidDiagram chart={D${i}} />`).join('');
 for (const selector of ['script', 'script[type="text/plain"]']) {
  const runtime = `<script>const card = document.querySelector('#parent'); const src = card.querySelector('${selector}').textContent; mermaid.render('id', src);</script>`;
  const nested = `<div id="child" class="diagram-card"><script type="text/plain">${child}</script></div>`;
  const own = `<script type="text/plain">${parent}</script>`;
  const result = audit(`<div id="parent" class="diagram-card">${nested}${own}</div>${runtime}`, page);
  assert.equal(result.status, 1, selector);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:parent', 'renderer:child']);
  const ownFirst = audit(`<div id="parent" class="diagram-card">${own}${nested}</div>${runtime}`, page);
  assert.deepEqual(ownFirst.data.unresolvedMermaidSources, ['renderer:child']);
 }
});

test("requires document-wide uniqueness for selected card elements", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 for (const selector of ['#chart', '.diagram-card']) {
  const runtime = `<script>const card = document.querySelector('${selector}'); const src = card.querySelector('script').textContent; mermaid.render('id', src);</script>`;
  for (const decoy of [
   '<section id="chart" class="diagram-card-other"></section>',
   '<aside id="chart" class="diagram-card"></aside>',
   '<textarea id="chart" class="diagram-card">text</textarea>',
   '<script id="chart" class="diagram-card" type="text/plain">other</script>',
  ]) {
   if (selector === '.diagram-card' && decoy.includes('diagram-card-other')) continue;
   const result = audit(decoy + card + runtime, page);
   assert.equal(result.status, 1, selector + decoy);
   assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
  }
  assert.equal(audit(card + runtime, page).status, 0);
 }
});

test("does not certify stale script textContent after observed writes", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 for (const write of [
  'script.textContent = "flowchart LR\\nX --> Y";',
  'script.textContent += "changed";',
  'const alias = script; alias.textContent = other;',
  'let alias = script; if (enabled) alias = other; alias.textContent = other;',
  'let alias; alias = script; alias.textContent = other;',
  'card.querySelector("script").textContent = other;',
  'if (enabled) { script.textContent = other; }',
  'if (enabled) { const alias = script; alias.textContent = other; }',
  'script["textContent"] = other;',
  "script[ 'textContent' ] += other;",
  'const alias = script; alias["textContent"] = other;',
  'card.querySelector("script")["textContent"] = other;',
  '++script["textContent"];',
  'const alias = script; alias[`textContent`] = other;',
  'script[ `textContent` ] ??= other;',
 ]) {
  const source = `${card}<script>const card = document.querySelector('#chart'); const script = card.querySelector('script'); ${write} const src = script.textContent; mermaid.render('id', src);</script>`;
  const result = audit(source, page);
  assert.equal(result.status, 1, write);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 }
 const reader = `<script>const card = document.querySelector('#chart'); const script = card.querySelector('script'); const src = script.textContent; mermaid.render('id', src);</script>`;
 const source = `${card}${reader}`;
 assert.equal(audit(source, page).status, 0);
 // 読み取りより後にある async module は解析時にまだ到達していないため、同期 classic の読み取りを妨げない。
 assert.equal(audit(`${source}<script type="module" async>const other = 'flowchart LR\\nX --> Y'; document.querySelector('#chart script')[\`textContent\`] = other;</script>`, page).status, 0);
 // 読み取りより前にある async module は解析中に実行され得るため、テンプレートリテラル経由の書き込みも未解決にする。
 const foreign = audit(`${card}<script type="module" async>const other = 'flowchart LR\\nX --> Y'; document.querySelector('#chart script')[\`textContent\`] = other;</script>${reader}`, page);
 assert.equal(foreign.status, 1);
 // 同じ長さの空白だけのテンプレートキーは textContent ではない。
 assert.equal(audit(`${card}<script type="module" async>const other = 'flowchart LR\\nX --> Y'; const x = {}; x[\`           \`] = other;</script>${reader}`, page).status, 0);
});

test("keeps computed mermaid render calls unresolved instead of certifying the base payload", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const head = "const CLASSDEFS = '\\nclassDef hub fill:#fff;'; const card = document.querySelector('#chart'); const src = card.querySelector('script').textContent;";
 for (const call of ["mermaid['render']('id', src + CLASSDEFS);", 'mermaid["render"]("id", src + CLASSDEFS);', 'mermaid[name]("id", src + CLASSDEFS);']) {
  const result = audit(`${card}<script>${head} ${call}</script>`, page);
  assert.equal(result.status, 1, call);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart'], call);
 }
});

test("checks payload textContent writes across separate module scopes", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const renderer = "const card = document.querySelector('#chart'); const src = card.querySelector('script').textContent; mermaid.render('id', src);";
 const writer = "document.querySelector('#chart script').textContent = 'flowchart LR\\nX --> Y';";
 for (const [writerType, rendererType] of [['module', 'module'], ['', 'module']]) {
  const tag = type => (type ? `<script type="${type}">` : '<script>');
  // 書き込み側にレンダラーがなくても、別スコープの読み取りに影響し得る。
  const source = `${card}${tag(writerType)}${writer}</script>${tag(rendererType)}${renderer}</script>`;
  const result = audit(source, page);
  assert.equal(result.status, 1, source);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart'], source);
 }
 // 同期実行される classic の読み取りは、解析完了後に動くモジュールの書き込みより先に終わる。
 assert.equal(audit(`${card}<script type="module">${writer}</script><script>${renderer}</script>`, page).status, 0);
 // textContent を書き込まない別モジュールは認定を妨げない。
 assert.equal(audit(`${card}<script type="module">console.log('ready');</script><script type="module">${renderer}</script>`, page).status, 0);
});

const canonicalDedent = `function dedent(text) {
        var lines = text.replace(/^\\n+/, '').replace(/\\s+$/, '').split('\\n');
        var min = Infinity;
        lines.forEach(function (l) { if (!l.trim()) return; var m = l.match(/^[ \\t]*/)[0].length; if (m < min) min = m; });
        if (!isFinite(min) || min === 0) return lines.join('\\n');
        return lines.map(function (l) { return l.slice(min); }).join('\\n');
      }`;

test("treats destructuring and later writes to src or its sources as unresolved", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const init = `let src = ${JSON.stringify(chart)};`;
 const select = `const card = document.querySelector('#chart'); const script = card.querySelector('script');`;
 for (const body of [
  // 分割代入・for...of は初期化子の値を書き換える。
  `${init} [src] = ['flowchart LR\\nX --> Y']; mermaid.render('id', src);`,
  `${init} [[src]] = [[other]]; mermaid.render('id', src);`,
  `${init} ({ src } = other); mermaid.render('id', src);`,
  `${init} ({ key: src } = other); mermaid.render('id', src);`,
  `${init} for (src of others) {} mermaid.render('id', src);`,
  // 遅延実行の render より前に、文書上は後ろの書き込みが走りうる。
  `${init} function draw() { mermaid.render('id', src); } src = other; draw();`,
  `${init} button.addEventListener('click', function () { mermaid.render('id', src); }); src = other;`,
  `${select} script.textContent = other; const src = script.textContent; function draw() { mermaid.render('id', src); } draw();`,
  `${select} function draw() { const src = script.textContent; mermaid.render('id', src); } script.textContent = other; draw();`,
  `${select} mutate(); const src = script.textContent; function mutate() { script.textContent = other; } mermaid.render('id', src);`,
  `const card = document.querySelector('#chart'); function draw() { const src = card.querySelector('script').textContent; mermaid.render('id', src); } card = other; draw();`,
  // 別ブロックの var 再宣言は関数スコープの同じ変数へ書き込む。
  `var src = ${JSON.stringify(chart)}; function draw() { mermaid.render('id', src); } if (enabled) { var src = other; } draw();`,
 ]) {
  const result = audit(`${card}<script>${body}</script>`, page);
  assert.equal(result.status, 1, body);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 }
 for (const body of [
  `${init} mermaid.render('id', src);`,
  `${init} items[0] = src; mermaid.render('id', src);`,
  // 同期的に textContent を取得した後の書き込みは、取得済みの src を変えない。
  `${select} const src = script.textContent; function draw() { mermaid.render('id', src); } script.textContent = other; draw();`,
  `${select} function draw() { const src = script.textContent; mermaid.render('id', src); } button.textContent = 'copy'; draw();`,
 ]) assert.equal(audit(`${card}<script>${body}</script>`, page).status, 0, body);
});

test("requires the dedent call to bind the canonical helper", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const select = `const card = document.querySelector('#chart'); const script = card.querySelector('script');`;
 const use = `${select} const src = dedent(script.textContent); mermaid.render('id', src);`;
 for (const body of [
  `${canonicalDedent} ${use} function dedent(t) { return 'x'; }`,
  `${canonicalDedent} dedent = function (t) { return 'x'; }; ${use}`,
  `${canonicalDedent} [dedent] = [other]; ${use}`,
  `${canonicalDedent} function draw(dedent) { ${use} } draw(other);`,
  `${canonicalDedent} function draw() { var dedent = other; ${use} } draw();`,
  `function wrap() { ${canonicalDedent} } ${use}`,
 ]) {
  const result = audit(`${card}<script>${body}</script>`, page);
  assert.equal(result.status, 1, body);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 }
 assert.equal(audit(`${card}<script>${canonicalDedent} ${use}</script>`, page).status, 0);
});

test("rejects the canonical dedent helper when isFinite or Infinity is shadowed", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const use = `const card = document.querySelector('#chart'); const script = card.querySelector('script'); const src = dedent(script.textContent); mermaid.render('id', src);`;
 for (const body of [
  `const isFinite = () => true; ${canonicalDedent} ${use}`,
  `function isFinite() { return true; } ${canonicalDedent} ${use}`,
  `function wrap(Infinity) { ${canonicalDedent} ${use} } wrap(0);`,
  `function wrap() { var Infinity = 0; ${canonicalDedent} ${use} } wrap();`,
  `isFinite = () => true; ${canonicalDedent} ${use}`,
 ]) {
  const result = audit(`${card}<script>${body}</script>`, page);
  assert.equal(result.status, 1, body);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart'], body);
 }
 assert.equal(audit(`${card}<script>${canonicalDedent} ${use}</script>`, page).status, 0);
});

test("does not accept helper variants that change whitespace inside literals", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const select = `const card = document.querySelector('#chart'); const script = card.querySelector('script');`;
 const use = `${select} const src = dedent(script.textContent); mermaid.render('id', src);`;
 for (const variant of [
  // 結合区切り・分割区切りに空白を足す、正規表現リテラル内の空白を変える。
  canonicalDedent.replaceAll(".join('", ".join(' "),
  canonicalDedent.replace("split('", "split(' "),
  canonicalDedent.replace("[ ", "[  "),
 ]) {
  assert.notEqual(variant, canonicalDedent);
  const result = audit(`${card}<script>${variant} ${use}</script>`, page);
  assert.equal(result.status, 1, variant);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 }
 assert.equal(audit(`${card}<script>${canonicalDedent.replace(/ {2,}/g, '  ')} ${use}</script>`, page).status, 0);
});

test("requires the indexed card read to run inside the matching loop", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const cls = "";
 const loop = 'for (var i = 0; i < cards.length; i++) {';
 const pick = "var card = cards[i]; var src = card.querySelector('script').textContent; mermaid.render('x', src);";
 const cards = "var cards = document.querySelectorAll('.diagram-card');";
 assert.equal(audit(`${card}<script>${cls} ${cards} ${loop} ${pick} }</script>`, page).status, 0);
 for (const body of [
  // 一致するループが別の場所にあるだけで、読み取りはループの外。
  `${cls} ${cards} var i = 0; ${pick} ${loop} }`,
  `${cls} ${cards} ${loop} } var i = 0; ${pick}`,
  // ループ本体が一部だけを含む場合も、読み取りが本体の外なら認めない。
  `${cls} ${cards} ${loop} var card = cards[i]; } var src = card.querySelector('script').textContent; mermaid.render('x', src);`,
 ]) {
  const result = audit(`${card}<script>${body}</script>`, page);
  assert.equal(result.status, 1, body);
 }
});

test("rejects traversal index writes inside the card loop body", () => {
 const charts = ['flowchart LR\nA --> B', 'flowchart TD\nC --> D'];
 const source = charts.map(s => `<div class="diagram-card"><script type="text/plain">${s}</script></div>`).join('');
 const page = charts.map((s, i) => `const D${i} = ${JSON.stringify(s)};`).join('\n') + charts.map((_, i) => `<MermaidDiagram chart={D${i}} />`).join('');
 const cards = "var cards = document.querySelectorAll('.diagram-card');";
 const loop = 'for (var i = 0; i < cards.length; i++) {';
 const render = "var src = card.querySelector('script').textContent; mermaid.render('x', src);";
 assert.equal(audit(`${source}<script>${cards} ${loop} var card = cards[i]; ${render} }</script>`, page).status, 0);
 for (const body of [
  // 本体内の増分で2枚目のカードを読み飛ばす。
  `${cards} ${loop} var card = cards[i]; i++; ${render} }`,
  `${cards} ${loop} var card = cards[i]; i += 1; ${render} }`,
  `${cards} ${loop} var card = cards[i]; ${render} i = cards.length; }`,
 ]) {
  const result = audit(`${source}<script>${body}</script>`, page);
  assert.equal(result.status, 1, body);
 }
});

test("rejects deferred reads of shared var card bindings inside the card loop", () => {
 const charts = ['flowchart LR\nA --> B', 'flowchart TD\nC --> D'];
 const source = charts.map(s => `<div class="diagram-card"><script type="text/plain">${s}</script></div>`).join('');
 const page = charts.map((s, i) => `const D${i} = ${JSON.stringify(s)};`).join('\n') + charts.map((_, i) => `<MermaidDiagram chart={D${i}} />`).join('');
 const cards = "var cards = document.querySelectorAll('.diagram-card');";
 const loop = 'for (var i = 0; i < cards.length; i++) {';
 const read = "card.querySelector('script').textContent";
 // let は反復ごとに束縛されるため、遅延コールバックでも各カードを読む。
 assert.equal(audit(`${source}<script>${cards} ${loop} let card = cards[i]; setTimeout(function () { var src = ${read}; mermaid.render('x', src); }); }</script>`, page).status, 0);
 for (const body of [
  // 共有の var はコールバック実行時に最後のカードを指し、両図を最後のpayloadとして認定しかねない。
  `${cards} ${loop} var card = cards[i]; setTimeout(function () { var src = ${read}; mermaid.render('x', src); }); }`,
  `${cards} ${loop} var card = cards[i]; var src = ${read}; setTimeout(function () { mermaid.render('x', src); }); }`,
  // ハンドルが同じ反復で取り消されるコールバックは実行されない可能性がある。
  `${cards} ${loop} let card = cards[i]; const t = setTimeout(function () { var src = ${read}; mermaid.render('x', src); }); clearTimeout(t); }`,
  // コールバック内でインデックス（var）を読む場合も反復固有ではない。
  `${cards} ${loop} setTimeout(function () { let card = cards[i]; let src = ${read}; mermaid.render('x', src); }); }`,
 ]) {
  const result = audit(`${source}<script>${body}</script>`, page);
  assert.equal(result.status, 1, body);
 }
});

test("rejects early exits from the card loop body", () => {
 const charts = ['flowchart LR\nA --> B', 'flowchart TD\nC --> D'];
 const source = charts.map(s => `<div class="diagram-card"><script type="text/plain">${s}</script></div>`).join('');
 const page = charts.map((s, i) => `const D${i} = ${JSON.stringify(s)};`).join('\n') + charts.map((_, i) => `<MermaidDiagram chart={D${i}} />`).join('');
 const cards = "var cards = document.querySelectorAll('.diagram-card');";
 const loop = 'for (var i = 0; i < cards.length; i++) {';
 const render = "var card = cards[i]; var src = card.querySelector('script').textContent; mermaid.render('x', src);";
 for (const body of [
  // 1枚目の描画後に抜け、2枚目を訪問しない。
  `${cards} ${loop} ${render} break; }`,
  `${cards} function draw() { ${loop} ${render} return; } } draw();`,
  `${cards} ${loop} ${render} throw new Error('stop'); }`,
 ]) {
  const result = audit(`${source}<script>${body}</script>`, page);
  assert.equal(result.status, 1, body);
 }
 // continue は次の添字へ進むため、全カードの訪問は維持される（Fable原本のガード節）。
 assert.equal(audit(`${source}<script>${cards} ${loop} var card = cards[i]; var srcEl = card.querySelector('script'); if (!srcEl) continue; var src = srcEl.textContent; mermaid.render('x', src); }</script>`, page).status, 0);
});

test("keeps ASI-relevant line terminators in the dedent helper comparison", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const select = `const card = document.querySelector('#chart'); const script = card.querySelector('script');`;
 const use = `${select} const src = dedent(script.textContent); mermaid.render('id', src);`;
 // return の直後の改行は自動セミコロン挿入で undefined を返す別関数になる。
 const variant = canonicalDedent.replace("min === 0) return lines.join", "min === 0) return\n          lines.join");
 assert.notEqual(variant, canonicalDedent);
 const result = audit(`${card}<script>${variant} ${use}</script>`, page);
 assert.equal(result.status, 1);
 assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 assert.equal(audit(`${card}<script>${canonicalDedent} ${use}</script>`, page).status, 0);
 // メソッドチェーン前の改行はASIに影響しないため、正規の別レイアウトとして認める。
 const chained = canonicalDedent.replace("return lines.map(", "return lines\n          .map(");
 assert.notEqual(chained, canonicalDedent);
 assert.equal(audit(`${card}<script>${chained} ${use}</script>`, page).status, 0);
});

test("keeps scopes whose renderer may be hidden by an uncertain slash", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const pre = `const CLASSDEFS = '\\nclassDef box fill:#fff;'; const src = ${JSON.stringify(chart)};`;
 // 関数宣言後の正規表現を除算と見なすと、引用符が文字列として render を隠す。
 for (const body of [
  `function f() {}\n/'/.test(s); mermaid.render('id', src + CLASSDEFS);`,
  `function f() {} /'/.test(s); mermaid.render('id', src + CLASSDEFS);`,
  `function f() {}\n/"/.test(s); mermaid.render("id", src + CLASSDEFS);`,
 ]) {
  const result = audit(`${card}<script>${pre} ${body}</script>`, page);
  assert.equal(result.status, 1, body);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 }
});

test("resolves aliases at their initializer instead of the later reference", () => {
 const chart = 'flowchart LR\nA --> B';
 const other = 'flowchart LR\nX --> Y';
 const cards = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div><div id="other" class="diagram-card"><script type="text/plain">${other}</script></div>`;
 const page = [chart, other].map((s, i) => `const D${i} = ${JSON.stringify(s)}; <MermaidDiagram chart={D${i}} />`).join('');
 const draw = (inner) => `function draw() { const card = document.querySelector('${inner}'); const src = script.textContent; mermaid.render('id', src); } draw();`;
 // script は外側の card（#other）で初期化され、内側の card は参照しない。
 const result = audit(`${cards}<script>const card = document.querySelector('#other'); const script = card.querySelector('script'); ${draw('#chart')}</script>`, page);
 assert.equal(result.status, 1);
 assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 const mirrored = audit(`${cards}<script>const card = document.querySelector('#chart'); const script = card.querySelector('script'); ${draw('#other')}</script>`, page);
 assert.equal(mirrored.status, 1);
 assert.deepEqual(mirrored.data.unresolvedMermaidSources, ['CLASSDEFS:other']);
 for (const uninitialized of [
  `const src = ${JSON.stringify(chart)}; function draw() { let src; mermaid.render('id', src); } draw();`,
  `const card = document.querySelector('#chart'); const script = card.querySelector('script'); function draw() { let script; const src = script.textContent; mermaid.render('id', src); } draw();`,
 ]) {
  const shadowed = audit(`<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div><script>${uninitialized}</script>`, `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`);
  assert.equal(shadowed.status, 1, uninitialized);
  assert.deepEqual(shadowed.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 }
});

test("does not treat division after an ordinary of identifier as a regex literal", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const source = `${card}<script>let src = ${JSON.stringify(chart)}; const x = of / 2 + (src = other) / 2; mermaid.render('id', src);</script>`;
 const result = audit(source, page);
 assert.equal(result.status, 1);
 assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
});

test("does not split a Unicode identifier into a keyword before a division", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 // πreturn は1つの識別子。return と誤認すると後続の除算が正規表現として src の書き込みを隠す。
 for (const name of ['πreturn', 'élse', 'ℵtypeof']) {
  const source = `${card}<script>let src = ${JSON.stringify(chart)}; const x = ${name} / 2 + (src = other) / 2; mermaid.render('id', src);</script>`;
  const result = audit(source, page);
  assert.equal(result.status, 1, name);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart'], name);
 }
});

test("keeps literal sources certifiable despite textContent writes in other scopes", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const writer = "<script type=\"module\">document.querySelector('#chart script').textContent = 'flowchart LR\\nX --> Y';</script>";
 // リテラルのソースは DOM 書き込みの影響を受けないため認定できる。
 for (const renderer of [
  `const src = ${JSON.stringify(chart)}; mermaid.render('id', src);`,
  `mermaid.render('id', ${JSON.stringify(chart)});`,
 ]) {
  const result = audit(`${card}${writer}<script type="module">${renderer}</script>`, page);
  assert.equal(result.status, 0, renderer);
  assert.deepEqual(result.data.unresolvedMermaidSources, [], renderer);
 }
 // payload を読むソースは引き続き未解決とする。
 const domRead = "const card = document.querySelector('#chart'); const src = card.querySelector('script').textContent; mermaid.render('id', src);";
 const blocked = audit(`${card}${writer}<script type="module">${domRead}</script>`, page);
 assert.equal(blocked.status, 1);
 assert.deepEqual(blocked.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
});

test("ends line comments at CR, LS and PS so a following render stays executable", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const withSuffix = `const D = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={D} />`;
 const withoutSuffix = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 // LF は既存どおり、CR・U+2028・U+2029 の直後の render も CLASSDEFS 付きで解決する。
 for (const terminator of ['\n', '\r', '\u2028', '\u2029']) {
  const source = `${card}<script>const CLASSDEFS = ${JSON.stringify(suffix)}; const src = ${JSON.stringify(chart)}; // note${terminator}mermaid.render('id', src + CLASSDEFS);</script>`;
  assert.equal(audit(source, withSuffix).status, 0, JSON.stringify(terminator));
  assert.equal(audit(source, withoutSuffix).status, 1, JSON.stringify(terminator));
 }
});

test("inventories materialized code cards without a pre element exactly once", () => {
 const value = 'print("kept")';
 const page = code => `<pre><code>{${JSON.stringify(code)}}</code></pre>`;
 const bare = `<div class="code-block"><code></code><script type="text/plain">${value}</script></div>`;
 const match = audit(bare, page(value));
 assert.equal(match.status, 0);
 assert.deepEqual(match.data.counts.codeBlocks, { source: 1, page: 1 });
 assert.equal(audit(bare, page('print("changed")')).status, 1);
 const empty = audit(bare, '<div></div>');
 assert.equal(empty.status, 1);
 assert.deepEqual(empty.data.counts.codeBlocks, { source: 1, page: 0 });
 // pre を持つカードは二重に数えない。
 const withPre = `<div class="code-block"><pre><code></code></pre><script type="text/plain">${value}</script></div>`;
 assert.deepEqual(audit(withPre, page(value)).data.counts.codeBlocks, { source: 1, page: 1 });
 // 属性値や内容の pre 風文字列は祖先 pre として数えない。
 for (const decoy of ['<span title="<pre>"></span>', "<span title='<pre>'></span>", '<!-- <pre> -->']) {
  const card = `<div class="code-block">${decoy}<code></code><script type="text/plain">${value}</script></div>`;
  const result = audit(card, page(value));
  assert.equal(result.status, 0, decoy);
  assert.deepEqual(result.data.counts.codeBlocks, { source: 1, page: 1 }, decoy);
 }
 const closedDecoy = `<div class="code-block"><pre><span title="</pre>"></span><code></code></pre><script type="text/plain">${value}</script></div>`;
 assert.deepEqual(audit(closedDecoy, page(value)).data.counts.codeBlocks, { source: 1, page: 1 });
});

test("decodes entity-bearing text/plain payloads through the same path as TSX charts", () => {
 const chart = 'flowchart LR\nA["x &amp; y &lt;b&gt;"] --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const renderer = "<script>const card = document.querySelector('#chart'); const src = card.querySelector('script').textContent; mermaid.render('id', src);</script>";
 const page = value => `const D = ${JSON.stringify(value)}; <MermaidDiagram chart={D} />`;
 assert.equal(audit(`${card}${renderer}`, page(chart)).status, 0);
 assert.equal(audit(`${card}${renderer}`, page(chart.replace("y", "z"))).status, 1);
 assert.equal(audit(`${card}${renderer}`, page(chart.replace("&lt;b&gt;", "&lt;i&gt;"))).status, 1);
});

test("preserves payload trailing newline before CLASSDEFS unless using the validated dedent helper", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = 'classDef box fill:#fff;';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}\n</script></div>`;
 const select = `const card = document.querySelector('#chart'); const script = card.querySelector('script'); const CLASSDEFS = ${JSON.stringify(suffix)};`;
 const rawSource = `${card}<script>${canonicalDedent} ${select} const src = script.textContent; mermaid.render('id', src + CLASSDEFS);</script>`;
 const separateLines = `const D = ${JSON.stringify(`${chart}\n${suffix}`)}; <MermaidDiagram chart={D} />`;
 const joinedLine = `const D = ${JSON.stringify(`${chart}${suffix}`)}; <MermaidDiagram chart={D} />`;
 assert.equal(audit(rawSource, separateLines).status, 0);
 assert.equal(audit(rawSource, joinedLine).status, 1);
 const dedentedSource = `${card}<script>${canonicalDedent} ${select} const src = dedent(script.textContent); mermaid.render('id', src + CLASSDEFS);</script>`;
 assert.equal(audit(dedentedSource, joinedLine).status, 0);
 assert.equal(audit(dedentedSource, separateLines).status, 1);
});

test("treats a classic renderer that reads its card payload before the payload is parsed as unresolved", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div class="diagram-card" id="card-0"><script type="text/plain">${chart}</script></div>`;
 const reader = `const CLASSDEFS = ${JSON.stringify(suffix)}; const card = document.querySelector('#card-0'); const src = card.querySelector('script').textContent; mermaid.render('id', src + CLASSDEFS);`;
 const page = `const D = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={D} />`;
 // classic script はパース中に実行されるため、後ろにある payload をまだ読めない。
 const early = audit(`<script>${reader}</script>${card}`, `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`);
 assert.equal(early.status, 1);
 assert.deepEqual(early.data.unresolvedMermaidSources, ["CLASSDEFS:card-0"]);
 // payload の後に置いた同等の renderer は有効なまま。
 assert.equal(audit(`${card}<script>${reader}</script>`, page).status, 0);
 // module script は文書のパース後に実行されるため、前に置いても payload を読める。
 assert.equal(audit(`<script type="module">${reader}</script>${card}`, page).status, 0);
});

test("ignores renderer scripts inside uninstantiated template content", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div class="diagram-card" id="card-0"><script type="text/plain">${chart}</script></div>`;
 const reader = s => `const CLASSDEFS = ${JSON.stringify(s)}; const card = document.querySelector('#card-0'); const src = card.querySelector('script').textContent; mermaid.render('id', src + CLASSDEFS);`;
 const page = `const D = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={D} />`;
 // template の中身は実行されないため、同じカードを選ぶ renderer として数えない。
 const source = `${card}<template><script>${reader('\nclassDef other fill:#000;')}</script></template><script>${reader(suffix)}</script>`;
 assert.equal(audit(source, page).status, 0);
 // template の外にある実行される renderer は従来どおり照合する。
 assert.equal(audit(source, page.replace('fill:#fff', 'fill:#eee')).status, 1);
});

test("keeps a classic renderer valid when an unrelated earlier script runs a query before the payload", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div class="diagram-card" id="card-0"><script type="text/plain">${chart}</script></div>`;
 const reader = `const CLASSDEFS = ${JSON.stringify(suffix)}; const card = document.querySelector('#card-0'); const src = card.querySelector('script').textContent; mermaid.render('id', src + CLASSDEFS);`;
 const page = `const D = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={D} />`;
 // payload より前の無関係な query は、payload を読む script の位置を変えない。
 const unrelated = `<script>var nav = document.querySelector('#nav');</script>`;
 assert.equal(audit(`${unrelated}${card}<script>${reader}</script>`, page).status, 0);
 // payload を読む script 自体が前にある場合は従来どおり未解決。
 const early = audit(`<script>${reader}</script>${card}`, page);
 assert.equal(early.status, 1);
 assert.deepEqual(early.data.unresolvedMermaidSources, ["CLASSDEFS:card-0"]);
});

test("treats escaped identifier spellings in renderer code as unresolved", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div class="diagram-card" id="card-0"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={D} />`;
 const reader = write => `const CLASSDEFS = ${JSON.stringify(suffix)}; const card = document.querySelector('#card-0'); let src = card.querySelector('script').textContent;${write} mermaid.render('id', src + CLASSDEFS);`;
 assert.equal(audit(`${card}<script>${reader('')}</script>`, page).status, 0);
 // src は src と同じ束縛。書き込みを見逃して payload を認定しない。
 const escaped = audit(`${card}<script>${reader(" \\u0073rc = 'flowchart LR\\\\nX --> Y';")}</script>`, page);
 assert.equal(escaped.status, 1);
 assert.ok(JSON.stringify(escaped.data).includes("card-0"));
});

test("does not count elements inside template content as document selector matches", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div class="diagram-card" id="card-0"><script type="text/plain">${chart}</script></div>`;
 const reader = `const CLASSDEFS = ${JSON.stringify(suffix)}; const card = document.querySelector('#card-0'); const src = card.querySelector('script').textContent; mermaid.render('id', src + CLASSDEFS);`;
 const page = `const D = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={D} />`;
 // template の中身は文書に含まれないため、document.querySelector の一意性を崩さない。
 assert.equal(audit(`<template><div id="card-0"></div></template>${card}<script>${reader}</script>`, page).status, 0);
 // 文書内に同じ id が実在する場合は従来どおり未解決。
 assert.equal(audit(`<div id="card-0"></div>${card}<script>${reader}</script>`, page).status, 1);
});

test("does not select payload scripts inside template content of a card", () => {
 const chart = 'flowchart LR\nA --> B';
 const decoy = 'flowchart LR\nX --> Y';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div class="diagram-card" id="card-0"><template><script type="text/plain">${decoy}</script></template><script type="text/plain">${chart}</script></div>`;
 const reader = `const CLASSDEFS = ${JSON.stringify(suffix)}; const card = document.querySelector('#card-0'); const src = card.querySelector('script').textContent; mermaid.render('id', src + CLASSDEFS);`;
 const page = c => `const D = ${JSON.stringify(c + suffix)}; <MermaidDiagram chart={D} />`;
 // template の中身は querySelector の対象外。カードの実 payload は template 外の最初の script。
 assert.equal(audit(`${card}<script>${reader}</script>`, page(chart)).status, 0);
 assert.equal(audit(`${card}<script>${reader}</script>`, page(decoy)).status, 1);
});

test("treats reads before a later inner let or const in the same block as shadowed", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const head = "const card = document.querySelector('#chart'); const script = card.querySelector('script');";
 // 後続の内側 let／const は同じブロック全体で外側の束縛を隠し、宣言前の読み取りは TDZ になる。
 for (const body of [
  "function draw() { const src = script.textContent; mermaid.render('id', src); const script = other; } draw();",
  "function draw() { const src = script.textContent; mermaid.render('id', src); let script; } draw();",
 ]) {
  const result = audit(`${card}<script>${head} ${body}</script>`, page);
  assert.equal(result.status, 1, body);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart'], body);
 }
 // 内側に同名の宣言がなければ、初期化済みの外側の束縛へ解決する。
 assert.equal(audit(`${card}<script>${head} function draw() { const src = script.textContent; mermaid.render('id', src); const other = 1; } draw();</script>`, page).status, 0);
});

test("certifies indexed cards only when they precede the querySelectorAll initializer", () => {
 const charts = ['flowchart LR\nA --> B', 'flowchart TD\nC --> D'];
 const card = (id, chart) => `<div id="${id}" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = charts.map((s, i) => `const D${i} = ${JSON.stringify(s)};`).join('\n') + charts.map((_, i) => `<MermaidDiagram chart={D${i}} />`).join('');
 const query = "var cards = document.querySelectorAll('.diagram-card');";
 const loop = "for (var i = 0; i < cards.length; i++) { var card = cards[i]; var src = card.querySelector('script').textContent; mermaid.render('x', src); }";
 // 静的な NodeList は初期化時点の文書だけを含む。後から解析された b は走査対象にならない。
 const late = audit(`${card('a', charts[0])}<script>${query}</script>${card('b', charts[1])}<script>${loop}</script>`, page);
 assert.equal(late.status, 1);
 assert.deepEqual(late.data.unresolvedMermaidSources, ['CLASSDEFS:b']);
 // 両カードが初期化より前なら、どちらも認定する。
 const early = audit(`${card('a', charts[0])}${card('b', charts[1])}<script>${query}</script><script>${loop}</script>`, page);
 assert.equal(early.status, 0);
 assert.deepEqual(early.data.unresolvedMermaidSources, []);
});

test("treats every HTML JavaScript MIME type as a classic script renderer", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={D} />`;
 const body = `var CLASSDEFS = ${JSON.stringify(suffix)}; var card = document.querySelector('#chart'); var src = card.querySelector('script').textContent; mermaid.render('id', src + CLASSDEFS);`;
 for (const type of ['application/x-javascript', 'text/jscript', 'text/javascript1.5', 'text/livescript', 'application/x-ecmascript', 'TEXT/JAVASCRIPT']) {
  const result = audit(`${card}<script type="${type}">${body}</script>`, page);
  assert.equal(result.status, 0, type);
 }
});

test("keeps DOM-backed reads unresolved after edits that change the selected card script", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><div class="diagram-wrap"></div><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const select = "const card = document.querySelector('#chart');";
 const read = "const src = card.querySelector('script').textContent; mermaid.render('id', src);";
 for (const edit of [
  "card.querySelector('script').remove();",
  "const first = card.querySelector('script'); first.remove();",
  "card.querySelector('script').replaceWith(document.createElement('script'));",
  "card.innerHTML = '';",
  "card.prepend(document.createElement('script'));",
  "card.insertBefore(document.createElement('script'), card.firstChild);",
  "const alias = card; alias.replaceChildren();",
 ]) {
  const result = audit(`${card}<script>${select} ${edit} ${read}</script>`, page);
  assert.equal(result.status, 1, edit);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart'], edit);
 }
 // 選択される script を変えない編集（描画先の差し替え・末尾への追加）は認定を保つ。
 for (const edit of [
  "card.querySelector('.diagram-wrap').innerHTML = '<svg></svg>';",
  "card.append(document.createElement('p'));",
 ]) {
  const result = audit(`${card}<script>${select} ${edit} ${read}</script>`, page);
  assert.equal(result.status, 0, edit);
 }
});

test("does not validate a source argument shifted by a spread in mermaid.render", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const head = `const src = ${JSON.stringify(chart)}; const args = ['id', 'flowchart LR\\nX --> Y'];`;
 for (const call of ["mermaid.render(...args, src);", "mermaid.render('id', ...args, src);", "mermaid.render(...['id'], src);"]) {
  const result = audit(`${card}<script>${head} ${call}</script>`, page);
  assert.equal(result.status, 1, call);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart'], call);
 }
 assert.equal(audit(`${card}<script>${head} mermaid.render('id', src);</script>`, page).status, 0);
});

test("reports unresolved renderer analysis separately from missing content in the CLI", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const dir = mkdtempSync(join(tmpdir(), "source-formats-"));
 try {
  writeFileSync(join(dir, "source.html"), `${card}<script>const src = ${JSON.stringify(chart)}; mermaid.render(...['id'], src);</script>`);
  writeFileSync(join(dir, "page.tsx"), page);
  const result = spawnSync(process.execPath, [script, join(dir, "source.html"), join(dir, "page.tsx")], { encoding: "utf8" });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /描画スクリプトの静的解析が未解決/);
  assert.match(result.stdout, /図の内容を転写するのではなく/);
  assert.doesNotMatch(result.stdout, /漏れを転写してから再実行/);
 } finally {
  rmSync(dir, { recursive: true, force: true });
 }
});

test("certifies card loops only when the read and render run on every selected iteration", () => {
 const charts = ['flowchart LR\nA --> B', 'flowchart TD\nC --> D'];
 const source = charts.map(s => `<div class="diagram-card"><div class="diagram-wrap"></div><script type="text/plain">${s}</script></div>`).join('');
 const page = charts.map((s, i) => `const D${i} = ${JSON.stringify(s)};`).join('\n') + charts.map((_, i) => `<MermaidDiagram chart={D${i}} />`).join('');
 const cards = "var ready = true; var cards = document.querySelectorAll('.diagram-card');";
 const loop = 'for (var i = 0; i < cards.length; i++) {';
 const pick = "var card = cards[i]; var srcEl = card.querySelector('script');";
 const read = 'var src = srcEl.textContent;';
 const render = "mermaid.render('x', src);";
 for (const body of [
  // 添字で限定した読み取り・描画は1枚目のpayloadしか処理しない。
  `${pick} if (i === 0) { ${read} ${render} }`,
  `${pick} ${read} if (i === 0) ${render}`,
  `${pick} if (i === 0) ${read} ${render}`,
  `${pick} ${read} i === 0 && ${render}`,
  `${pick} ${read} i > 0 ? null : ${render}`,
  `${pick} if (i > 0) continue; ${read} ${render}`,
  `${pick} ${read} if (i > 0) { continue; } ${render}`,
  // 反復ごとに変わる値の条件も、選択したpayloadを飛ばさないとは証明できない。
  `${pick} var skip = i % 2; if (skip) continue; ${read} ${render}`,
  `${pick} if (ready) { ${read} } else { ${read} } ${render}`,
 ]) {
  const result = audit(`${source}<script>${cards} ${loop} ${body} }</script>`, page);
  assert.equal(result.status, 1, body);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:card-0', 'CLASSDEFS:card-1'], body);
 }
 // 全カード共通の条件と、選択済み要素・カード内に実在する要素のnullガードは読み飛ばさない（Fable原本の形）。
 for (const body of [
  `${pick} ${read} ${render}`,
  `${pick} var host = card.querySelector('.diagram-wrap'); if (!host || !srcEl) continue; ${read} if (!ready) { continue; } try { ${render} } catch (e) {}`,
  `${pick} if (ready) { ${read} ${render} }`,
 ]) assert.equal(audit(`${source}<script>${cards} ${loop} ${body} }</script>`, page).status, 0, body);
 // カード内に存在しない要素のガードは、そのカードを読み飛ばす。
 const missing = audit(`${source}<script>${cards} ${loop} ${pick} var host = card.querySelector('.missing-host'); if (!host) continue; ${read} ${render} }</script>`, page);
 assert.equal(missing.status, 1);
});

test("certifies a synchronous classic reader that runs before a deferred module writer", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const read = "const src = card.querySelector('script').textContent; mermaid.render('id', src);";
 const writer = "<script type=\"module\">document.querySelector('#chart script').textContent = 'flowchart LR\\nX --> Y';</script>";
 // モジュールは解析完了後に実行されるため、解析中に同期実行される classic の読み取りが先に終わる。
 assert.equal(audit(`${card}${writer}<script>const card = document.querySelector('#chart'); ${read}</script>`, page).status, 0);
 for (const [label, source] of [
  ['callback', `${card}${writer}<script>const card = document.querySelector('#chart'); setTimeout(function () { ${read} });</script>`],
  ['await', `${card}${writer}<script>const card = document.querySelector('#chart'); async function draw() { await 0; ${read} } draw();</script>`],
  ['async module', `${card}${writer.replace('type="module"', 'type="module" async')}<script>const card = document.querySelector('#chart'); ${read}</script>`],
 ]) {
  const result = audit(source, page);
  assert.equal(result.status, 1, label);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart'], label);
 }
});

test("rejects unquoted or mismatched typed script selectors", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const use = selector => `${card}<script>const card = document.querySelector('#chart'); const src = card.querySelector(${selector}).textContent; mermaid.render('id', src);</script>`;
 for (const selector of [`'script[type="text/plain"]'`, `"script[type='text/plain']"`, `'script'`]) assert.equal(audit(use(selector), page).status, 0, selector);
 // 引用符なしの text/plain は不正なセレクターで、querySelector が例外を投げる。
 for (const selector of [`'script[type=text/plain]'`, `"script[type='text/plain]"`]) {
  const result = audit(use(selector), page);
  assert.equal(result.status, 1, selector);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart'], selector);
 }
});

test("requires a direct card query to run after the card is parsed", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const read = "<script>const src = card.querySelector('script').textContent; mermaid.render('id', src);</script>";
 // カードより前の classic script での問い合わせは null を返す。
 const early = audit(`<script>const card = document.querySelector('#chart');</script>${card}${read}`, page);
 assert.equal(early.status, 1);
 assert.deepEqual(early.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 assert.equal(audit(`${card}<script>const card = document.querySelector('#chart');</script>${read}`, page).status, 0);
});

test("does not treat member names such as obj.if as control heads", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef hub fill:#fff;';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={D} />`;
 const render = `const CLASSDEFS = ${JSON.stringify(suffix)}; const card = document.querySelector('#chart'); const src = card.querySelector('script').textContent; mermaid.render('id', src + CLASSDEFS);`;
 // api.if(a) の後の / は除算。正規表現として後続の描画を隠さない。
 assert.equal(audit(`${card}<script>const half = api.if(a) / 2; ${render} const third = 1 / 3;</script>`, page).status, 0);
 assert.equal(audit(`${card}<script>if (ready) /x/.test(s); ${render}</script>`, page).status, 0);
});

test("treats writes that change a script type as structural edits for typed queries", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const read = `const src = card.querySelector('script[type="text/plain"]').textContent; mermaid.render('id', src);`;
 for (const write of [
  "card.querySelector('script').type = 'module';",
  "card.querySelector('script').setAttribute('type', 'module');",
  "card.querySelector('script').setAttribute(\"TYPE\", 'module');",
  "card.querySelector('script').setAttribute(name, 'module');",
  "card.querySelector('script').removeAttribute('type');",
  "const first = card.querySelector('script'); first.toggleAttribute('type');",
  "card.querySelector('script').setAttributeNS(null, 'type', 'module');",
 ]) {
  const result = audit(`${card}<script>const card = document.querySelector('#chart'); ${write} ${read}</script>`, page);
  assert.equal(result.status, 1, write);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart'], write);
 }
 // 種別に関係しない属性の書き込みは選択を変えない。
 assert.equal(audit(`${card}<script>const card = document.querySelector('#chart'); card.querySelector('script').setAttribute('data-x', '1'); ${read}</script>`, page).status, 0);
});

test("does not treat continue guards on members or function-written flags as uniform", () => {
 const charts = ['flowchart LR\nA --> B', 'flowchart TD\nC --> D'];
 const source = charts.map(s => `<div class="diagram-card"><script type="text/plain">${s}</script></div>`).join('');
 const page = charts.map((s, i) => `const D${i} = ${JSON.stringify(s)};`).join('\n') + charts.map((_, i) => `<MermaidDiagram chart={D${i}} />`).join('');
 const loop = "var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) {";
 const render = "var card = cards[i]; var src = card.querySelector('script').textContent; mermaid.render('x', src);";
 for (const body of [
  // メンバーの値はループ内で書き換えられても変数への書き込みとして数えられない。
  `var state = { ready: true }; ${loop} if (!state.ready) continue; ${render} state.ready = false; }`,
  `var flags = [true]; ${loop} if (!flags[0]) continue; ${render} flags[0] = false; }`,
  // ループ外で宣言した関数がフラグを書き換え、ループ内から呼ばれる。
  `var ready = true; function off() { ready = false; } ${loop} if (!ready) continue; ${render} off(); }`,
 ]) {
  const result = audit(`${source}<script>${body}</script>`, page);
  assert.equal(result.status, 1, body);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:card-0', 'CLASSDEFS:card-1'], body);
 }
 // 最上位の直線経路で一度だけ書き込まれる共有フラグは認定を維持し、try ブロック内の代入は保証扱いにしない。
 assert.equal(audit(`${source}<script>var ready = false; ready = true; ${loop} if (!ready) continue; ${render} }</script>`, page).status, 0);
 assert.equal(audit(`${source}<script>var ready = false; try { ready = true; } catch (e) {} ${loop} if (!ready) continue; ${render} }</script>`, page).status, 1);
});

test("builds executable view from raw source so regex masking does not hide later assignments", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 // literalSource では /x/ が空白化されるため、2重マスクすると直後の / 2 が正規表現と誤認され
 // 同じ行の src = 'other' 代入を飲み込んでしまう。rawSource から直接 executable を作れば検知できる。
 const source = `${card}<script>const card = document.querySelector('#chart'); let src = card.querySelector('script').textContent; const r = /x/ / 2; src = 'flowchart LR\\nX --> Y'; const z = 1 / 2; mermaid.render('id', src);</script>`;
 const result = audit(source, page);
 assert.equal(result.status, 1);
 assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
});

test("recognizes whitespace and comments around the member-access dot in mermaid.render", () => {
 const chart = 'flowchart LR\nA --> B';
 const suffix = '\nclassDef box fill:#fff;';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={D} />`;
 for (const call of [
  "mermaid . render('id', src + CLASSDEFS);",
  "mermaid/* note */./* note */render('id', src + CLASSDEFS);",
  "mermaid\n  .\n  render('id', src + CLASSDEFS);",
 ]) {
  const source = `${card}<script>const CLASSDEFS = ${JSON.stringify(suffix)}; const card = document.querySelector('#chart'); const src = card.querySelector('script').textContent; ${call}</script>`;
  assert.equal(audit(source, page).status, 0, call);
  assert.equal(audit(source, `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`).status, 1, call);
 }
});

test("requires truth-value proof for loop guards instead of treating uniform conditions as always or never true", () => {
 const charts = ['flowchart LR\nA --> B', 'flowchart TD\nC --> D'];
 const source = charts.map(s => `<div class="diagram-card"><div class="diagram-wrap"></div><script type="text/plain">${s}</script></div>`).join('');
 const page = charts.map((s, i) => `const D${i} = ${JSON.stringify(s)};`).join('\n') + charts.map((_, i) => `<MermaidDiagram chart={D${i}} />`).join('');
 const loop = "var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) {";
 const pick = "var card = cards[i]; var src = card.querySelector('script').textContent;";
 const render = "mermaid.render('x', src);";
 for (const body of [
  `${loop} if (true) continue; ${pick} ${render} }`,
  `var skip = true; ${loop} if (skip) continue; ${pick} ${render} }`,
  `var ready = false; ${loop} if (!ready) continue; ${pick} ${render} }`,
  `${loop} if (false) { ${pick} ${render} } }`,
  `var ready = false; ${loop} if (ready) { ${pick} ${render} } }`,
  `${loop} if (unknownFlag) { ${pick} ${render} } }`,
  `${loop} if (!unknownFlag) continue; ${pick} ${render} }`,
 ]) {
  const result = audit(`${source}<script>${body}</script>`, page);
  assert.equal(result.status, 1, body);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:card-0', 'CLASSDEFS:card-1'], body);
 }
 // 真と証明できるガードと実在要素の null チェックは引き続き認定する。
 assert.equal(audit(`${source}<script>var ready = true; ${loop} var card = cards[i]; var host = card.querySelector('.diagram-wrap'); if (!host || !ready) continue; if (ready) { var src = card.querySelector('script').textContent; ${render} } }</script>`, page).status, 0);
});

test("excludes uninstantiated template elements from cardHas checks", () => {
 const charts = ['flowchart LR\nA --> B', 'flowchart TD\nC --> D'];
 const page = charts.map((s, i) => `const D${i} = ${JSON.stringify(s)};`).join('\n') + charts.map((_, i) => `<MermaidDiagram chart={D${i}} />`).join('');
 const script = "<script>var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; var host = card.querySelector('.diagram-wrap'); if (!host) continue; var src = card.querySelector('script').textContent; mermaid.render('x', src); }</script>";
 // .diagram-wrap が <template> 内だけにある場合、card.querySelector('.diagram-wrap') は null になる。
 const inTemplate = charts.map(s => `<div class="diagram-card"><template><div class="diagram-wrap"></div></template><script type="text/plain">${s}</script></div>`).join('');
 const blocked = audit(`${inTemplate}${script}`, page);
 assert.equal(blocked.status, 1);
 assert.deepEqual(blocked.data.unresolvedMermaidSources, ['CLASSDEFS:card-0', 'CLASSDEFS:card-1']);
 // template 外に実在する .diagram-wrap は引き続き認定する。
 const visible = charts.map(s => `<div class="diagram-card"><template><div class="other"></div></template><div class="diagram-wrap"></div><script type="text/plain">${s}</script></div>`).join('');
 assert.equal(audit(`${visible}${script}`, page).status, 0);
});

test("marks type edits on an earlier non-plain script unresolved for typed queries", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="application/json">{"x":1}</script><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const read = `const src = card.querySelector('script[type="text/plain"]').textContent; mermaid.render('id', src);`;
 for (const write of [
  "card.querySelector('script').type = 'text/plain';",
  "card.querySelector('script').setAttribute('type', 'text/plain');",
  "const earlier = card.querySelector('script[type=\"application/json\"]'); earlier.type = 'text/plain';",
 ]) {
  const result = audit(`${card}<script>const card = document.querySelector('#chart'); ${write} ${read}</script>`, page);
  assert.equal(result.status, 1, write);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart'], write);
 }
 // 無関係な属性の変更は引き続き認定する。
 assert.equal(audit(`${card}<script>const card = document.querySelector('#chart'); card.querySelector('script').setAttribute('data-note', 'ok'); ${read}</script>`, page).status, 0);
});

test("reports diagram count mismatch alongside unresolved Mermaid analysis in CLI verdict", () => {
 const charts = ['flowchart LR\nA --> B', 'flowchart TD\nC --> D'];
 const source = charts.map((s, i) => `<div id="c-${i}" class="diagram-card"><script type="text/plain">${s}</script></div>`).join('')
  + "<script>const CLASSDEFS = getSuffix(); const cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var src = cards[i].querySelector('script').textContent; mermaid.render('x', src + CLASSDEFS); }</script>";
 const dir = mkdtempSync(join(tmpdir(), "audit-verdict-"));
 try {
  const htmlPath = join(dir, "source.html");
  const oneDiagramPage = join(dir, "one.tsx");
  const twoDiagramPage = join(dir, "two.tsx");
  writeFileSync(htmlPath, source);
  writeFileSync(oneDiagramPage, `const D0 = ${JSON.stringify(charts[0])}; <MermaidDiagram chart={D0} />`);
  writeFileSync(twoDiagramPage, `const D0 = ${JSON.stringify(charts[0])}; const D1 = ${JSON.stringify(charts[1])}; <MermaidDiagram chart={D0} /><MermaidDiagram chart={D1} />`);
  const withCountMismatch = spawnSync(process.execPath, [script, htmlPath, oneDiagramPage], { encoding: "utf8" });
  assert.equal(withCountMismatch.status, 1);
  assert.match(withCountMismatch.stdout, /静的解析が未解決かつ Mermaid 図の件数が不一致/);
  const sameCount = spawnSync(process.execPath, [script, htmlPath, twoDiagramPage], { encoding: "utf8" });
  assert.equal(sameCount.status, 1);
  assert.match(sameCount.stdout, /判定: ❌ 描画スクリプトの静的解析が未解決 —/);
 } finally {
  rmSync(dir, { recursive: true, force: true });
 }
});

test("rejects compound boolean initializers for loop guards while accepting complete literals", () => {
 const charts = ['flowchart LR\nA --> B', 'flowchart TD\nC --> D'];
 const source = charts.map(s => `<div class="diagram-card"><div class="diagram-wrap"></div><script type="text/plain">${s}</script></div>`).join('');
 const page = charts.map((s, i) => `const D${i} = ${JSON.stringify(s)}; <MermaidDiagram chart={D${i}} />`).join('');
 const loop = "var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; if (!ready) continue; var src = card.querySelector('script').textContent; mermaid.render('x', src); }";
 for (const init of [
  "var ready = true && check();",
  "var ready = true ? flag : false;",
  "var ready = true == flag;",
 ]) {
  const result = audit(`${source}<script>${init} ${loop}</script>`, page);
  assert.equal(result.status, 1, init);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:card-0', 'CLASSDEFS:card-1'], init);
 }
 assert.equal(audit(`${source}<script>var ready = true; ${loop}</script>`, page).status, 0);
});

test("allows inert template interpolations in non-renderer scripts while keeping calls unresolved", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 assert.equal(audit(`${card}<script>const label = \`v\${1 + 2}\`;</script>`, page).status, 0);
 const withCall = audit(`${card}<script>const label = \`v\${renderChart()}\`;</script>`, page);
 assert.equal(withCall.status, 1);
 assert.deepEqual(withCall.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
});

test("invalidates cardHas when an earlier edit removes or replaces the queried host", () => {
 const charts = ['flowchart LR\nA --> B', 'flowchart TD\nC --> D'];
 const source = charts.map(s => `<div class="diagram-card"><div class="diagram-wrap"></div><script type="text/plain">${s}</script></div>`).join('');
 const page = charts.map((s, i) => `const D${i} = ${JSON.stringify(s)}; <MermaidDiagram chart={D${i}} />`).join('');
 const loop = "var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; var host = card.querySelector('.diagram-wrap'); if (!host) continue; var src = card.querySelector('script').textContent; mermaid.render('x', src); }";
 for (const edit of [
  "document.querySelectorAll('.diagram-wrap').forEach(function (el) { el.remove(); });",
  "document.querySelector('.diagram-wrap').replaceWith(document.createElement('div'));",
  "document.querySelector('.diagram-wrap').classList.remove('diagram-wrap');",
 ]) {
  const result = audit(`${source}<script>${edit} ${loop}</script>`, page);
  assert.equal(result.status, 1, edit);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:card-0', 'CLASSDEFS:card-1'], edit);
 }
 assert.equal(audit(`${source}<script>${loop}</script>`, page).status, 0);
});

test("requires document-order availability for async module readers while keeping non-async modules eligible", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const reader = "const card = document.querySelector('#chart'); const src = card.querySelector('script').textContent; mermaid.render('id', src);";
 const asyncBefore = audit(`<script type="module" async>${reader}</script>${card}`, page);
 assert.equal(asyncBefore.status, 1);
 assert.deepEqual(asyncBefore.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 assert.equal(audit(`<script type="module">${reader}</script>${card}`, page).status, 0);
 assert.equal(audit(`${card}<script type="module" async>${reader}</script>`, page).status, 0);
});

test("marks DOM-backed source unresolved when another scope edits script selection", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const domReader = "const card = document.querySelector('#chart'); const src = card.querySelector('script').textContent; mermaid.render('id', src);";
 const litReader = `const src = ${JSON.stringify(chart)}; mermaid.render('id', src);`;
 const foreignEdit = `<script type="module">document.querySelector('#chart script').remove();</script>`;
 const domResult = audit(`${card}${foreignEdit}<script type="module">${domReader}</script>`, page);
 assert.equal(domResult.status, 1);
 assert.deepEqual(domResult.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 assert.equal(audit(`${card}${foreignEdit}<script type="module">${litReader}</script>`, page).status, 0);
});

test("excludes empty code elements inside template content when materializing code-block payloads", () => {
 const payload = 'print("visible")';
 const source = `<div class="code-block"><template><code></code></template><pre><code></code></pre><script type="text/plain">${payload}</script></div>`;
 assert.equal(audit(source, `<pre><code>{${JSON.stringify(payload)}}</code></pre>`).status, 0);
 const missing = audit(source, `<pre><code>{"other"}</code></pre>`);
 assert.equal(missing.status, 1);
 assert.deepEqual(missing.data.missingCodeBlocks, [payload]);
});

test("invalidates selected script payload on .text writes while ignoring unrelated elements", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const select = "const card = document.querySelector('#chart'); const script = card.querySelector('script');";
 const mutated = audit(`${card}<script>${select} script.text = 'other'; const src = script.textContent; mermaid.render('id', src);</script>`, page);
 assert.equal(mutated.status, 1);
 assert.deepEqual(mutated.data.unresolvedMermaidSources, ['CLASSDEFS:chart']);
 const unrelated = audit(`${card}<script>${select} const option = {}; option.text = 'ok'; const src = script.textContent; mermaid.render('id', src);</script>`, page);
 assert.equal(unrelated.status, 0);
});

test("reports Mermaid-mismatch verdict without transcription instruction for ordering or count mismatch", () => {
 const charts = ['flowchart LR\nA --> B', 'flowchart TD\nC --> D'];
 const source = `<h1>Guide</h1><p>Intro paragraph</p>${charts.map(s => `<div class="mermaid">${s}</div>`).join('')}`;
 const dir = mkdtempSync(join(tmpdir(), "audit-order-verdict-"));
 try {
  const htmlPath = join(dir, "source.html");
  const reorderedPage = join(dir, "reordered.tsx");
  const omittedPage = join(dir, "omitted.tsx");
  const extraPage = join(dir, "extra.tsx");
  const missingContentPage = join(dir, "missing-content.tsx");
  const header = "<h1>Guide</h1><p>Intro paragraph</p>";
  writeFileSync(htmlPath, source);
  writeFileSync(reorderedPage, `${header} const D1 = ${JSON.stringify(charts[1])}; const D0 = ${JSON.stringify(charts[0])}; <MermaidDiagram chart={D1} /><MermaidDiagram chart={D0} />`);
  writeFileSync(omittedPage, `${header} const D0 = ${JSON.stringify(charts[0])}; <MermaidDiagram chart={D0} />`);
  writeFileSync(extraPage, `${header} const D0 = ${JSON.stringify(charts[0])}; const D1 = ${JSON.stringify(charts[1])}; const D2 = "flowchart LR\\nE --> F"; <MermaidDiagram chart={D0} /><MermaidDiagram chart={D1} /><MermaidDiagram chart={D2} />`);
  writeFileSync(missingContentPage, `<h1>Guide</h1> const D0 = ${JSON.stringify(charts[0])}; const D1 = ${JSON.stringify(charts[1])}; <MermaidDiagram chart={D0} /><MermaidDiagram chart={D1} />`);
  const reordered = spawnSync(process.execPath, [script, htmlPath, reorderedPage], { encoding: "utf8" });
  assert.equal(reordered.status, 1);
  assert.match(reordered.stdout, /判定: ❌ Mermaid ソース不一致/);
  assert.doesNotMatch(reordered.stdout, /漏れを転写してから/);
  const omitted = spawnSync(process.execPath, [script, htmlPath, omittedPage], { encoding: "utf8" });
  assert.equal(omitted.status, 1);
  assert.match(omitted.stdout, /判定: ❌ Mermaid 図の件数不一致/);
  assert.doesNotMatch(omitted.stdout, /漏れを転写してから/);
  const extra = spawnSync(process.execPath, [script, htmlPath, extraPage], { encoding: "utf8" });
  assert.equal(extra.status, 1);
  assert.match(extra.stdout, /判定: ❌ Mermaid 図の件数不一致/);
  assert.doesNotMatch(extra.stdout, /漏れを転写してから/);
  const missingContent = spawnSync(process.execPath, [script, htmlPath, missingContentPage], { encoding: "utf8" });
  assert.equal(missingContent.status, 1);
  assert.match(missingContent.stdout, /判定: ❌ 移行漏れあり — Green コミット禁止。漏れを転写してから再実行すること。/);
 } finally {
  rmSync(dir, { recursive: true, force: true });
 }
});

test("records unresolvedMermaidSources for aliased or bound mermaid.render references", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 for (const body of [
  "const render = mermaid.render; const card = document.querySelector('#chart'); render('id', card.querySelector('script').textContent + CLASSDEFS);",
  "const render = mermaid.render.bind(mermaid); const card = document.querySelector('#chart'); render('id', card.querySelector('script').textContent + CLASSDEFS);",
  "const { render } = mermaid; const card = document.querySelector('#chart'); render('id', card.querySelector('script').textContent + CLASSDEFS);",
  "const m = mermaid; const card = document.querySelector('#chart'); m.render('id', card.querySelector('script').textContent + CLASSDEFS);",
 ]) {
  const result = audit(`${card}<script>${body}</script>`, page);
  assert.equal(result.status, 1, body);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart'], body);
 }
 // セレクターが一致しない別名参照は renderer:<cardId> として未解決にする。
 const unmatched = audit(`${card}<script>const render = mermaid.render.bind(mermaid); const el = document.querySelector('#other'); render('id', el.textContent);</script>`, page);
 assert.equal(unmatched.status, 1);
 assert.deepEqual(unmatched.data.unresolvedMermaidSources, ['renderer:chart']);
});

test("marks edits to a queried descendant wrapper containing the selected script unresolved while keeping separate host edits eligible", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><div class="diagram-wrap"></div><div class="source-wrap"><script type="text/plain">${chart}</script></div></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 const select = "const card = document.querySelector('#chart');";
 const read = "const src = card.querySelector('script').textContent; mermaid.render('id', src);";
 for (const edit of [
  "card.querySelector('.source-wrap').innerHTML = '';",
  "const wrap = card.querySelector('.source-wrap'); wrap.innerHTML = '';",
  "card.querySelector('.source-wrap').remove();",
  "card.querySelector('.diagram-wrap').innerHTML = '<scr' + 'ipt>flowchart LR\\nX --> Y</scr' + 'ipt>';",
  "const host = card.querySelector('.diagram-wrap'); host.insertAdjacentHTML('beforeend', '<scr' + 'ipt>flowchart LR\\nX --> Y</scr' + 'ipt>');",
  "card.querySelector('.diagram-wrap').prepend(document.createElement('script'));",
 ]) {
  const result = audit(`${card}<script>${select} ${edit} ${read}</script>`, page);
  assert.equal(result.status, 1, edit);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:chart'], edit);
 }
 assert.equal(audit(`${card}<script>${select} card.querySelector('.diagram-wrap').innerHTML = '<svg></svg>'; ${read}</script>`, page).status, 0);
 // A classic script inside the card (at the card's opening position) has access to the parent card,
 // as long as the payload script precedes it.
 assert.equal(audit(`<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script><script>${select} ${read}</script></div>`, page).status, 0);
  // The card lookup runs exactly at the card content start (cardAvailableAt equality boundary):
  // a classic script right after the opening tag, then the payload, then a typed-selector read.
  assert.equal(audit(`<div id="chart" class="diagram-card"><script>${select}</script><script type="text/plain">${chart}</script><script>const src = card.querySelector('script[type="text/plain"]').textContent; mermaid.render('id', src);</script></div>`, page).status, 0);
});

test("rejects loop index writes inside functions defined outside the loop", () => {
 const charts = ['flowchart LR\nA --> B', 'flowchart TD\nC --> D'];
 const source = charts.map(s => `<div class="diagram-card"><script type="text/plain">${s}</script></div>`).join('');
 const page = charts.map((s, i) => `const D${i} = ${JSON.stringify(s)}; <MermaidDiagram chart={D${i}} />`).join('');
 const body = "function bump() { i++; } var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; bump(); var src = card.querySelector('script').textContent; mermaid.render('x', src); }";
 const result = audit(`${source}<script>${body}</script>`, page);
 assert.equal(result.status, 1);
 assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:card-0', 'CLASSDEFS:card-1']);
});

test("rejects shadowed nested block declarations in loop-guard readiness proof while accepting unshadowed let ready = true", () => {
 const charts = ['flowchart LR\nA --> B', 'flowchart TD\nC --> D'];
 const source = charts.map(s => `<div class="diagram-card"><script type="text/plain">${s}</script></div>`).join('');
 const page = charts.map((s, i) => `const D${i} = ${JSON.stringify(s)}; <MermaidDiagram chart={D${i}} />`).join('');
 const loop = "var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; if (!ready) continue; var src = card.querySelector('script').textContent; mermaid.render('x', src); }";
 for (const init of [
  "let ready = false; { let ready = true; }",
  "let ready = false; { let ready; ready = true; }",
 ]) {
  const result = audit(`${source}<script>${init} ${loop}</script>`, page);
  assert.equal(result.status, 1, init);
  assert.deepEqual(result.data.unresolvedMermaidSources, ['CLASSDEFS:card-0', 'CLASSDEFS:card-1'], init);
 }
 assert.equal(audit(`${source}<script>let ready = true; ${loop}</script>`, page).status, 0);
 const throwingGuard = "var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; if (JSON.parse('{') && false) continue; var src = card.querySelector('script').textContent; mermaid.render('x', src); }";
 const throwingResult = audit(`${source}<script>${throwingGuard}</script>`, page);
 assert.equal(throwingResult.status, 1);
 assert.deepEqual(throwingResult.data.unresolvedMermaidSources, ['CLASSDEFS:card-0', 'CLASSDEFS:card-1']);
 for (const falseGuard of ["false", "false && JSON.parse('{')", "true && false"]) {
  const okGuard = `var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; if (${falseGuard}) continue; var src = card.querySelector('script').textContent; mermaid.render('x', src); }`;
  assert.equal(audit(`${source}<script>${okGuard}</script>`, page).status, 0, falseGuard);
 }
});

test("extracts literal mermaid.render source argument even when preceded or followed by comments", () => {
 const chart = 'flowchart LR\nA --> B';
 const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
 const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
 assert.equal(audit(`${card}<script>mermaid.render('id', /* note */ ${JSON.stringify(chart)} /* tail */);</script>`, page).status, 0);
 assert.equal(audit(`${card}<script>mermaid.render('id', ${JSON.stringify(chart)});</script>`, page).status, 0);
});

test("splits class tokens on ASCII whitespace only", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D0 = ${JSON.stringify(chart)};<MermaidDiagram chart={D0} />`;
	const script = "<script>var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; var src = card.querySelector('script').textContent; mermaid.render('x', src); }</script>";
	const card = cls => `<div class="${cls}"><script type="text/plain">${chart}</script></div>`;
	// 通常の空白はトークンを区切る（対照）。NBSP はトークンの一部になりカードではない。
	const ordinary = audit(`${card("diagram-card x")}${script}`, page);
	assert.equal(ordinary.status, 0);
	assert.equal(ordinary.data.counts.mermaidSources.source, 1);
	assert.equal(ordinary.data.counts.mermaidSources.page, 1);
	assert.deepEqual(ordinary.data.unresolvedMermaidSources, []);
	for (const cls of ["diagram-card\u00a0x", "diagram-card&#160;x", "diagram-card&nbsp;x"]) {
		const nbsp = audit(`${card(cls)}${script}`, page);
		assert.notEqual(nbsp.status, 0, cls);
		assert.equal(nbsp.data.counts.mermaidSources.source, 0, cls);
		assert.deepEqual(nbsp.data.unresolvedMermaidSources, [], cls);
	}
});

test("normalizes CRLF script payloads and ignores template text/plain payloads", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D0 = ${JSON.stringify(chart)};<MermaidDiagram chart={D0} />`;
	const card = payload => `<div class="diagram-card"><script type="text/plain">${payload}</script></div>`;
	assert.equal(audit(card(chart), page).status, 0);
	assert.equal(audit(card(chart.replace(/\n/g, "\r\n")), page).status, 0);
	const suffix = "\nclassDef hub fill:#eee;";
	const joinRenderer = `<script>var CLASSDEFS = ${JSON.stringify(suffix)}; var card = document.querySelector('.diagram-card'); var src = card.querySelector('script').textContent; mermaid.render('x', src + CLASSDEFS);</script>`;
	const joinedWithBlankLine = `const D0 = ${JSON.stringify(`${chart}\n${suffix}`)};<MermaidDiagram chart={D0} />`;
	const joinedWithoutBlankLine = `const D0 = ${JSON.stringify(`${chart}${suffix}`)};<MermaidDiagram chart={D0} />`;
	assert.equal(audit(`${card(`${chart}\r`)}${joinRenderer}`, joinedWithBlankLine).status, 0);
	assert.equal(audit(`${card(`${chart}\r`)}${joinRenderer}`, joinedWithoutBlankLine).status, 1);
	const detached = `<template><script type="text/plain" data-for="c">WRONG</script></template><pre><code id="c"></code></pre>`;
	assert.equal(audit(detached, "<pre>{\"\"}</pre>").status, 0);
	// Control: the same text inside the visible block must fail the audit.
	assert.notEqual(audit(`<pre><code id="c">WRONG</code></pre>`, "<pre>{\"\"}</pre>").status, 0);
});

test("keeps escaped mermaid render spellings unresolved", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D0 = ${JSON.stringify(chart)};<MermaidDiagram chart={D0} />`;
	const source = `<div class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const run = call => audit(`${source}<script>var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; var src = card.querySelector('script').textContent; ${call} }</script>`, page).status;
	assert.equal(run("mermaid.render('x', src);"), 0);
	assert.equal(run("mermaid.\\u0072ender('x', src);"), 1);
});

test("detects text writes with whitespace around the member-access dot", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D0 = ${JSON.stringify(chart)};<MermaidDiagram chart={D0} />`;
	const card = `<div class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const read = "var card = document.querySelector('.diagram-card'); var script = card.querySelector('script'); ";
	const render = " var src = script.textContent; mermaid.render('x', src);";
	assert.equal(audit(`${card}<script>${read}${render}</script>`, page).status, 0);
	for (const write of ["script . textContent = 'x';", "script\n.\ntext = 'x';"]) {
		const result = audit(`${card}<script>${read}${write}${render}</script>`, page);
		assert.equal(result.status, 1, write);
		assert.deepEqual(result.data.unresolvedMermaidSources, ["CLASSDEFS:card-0"], write);
	}
	// A write after the synchronous capture does not alter the captured string.
	assert.equal(audit(`${card}<script>${read}var src = script.textContent; mermaid.render('x', src); script . textContent = 'x';</script>`, page).status, 0);
});

test("skips external-script marker for non-executable or nomodule classic scripts", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D0 = ${JSON.stringify(chart)};<MermaidDiagram chart={D0} />`;
	const card = `<div class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	for (const ignored of [
		'<script type="text/plain" src="./notes.txt"></script>',
		'<script type="application/json" src="./data.json"></script>',
		'<script nomodule src="./legacy.js"></script>',
	]) {
		const res = audit(`${card}${ignored}`, page);
		assert.equal(res.status, 0, ignored);
		assert.deepEqual(res.data.unresolvedMermaidSources, [], ignored);
	}
	for (const exec of [
		'<script src="./render.js"></script>',
		'<script type="module" nomodule src="./render.js"></script>',
	]) {
		const res = audit(`${card}${exec}`, page);
		assert.equal(res.status, 1, exec);
		assert.deepEqual(res.data.unresolvedMermaidSources, ["external-script:./render.js"], exec);
	}
});

test("evaluates || lower precedence than && in alwaysTrue guards", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D0 = ${JSON.stringify(chart)};<MermaidDiagram chart={D0} />`;
	const card = `<div class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	for (const cond of ["true || false", "true && true", "true || false && false", "false && false || true"]) {
		const script = `<script>var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; if (${cond}) { var src = card.querySelector('script').textContent; mermaid.render('x', src); } }</script>`;
		assert.equal(audit(`${card}${script}`, page).status, 0, cond);
	}
});

test("rejects card owner append that can move an existing script while allowing fresh nodes", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D0 = ${JSON.stringify(chart)};<MermaidDiagram chart={D0} />`;
	const card = `<div id="chart" class="diagram-card"><script type="text/plain">${chart}</script><script type="text/plain">flowchart LR\nX --> Y</script></div>`;
	const select = "var card = document.querySelector('#chart');";
	const read = "var src = card.querySelector('script').textContent; mermaid.render('x', src);";
	assert.equal(audit(`${card}<script>${select} card.append(document.createElement('p')); ${read}</script>`, page).status, 0);
	for (const edit of [
		"card.appendChild(card.querySelector('script'));",
		"var s = card.querySelector('script'); card.append(s);",
	]) {
		const res = audit(`${card}<script>${select} ${edit} ${read}</script>`, page);
		assert.equal(res.status, 1, edit);
		assert.deepEqual(res.data.unresolvedMermaidSources, ["CLASSDEFS:chart"], edit);
	}
});

test("rejects indexed traversal when class changes can precede querySelectorAll or prior matches lack scripts", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D0 = ${JSON.stringify(chart)};<MermaidDiagram chart={D0} />`;
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const loop = "for (var i = 0; i < cards.length; i++) { var card = cards[i]; var src = card.querySelector('script').textContent; mermaid.render('x', src); }";
	// Class change before querySelectorAll -> unresolved; after synchronous querySelectorAll -> eligible.
	const beforeQuery = audit(`${card}<script>document.getElementById('c1').classList.remove('diagram-card'); var cards = document.querySelectorAll('.diagram-card'); ${loop}</script>`, page);
	assert.equal(beforeQuery.status, 1);
	assert.deepEqual(beforeQuery.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);
	const afterQuery = audit(`${card}<script>var cards = document.querySelectorAll('.diagram-card'); cards[0].classList.remove('diagram-card'); ${loop}</script>`, page);
	assert.equal(afterQuery.status, 0);
	// Earlier selector match without a script aborts the loop before reaching the expected card.
	const brokenPrior = `<div class="diagram-card"><p>empty</p></div>${card}`;
	const priorRes = audit(`${brokenPrior}<script>var cards = document.querySelectorAll('.diagram-card'); ${loop}</script>`, page);
	assert.equal(priorRes.status, 1);
	assert.deepEqual(priorRes.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);
});

test("rejects earlier-script call activating later-script declaration, script self-edits, and direct-query pre-mutations", () => {
	const chart = "flowchart LR\nA --> B";
	const suffix = "\nclassDef a fill:#fff;";
	const joinedPage = `const D0 = ${JSON.stringify(`${chart}${suffix}`)};<MermaidDiagram chart={D0} />`;
	const basePage = `const D0 = ${JSON.stringify(chart)};<MermaidDiagram chart={D0} />`;
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;

	// 1. Earlier script call cannot activate a function declared in a later classic script.
	const earlierCall = `${card}<script>var CLASSDEFS = ${JSON.stringify(suffix)}; run();</script><script>function run() { var card = document.querySelector('.diagram-card'); var src = card.querySelector('script').textContent; mermaid.render('x', src + CLASSDEFS); }</script>`;
	const earlierRes = audit(earlierCall, joinedPage);
	assert.equal(earlierRes.status, 1);
	assert.deepEqual(earlierRes.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);
	// Calling in the declaration's own script or a later script remains eligible.
	const sameScriptCall = `${card}<script>var CLASSDEFS = ${JSON.stringify(suffix)};</script><script>function run() { var card = document.querySelector('.diagram-card'); var src = card.querySelector('script').textContent; mermaid.render('x', src + CLASSDEFS); } run();</script>`;
	assert.equal(audit(sameScriptCall, joinedPage).status, 0);
	const laterScriptCall = `${card}<script>var CLASSDEFS = ${JSON.stringify(suffix)};</script><script>function run() { var card = document.querySelector('.diagram-card'); var src = card.querySelector('script').textContent; mermaid.render('x', src + CLASSDEFS); }</script><script>run();</script>`;
	assert.equal(audit(laterScriptCall, joinedPage).status, 0);

	// 2. Owner edits on the selected script itself invalidate reads afterward, but not writes after synchronous capture.
	const read = "var card = document.querySelector('#c1'); var s = card.querySelector('script'); ";
	const render = "var src = s.textContent; mermaid.render('x', src);";
	for (const selfEdit of ["s.innerHTML = 'x';", "s.replaceChildren('x');"]) {
		const beforeRead = audit(`${card}<script>${read}${selfEdit} ${render}</script>`, basePage);
		assert.equal(beforeRead.status, 1, selfEdit);
		assert.deepEqual(beforeRead.data.unresolvedMermaidSources, ["CLASSDEFS:c1"], selfEdit);
		const afterRead = audit(`${card}<script>${read}${render} ${selfEdit}</script>`, basePage);
		assert.equal(afterRead.status, 0, selfEdit);
	}

	// 3. Direct querySelector checks selector mutations before the query, preserving post-query semantics.
	const directBeforeClass = audit(`${card}<script>document.getElementById('c1').classList.remove('diagram-card'); var card = document.querySelector('.diagram-card'); var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`, basePage);
	assert.equal(directBeforeClass.status, 1);
	assert.deepEqual(directBeforeClass.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);
	const directAfterClass = audit(`${card}<script>var card = document.querySelector('.diagram-card'); card.classList.remove('diagram-card'); var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`, basePage);
	assert.equal(directAfterClass.status, 0);
	const directBeforeId = audit(`${card}<script>document.querySelector('.diagram-card').id = 'other'; var card = document.querySelector('#c1'); var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`, basePage);
	assert.equal(directBeforeId.status, 1);
	assert.deepEqual(directBeforeId.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);
	const directAfterId = audit(`${card}<script>var card = document.querySelector('#c1'); card.id = 'other'; var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`, basePage);
	assert.equal(directAfterId.status, 0);
});

test("respects ternary precedence in loop guards, allows opposite quotes in receiver querySelector, and rejects conditional suffix-free render", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D0 = ${JSON.stringify(chart)};<MermaidDiagram chart={D0} />`;
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;

	// 1. Top-level conditional expressions (?:) have lower precedence than || and &&, so guards using them stay unresolved.
	for (const cond of [
		"true || false ? false : false",
		"false && x ? true : true",
	]) {
		const ternaryGuard = `${card}<script>var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; if (${cond}) { var src = card.querySelector('script').textContent; mermaid.render('x', src); } }</script>`;
		const res = audit(ternaryGuard, page);
		assert.equal(res.status, 1, cond);
		assert.deepEqual(res.data.unresolvedMermaidSources, ["CLASSDEFS:c1"], cond);
	}
	// Expressions without top-level ?: still follow JS || / && precedence (true || (false && false) === true).
	const precGuard = `${card}<script>var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; if (true || false && false) { var src = card.querySelector('script').textContent; mermaid.render('x', src); } }</script>`;
	assert.equal(audit(precGuard, page).status, 0);

	// 2. Quoted querySelector receiver may contain the opposite quote character (e.g. script[type="text/plain"]).
	for (const removal of [
		`card.querySelector('script[type="text/plain"]').remove();`,
		`card.querySelector("script[type='text/plain']").remove();`,
	]) {
		const removed = `${card}<script>var card = document.querySelector('#c1'); ${removal} var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
		const res = audit(removed, page);
		assert.equal(res.status, 1, removal);
		assert.deepEqual(res.data.unresolvedMermaidSources, ["CLASSDEFS:c1"], removal);
	}

	// 3. Suffix-free unbraced conditional or short-circuit render calls stay unresolved.
	for (const body of [
		`if (enabled) mermaid.render('x', ${JSON.stringify(chart)});`,
		`enabled && mermaid.render('x', ${JSON.stringify(chart)});`,
	]) {
		const res = audit(`${card}<script>${body}</script>`, page);
		assert.equal(res.status, 1, body);
		assert.deepEqual(res.data.unresolvedMermaidSources, ["CLASSDEFS:c1"], body);
	}
});

test("resolves card binding for host guards and rejects top-level comma expressions in loop guards", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D0 = ${JSON.stringify(chart)};<MermaidDiagram chart={D0} />`;
	const card = `<div id="c1" class="diagram-card"><div class="host"></div><script type="text/plain">${chart}</script></div>`;

	// 1. Host bound from an outer variable also named `card` does not prove presence on the current loop card.
	const outerHost = `${card}<div id="other"></div><script>let card = document.querySelector('#other'); let host = card.querySelector('.host'); let cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { let card = cards[i]; if (!host) continue; let src = card.querySelector('script').textContent; mermaid.render('x', src); }</script>`;
	const outerRes = audit(outerHost, page);
	assert.equal(outerRes.status, 1);
	assert.deepEqual(outerRes.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);

	// Host queried on the current loop card remains eligible.
	const loopHost = `${card}<script>var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; var host = card.querySelector('.host'); if (!host) continue; var src = card.querySelector('script').textContent; mermaid.render('x', src); }</script>`;
	assert.equal(audit(loopHost, page).status, 0);

	// 2. Top-level comma expressions have lower precedence than || and &&, so guards using them stay unresolved.
	for (const cond of [
		"true || false, false",
		"false && x, true",
	]) {
		const commaGuard = `${card}<script>var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; if (${cond}) { var src = card.querySelector('script').textContent; mermaid.render('x', src); } }</script>`;
		const res = audit(commaGuard, page);
		assert.equal(res.status, 1, cond);
		assert.deepEqual(res.data.unresolvedMermaidSources, ["CLASSDEFS:c1"], cond);
	}
	// Nested commas inside subexpressions are not treated as top-level, and `true || false && false` stays eligible.
	for (const cond of [
		"true || false && false",
		"true || fn(a, b)",
	]) {
		const okGuard = `${card}<script>var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; if (${cond}) { var src = card.querySelector('script').textContent; mermaid.render('x', src); } }</script>`;
		assert.equal(audit(okGuard, page).status, 0, cond);
	}
});

test("handles void prior matches, detached script wrappers, custom elements, and cross-scope id mutations", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D0 = ${JSON.stringify(chart)};<MermaidDiagram chart={D0} />`;
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;

	// 1. Earlier void element matching the loop selector has no script descendant and blocks certification.
	const voidBefore = `<input class="diagram-card">${card}<script>var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; var src = card.querySelector('script').textContent; mermaid.render('x', src); }</script>`;
	const voidRes = audit(voidBefore, page);
	assert.equal(voidRes.status, 1);
	assert.deepEqual(voidRes.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);

	// A void element after the card (or inside a template) does not block certification.
	const voidAfter = `<template><input class="diagram-card"></template>${card}<input class="diagram-card"><script>var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; var src = card.querySelector('script').textContent; mermaid.render('x', src); }</script>`;
	assert.equal(audit(voidAfter, page).status, 0);

	// 2. Appending a card script into a detached wrapper and appending the wrapper to the card stays unresolved,
	//    while appending an empty fresh wrapper remains certified.
	const movedViaWrapper = `${card}<script>var card = document.querySelector('#c1'); var wrap = document.createElement('div'); wrap.appendChild(card.querySelector('script')); card.appendChild(wrap); var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	const wrapRes = audit(movedViaWrapper, page);
	assert.equal(wrapRes.status, 1);
	assert.deepEqual(wrapRes.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);

	const emptyWrapper = `${card}<script>var card = document.querySelector('#c1'); var wrap = document.createElement('div'); card.appendChild(wrap); var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(emptyWrapper, page).status, 0);

	// 3. Custom elements whose names start with real tag names (e.g. <script-box>, <style-card>, <code-block>)
	//    are not consumed as real opaque/script/code tags.
	const customElHtml = `<body><script-box><h2>Heading</h2></script-box><style-card><p>Visible paragraph</p></style-card><code-block><p>Another line</p></code-block></body>`;
	const customElPage = `<h2>Heading</h2><p>Visible paragraph</p><p>Another line</p>`;
	assert.equal(audit(customElHtml, customElPage).status, 0);

	// 4. Cross-scope id mutation invalidates a module renderer selecting by #id,
	//    while class-selector renderers, literal sources, and synchronous classic reads before deferred modules remain certified.
	const crossScopeId = `${card}<script>document.querySelector('#c1').id = 'other';</script><script type="module">const card = document.querySelector('#c1'); const src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	const idRes = audit(crossScopeId, page);
	assert.equal(idRes.status, 1);
	assert.deepEqual(idRes.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);

	const unrelatedClassSelector = `${card}<script>var item = { id: 1 }; item.id = 2;</script><script type="module">const card = document.querySelector('.diagram-card'); const src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(unrelatedClassSelector, page).status, 0);

	const literalWithIdWrite = `${card}<script>document.querySelector('#c1').id = 'other';</script><script type="module">mermaid.render('x', ${JSON.stringify(chart)});</script>`;
	assert.equal(audit(literalWithIdWrite, page).status, 0);

	const syncBeforeDeferredId = `${card}<script>var card = document.querySelector('#c1'); var src = card.querySelector('script').textContent; mermaid.render('x', src);</script><script type="module">document.querySelector('#c1').id = 'other';</script>`;
	assert.equal(audit(syncBeforeDeferredId, page).status, 0);
});

test("ignores string-literal edits, checks loop collection bindings, shadowed undefined, bracket id writes, and dynamic renderer scopes", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D0 = ${JSON.stringify(chart)};<MermaidDiagram chart={D0} />`;
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;

	// 1. Receiver/method text inside string literals does not trigger scriptEdits, while real removals stay unresolved.
	const stringLiteralEdit = `${card}<script>var card = document.querySelector('#c1'); var note = "card.querySelector('script').remove()"; var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(stringLiteralEdit, page).status, 0);
	const realRemoval = `${card}<script>var card = document.querySelector('#c1'); card.querySelector('script').remove(); var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(realRemoval, page).status, 1);
	assert.deepEqual(audit(realRemoval, page).data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);

	// 2. Loop condition collection binding must match the card lookup collection binding.
	const shadowedCollection = `${card}<div class="other"></div><script>let cards = document.querySelectorAll('.other'); for (var i = 0; i < cards.length; i++) { let cards = document.querySelectorAll('.diagram-card'); let card = cards[i]; let src = card.querySelector('script').textContent; mermaid.render('x', src); }</script>`;
	const shadowColRes = audit(shadowedCollection, page);
	assert.equal(shadowColRes.status, 1);
	assert.deepEqual(shadowColRes.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);

	// 3. Unshadowed undefined is false in loop guards, while declared undefined is unknown.
	const unshadowedUndef = `${card}<script type="module">var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; if (undefined) continue; var src = card.querySelector('script').textContent; mermaid.render('x', src); }</script>`;
	assert.equal(audit(unshadowedUndef, page).status, 0);
	const shadowedUndef = `${card}<script type="module">let undefined = true; var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; if (undefined) continue; var src = card.querySelector('script').textContent; mermaid.render('x', src); }</script>`;
	const undefRes = audit(shadowedUndef, page);
	assert.equal(undefRes.status, 1);
	assert.deepEqual(undefRes.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);

	// 4. Bracket-notation id writes invalidate #id selectors across scopes, while string literals containing ["id"]= do not.
	const bracketIdWrite = `${card}<script>document.querySelector('#c1')["id"] = 'other';</script><script type="module">const card = document.querySelector('#c1'); const src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	const bracketIdRes = audit(bracketIdWrite, page);
	assert.equal(bracketIdRes.status, 1);
	assert.deepEqual(bracketIdRes.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);
	const stringBracketId = `${card}<script>var note = 'el["id"] = "other"';</script><script type="module">const card = document.querySelector('#c1'); const src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(stringBracketId, page).status, 0);

	// 5. A dynamic-selector renderer scope prevents certifying a sole literal match for the card.
	const dynamicSecondScope = `${card}<script type="module">const card = document.querySelector('#c1'); const src = card.querySelector('script').textContent; mermaid.render('x', src);</script><script type="module">const sel = '#' + 'c1'; const card = document.querySelector(sel); const src = card.querySelector('script').textContent; mermaid.render('y', src);</script>`;
	const dynRes = audit(dynamicSecondScope, page);
	assert.equal(dynRes.status, 1);
	assert.deepEqual(dynRes.data.unresolvedMermaidSources, ["renderer:c1"]);
});

test("enforces strict module keyword matching, cross-scope classList.add, pre-query DOM reorders, and opaque prior matches", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;

	const suffix = "\nclassDef ok fill:#fff";
	const suffixedPage = `const D = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={D} />`;
	// 1. type="MODULE" is executable; type=" module " is inert; ASCII-whitespace-trimmed classic MIME remains executable.
	const upperModule = `${card}<script type="MODULE">const CLASSDEFS = ${JSON.stringify(suffix)}; const card = document.querySelector('#c1'); const src = card.querySelector('script').textContent; mermaid.render('x', src + CLASSDEFS);</script>`;
	assert.equal(audit(upperModule, suffixedPage).status, 0);
	assert.equal(audit(upperModule, page).status, 1);
	const paddedModuleWriter = `${card}<script type=" module ">document.querySelector('#c1 script').textContent = 'flowchart LR\\nX --> Y';</script><script type="module">const card = document.querySelector('#c1'); const src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(paddedModuleWriter, page).status, 0);
	const paddedClassicMime = `${card}<script type=" text/javascript ">const CLASSDEFS = ${JSON.stringify(suffix)}; const card = document.querySelector('#c1'); const src = card.querySelector('script').textContent; mermaid.render('x', src + CLASSDEFS);</script>`;
	assert.equal(audit(paddedClassicMime, suffixedPage).status, 0);
	assert.equal(audit(paddedClassicMime, page).status, 1);

	// 2. Cross-scope classList.add() invalidates DOM-backed reads while preserving literal sources.
	const decoy = `<div id="other"><script type="text/plain">flowchart LR\nX --> Y</script></div>`;
	const classListAddDom = `${decoy}${card}<script>document.querySelector('#other').classList.add('diagram-card');</script><script type="module">const card = document.querySelector('.diagram-card'); const src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	const addRes = audit(classListAddDom, page);
	assert.equal(addRes.status, 1);
	assert.deepEqual(addRes.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);
	const classListAddLit = `${decoy}${card}<script>document.querySelector('#other').classList.add('diagram-card');</script><script type="module">mermaid.render('x', ${JSON.stringify(chart)});</script>`;
	assert.equal(audit(classListAddLit, page).status, 0);

	// 3. Same-scope pre-query DOM reorders invalidate indexed traversal, while post-query reorders remain certified.
	const reorderDom = `<div id="wrap">${card}<div id="bad" class="diagram-card"></div></div>`;
	const setupRefs = "var container = document.querySelector('#wrap'); var first = document.querySelector('#c1'); var other = document.querySelector('#bad');";
	const loopBody = "for (var i = 0; i < cards.length; i++) { var card = cards[i]; var src = card.querySelector('script').textContent; mermaid.render('x', src); }";
	for (const reorder of [
		"container.prepend(other);",
		"container.append(first);",
		"container.appendChild(first);",
		"container.insertBefore(other, first);",
		"container.moveBefore(other, first);",
		"first.before(other);",
		"other.after(first);",
		"first.replaceWith(other);",
		"container.replaceChildren(other, first);",
		"container.insertAdjacentElement('afterbegin', other);",
		"container.insertAdjacentHTML('afterbegin', '<div class=\"diagram-card\"></div>');",
	]) {
		const beforeQuery = `${reorderDom}<script>${setupRefs} ${reorder} var cards = document.querySelectorAll('.diagram-card'); ${loopBody}</script>`;
		const res = audit(beforeQuery, page);
		assert.equal(res.status, 1, `pre-query ${reorder}`);
		assert.deepEqual(res.data.unresolvedMermaidSources, ["CLASSDEFS:c1"], `pre-query ${reorder}`);
		const afterQuery = `${reorderDom}<script>${setupRefs} var cards = document.querySelectorAll('.diagram-card'); ${reorder} ${loopBody}</script>`;
		assert.equal(audit(afterQuery, page).status, 0, `post-query ${reorder}`);
	}

	// insertAdjacentText inserts text only, so it keeps the audit successful before and after the query.
	const textInsert = "container.insertAdjacentText('afterbegin', 'x');";
	assert.equal(audit(`${reorderDom}<script>${setupRefs} ${textInsert} var cards = document.querySelectorAll('.diagram-card'); ${loopBody}</script>`, page).status, 0, "pre-query insertAdjacentText");
	assert.equal(audit(`${reorderDom}<script>${setupRefs} var cards = document.querySelectorAll('.diagram-card'); ${loopBody} ${textInsert}</script>`, page).status, 0, "post-query insertAdjacentText");

	// 4. Matching opaque elements (textarea/title) before a card fail priorMatchesComplete; after the card they are skipped and stay opaque.
	const loopScript = `<script>var cards = document.querySelectorAll('.diagram-card'); ${loopBody}</script>`;
	for (const opaqueTag of ["textarea", "title"]) {
		const beforeCard = `<${opaqueTag} class="diagram-card"><script type="text/plain">fake</script></${opaqueTag}>${card}${loopScript}`;
		const res = audit(beforeCard, page);
		assert.equal(res.status, 1, `opaque before: ${opaqueTag}`);
		assert.deepEqual(res.data.unresolvedMermaidSources, ["CLASSDEFS:c1"], `opaque before: ${opaqueTag}`);
		const afterCard = `${card}<${opaqueTag} class="diagram-card"><script type="text/plain">fake</script></${opaqueTag}>${loopScript}`;
		assert.equal(audit(afterCard, page).status, 0, `opaque after: ${opaqueTag}`);
	}
});

test("handles slash attribute values, suffixed render reachability, split classic ID writers, and direct-lookup detachment", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const emptyPage = "export default function Page() { return <main />; }";

	// 1. Unquoted or quoted slash attribute values do not mark an opening tag as self-closing.
	for (const attr of ["data-path=/", 'data-path="/"']) {
		const html = `<div id="c1" class="diagram-card" ${attr}><script type="text/plain">${chart}</script></div><script>var card = document.querySelector('#c1'); var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
		assert.equal(audit(html, page).status, 0, `accepts payload with ${attr}`);
		assert.equal(audit(html, emptyPage).status, 1, `rejects omission with ${attr}`);
	}

	// 2. Short-circuited suffixed render calls are rejected while equivalent unguarded calls pass.
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const suffix = "\nclassDef ok fill:#fff";
	const suffixedPage = `const D = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={D} />`;
	const unguardedSuffix = `${card}<script>const CLASSDEFS = ${JSON.stringify(suffix)}; const card = document.querySelector('#c1'); const src = card.querySelector('script').textContent; mermaid.render('x', src + CLASSDEFS);</script>`;
	assert.equal(audit(unguardedSuffix, suffixedPage).status, 0);
	const guardedSuffix = `${card}<script>const CLASSDEFS = ${JSON.stringify(suffix)}; const card = document.querySelector('#c1'); const src = card.querySelector('script').textContent; window.ready && mermaid.render('x', src + CLASSDEFS);</script>`;
	const guardedRes = audit(guardedSuffix, suffixedPage);
	assert.equal(guardedRes.status, 1);
	assert.deepEqual(guardedRes.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);

	// 3. Classic renderer compares ID-only foreign writers against capture position, and DOM-text writers against read position.
	const idAfterCapture = `${card}<script>var card = document.querySelector('#c1');</script><script type="module" async>document.querySelector('#c1').id = 'other';</script><script>var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(idAfterCapture, page).status, 0);
	const idBeforeCapture = `${card}<script type="module" async>document.querySelector('#c1').id = 'other';</script><script>var card = document.querySelector('#c1');</script><script>var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	const idBeforeRes = audit(idBeforeCapture, page);
	assert.equal(idBeforeRes.status, 1);
	assert.deepEqual(idBeforeRes.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);
	const domBetweenCaptureAndRead = `${card}<script>var card = document.querySelector('#c1');</script><script type="module" async>document.querySelector('#c1 script').textContent = 'flowchart LR\\nX --> Y';</script><script>var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	const domBetweenRes = audit(domBetweenCaptureAndRead, page);
	assert.equal(domBetweenRes.status, 1);
	assert.deepEqual(domBetweenRes.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);

	// 4. Direct lookup rejects removal/replacement before document.querySelector, while detachment after lookup stays eligible.
	const detachBefore = `${card}<script>document.querySelector('#c1').remove(); var card = document.querySelector('#c1'); var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	const detachBeforeRes = audit(detachBefore, page);
	assert.equal(detachBeforeRes.status, 1);
	assert.deepEqual(detachBeforeRes.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);
	const replaceBefore = `${card}<script>document.querySelector('#c1').replaceWith(document.createElement('div')); var card = document.querySelector('#c1'); var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	const replaceBeforeRes = audit(replaceBefore, page);
	assert.equal(replaceBeforeRes.status, 1);
	assert.deepEqual(replaceBeforeRes.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);
	const detachAfter = `${card}<script>var card = document.querySelector('#c1'); document.querySelector('#c1').remove(); var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(detachAfter, page).status, 0);
});

test("treats names in const/let/var declaration lists as declarations when resolving the renderer src", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const head = "var card = document.querySelector('#c1'); var src = card.querySelector('script').textContent;";
	// A straight-line draw function whose declaration list shadows the outer src: unresolved.
	const shadowed = `${card}<script>${head} function draw() { let a = 1, src; mermaid.render('x', src); } draw();</script>`;
	const shadowedRes = audit(shadowed, page);
	assert.equal(shadowedRes.status, 1);
	assert.deepEqual(shadowedRes.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);
	// Control: referencing the outer src without declaring it in draw() keeps the binding eligible.
	const referenced = `${card}<script>${head} function draw() { var a = 1, b = String(a, src); mermaid.render('x', src); } draw();</script>`;
	assert.equal(audit(referenced, page).status, 0);
});

test("tracks global-object property writes for classic bindings while preserving module-local isolation", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const classicWrite = `${card}<script>var card = document.querySelector('#c1'); var src = card.querySelector('script').textContent; window.src = 'flowchart LR\\nX --> Y'; mermaid.render('x', src);</script>`;
	const classicRes = audit(classicWrite, page);
	assert.equal(classicRes.status, 1);
	assert.deepEqual(classicRes.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);
	const moduleWrite = `${card}<script type="module">var card = document.querySelector('#c1'); var src = card.querySelector('script').textContent; window.src = 'flowchart LR\\nX --> Y'; mermaid.render('x', src);</script>`;
	assert.equal(audit(moduleWrite, page).status, 0);
});

test("checks every argument to classList.remove for the queried host class", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const card = `<div id="c1" class="diagram-card"><div class="host"></div><script type="text/plain">${chart}</script></div>`;
	const removesTarget = `${card}<script>var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; card.firstElementChild.classList.remove('unrelated', 'host'); var host = card.querySelector('.host'); if (!host) continue; var src = card.querySelector('script').textContent; mermaid.render('x', src); }</script>`;
	const removesRes = audit(removesTarget, page);
	assert.equal(removesRes.status, 1);
	assert.deepEqual(removesRes.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);
	const removesOther = `${card}<script>var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; card.firstElementChild.classList.remove('unrelated', 'other'); var host = card.querySelector('.host'); if (!host) continue; var src = card.querySelector('script').textContent; mermaid.render('x', src); }</script>`;
	assert.equal(audit(removesOther, page).status, 0);
});

test("applies language attribute fallback when script type is omitted", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const suffix = "\nclassDef ok fill:#fff";
	const suffixedPage = `const D = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={D} />`;
	const vbScript = `${card}<script language="VBScript">var card = document.querySelector('#c1'); var src = card.querySelector('script').textContent; mermaid.render('x', src + 'extra');</script>`;
	assert.equal(audit(vbScript, page).status, 0);
	const jsLang = `${card}<script language="JavaScript">var CLASSDEFS = ${JSON.stringify(suffix)}; var card = document.querySelector('#c1'); var src = card.querySelector('script').textContent; mermaid.render('x', src + CLASSDEFS);</script>`;
	assert.equal(audit(jsLang, suffixedPage).status, 0);
	assert.equal(audit(jsLang, page).status, 1);
	const explicitType = `${card}<script type="text/javascript" language="VBScript">var CLASSDEFS = ${JSON.stringify(suffix)}; var card = document.querySelector('#c1'); var src = card.querySelector('script').textContent; mermaid.render('x', src + CLASSDEFS);</script>`;
	assert.equal(audit(explicitType, suffixedPage).status, 0);
	assert.equal(audit(explicitType, page).status, 1);
	// An explicit empty type is classic JavaScript regardless of language.
	const emptyType = `${card}<script type="" language="VBScript">var CLASSDEFS = ${JSON.stringify(suffix)}; var card = document.querySelector('#c1'); var src = card.querySelector('script').textContent; mermaid.render('x', src + CLASSDEFS);</script>`;
	assert.equal(audit(emptyType, suffixedPage).status, 0);
	assert.equal(audit(emptyType, page).status, 1);
});

test("matches ID and class selectors according to document mode (standards, quirks, or unknown)", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const card = `<div id="c1" class="diagram-card CardBox"><script type="text/plain">${chart}</script></div>`;
	// Standards mode: exact case only; another element differing only in case does not collide.
	const standardsExact = `<!DOCTYPE html><div id="C1"></div>${card}<script>var card = document.querySelector('#c1'); var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(standardsExact, page).status, 0);
	const standardsMismatch = `<!DOCTYPE html>${card}<script>var card = document.querySelector('#C1'); var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(standardsMismatch, page).status, 1);
	// Quirks mode: ASCII case-insensitive ID and class matching.
	const quirksMatch = `<html><body>${card}<script>var card = document.querySelector('.cardbox'); var src = card.querySelector('script').textContent; mermaid.render('x', src);</script></body></html>`;
	assert.equal(audit(quirksMatch, page).status, 0);
	const quirksCollision = `<html><body><div id="C1"></div>${card}<script>var card = document.querySelector('#c1'); var src = card.querySelector('script').textContent; mermaid.render('x', src);</script></body></html>`;
	assert.equal(audit(quirksCollision, page).status, 1);
	// Unknown mode (fragment without DOCTYPE): case-folded match stays unresolved.
	const unknownCaseFold = `${card}<script>var card = document.querySelector('#C1'); var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(unknownCaseFold, page).status, 1);
});

test("rejects suffix-free and suffixed renders inside unproven loops while keeping proven traversals eligible", () => {
	const chart = "flowchart LR\nA --> B";
	const suffix = "\nclassDef box fill:#fff;";
	const pageBase = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const pageSuffixed = `const D = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={D} />`;
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const head = "var card = document.querySelector('#c1'); var src = card.querySelector('script').textContent;";
	// Unproven loop (zero iterations): both suffix-free and suffixed renders stay unresolved.
	const unprovenSuffixFree = `${card}<script>${head} for (var i = 0; i < 0; i++) { mermaid.render('x', src); }</script>`;
	const resFree = audit(unprovenSuffixFree, pageBase);
	assert.equal(resFree.status, 1);
	assert.deepEqual(resFree.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);
	const unprovenSuffixed = `${card}<script>var CLASSDEFS = ${JSON.stringify(suffix)}; ${head} while (false) { mermaid.render('x', src + CLASSDEFS); }</script>`;
	const resSuffixed = audit(unprovenSuffixed, pageSuffixed);
	assert.equal(resSuffixed.status, 1);
	assert.deepEqual(resSuffixed.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);
	// Straight-line and proven indexed traversal remain eligible.
	const straightLine = `${card}<script>var CLASSDEFS = ${JSON.stringify(suffix)}; ${head} mermaid.render('x', src + CLASSDEFS);</script>`;
	assert.equal(audit(straightLine, pageSuffixed).status, 0);
	const provenLoop = `${card}<script>var CLASSDEFS = ${JSON.stringify(suffix)}; var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; var src = card.querySelector('script').textContent; mermaid.render('x', src + CLASSDEFS); }</script>`;
	assert.equal(audit(provenLoop, pageSuffixed).status, 0);
});

test("decodes class-edit arguments before comparing them with the queried selector", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const html = (before, after = "") => `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div><div id="other"></div><script>var other = document.querySelector('#other'); ${before} var card = document.querySelector('.diagram-card'); ${after} var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	const fresh = value => `var made = document.createElement('div'); made.className = ${value};`;
	// Escaped spellings of the selector class, and escapes that cannot be decoded, stay unresolved.
	for (const edit of [
		String.raw`other.classList.add('diagram\x2dcard');`,
		String.raw`other.classList.add('unrelated', 'diagram-card');`,
		String.raw`other.classList.toggle('diagram\u{2d}card');`,
		String.raw`other.classList.add('diagram\-card');`,
		fresh(String.raw`'note diagram\x2dcard'`),
		fresh(String.raw`'diagram\-card'`),
		fresh("'a' + suffix + 'b'"),
	]) {
		const res = audit(html(edit), page);
		assert.equal(res.status, 1, edit);
		assert.deepEqual(res.data.unresolvedMermaidSources, ["CLASSDEFS:c1"], edit);
	}
	// Unrelated tokens stay eligible, as do edits after the capture.
	for (const edit of [String.raw`other.classList.add('un\x2drelated');`, fresh(String.raw`'un\x2drelated'`)]) {
		assert.equal(audit(html(edit), page).status, 0, edit);
	}
	assert.equal(audit(html("", String.raw`other.classList.add('diagram\x2dcard');`), page).status, 0);
});

test("parses inserted wrapper markup before exempting it from pre-query reorder checks", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const html = value => `<main id="box"></main><div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div><script>var box = document.querySelector('#box'); var wrap = document.createElement('section'); ${value === undefined ? "" : `wrap.innerHTML = ${value};`} box.append(wrap); var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; var src = card.querySelector('script').textContent; mermaid.render('x', src); }</script>`;
	for (const value of [
		`'<p class="diagram-card"></p>'`,
		`'<p class="diagram&#45;card"></p>'`,
		`'<p class="diagram&#x2d;card"></p>'`,
		`'<p class="diagram&hyphen;card"></p>'`,
		String.raw`'<p class="diagram\x2dcard"></p>'`,
		String.raw`'<p class="diagram\-card"></p>'`,
		`'<p title=a"><i class=diagram-card></i>"</p>'`,
		`'<p ' + attrs + '></p>'`,
		`'<b></b>'\n+ markup`,
	]) {
		const res = audit(html(value), page);
		assert.equal(res.status, 1, value);
		assert.deepEqual(res.data.unresolvedMermaidSources, ["CLASSDEFS:c1"], value);
	}
	for (const value of [undefined, "''", `'<p class="note">diagram-card</p>'`, `'<p class="my&#45;note">x</p>'`]) {
		assert.equal(audit(html(value), page).status, 0, value);
	}
});

test("enforces HTML card boundaries, unshadowed timer bindings, plain className exemptions, and trailing querySelectorAll matches", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;

	// 1. Omitted </li> on a payload-bearing card blocks certification; explicit </li> stays eligible.
	const liPage = `const D = ${JSON.stringify(chart)}; <ul><li><MermaidDiagram chart={D} /></li><li>next</li></ul>`;
	const explicitLi = `<ul><li id="c1" class="diagram-card"><script type="text/plain">${chart}</script></li><li>next</li></ul><script>var card = document.querySelector('#c1'); var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	const explicitRes = audit(explicitLi, liPage);
	assert.equal(explicitRes.status, 0, "explicit </li> card passes overall audit");
	assert.equal(explicitRes.data.mermaidSourcesMatch, true, "explicit </li> card stays eligible");
	assert.deepEqual(explicitRes.data.unresolvedMermaidSources, [], "explicit </li> card has no unresolved sources");
	const omittedLi = `<ul><li id="c1" class="diagram-card"><script type="text/plain">${chart}</script><li>next</li></ul><script>var card = document.querySelector('#c1'); var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	const omittedRes = audit(omittedLi, liPage);
	assert.equal(omittedRes.status, 1, "omitted </li> card is not silently dropped");
	assert.ok(omittedRes.data.unresolvedMermaidSources.includes("boundary:c1"), `expected boundary:c1, got ${JSON.stringify(omittedRes.data.unresolvedMermaidSources)}`);

	// 2. Shadowed timer bindings fail callback certification, while unshadowed browser timers stay eligible.
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const timerHtml = (prelude, scheduler) =>
		`${card}<script>${prelude} var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { let c = cards[i]; ${scheduler}(function () { var src = c.querySelector('script').textContent; mermaid.render('x', src); }); }</script>`;
	for (const scheduler of ["setTimeout", "requestAnimationFrame", "queueMicrotask"]) {
		assert.equal(audit(timerHtml("", scheduler), page).status, 0, `unshadowed ${scheduler}`);
		for (const prelude of [`const ${scheduler} = function () {};`, `function ${scheduler}() {}`, `window.${scheduler} = function () {};`]) {
			const res = audit(timerHtml(prelude, scheduler), page);
			assert.equal(res.status, 1, `shadowed ${scheduler}: ${prelude}`);
			assert.deepEqual(res.data.unresolvedMermaidSources, ["CLASSDEFS:c1"], `shadowed ${scheduler}: ${prelude}`);
		}
	}

	// 3. className += is not exempted on fresh nodes, while plain assignment of an unrelated class stays eligible.
	const classHtml = edit =>
		`${card}<script>var n = document.createElement('div'); ${edit} var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var c = cards[i]; var src = c.querySelector('script').textContent; mermaid.render('x', src); }</script>`;
	assert.equal(audit(classHtml("n.className = 'unrelated';"), page).status, 0, "fresh node plain unrelated className");
	const plusEqRes = audit(classHtml("n.className = 'diagram-'; n.className += 'card';"), page);
	assert.equal(plusEqRes.status, 1, "fresh node className += blocks certification");
	assert.deepEqual(plusEqRes.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);

	// 4. Uninventoried trailing querySelectorAll matches fail traversal certification.
	const trailingUninventoried = `<div id="c1" class="diagram-card chart"><script type="text/plain">${chart}</script></div><section class="chart"><script type="text/plain">flowchart LR\nX --> Y</script></section><script>var cards = document.querySelectorAll('.chart'); for (var i = 0; i < cards.length; i++) { var c = cards[i]; var src = c.querySelector('script').textContent; mermaid.render('x', src); }</script>`;
	const trailingRes = audit(trailingUninventoried, page);
	assert.equal(trailingRes.status, 1, "uninventoried trailing match fails certification");
	assert.deepEqual(trailingRes.data.unresolvedMermaidSources, ["CLASSDEFS:c1"]);
});

test("handles parenthesized src writes, conditional timers, post-capture script removal, shadowed mermaid bindings, and boundary CLI reporting", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;

	// 1. Parenthesized assignment target is detected as a write; parenthesized read without write stays eligible.
	const parenWrite = `${card}<script>var c = document.querySelector('#c1'); let src = c.querySelector('script').textContent; (src) = 'flowchart LR\\nX --> Y'; mermaid.render('x', src);</script>`;
	assert.equal(audit(parenWrite, page).status, 1);
	const parenRead = `${card}<script>var c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; const ok = (src) === 'nope'; mermaid.render('x', src);</script>`;
	assert.equal(audit(parenRead, page).status, 0);

	// 2. Conditional timer registrations do not certify cards; unconditional timer registrations stay eligible.
	for (const body of [
		"if (flag) setTimeout(() => { var src = c.querySelector('script').textContent; mermaid.render('x', src); }, 0);",
		"flag && requestAnimationFrame(() => { var src = c.querySelector('script').textContent; mermaid.render('x', src); });",
		"flag ? queueMicrotask(() => { var src = c.querySelector('script').textContent; mermaid.render('x', src); }) : null;",
	]) {
		const res = audit(`${card}<script>var flag = Math.random() > 0.5; var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { let c = cards[i]; ${body} }</script>`, page);
		assert.equal(res.status, 1, body);
		assert.deepEqual(res.data.unresolvedMermaidSources, ["CLASSDEFS:c1"], body);
	}

	// 3. Removing a script after top-level synchronous capture stays eligible; deferred/loop removals stay blocking.
	const removeAfterCapture = `${card}<script>var c = document.querySelector('#c1'); var s = c.querySelector('script'); var src = s.textContent; s.remove(); mermaid.render('x', src);</script>`;
	assert.equal(audit(removeAfterCapture, page).status, 0);
	const keepInLoop = `${card}<script>var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; var s = card.querySelector('script'); var src = s.textContent; mermaid.render('x', src); }</script>`;
	assert.equal(audit(keepInLoop, page).status, 0);
	const removeInLoop = `${card}<script>var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var card = cards[i]; var s = card.querySelector('script'); var src = s.textContent; s.remove(); mermaid.render('x', src); }</script>`;
	assert.equal(audit(removeInLoop, page).status, 1);

	// 4. Shadowed/local/foreign mermaid bindings stay unresolved; global mermaid and window.mermaid stay eligible.
	for (const bad of [
		"const mermaid = { render: () => {} }; mermaid.render('x', src);",
		"window.mermaid = custom; mermaid.render('x', src);",
		"other.mermaid.render('x', src);",
	]) {
		const res = audit(`${card}<script>var c = document.querySelector('#c1'); var src = c.querySelector('script').textContent; ${bad}</script>`, page);
		assert.equal(res.status, 1, bad);
		assert.deepEqual(res.data.unresolvedMermaidSources, ["CLASSDEFS:c1"], bad);
	}
	assert.equal(audit(`${card}<script>var c = document.querySelector('#c1'); var src = c.querySelector('script').textContent; window.mermaid.render('x', src);</script>`, page).status, 0);

	// 5. CLI text output distinguishes boundary: markers from renderer markers.
	const liPage = `const D = ${JSON.stringify(chart)}; <ul><li><MermaidDiagram chart={D} /></li><li>next</li></ul>`;
	const omittedLi = `<ul><li id="c1" class="diagram-card"><script type="text/plain">${chart}</script><li>next</li></ul><script>var card = document.querySelector('#c1'); var src = card.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	const dir = mkdtempSync(join(tmpdir(), "audit-boundary-cli-"));
	try {
		const srcPath = join(dir, "src.html");
		const pagePath = join(dir, "page.tsx");
		writeFileSync(srcPath, omittedLi);
		writeFileSync(pagePath, liPage);
		const cli = spawnSync(process.execPath, [script, srcPath, pagePath], { encoding: "utf8" });
		assert.equal(cli.status, 1);
		assert.match(cli.stdout, /マークアップ境界が未解決: boundary:c1/);
		assert.match(cli.stdout, /対象カードのマークアップ/);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("checks suffix-free activation, wrapper aliases, HTML non-void slashes, await context, and string bracket writes", () => {
	const chart = "flowchart LR\nA --> B";
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;

	// 1. Uncalled suffix-free named renderer function stays unresolved; reachable call stays eligible.
	const uncalledDraw = `${card}<script>function draw() { var c = document.querySelector('#c1'); var src = c.querySelector('script').textContent; mermaid.render('x', src); }</script>`;
	assert.equal(audit(uncalledDraw, page).status, 1);
	const calledDraw = `${card}<script>function draw() { var c = document.querySelector('#c1'); var src = c.querySelector('script').textContent; mermaid.render('x', src); } draw();</script>`;
	assert.equal(audit(calledDraw, page).status, 0);

	// 2. Fresh-wrapper audit catches edits through aliases while still allowing empty wrappers.
	const emptyWrapper = `${card}<script>const wrap = document.createElement('div'); document.body.prepend(wrap); var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var c = cards[i]; var src = c.querySelector('script').textContent; mermaid.render('x', src); }</script>`;
	assert.equal(audit(emptyWrapper, page).status, 0);
	const aliasedWrapper = `${card}<script>const wrap = document.createElement('div'); const alias = wrap; alias.innerHTML = '<div class="diagram-card"></div>'; document.body.prepend(wrap); var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var c = cards[i]; var src = c.querySelector('script').textContent; mermaid.render('x', src); }</script>`;
	assert.equal(audit(aliasedWrapper, page).status, 1);

	// 3. In HTML mode, trailing slash does not self-close non-void elements; foreign SVG elements stay self-closing.
	const slashedDiv = `<div id="c1" class="diagram-card" /><script type="text/plain">${chart}</script><script>var c = document.querySelector('#c1'); var src = c.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(slashedDiv, page).status, 1);
	const svgPage = `<svg><path d="M0 0" /></svg>${page}`;
	const svgSelfClose = `<div id="c1" class="diagram-card"><svg><path d="M0 0" /></svg><script type="text/plain">${chart}</script></div><script>var c = document.querySelector('#c1'); var src = c.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(svgSelfClose, svgPage).status, 0);

	// 4. `await` as an identifier in a classic script treats `/` as division rather than masking following code.
	const awaitIdentifier = `${card}<script>var await = 10; var ratio = await / 2; var c = document.querySelector('#c1'); var src = c.querySelector('script').textContent; mermaid.render('x', src); var after = 1 / 2;</script>`;
	assert.equal(audit(awaitIdentifier, page).status, 0);

	// 5. Computed textContent write example inside a string literal does not block; executable computed write blocks.
	const stringBracketWrite = `${card}<script type="module">const example = "el['textContent'] = 'x'";</script><script type="module">const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(stringBracketWrite, page).status, 0);
	const execBracketWrite = `${card}<script type="module">const other = document.querySelector('#c1 script'); other['textContent'] = 'flowchart LR\\nX --> Y';</script><script type="module">const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(execBracketWrite, page).status, 1);

	// 6. `yield` outside a generator leaves `/` unresolved and does not mask a following write to `src`; inside `function*` it permits a regex literal.
	const yieldDivAssign = `${card}<script>var yield = 10; var c = document.querySelector('#c1'); var src = c.querySelector('script').textContent; var x = yield / 2; src = 'mutated' / 1; mermaid.render('x', src);</script>`;
	assert.equal(audit(yieldDivAssign, page).status, 1);
	const yieldInGen = `${card}<script>function* gen() { yield /abc/; } var c = document.querySelector('#c1'); var src = c.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(yieldInGen, page).status, 0);

	// 7. Shadowed `document` blocks both direct and indexed lookups; unshadowed global `document` stays eligible.
	const shadowedDirect = `${card}<script>const document = { querySelector: () => fake }; const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(shadowedDirect, page).status, 1);
	const shadowedAll = `${card}<script>function run(document) { var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { var c = cards[i]; var src = c.querySelector('script').textContent; mermaid.render('x', src); } } run(fakeDoc);</script>`;
	assert.equal(audit(shadowedAll, page).status, 1);

	// 8. Indexed loop nested under a condition (unbraced or braced) cannot be certified; unconditional loop stays eligible.
	const unbracedCondLoop = `${card}<script>var cards = document.querySelectorAll('.diagram-card'); if (window.flag) for (var i = 0; i < cards.length; i++) { var c = cards[i]; var src = c.querySelector('script').textContent; mermaid.render('x', src); }</script>`;
	assert.equal(audit(unbracedCondLoop, page).status, 1);
	const bracedCondLoop = `${card}<script>var cards = document.querySelectorAll('.diagram-card'); if (window.flag) { for (var i = 0; i < cards.length; i++) { var c = cards[i]; var src = c.querySelector('script').textContent; mermaid.render('x', src); } }</script>`;
	assert.equal(audit(bracedCondLoop, page).status, 1);

	// 9. Materialized Mermaid chart inside <li> does not pollute list-item text matching, while real list prose stays checked.
	const proseLiHtml = `<ul><li id="c1" class="diagram-card">diagram note<script type="text/plain">${chart}</script></li><li>next</li></ul><script>var c = document.querySelector('#c1'); var src = c.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	const proseLiPage = `const D = ${JSON.stringify(chart)}; <ul><li>diagram note<MermaidDiagram chart={D} /></li><li>next</li></ul>`;
	assert.equal(audit(proseLiHtml, proseLiPage).status, 0);
	const missingProseLiPage = `const D = ${JSON.stringify(chart)}; <ul><li><MermaidDiagram chart={D} /></li><li>next</li></ul>`;
	assert.equal(audit(proseLiHtml, missingProseLiPage).status, 1);
});

test("checks anonymous activation, materialized paragraphs, escaped property keys, and typed-query type edits", () => {
	const chart = "flowchart LR\nA --> B";
	const suffix = "\nclassDef ok fill:#fff";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const suffixedPage = `const D = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={D} />`;

	// 1. Uninvoked anonymous functions stay unresolved (both suffix-free and suffixed), while IIFEs and timers pass.
	const uninvokedAnon = `${card}<script>const draw = () => { const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src); };</script>`;
	assert.equal(audit(uninvokedAnon, page).status, 1);
	const uninvokedAnonSuffixed = `${card}<script>const CLASSDEFS = ${JSON.stringify(suffix)}; const draw = () => { const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src + CLASSDEFS); };</script>`;
	assert.equal(audit(uninvokedAnonSuffixed, suffixedPage).status, 1);
	const clickAnon = `${card}<script>document.addEventListener('click', () => { const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src); });</script>`;
	assert.equal(audit(clickAnon, page).status, 1);
	const iifeAnon = `${card}<script>(() => { const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src); })();</script>`;
	assert.equal(audit(iifeAnon, page).status, 0);
	const iifeSuffixed = `${card}<script>(function () { const CLASSDEFS = ${JSON.stringify(suffix)}; const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src + CLASSDEFS); })();</script>`;
	assert.equal(audit(iifeSuffixed, suffixedPage).status, 0);
	const timerAnon = `${card}<script>setTimeout(() => { const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src); }, 0);</script>`;
	assert.equal(audit(timerAnon, page).status, 0);

	// 2. Materialized Mermaid inside <p> is excluded from paragraph text scan while kept in Mermaid inventory.
	const prosePHtml = `<p id="c1" class="diagram-card">diagram paragraph<script type="text/plain">${chart}</script></p><script>var c = document.querySelector('#c1'); var src = c.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	const prosePPage = `const D = ${JSON.stringify(chart)}; <p>diagram paragraph</p><MermaidDiagram chart={D} />`;
	assert.equal(audit(prosePHtml, prosePPage).status, 0);
	const missingChartPPage = `<p>diagram paragraph</p>`;
	assert.equal(audit(prosePHtml, missingChartPPage).status, 1);

	// 3. Escaped quoted property keys are decoded in local and foreign-scope payload-write checks.
	const localEscapedWrite = `${card}<script>const c = document.querySelector('#c1'); const s = c.querySelector('script'); s["text\\u0043ontent"] = 'flowchart LR\\nX --> Y'; const src = s.textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(localEscapedWrite, page).status, 1);
	const localUnrelatedKey = `${card}<script>const c = document.querySelector('#c1'); const s = c.querySelector('script'); s["data\\u0043ustom"] = 'ok'; const src = s.textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(localUnrelatedKey, page).status, 0);
	const localPostReadEscapedWrite = `${card}<script>const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; s["text\\u0043ontent"] = 'x'; mermaid.render('x', src);</script>`;
	assert.equal(audit(localPostReadEscapedWrite, page).status, 0);
	const foreignEscapedWrite = `${card}<script type="module">document.querySelector('#c1 script')["\\x74ext"] = 'flowchart LR\\nX --> Y';</script><script type="module">const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(foreignEscapedWrite, page).status, 1);

	// 4. Type edits reject pre-query typed selections, but allow post-query type edits and untyped querySelector('script').
	const preTypedEdit = `${card}<script>const c = document.querySelector('#c1'); c.querySelector('script').type = 'text/other'; const src = c.querySelector('script[type="text/plain"]').textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(preTypedEdit, page).status, 1);
	const postTypedEdit = `${card}<script>const c = document.querySelector('#c1'); const s = c.querySelector('script[type="text/plain"]'); s.type = 'text/other'; const src = s.textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(postTypedEdit, page).status, 0);
	const untypedTypeEdit = `${card}<script>const c = document.querySelector('#c1'); c.querySelector('script').type = 'text/other'; const src = c.querySelector('script').textContent; mermaid.render('x', src);</script>`;
	assert.equal(audit(untypedTypeEdit, page).status, 0);

	// 5. Loop-guard assignments inside a `try` block are not guaranteed (an earlier throw may skip them); straight-line assignments stay eligible.
	const tryGuard = `${card}<script>var ready = false; try { mayThrow(); ready = true; } catch (e) {} var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { if (ready) { var c = cards[i]; var src = c.querySelector('script').textContent; mermaid.render('x', src); } }</script>`;
	assert.equal(audit(tryGuard, page).status, 1);
	const straightLineGuard = `${card}<script>var ready = false; ready = true; var cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { if (ready) { var c = cards[i]; var src = c.querySelector('script').textContent; mermaid.render('x', src); } }</script>`;
	assert.equal(audit(straightLineGuard, page).status, 0);
});

test("recognizes invoked bound renderer whose name appears inside its declaration keyword", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const body = "const cardEl = document.querySelector('#c1'); const src = cardEl.querySelector('script').textContent; mermaid.render('x', src);";
	const drawControl = `${card}<script>const draw = () => { ${body} }; draw();</script>`;
	const cRenderer = `${card}<script>const c = () => { ${body} }; c();</script>`;
	const uninvokedCRenderer = `${card}<script>const c = () => { ${body} };</script>`;
	const drawResult = audit(drawControl, page);
	const cResult = audit(cRenderer, page);
	assert.equal(drawResult.status, 0);
	assert.equal(cResult.status, drawResult.status);
	assert.equal(audit(uninvokedCRenderer, page).status, 1);
});

test("recognizes qualified global timer schedulers and scheduled function references while rejecting shadowed, custom, cancelled, or unscheduled refs", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const body = "const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src);";

	// 1. Explicitly qualified global schedulers activate anonymous callbacks when owner & scheduler are unshadowed.
	for (const call of [
		`window.setTimeout(() => { ${body} }, 0);`,
		`globalThis.requestAnimationFrame(() => { ${body} });`,
		`self.queueMicrotask(() => { ${body} });`,
	]) {
		assert.equal(audit(`${card}<script>${call}</script>`, page).status, 0, call);
	}
	for (const bad of [
		`const window = { setTimeout: () => {} }; window.setTimeout(() => { ${body} }, 0);`,
		`window.setTimeout = () => {}; window.setTimeout(() => { ${body} }, 0);`,
		`custom.setTimeout(() => { ${body} }, 0);`,
		`foo.window.setTimeout(() => { ${body} }, 0);`,
		`const t = window.setTimeout(() => { ${body} }, 0); clearTimeout(t);`,
	]) {
		assert.equal(audit(`${card}<script>${bad}</script>`, page).status, 1, bad);
	}

	// 2. Function references passed to supported timer schedulers activate the renderer, while shadowed, cancelled, or unscheduled references stay unresolved.
	for (const good of [
		`function draw() { ${body} } setTimeout(draw, 0);`,
		`const draw = () => { ${body} }; window.requestAnimationFrame(draw);`,
		`const draw = () => { ${body} }; globalThis.queueMicrotask(draw);`,
	]) {
		assert.equal(audit(`${card}<script>${good}</script>`, page).status, 0, good);
	}
	for (const bad of [
		`function draw() { ${body} } const ref = draw;`,
		`function draw() { ${body} } custom.setTimeout(draw, 0);`,
		`const setTimeout = () => {}; function draw() { ${body} } setTimeout(draw, 0);`,
		`const window = { setTimeout: () => {} }; function draw() { ${body} } window.setTimeout(draw, 0);`,
		`function draw() { ${body} } const t = window.setTimeout(draw, 0); clearTimeout(t);`,
		`function draw() { ${body} } setTimeout(draw ? noop : other, 0);`,
	]) {
		assert.equal(audit(`${card}<script>${bad}</script>`, page).status, 1, bad);
	}
});

test("validates grouped IIFEs, lifecycle receivers, callable bindings, and enclosing-function exits", () => {
	const chart = "flowchart LR\nA --> B";
	const suffix = "\nclassDef note fill:#eef";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const suffixedPage = `const D = ${JSON.stringify(chart + suffix)}; <MermaidDiagram chart={D} />`;
	const body = "const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src);";
	const suffixedBody = `const CLASSDEFS = ${JSON.stringify(suffix)}; const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src + CLASSDEFS);`;

	// 1. Grouped IIFE requires expression-grouping parens, not call-argument parens like discard(...)().
	for (const good of [
		`const discard = function () { return function () {}; }; (() => { ${body} })();`,
		`const discard = function () { return function () {}; }; ((() => { ${body} }))();`,
		`const discard = function () { return function () {}; }; (function () { ${body} }());`,
		`const discard = function () { return function () {}; }; discard((() => { ${body} })());`,
	]) {
		assert.equal(audit(`${card}<script>${good}</script>`, page).status, 0, good);
	}
	for (const bad of [
		`const discard = function () { return function () {}; }; discard(() => { ${body} })();`,
		`const discard = function () { return function () {}; }; discard((() => { ${body} }))();`,
		`obj.discard(() => { ${body} })();`,
		`getFn()(() => { ${body} })();`,
	]) {
		assert.equal(audit(`${card}<script>${bad}</script>`, page).status, 1, bad);
	}

	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;
	// 2. Lifecycle listeners require a supported, unshadowed receiver (both inline and referenced callbacks).
	for (const good of [
		`document.addEventListener('DOMContentLoaded', () => { ${lifeBody} });`,
		`window.document.addEventListener('DOMContentLoaded', () => { ${lifeBody} });`,
		`window.addEventListener('load', () => { ${lifeBody} });`,
		`globalThis.addEventListener('DOMContentLoaded', () => { ${lifeBody} });`,
		`addEventListener('load', () => { ${lifeBody} });`,
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw);`,
		`const draw = () => { ${lifeBody} }; window.addEventListener('load', draw);`,
	]) {
		assert.equal(audit(`${card}<script>${good}</script>`, page).status, 0, good);
	}
	for (const bad of [
		`customObj.addEventListener('DOMContentLoaded', () => { ${lifeBody} });`,
		`document.addEventListener('load', () => { ${lifeBody} });`,
		`const document = { addEventListener() {} }; document.addEventListener('DOMContentLoaded', () => { ${lifeBody} });`,
		`document.addEventListener = () => {}; document.addEventListener('DOMContentLoaded', () => { ${lifeBody} });`,
		`const window = { addEventListener() {} }; window.addEventListener('load', () => { ${lifeBody} });`,
		`const addEventListener = () => {}; addEventListener('load', () => { ${lifeBody} });`,
		`function draw() { ${lifeBody} } customObj.addEventListener('DOMContentLoaded', draw);`,
		`function draw() { ${lifeBody} } document.addEventListener('load', draw);`,
		`const document = { addEventListener() {} }; function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw);`,
	]) {
		assert.equal(audit(`${card}<script>${bad}</script>`, page).status, 1, bad);
	}

	// 3. Callable-reference activation verifies the call/scheduler reference resolves to the renderer's binding.
	for (const good of [
		`function draw() { ${body} } function other(draw) { draw(); } draw();`,
		`const draw = () => { ${body} }; (() => { setTimeout(draw, 0); })();`,
	]) {
		assert.equal(audit(`${card}<script>${good}</script>`, page).status, 0, good);
	}
	for (const bad of [
		`function draw() { ${body} } ((draw) => { draw(); })(() => {});`,
		`const draw = () => { ${body} }; ((draw) => { draw(); })(() => {});`,
		`function draw() { ${body} } ((draw) => { setTimeout(draw, 0); })(() => {});`,
		`function draw() { ${body} } (() => { const draw = () => {}; draw(); })();`,
		`function draw() { ${body} } (() => { const { draw } = { draw: () => {} }; draw(); })();`,
		`function draw() { ${body} } (() => { function draw() {} draw(); })();`,
		`function draw() { ${body} } function draw() {} draw();`,
		`const noop = function draw() { ${body} }; draw();`,
	]) {
		assert.equal(audit(`${card}<script>${bad}</script>`, page).status, 1, bad);
	}

	// 4. Enclosing-function prior exits reject both suffix-free and CLASSDEFS renders,
	//    while exits inside nested function declarations remain allowed.
	for (const [html, expectedPage] of [
		[`${card}<script>(() => { function helper() { return 1; } ${body} })();</script>`, page],
		[`${card}<script>(() => { function helper() { return 1; } ${suffixedBody} })();</script>`, suffixedPage],
	]) {
		assert.equal(audit(html, expectedPage).status, 0, html);
	}
	for (const [html, expectedPage] of [
		[`${card}<script>(() => { return; ${body} })();</script>`, page],
		[`${card}<script>(() => { if (skip) { return; } ${body} })();</script>`, page],
		[`${card}<script>(() => { throw new Error('stop'); ${body} })();</script>`, page],
		[`${card}<script>(() => { return; ${suffixedBody} })();</script>`, suffixedPage],
		[`${card}<script>(() => { if (skip) { return; } ${suffixedBody} })();</script>`, suffixedPage],
	]) {
		assert.equal(audit(html, expectedPage).status, 1, html);
	}
});

test("rejects compound scheduler writes, legacy octal textContent keys, awaiting lifecycle registrations, and removed listeners while preserving valid controls", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const body = "const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src);";
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;

	// 1. Compound assignments replacing a qualified scheduler reject the call in both module and classic scripts.
	for (const bad of [
		`<script type="module">window.setTimeout &&= () => {}; function draw() { ${body} } window.setTimeout(draw, 0);</script>`,
		`<script type="module">window.setTimeout ||= () => {}; function draw() { ${body} } window.setTimeout(draw, 0);</script>`,
		`<script type="module">window["setTimeout"] ??= () => {}; function draw() { ${body} } window.setTimeout(draw, 0);</script>`,
		`<script>window.setTimeout &&= () => {}; function draw() { ${body} } window.setTimeout(draw, 0);</script>`,
	]) {
		assert.equal(audit(`${card}${bad}`, page).status, 1, bad);
	}
	for (const good of [
		`<script type="module">function draw() { ${body} } window.setTimeout(draw, 0);</script>`,
		`<script>function draw() { ${body} } window.setTimeout(draw, 0);</script>`,
	]) {
		assert.equal(audit(`${card}${good}`, page).status, 0, good);
	}

	// 2. Legacy octal escapes in classic-script string keys are decoded in local and foreign write scans.
	for (const bad of [
		`<script>const c = document.querySelector('#c1'); const s = c.querySelector('script'); s["\\164extContent"] = 'flowchart LR\\nX --> Y'; const src = s.textContent; mermaid.render('x', src);</script>`,
		`<script>const c = document.querySelector('#c1'); const s = c.querySelector('script'); s["text\\103ontent"] = 'flowchart LR\\nX --> Y'; const src = s.textContent; mermaid.render('x', src);</script>`,
		`<script>document.querySelector('#c1 script')["\\164ext"] = 'flowchart LR\\nX --> Y';</script><script type="module">const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src);</script>`,
	]) {
		assert.equal(audit(`${card}${bad}`, page).status, 1, bad);
	}
	for (const good of [
		`<script>const c = document.querySelector('#c1'); const s = c.querySelector('script'); s["\\144ata"] = 'ok'; const src = s.textContent; mermaid.render('x', src);</script>`,
		`<script>const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; s["\\164extContent"] = 'x'; mermaid.render('x', src);</script>`,
	]) {
		assert.equal(audit(`${card}${good}`, page).status, 0, good);
	}

	// 3. Lifecycle registrations that can suspend on await before registration are excluded, while synchronous IIFEs stay eligible.
	for (const bad of [
		`<script>(async () => { await ready; document.addEventListener('DOMContentLoaded', () => { ${lifeBody} }); })();</script>`,
		`<script>(async () => { await ready; function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); })();</script>`,
		`<script type="module">await ready; document.addEventListener('DOMContentLoaded', () => { ${lifeBody} });</script>`,
	]) {
		assert.equal(audit(`${card}${bad}`, page).status, 1, bad);
	}
	for (const good of [
		`<script>(() => { document.addEventListener('DOMContentLoaded', () => { ${lifeBody} }); })();</script>`,
		`<script>(() => { async function helper() { await ready; } document.addEventListener('DOMContentLoaded', () => { ${lifeBody} }); })();</script>`,
		`<script>(async () => { document.addEventListener('DOMContentLoaded', () => { ${lifeBody} }); await done; })();</script>`,
	]) {
		assert.equal(audit(`${card}${good}`, page).status, 0, good);
	}

	// 4. Matching removeEventListener before dispatch invalidates the listener, while unrelated removals preserve it.
	for (const bad of [
		`<script>function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', draw);</script>`,
		`<script>function draw() { ${lifeBody} } window.addEventListener('load', draw, true); window.removeEventListener('load', draw, { capture: true });</script>`,
		`<script>function draw() { ${lifeBody} } window.addEventListener('load', draw); globalThis.removeEventListener('load', draw);</script>`,
	]) {
		assert.equal(audit(`${card}${bad}`, page).status, 1, bad);
	}
	for (const good of [
		`<script>function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); window.removeEventListener('DOMContentLoaded', draw);</script>`,
		`<script>function draw() { ${lifeBody} } window.addEventListener('load', draw); window.removeEventListener('DOMContentLoaded', draw);</script>`,
		`<script>function draw() { ${lifeBody} } function other() {} document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', other);</script>`,
		`<script>function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); ((draw) => { document.removeEventListener('DOMContentLoaded', draw); })(() => {});</script>`,
		`<script>function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', draw, true);</script>`,
		`<script>function draw() { document.removeEventListener('DOMContentLoaded', draw); ${lifeBody} } document.addEventListener('DOMContentLoaded', draw);</script>`,
		`<script>function draw() { ${lifeBody} } document.removeEventListener('DOMContentLoaded', draw); document.addEventListener('DOMContentLoaded', draw);</script>`,
	]) {
		assert.equal(audit(`${card}${good}`, page).status, 0, good);
	}
});

test("handles object-key exits, IIFE arg safety, listener signal lifetime, cancel bindings, U+2028/2029 keys, helper removals, spaced member receivers, and async scripts", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const body = "const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src);";
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;

	// 1. Object/property names like `return:` are not control-flow exits, while real `return;` remains rejected.
	for (const good of [
		`(() => { const cfg = { return: 1, throw: 2 }; ${body} })();`,
		`(() => { const cfg = { return() { const x = 1; } }; ${body} })();`,
		`(() => { const obj = { return: 1 }; const v = obj . return; ${body} })();`,
	]) {
		assert.equal(audit(`${card}<script>${good}</script>`, page).status, 0, good);
	}
	for (const bad of [
		`(() => { const cfg = { return: 1 }; return; ${body} })();`,
	]) {
		assert.equal(audit(`${card}<script>${bad}</script>`, page).status, 1, bad);
	}

	// 2. IIFE activation accounts for argument evaluation: zero-arg and safe literals pass; throwing/unproven args fail.
	for (const good of [
		`(() => { ${body} })();`,
		`((a, b, x, d, e) => { ${body} })(1, "ok", true, null, \`plain\`);`,
		`(function (x) { ${body} })(undefined);`,
		`!function (x) { ${body} }(42);`,
	]) {
		assert.equal(audit(`${card}<script>${good}</script>`, page).status, 0, good);
	}
	for (const bad of [
		`((x) => { ${body} })(mayThrow());`,
		`((x) => { ${body} })(a.b);`,
		`((x) => { ${body} })(unknownVar);`,
		`!function (x) { ${body} }(mayThrow());`,
		`((x) => { ${body} })(\`\${mayThrow()}\`);`,
	]) {
		assert.equal(audit(`${card}<script>${bad}</script>`, page).status, 1, bad);
	}

	// 3. Inline and named lifecycle listeners reject unproven AbortSignal options while keeping signal-free registrations eligible.
	for (const good of [
		`document.addEventListener('DOMContentLoaded', () => { ${lifeBody} }, { once: true });`,
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw, { capture: false, signal: undefined });`,
	]) {
		assert.equal(audit(`${card}<script>${good}</script>`, page).status, 0, good);
	}
	for (const bad of [
		`document.addEventListener('DOMContentLoaded', () => { ${lifeBody} }, { signal: ac.signal });`,
		`document.addEventListener('DOMContentLoaded', () => { ${lifeBody} }, opts);`,
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw, { signal: ac.signal });`,
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw, { ...opts });`,
	]) {
		assert.equal(audit(`${card}<script>${bad}</script>`, page).status, 1, bad);
	}

	// 4. Timer cancellation verifies binding and receiver; mock.clearTimeout(id) and shadowed clearTimeout do not cancel.
	for (const good of [
		`const id = setTimeout(() => { ${body} }, 0); mock.clearTimeout(id);`,
		`const id = setTimeout(() => { ${body} }, 0); mock . clearTimeout(id);`,
		`const clearTimeout = () => {}; const id = setTimeout(() => { ${body} }, 0); clearTimeout(id);`,
	]) {
		assert.equal(audit(`${card}<script>${good}</script>`, page).status, 0, good);
	}
	for (const bad of [
		`const id = setTimeout(() => { ${body} }, 0); clearTimeout(id);`,
		`const id = setTimeout(() => { ${body} }, 0); window.clearInterval(id);`,
		`const id = setTimeout(() => { ${body} }, 0); globalThis.clearTimeout(id);`,
	]) {
		assert.equal(audit(`${card}<script>${bad}</script>`, page).status, 1, bad);
	}

	// 5. Computed-key textContent checks use offset-aligned lexer output without losing keys after U+2028/U+2029 comments.
	for (const bad of [
		`<script>const c = document.querySelector('#c1'); const s = c.querySelector('script'); s[// c\u2028'textContent'] = 'flowchart LR\\nX --> Y'; const src = s.textContent; mermaid.render('x', src);</script>`,
		`<script>const c = document.querySelector('#c1'); const s = c.querySelector('script'); s[// c\u2029\`textContent\`] = 'flowchart LR\\nX --> Y'; const src = s.textContent; mermaid.render('x', src);</script>`,
		`<script>document.querySelector('#c1 script')[// c\u2028'text'] = 'flowchart LR\\nX --> Y';</script><script type="module">const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src);</script>`,
	]) {
		assert.equal(audit(`${card}${bad}`, page).status, 1, bad);
	}
	for (const good of [
		`<script>const c = document.querySelector('#c1'); const s = c.querySelector('script'); s[// c\u2028'dataset'] = 'ok'; const src = s.textContent; mermaid.render('x', src);</script>`,
		`<script>const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; s[// c\u2028'textContent'] = 'x'; mermaid.render('x', src);</script>`,
	]) {
		assert.equal(audit(`${card}${good}`, page).status, 0, good);
	}

	// 6. Removal scan ignores helpers that cannot run before dispatch while blocking removals invoked after registration.
	for (const good of [
		`function cleanup() { document.removeEventListener('DOMContentLoaded', draw); } function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw);`,
		`function cleanup() { document.removeEventListener('DOMContentLoaded', draw); } function draw() { ${lifeBody} } cleanup(); document.addEventListener('DOMContentLoaded', draw);`,
		`function cleanup() { document.removeEventListener('DOMContentLoaded', draw); } function draw() { ${lifeBody} cleanup(); } document.addEventListener('DOMContentLoaded', draw);`,
	]) {
		assert.equal(audit(`${card}<script>${good}</script>`, page).status, 0, good);
	}
	for (const bad of [
		`function cleanup() { document.removeEventListener('DOMContentLoaded', draw); } function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); cleanup();`,
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); (() => { document.removeEventListener('DOMContentLoaded', draw); })();`,
	]) {
		assert.equal(audit(`${card}<script>${bad}</script>`, page).status, 1, bad);
	}

	// 7. Lifecycle matcher rejects member accesses with whitespace around `.` while preserving bare and supported global calls.
	for (const bad of [
		`customObj . addEventListener('DOMContentLoaded', () => { ${lifeBody} });`,
		`customObj . document.addEventListener('DOMContentLoaded', () => { ${lifeBody} });`,
		`function draw() { ${lifeBody} } customObj . addEventListener('DOMContentLoaded', draw);`,
	]) {
		assert.equal(audit(`${card}<script>${bad}</script>`, page).status, 1, bad);
	}
	for (const good of [
		`window . addEventListener('load', () => { ${lifeBody} });`,
		`window . document . addEventListener('DOMContentLoaded', () => { ${lifeBody} });`,
		`addEventListener('DOMContentLoaded', () => { ${lifeBody} });`,
	]) {
		assert.equal(audit(`${card}<script>${good}</script>`, page).status, 0, good);
	}

	// 8. Async classic and module scripts cannot certify DOMContentLoaded before dispatch; non-async modules, sync classic scripts, and load stay eligible.
	for (const bad of [
		`<script type="module" async>document.addEventListener('DOMContentLoaded', () => { ${lifeBody} });</script>`,
		`<script type="module">await ready; document.addEventListener('DOMContentLoaded', () => { ${lifeBody} });</script>`,
	]) {
		assert.equal(audit(`${card}${bad}`, page).status, 1, bad);
	}
	for (const good of [
		`<script>document.addEventListener('DOMContentLoaded', () => { ${lifeBody} });</script>`,
		`<script type="module">document.addEventListener('DOMContentLoaded', () => { ${lifeBody} });</script>`,
		`<script type="module" async>window.addEventListener('load', () => { ${lifeBody} });</script>`,
		// async has no effect on inline classic scripts, which still run while the parser reaches them.
		`<script async>document.addEventListener('DOMContentLoaded', () => { ${lifeBody} });</script>`,
	]) {
		assert.equal(audit(`${card}${good}`, page).status, 0, good);
	}
});

test("handles foreign timer receivers, timer argument safety, proto-set listener options, duplicate capture keys, IIFE removal order, and reassigned timer handles", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const body = "const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src);";
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;
	const run = html => audit(`${card}<script>${html}</script>`, page).status;

	// 1. A setTimeout reached through a foreign member access, even with spaces, is not the global scheduler.
	for (const bad of [
		`mock . setTimeout(() => { ${body} }, 0);`,
		`function draw() { ${body} } mock . setTimeout(draw, 0);`,
		`mock . window . setTimeout(() => { ${body} }, 0);`,
	]) {
		assert.equal(run(bad), 1, bad);
	}
	for (const good of [
		`setTimeout(() => { ${body} }, 0);`,
		`window . setTimeout(() => { ${body} }, 0);`,
		`function draw() { ${body} } self.setTimeout(draw, 0);`,
	]) {
		assert.equal(run(good), 0, good);
	}

	// 2. Remaining scheduler arguments are evaluated first; unproven ones may throw before scheduling.
	for (const bad of [
		`setTimeout(() => { ${body} }, missing.delay);`,
		`function draw() { ${body} } setTimeout(draw, compute());`,
		`setTimeout(() => { ${body} }, 0, ...args);`,
	]) {
		assert.equal(run(bad), 1, bad);
	}
	for (const good of [
		`setTimeout(() => { ${body} }, 0);`,
		`function draw() { ${body} } setTimeout(draw, 10, "x");`,
		`setTimeout(() => { ${body} }, 0,);`,
	]) {
		assert.equal(run(good), 0, good);
	}

	// 3. __proto__ options can inherit an AbortSignal; ordinary options stay eligible.
	for (const bad of [
		`document.addEventListener('DOMContentLoaded', () => { ${lifeBody} }, { __proto__: opts });`,
		`document.addEventListener('DOMContentLoaded', () => { ${lifeBody} }, { "__proto__": opts, once: true });`,
	]) {
		assert.equal(run(bad), 1, bad);
	}
	for (const good of [
		`document.addEventListener('DOMContentLoaded', () => { ${lifeBody} }, { once: true });`,
		`document.addEventListener('DOMContentLoaded', () => { ${lifeBody} }, { __proto__: null, once: true });`,
	]) {
		assert.equal(run(good), 0, good);
	}

	// 4. Duplicate capture keys resolve to the last one when matching removals.
	for (const bad of [
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw, { capture: true, capture: false }); document.removeEventListener('DOMContentLoaded', draw);`,
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', draw, { capture: true, capture: false });`,
	]) {
		assert.equal(run(bad), 1, bad);
	}
	for (const good of [
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw, { capture: true }); document.removeEventListener('DOMContentLoaded', draw);`,
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw, { capture: false, capture: true }); document.removeEventListener('DOMContentLoaded', draw);`,
	]) {
		assert.equal(run(good), 0, good);
	}

	// 5. Removals in the registration's own synchronous IIFE keep their statement order.
	for (const bad of [
		`(() => { function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', draw); })();`,
	]) {
		assert.equal(run(bad), 1, bad);
	}
	for (const good of [
		`(() => { function draw() { ${lifeBody} } document.removeEventListener('DOMContentLoaded', draw); document.addEventListener('DOMContentLoaded', draw); })();`,
	]) {
		assert.equal(run(good), 0, good);
	}

	// 6. A cancellation only certifies a cancelled timer when it targets the handle's current value.
	for (const bad of [
		`let id = setTimeout(() => { ${body} }, 0); clearTimeout(id);`,
		`let id = setTimeout(() => { ${body} }, 0); id = 0; clearTimeout(id);`,
		`let id = setTimeout(() => { ${body} }, 0); clearTimeout((id));`,
		`let id = setTimeout(() => { ${body} }, 0); clearTimeout(id ?? 0);`,
	]) {
		assert.equal(run(bad), 1, bad);
	}
	for (const good of [
		`const id = setTimeout(() => { ${body} }, 0); clearTimeout(other);`,
		`const id = setTimeout(() => { ${body} }, 0); clearTimeout(0);`,
	]) {
		assert.equal(run(good), 0, good);
	}
});

test("validates BigInt timer delays, named-call args, proto capture options, alias timer cancels, spaced removal receivers, option initializers, and chained querySelector targets", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const body = "const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src);";
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;
	const run = html => audit(`${card}<script>${html}</script>`, page).status;

	// 1. setTimeout rejects BigInt delays while keeping numeric 0 and BigInt callback args eligible.
	for (const bad of [
		`setTimeout(() => { ${body} }, 0n);`,
		`setTimeout(() => { ${body} }, (0n));`,
		`function draw() { ${body} } setTimeout(draw, 1n);`,
	]) {
		assert.equal(run(bad), 1, bad);
	}
	for (const good of [
		`setTimeout(() => { ${body} }, 0);`,
		`setTimeout(() => { ${body} }, 0, 0n);`,
		`setTimeout(() => { ${body} }, void 0n);`,
	]) {
		assert.equal(run(good), 0, good);
	}

	// 2. Named-renderer call activation rejects unsafe argument expressions while keeping 0-arg and safe literal calls eligible.
	for (const bad of [
		`function draw() { ${body} } draw(boom());`,
		`function draw() { ${body} } draw(null.value);`,
		`const draw = () => { ${body} }; draw(missing.arg);`,
	]) {
		assert.equal(run(bad), 1, bad);
	}
	for (const good of [
		`function draw() { ${body} } draw();`,
		`function draw() { ${body} } draw(0, "ok", true);`,
		`const draw = () => { ${body} }; draw(0n);`,
	]) {
		assert.equal(run(good), 0, good);
	}

	// 3. extractCaptureOption returns "unknown" for prototype-setting options while keeping ordinary non-capture options false.
	for (const bad of [
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw, { capture: true }); document.removeEventListener('DOMContentLoaded', draw, { __proto__: { capture: true } });`,
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw, { capture: true }); document.removeEventListener('DOMContentLoaded', draw, { "__proto__": proto });`,
	]) {
		assert.equal(run(bad), 1, bad);
	}
	for (const good of [
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw, { capture: true }); document.removeEventListener('DOMContentLoaded', draw, { once: true });`,
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw, { capture: true }); document.removeEventListener('DOMContentLoaded', draw, { __proto__: null });`,
	]) {
		assert.equal(run(good), 0, good);
	}

	// 4. Clearing a simple immutable alias of a scheduled timer ID counts as cancellation, while unrelated cancellations do not.
	for (const bad of [
		`const id = setTimeout(() => { ${body} }, 0); const alias = id; clearTimeout(alias);`,
		`const id = setTimeout(() => { ${body} }, 0); const a = id; const b = a; clearTimeout(b);`,
		`let id = setTimeout(() => { ${body} }, 0); let alias = id; clearTimeout(alias);`,
	]) {
		assert.equal(run(bad), 1, bad);
	}
	for (const good of [
		`const id = setTimeout(() => { ${body} }, 0); const other = setTimeout(() => {}, 0); clearTimeout(other);`,
		`const id = setTimeout(() => { ${body} }, 0); clearTimeout(unrelated);`,
	]) {
		assert.equal(run(good), 0, good);
	}

	// 5. Removal calls preceded by a dot (even with whitespace) are foreign members, while bare global and window calls still match.
	for (const good of [
		`function draw() { ${lifeBody} } window.addEventListener('load', draw); mock . removeEventListener('load', draw);`,
		`function draw() { ${lifeBody} } window.addEventListener('load', draw); mock . window.removeEventListener('load', draw);`,
	]) {
		assert.equal(run(good), 0, good);
	}
	for (const bad of [
		`function draw() { ${lifeBody} } window.addEventListener('load', draw); removeEventListener('load', draw);`,
		`function draw() { ${lifeBody} } window.addEventListener('load', draw); window.removeEventListener('load', draw);`,
	]) {
		assert.equal(run(bad), 1, bad);
	}

	// 6. Lifecycle options reject unproven initializers for non-signal keys while keeping safe literals eligible.
	for (const bad of [
		`document.addEventListener('DOMContentLoaded', () => { ${lifeBody} }, { once: null.value });`,
		`document.addEventListener('DOMContentLoaded', () => { ${lifeBody} }, { passive: compute() });`,
		`document.addEventListener('DOMContentLoaded', () => { ${lifeBody} }, { once });`,
	]) {
		assert.equal(run(bad), 1, bad);
	}
	for (const good of [
		`document.addEventListener('DOMContentLoaded', () => { ${lifeBody} }, { once: true });`,
		`document.addEventListener('DOMContentLoaded', () => { ${lifeBody} }, { once: true, passive: false });`,
	]) {
		assert.equal(run(good), 0, good);
	}

	// 7. Chained querySelector receivers are not mistaken for the script target, while escaped textContent keys are still caught.
	for (const good of [
		`const c = document.querySelector('#c1'); try { c.querySelector('script').querySelector('span').textContent = 'x'; } catch {} const src = c.querySelector('script').textContent; mermaid.render('x', src);`,
		`const c = document.querySelector('#c1'); c.querySelector('script')["\\144ata"] = 'ok'; const src = c.querySelector('script').textContent; mermaid.render('x', src);`,
	]) {
		assert.equal(run(good), 0, good);
	}
	for (const bad of [
		`const c = document.querySelector('#c1'); c.querySelector('script')["\\164extContent"] = 'x'; const src = c.querySelector('script').textContent; mermaid.render('x', src);`,
	]) {
		assert.equal(run(bad), 1, bad);
	}
});

test("handles untyped throwing type edits, extra lifecycle args, callee default params, in-callback timer clears, parenthesized listener removal, and JSX expression quotes", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;

	// 1. Untyped script query skips literal type edits but rejects potentially throwing type edits.
	assert.equal(run(`const c = document.querySelector('#c1'); c.querySelector('script').type = 'text/other'; const src = c.querySelector('script').textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); c.querySelector('script').type = null.value; const src = c.querySelector('script').textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); c.querySelector('script').setAttribute('type', null.value); const src = c.querySelector('script').textContent; mermaid.render('x', src);`), 1);

	// 2. Extra addEventListener arguments after the lifecycle option are validated.
	assert.equal(run(`document.addEventListener('DOMContentLoaded', () => { ${lifeBody} }, { once: true });`), 0);
	assert.equal(run(`document.addEventListener('DOMContentLoaded', () => { ${lifeBody} }, { once: true }, null.value);`), 1);
	assert.equal(run(`document.addEventListener('DOMContentLoaded', () => { ${lifeBody} }, true, compute());`), 1);

	// 3. Named-call certification rejects unproven callee default initializers unless skipped by a defined safe argument.
	assert.equal(run(`function draw(x = null.value) { ${lifeBody} } draw();`), 1);
	assert.equal(run(`function draw(x = null.value) { ${lifeBody} } draw(undefined);`), 1);
	assert.equal(run(`function draw(x = null.value) { ${lifeBody} } draw(void 0);`), 1);
	assert.equal(run(`function draw(x = null.value) { ${lifeBody} } draw(1);`), 0);
	assert.equal(run(`function draw(x = 1) { ${lifeBody} } draw();`), 0);

	// 4. Clearing a timer handle inside its own scheduled callback does not cancel entry; clearing outside still does.
	assert.equal(run(`const id = setTimeout(() => { clearTimeout(id); ${lifeBody} }, 0);`), 0);
	assert.equal(run(`function draw() { clearTimeout(id); ${lifeBody} } const id = setTimeout(draw, 0);`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); clearTimeout(id);`), 1);

	// 5. Listener-removal unwraps parentheses around a single identifier while preserving binding checks.
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', (draw));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', (( draw )));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); ((draw) => { document.removeEventListener('DOMContentLoaded', (draw)); })(() => {});`), 0);

	// 6. extractTagContents ignores quotes inside JSX attribute expressions while preserving quoted attribute > handling.
	const htmlPara = `<main><p title="a>b">Example paragraph content</p></main>`;
	const jsxParaExprQuote = `export default function Page() { return <main><p title="a>b" data-note={\`it's\`} data-flag={x > 0 ? "ok" : "no"}>Example paragraph content</p></main>; }`;
	assert.equal(audit(htmlPara, jsxParaExprQuote).status, 0);
	assert.equal(audit(htmlPara, jsxParaExprQuote.replace("Example paragraph content", "Different text")).status, 1);
});

test("handles reassigned timer aliases, straight-line pre-schedule clears, HTML braces, JSX regex literals, callback params, bound initializer tails, and post-selection throwing type edits", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;

	// 1. Reassigned timer aliases remain possible timer handles at clearTimeout, while clears of independently scheduled timers stay eligible.
	assert.equal(run(`let alias = 0; const id = setTimeout(() => { ${lifeBody} }, 0); alias = id; clearTimeout(alias);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); let alias = id; clearTimeout(alias); alias = 0;`), 1);
	assert.equal(run(`let alias = setTimeout(() => {}, 0); clearTimeout(alias); const id = setTimeout(() => { ${lifeBody} }, 0); alias = id;`), 0);

	// 2. Straight-line clears before scheduling are ignored, clears after scheduling stay unresolved, and in-callback clears stay excluded.
	assert.equal(run(`let id = setTimeout(() => {}, 0); clearTimeout(id); id = setTimeout(() => { ${lifeBody} }, 0);`), 0);
	assert.equal(run(`let id; clearTimeout(id); id = setTimeout(() => { ${lifeBody} }, 0);`), 0);
	assert.equal(run(`let id; clearTimeout(id); id = setTimeout(() => { clearTimeout(id); ${lifeBody} }, 0);`), 0);
	assert.equal(run(`let id = setTimeout(() => { ${lifeBody} }, 0); clearTimeout(id); id = 0;`), 1);

	// 3. HTML attribute scanning does not treat unquoted `{` as a JSX expression while preserving quoted `>` handling.
	const htmlUnquotedBrace = `<main><p data-x={a>First paragraph</p><p data-y=b} title="c>d">Second paragraph</p></main>`;
	const jsxMatchingTwoParas = `export default function Page() { return <main><p>First paragraph</p><p title="c>d">Second paragraph</p></main>; }`;
	assert.equal(audit(htmlUnquotedBrace, jsxMatchingTwoParas).status, 0);
	assert.equal(audit(htmlUnquotedBrace, jsxMatchingTwoParas.replace("First paragraph", "Changed")).status, 1);

	// 4. JSX expression scanner recognizes regex literals (including character classes) and distinguishes division.
	const htmlSimplePara = `<main><p>Regex test paragraph</p></main>`;
	const jsxRegexAndDiv = `export default function Page() { return <main><p data-a={/{/.test(x) ? "1" : "2"} data-b={/[}]/g.test(y)} data-c={a / b + (c > 1 ? 2 : 3)}>Regex test paragraph</p></main>; }`;
	assert.equal(audit(htmlSimplePara, jsxRegexAndDiv).status, 0);
	assert.equal(audit(htmlSimplePara, jsxRegexAndDiv.replace("Regex test paragraph", "Other")).status, 1);

	// 5. Timer and lifecycle activations validate callback parameter initialization against supplied arguments.
	assert.equal(run(`setTimeout((x = null.value) => { ${lifeBody} }, 0);`), 1);
	assert.equal(run(`setTimeout(({ a }) => { ${lifeBody} }, 0);`), 1);
	assert.equal(run(`function draw(x = null.value) { ${lifeBody} } setTimeout(draw, 0);`), 1);
	assert.equal(run(`setTimeout((x = 1) => { ${lifeBody} }, 0);`), 0);
	assert.equal(run(`setTimeout(() => { ${lifeBody} }, 0);`), 0);
	assert.equal(run(`document.addEventListener('DOMContentLoaded', (e, x = null.value) => { ${lifeBody} });`), 1);
	assert.equal(run(`document.addEventListener('DOMContentLoaded', ({ target }) => { ${lifeBody} });`), 1);
	assert.equal(run(`function draw(e, x = null.value) { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`document.addEventListener('DOMContentLoaded', (e) => { ${lifeBody} });`), 0);
	assert.equal(run(`document.addEventListener('DOMContentLoaded', (e = null.value) => { ${lifeBody} });`), 0);
	assert.equal(run(`document.addEventListener('DOMContentLoaded', (e, x = 1) => { ${lifeBody} });`), 0);

	// 6. Bound declaration name association requires the complete variable initializer to store the function.
	assert.equal(run(`const draw = function () { ${lifeBody} } && (() => {}); draw();`), 1);
	assert.equal(run(`const draw = function () { ${lifeBody} } ? (() => {}) : (() => {}); draw();`), 1);
	assert.equal(run(`const draw = function () { ${lifeBody} }.toString; draw();`), 1);
	assert.equal(run(`const draw = function () { ${lifeBody} }; draw();`), 0);
	assert.equal(run(`const draw = () => { ${lifeBody} }\ndraw();`), 0);

	// 7. Typed-query branch still rejects throwing type edits before the payload read while allowing normal post-selection literal edits.
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script[type="text/plain"]'); s.type = boom(); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script[type="text/plain"]'); s.setAttribute('type', boom()); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script[type="text/plain"]'); s.type = 'text/other'; const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); c.querySelector('script').type = 'text/other'; const s = c.querySelector('script[type="text/plain"]'); const src = s.textContent; mermaid.render('x', src);`), 1);
});

test("handles return-followed-by-block exits, timeout callback args, nullable querySelector type edits, post-read type edits, shadowed removeEventListener, JSX `of` division, multiline type assignments, helper timer aliases, and async IIFE removals", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;

	// 1. Exit scan requires method-definition context before ignoring `return (...) {`.
	assert.equal(run(`function draw() { return (1)\n{} ${lifeBody} } draw();`), 1);
	assert.equal(run(`function draw() { const o = { return() {} }; ${lifeBody} } draw();`), 0);
	assert.equal(run(`function draw() { const o = { a: 1, return() {} }; ${lifeBody} } draw();`), 0);

	// 2. Timeout callback checks pass arguments after the delay to parameter validation.
	assert.equal(run(`setTimeout((x = null.value) => { ${lifeBody} }, 0, 1);`), 0);
	assert.equal(run(`function draw(x = null.value) { ${lifeBody} } setTimeout(draw, 0, 1);`), 0);
	assert.equal(run(`setTimeout((x = null.value) => { ${lifeBody} }, 0);`), 1);
	assert.equal(run(`setTimeout((x = null.value) => { ${lifeBody} }, 0, undefined);`), 1);
	assert.equal(run(`function draw(x = null.value) { ${lifeBody} } setTimeout(draw, 0, undefined);`), 1);

	// 3. Type-edit receiver validation requires a proven non-null script receiver.
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); c.querySelector('script[data-missing]').type = 'text/other'; const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.type = 'text/other'; const src = s.textContent; mermaid.render('x', src);`), 0);

	// 4. Normal-completion checks cover type edits after payload read and before render.
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; s.type = boom(); mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; s.type = 'text/other'; mermaid.render('x', src);`), 0);

	// 5. Bare removeEventListener must refer to the unshadowed browser global; top-level classic function replaces window.removeEventListener while lexical bindings do not.
	assert.equal(run(`function removeEventListener() {} function draw() { ${lifeBody} } window.addEventListener('load', draw); removeEventListener('load', draw);`), 0);
	assert.equal(run(`function removeEventListener() {} function draw() { ${lifeBody} } window.addEventListener('load', draw); window.removeEventListener('load', draw);`), 0);
	assert.equal(run(`const removeEventListener = () => {}; function draw() { ${lifeBody} } window.addEventListener('load', draw); window.removeEventListener('load', draw);`), 1);

	// 6. JSX expression scanner treats `of` as a keyword only inside a for...of header.
	const htmlOfDiv = `<main><p>Of division test</p></main>`;
	const jsxOfDiv = `export default function Page() { return <main><p data-a={of / b + (c > 1 ? "}" : "")}>Of division test</p></main>; }`;
	assert.equal(audit(htmlOfDiv, jsxOfDiv).status, 0);
	assert.equal(audit(htmlOfDiv, jsxOfDiv.replace("Of division test", "Other")).status, 1);
	const htmlForOf = `<main><p>For-of regex test</p></main>`;
	const jsxForOf = `export default function Page() { return <main><p data-a={(() => { for (const x of /}/g.exec(s)) {} return 1; })()}>For-of regex test</p></main>; }`;
	assert.equal(audit(htmlForOf, jsxForOf).status, 0);

	// 7. Newlines do not terminate a type assignment when the next token continues the expression.
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.type = 'text/other'\n+ boom(); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.type = 'text/other'\nconst x = 1; const src = s.textContent; mermaid.render('x', src);`), 0);

	// 8. Timer-alias tracking does not drop an earlier source-positioned alias copy inside a helper.
	assert.equal(run(`let alias; let id; function copy() { alias = id; } id = setTimeout(() => { ${lifeBody} }, 0); copy(); clearTimeout(alias);`), 1);

	// 9. Async IIFE listener removal after await can run before dispatch, while removal before await follows iife.start order.
	assert.equal(run(`function draw() { ${lifeBody} }; (async () => { await Promise.resolve(); document.removeEventListener('DOMContentLoaded', draw); })(); document.addEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} }; (async () => { document.removeEventListener('DOMContentLoaded', draw); await Promise.resolve(); })(); document.addEventListener('DOMContentLoaded', draw);`), 0);
});

test("handles JSX block vs object regex, prior-type-edit typed queries, comma type edits, grouped timer handles, async helper removals, receiver-replaced removeEventListener, aliased listener removals, and loop timer validation", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const runModule = (body) => audit(`${card}<script type="module">${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;

	// 1. Line 607: Closing a statement block allows a following regex literal, while closing an object expression keeps slash as division.
	const htmlBlockRegex = `<main><p>Block regex test</p></main>`;
	const jsxBlockRegex = `export default function Page() { return <main><p data-a={(() => { if (ok) { work(); } /}/g.test(s); return 1; })()}>Block regex test</p></main>; }`;
	assert.equal(audit(htmlBlockRegex, jsxBlockRegex).status, 0);
	assert.equal(audit(htmlBlockRegex, jsxBlockRegex.replace("Block regex test", "Other")).status, 1);
	const htmlObjDiv = `<main><p>Object div test</p></main>`;
	const jsxObjDiv = `export default function Page() { return <main><p data-a={({} / b + (c > 1 ? "}" : ""))}>Object div test</p></main>; }`;
	assert.equal(audit(htmlObjDiv, jsxObjDiv).status, 0);
	assert.equal(audit(htmlObjDiv, jsxObjDiv.replace("Object div test", "Other")).status, 1);

	// 2. Line 2795: Fresh typed query after prior type edit may return null, while captured element `s` stays valid.
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script[type="text/plain"]'); s.type = 'text/other'; c.querySelector('script[type="text/plain"]').type = 'text/another'; const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script[type="text/plain"]'); s.type = 'text/other'; s.type = 'text/another'; const src = s.textContent; mermaid.render('x', src);`), 0);

	// 3. Line 2818: Comma operator after type assignment does not certify the statement from its literal prefix alone.
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.type = 'text/other', boom(); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.type = 'text/other'\n, boom(); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.type = 'text/other'; const src = s.textContent; mermaid.render('x', src);`), 0);

	// 4. Line 3134: Grouped scheduler-result assignments are tracked for clearTimeout while staying eligible when uncancelled.
	assert.equal(run(`const id = (setTimeout(() => { ${lifeBody} }, 0)); clearTimeout(id);`), 1);
	assert.equal(run(`const id = (setTimeout(() => { ${lifeBody} }, 0));`), 0);
	assert.equal(run(`(setTimeout(() => { ${lifeBody} }, 0));`), 0);

	// 5. Line 3528: Named async helper with await before removeEventListener can remove listener before DOMContentLoaded.
	assert.equal(run(`function draw() { ${lifeBody} } async function cleanup() { await Promise.resolve(); document.removeEventListener('DOMContentLoaded', draw); } cleanup(); document.addEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } async function cleanup() { document.removeEventListener('DOMContentLoaded', draw); await Promise.resolve(); } cleanup(); document.addEventListener('DOMContentLoaded', draw);`), 0);

	// 6. Line 3541: Qualified removeEventListener checks receiver replacement without letting lexical bare shadowing invalidate native Window method.
	assert.equal(run(`window.removeEventListener = () => {}; function draw() { ${lifeBody} } window.addEventListener('load', draw); window.removeEventListener('load', draw);`), 0);
	assert.equal(run(`document.removeEventListener = () => {}; function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', draw);`), 0);
	assert.equal(run(`let removeEventListener = () => {}; function draw() { ${lifeBody} } window.addEventListener('load', draw); window.removeEventListener('load', draw);`), 1);
	assert.equal(runModule(`function removeEventListener() {} function draw() { ${lifeBody} } window.addEventListener('load', draw); window.removeEventListener('load', draw);`), 1);

	// 7. Line 3566: Simple aliases at removeEventListener resolve to underlying function identity.
	assert.equal(run(`function draw() { ${lifeBody} } const alias = draw; document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', alias);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } const a1 = draw; const a2 = (a1); document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', a2);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function other() {} const alias = other; document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', alias);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); { function draw() {} const alias = draw; document.removeEventListener('DOMContentLoaded', alias); }`), 0);

	// 8. Line 3711: Certified loop timer callbacks still validate delay conversion and callback parameters.
	assert.equal(run(`const cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { const card = cards[i]; setTimeout(() => { const src = card.querySelector('script').textContent; mermaid.render('x', src); }, 0n); }`), 1);
	assert.equal(run(`const cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { const card = cards[i]; setTimeout((x = null.value) => { const src = card.querySelector('script').textContent; mermaid.render('x', src); }, 0); }`), 1);
	assert.equal(run(`const cards = document.querySelectorAll('.diagram-card'); for (var i = 0; i < cards.length; i++) { const card = cards[i]; setTimeout(() => { const src = card.querySelector('script').textContent; mermaid.render('x', src); }, 0); }`), 0);
});

test("handles parenthesized timer aliases, JSX function-expression division, proven card binding for type edits, chained setAttribute calls, and prefix-substring callback aliases", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const multiScriptCard = `<div id="c1" class="diagram-card"><script type="text/html">noop</script><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body, htmlCard = card) => audit(`${htmlCard}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;

	// 1. Line 301: Parenthesized timer-handle copies are tracked for clearTimeout without invalidating independent timers.
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = (id); clearTimeout(alias);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = ((id)); clearTimeout(alias);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = (other); clearTimeout(alias);`), 0);

	// 2. Line 607: Closing a function-expression body parses a following slash as division while preserving regex after `if` blocks.
	const htmlFnDiv = `<main><p>Fn expr div test</p></main>`;
	const jsxFnDiv = `export default function Page() { return <main><p data-a={function () { return 1; } / b + (c > 1 ? "}" : "")}>Fn expr div test</p></main>; }`;
	assert.equal(audit(htmlFnDiv, jsxFnDiv).status, 0);
	assert.equal(audit(htmlFnDiv, jsxFnDiv.replace("Fn expr div test", "Other")).status, 1);
	const jsxAsyncFnDiv = `export default function Page() { return <main><p data-a={async function foo() { return 1; } / b + (c > 1 ? "}" : "")}>Fn expr div test</p></main>; }`;
	assert.equal(audit(htmlFnDiv, jsxAsyncFnDiv).status, 0);
	const htmlIfRegex = `<main><p>If block regex test</p></main>`;
	const jsxIfRegex = `export default function Page() { return <main><p data-a={(() => { if (ok) { work(); } /}/g.test(s); return 1; })()}>If block regex test</p></main>; }`;
	assert.equal(audit(htmlIfRegex, jsxIfRegex).status, 0);
	assert.equal(audit(htmlIfRegex, jsxIfRegex.replace("If block regex test", "Other")).status, 1);

	// 3. Line 2816: Untyped script type-edit fallback verifies the receiver resolves to the proven card binding.
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script[type="text/plain"]'); { const c = document.querySelector('#missing'); c.querySelector('script').type = 'text/other'; } const src = s.textContent; mermaid.render('x', src);`, multiScriptCard), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script[type="text/plain"]'); c.querySelector('script').type = 'text/other'; const src = s.textContent; mermaid.render('x', src);`, multiScriptCard), 0);

	// 4. Line 2876: Chained expressions after setAttribute are rejected while standalone calls remain eligible.
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.setAttribute('type', 'text/other').boom(); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.setAttribute('type', 'text/other')\n.boom(); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.setAttribute('type', 'text/other') || boom(); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.setAttribute('type', 'text/other'), boom(); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.setAttribute('type', 'text/other'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.setAttribute('type', 'text/other')\nconst x = 1; const src = s.textContent; mermaid.render('x', src);`), 0);

	// 5. Line 3620: Alias declaration offset skips the declaration keyword prefix while preserving callback identity checks.
	assert.equal(run(`function draw() { ${lifeBody} } const c = draw; document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', c);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } let l = draw; document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', l);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } var r = draw; document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', r);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function other() {} const c = other; document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', c);`), 0);
});

test("handles grouped standalone setAttribute calls and re-shadowed proven card owner alias chains", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const multiScriptCard = `<div id="c1" class="diagram-card"><script type="text/html">noop</script><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body, htmlCard = card) => audit(`${htmlCard}<script>${body}</script>`, page).status;

	// 1. Line 2929: Balanced grouping around standalone attribute calls is allowed while outer chains and non-grouping parens stay rejected.
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); (s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); ((s.setAttribute('type', 'text/other'))); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); (s.removeAttribute('type')); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); (c.querySelector('script').setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); { const x = 1; } (s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); (s.setAttribute('type', 'text/other')).boom(); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); ((s.setAttribute('type', 'text/other'))).boom(); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); (s.setAttribute('type', 'text/other'))\n.boom(); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); (s.setAttribute('type', 'text/other')) || boom(); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); boom(s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); throw (s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); const x = 1\n(s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); const o = {}\n(s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);

	// 2. Line 2859: Proven card owner alias resolution tracks binding offsets rather than identifier names.
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script[type="text/plain"]'); { const a = c; { const c = a; c.querySelector('script').type = 'text/other'; } } const src = s.textContent; mermaid.render('x', src);`, multiScriptCard), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script[type="text/plain"]'); { const a = document.querySelector('#missing'); { const c = a; c.querySelector('script').type = 'text/other'; } } const src = s.textContent; mermaid.render('x', src);`, multiScriptCard), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script[type="text/plain"]'); { const c = document.querySelector('#missing'); c.querySelector('script').type = 'text/other'; } const src = s.textContent; mermaid.render('x', src);`, multiScriptCard), 1);
});

test("handles newline-continued timer aliases, ASI after return before function declarations, and prefix ++/-- after setAttribute", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;

	// 1. Line 301: Reject timer-handle aliases whose initializer continues into a different value after a newline while keeping complete aliases and fallback aliases (|| / ??).
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = id\n  + 1; clearTimeout(alias);`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = (id)\n  + 1; clearTimeout(alias);`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = (id)\n  || 0; clearTimeout(alias);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = (id)\n  ?? 0; clearTimeout(alias);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = (other)\n  || 0; clearTimeout(alias);`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = (id); clearTimeout(alias);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = ((id)); clearTimeout(alias);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = id\nclearTimeout(alias);`), 1);

	// 2. Line 514 & 601: Treat contextual `of` (outside for-of) and `return`/`yield` + newline before `function` as declarations, while preserving operand and same-line function expressions.
	const htmlReturnAsi = `<main><p>Return ASI function test</p></main>`;
	const jsxReturnAsiDecl = `export default function Page() { return <main><p data-a={(() => { return\nfunction f() {}\n/}/g.test(s); })()}>Return ASI function test</p></main>; }`;
	assert.equal(audit(htmlReturnAsi, jsxReturnAsiDecl).status, 0);
	assert.equal(audit(htmlReturnAsi, jsxReturnAsiDecl.replace("Return ASI function test", "Other")).status, 1);
	const jsxReturnAsiAsyncDecl = `export default function Page() { return <main><p data-a={(() => { return\nasync function f() {}\n/}/g.test(s); })()}>Return ASI function test</p></main>; }`;
	assert.equal(audit(htmlReturnAsi, jsxReturnAsiAsyncDecl).status, 0);
	const jsxReturnSameLineExpr = `export default function Page() { return <main><p data-a={(() => { return function () { return 1; } / b + (c > 1 ? "}" : ""); })()}>Return ASI function test</p></main>; }`;
	assert.equal(audit(htmlReturnAsi, jsxReturnSameLineExpr).status, 0);
	assert.equal(audit(htmlReturnAsi, jsxReturnSameLineExpr.replace("Return ASI function test", "Other")).status, 1);
	const jsxYieldAsiDecl = `export default function Page() { return <main><p data-a={(function* () { yield\nfunction f() {}\n/}/g.test(s); })}>Return ASI function test</p></main>; }`;
	assert.equal(audit(htmlReturnAsi, jsxYieldAsiDecl).status, 0);
	assert.equal(audit(htmlReturnAsi, jsxYieldAsiDecl.replace("Return ASI function test", "Other")).status, 1);
	const jsxYieldAsiAsyncDecl = `export default function Page() { return <main><p data-a={(function* () { yield\nasync function f() {}\n/}/g.test(s); })}>Return ASI function test</p></main>; }`;
	assert.equal(audit(htmlReturnAsi, jsxYieldAsiAsyncDecl).status, 0);
	const jsxYieldSameLineExpr = `export default function Page() { return <main><p data-a={(function* () { yield function () { return 1; } / b + (c > 1 ? "}" : ""); })}>Return ASI function test</p></main>; }`;
	assert.equal(audit(htmlReturnAsi, jsxYieldSameLineExpr).status, 0);
	assert.equal(audit(htmlReturnAsi, jsxYieldSameLineExpr.replace("Return ASI function test", "Other")).status, 1);
	const jsxIdentOfDecl = `export default function Page() { return <main><p data-a={(() => { const of = 1\nfunction f() {}\n/}/g.test(s); })()}>Return ASI function test</p></main>; }`;
	assert.equal(audit(htmlReturnAsi, jsxIdentOfDecl).status, 0);
	assert.equal(audit(htmlReturnAsi, jsxIdentOfDecl.replace("Return ASI function test", "Other")).status, 1);
	const jsxForOfFnExpr = `export default function Page() { return <main><p data-a={(() => { for (const x of function () { return 1; } / b + (c > 1 ? "}" : "")) {} })()}>Return ASI function test</p></main>; }`;
	assert.equal(audit(htmlReturnAsi, jsxForOfFnExpr).status, 0);
	assert.equal(audit(htmlReturnAsi, jsxForOfFnExpr.replace("Return ASI function test", "Other")).status, 1);

	// 4. Line 3741: Keep newline-continued alias initializers intact so conditional/chained expressions are not truncated to bare callback aliases, while preserving statement boundaries.
	assert.equal(run(`function draw() { ${lifeBody} } function other() {} function fallback() {} const c = draw\n  ? other\n  : fallback; document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', c);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } const c = draw\n  .bind(null); document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', c);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } const c = draw; document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', c);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } const c = draw\ndocument.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', c);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } const c =\n  draw; document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', c);`), 1);

	// 3. Line 2902 & 2970: Allow newline followed by prefix ++/-- after type = and setAttribute while rejecting + value, - value, and other continuations.
	assert.equal(run(`let count = 0; const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.setAttribute('type', 'text/other')\n++count; const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`let count = 0; const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.setAttribute('type', 'text/other')\n--count; const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const value = 1; const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.setAttribute('type', 'text/other')\n+ value; const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const value = 1; const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.setAttribute('type', 'text/other')\n- value; const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.setAttribute('type', 'text/other')\n.boom(); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`let n = 0; const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.type = 'x'\n++n; const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`let n = 0; const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.type = 'x'\n--n; const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const v = 1; const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.type = 'x'\n+ v; const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const v = 1; const c = document.querySelector('#c1'); const s = c.querySelector('script'); s.type = 'x'\n- v; const src = s.textContent; mermaid.render('x', src);`), 1);
});

test("handles grouped fallback timer aliases and labeled grouped standalone setAttribute calls", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;

	// 1. Line 308: Grouped fallback aliases preserve timer handles while independent timers and transformed values stay unrelated.
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = (id ?? id); clearTimeout(alias);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = (id || 0); clearTimeout(alias);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = ((id ?? 0)); clearTimeout(alias);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = (id ?? 0) || 1; clearTimeout(alias);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = (id ?? 0) + 1; clearTimeout(alias);`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = (id ?? 0, other); clearTimeout(alias);`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = (other ?? other); clearTimeout(alias);`), 0);

	// 2. Line 2955: Labels before grouped standalone setAttribute calls are valid statement starts while object literals, ternaries, call arguments, and outer chains stay rejected.
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); label: (s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); outer: inner: (s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); { label: (s.setAttribute('type', 'text/other')); } const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); label: (s.setAttribute('type', 'text/other')).boom(); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); boom({ label: (s.setAttribute('type', 'text/other')) }); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); const o = { label: (s.setAttribute('type', 'text/other')) }; const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); const v = cond ? x : (s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); boom(s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);
});

test("handles unary bang timer boundaries, switch clause colons, and removal alias scoping", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;

	// 1. Line 302: Standalone unary ! ends a timer-alias initializer while != and !== remain continuations.
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = id\n!false; clearTimeout(alias);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = id\n!= null ? other : other; clearTimeout(alias);`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = id\n!== null ? other : other; clearTimeout(alias);`), 0);

	// 2. Line 637: Switch clause colons keep following function declarations in statement context while ternary/object colons preserve function expressions.
	const htmlSwitch = "<main><p>Switch colon function test</p></main>";
	const jsxSwitchCase = `export default function Page() { return <main><p data-a={(() => { switch (x) { case 1: function f() {} /}/g.test(s); break; default: async function g() {} /}/g.test(s); } })()}>Switch colon function test</p></main>; }`;
	assert.equal(audit(htmlSwitch, jsxSwitchCase).status, 0);
	assert.equal(audit(htmlSwitch, jsxSwitchCase.replace("Switch colon function test", "Other")).status, 1);
	const jsxSwitchTernaryCase = `export default function Page() { return <main><p data-a={(() => { switch (x) { case a ? b : c: function f() {} /}/g.test(s); } })()}>Switch colon function test</p></main>; }`;
	assert.equal(audit(htmlSwitch, jsxSwitchTernaryCase).status, 0);
	assert.equal(audit(htmlSwitch, jsxSwitchTernaryCase.replace("Switch colon function test", "Other")).status, 1);
	const jsxTernaryFnExpr = `export default function Page() { return <main><p data-a={(() => { switch (x) { case 1: const v = cond ? 1 : function () { return 1; } / b + (c > 1 ? "}" : ""); } })()}>Switch colon function test</p></main>; }`;
	assert.equal(audit(htmlSwitch, jsxTernaryFnExpr).status, 0);
	assert.equal(audit(htmlSwitch, jsxTernaryFnExpr.replace("Switch colon function test", "Other")).status, 1);
	const jsxObjectFnExpr = `export default function Page() { return <main><p data-a={(() => { switch (x) { case 1: const o = { k: function () { return 1; } / b + (c > 1 ? "}" : "") }; } })()}>Switch colon function test</p></main>; }`;
	assert.equal(audit(htmlSwitch, jsxObjectFnExpr).status, 0);
	assert.equal(audit(htmlSwitch, jsxObjectFnExpr.replace("Switch colon function test", "Other")).status, 1);

	// 3. Line 3015-3016: case/default labels allow grouped standalone setAttribute calls while object/ternary colons remain rejected.
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); switch (1) { case 1: (s.setAttribute('type', 'text/other')); break; } const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); switch (0) { default: (s.setAttribute('type', 'text/other')); } const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); switch (1) { case true ? 1 : 2: (s.setAttribute('type', 'text/other')); } const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); switch (x) { case 1: const v = cond ? a : (s.setAttribute('type', 'text/other')); } const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); const o = { default: (s.setAttribute('type', 'text/other')) }; const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); switch (x) { case 1: const o = { k: (s.setAttribute('type', 'text/other')) }; } const src = s.textContent; mermaid.render('x', src);`), 1);

	// 4. Line 3772 (shadowing): Ignore outer alias when a callback parameter shadows it, while preserving unshadowed outer alias removal detection.
	assert.equal(run(`function draw() { ${lifeBody} } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('click', function (alias) { document.removeEventListener('DOMContentLoaded', alias); });`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('click', (alias) => { document.removeEventListener('DOMContentLoaded', alias); });`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } const alias = draw; document.addEventListener('DOMContentLoaded', draw); { let alias; document.removeEventListener('DOMContentLoaded', alias); }`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('click', () => { document.removeEventListener('DOMContentLoaded', alias); });`), 1);

	// 5. Line 3772 (var ordering): Require a var alias initializer to precede the removal reference.
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', alias); var alias = draw;`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } var alias = draw; document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', alias);`), 1);
});

test("handles arrow ASI, grouped ternary timers, unary bang calls, member case, separate card bindings, deferred removal aliases, nested switch colons, and lexically scoped timer aliases", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const cardWithPrefixScript = `<div id="c1" class="diagram-card"><script>/* helper */</script><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const runPrefix = (body) => audit(`${cardWithPrefixScript}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;
	const litBody = `mermaid.render('x', ${JSON.stringify(chart)});`;

	// 1. Expression-bodied arrow scan stops at ASI boundary while keeping continued expressions (e.g. .bind(null)) in scope.
	assert.equal(run(`function draw() { ${litBody} } const f = draw => draw\ndraw();`), 0);
	assert.equal(run(`function draw() { ${litBody} } const f = draw => draw\n  .bind(null);`), 1);
	assert.equal(run(`function draw() { ${litBody} } document.addEventListener('DOMContentLoaded', draw); const f = draw => draw\ndocument.removeEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function draw() { ${litBody} } document.addEventListener('DOMContentLoaded', draw); const f = draw => noop\n  .bind(null, document.removeEventListener('DOMContentLoaded', draw));`), 0);

	// 2. Grouped conditional initializer does not record a timer fallback alias, while grouped fallback copies remain eligible.
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = (id ?? 0 ? other : other); clearTimeout(alias);`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = (id ?? 0); clearTimeout(alias);`), 1);

	// 3. Statement-boundary check accepts newline followed by unary ! while rejecting !=, !==, and .boom().
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); (s.setAttribute('type', 'text/other'))\n!false; const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); (s.setAttribute('type', 'text/other'))\n!= null; const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); (s.setAttribute('type', 'text/other'))\n!== null; const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); (s.setAttribute('type', 'text/other'))\n.boom(); const src = s.textContent; mermaid.render('x', src);`), 1);

	// 4. Member name `case` after a whitespace-separated dot does not start a switch clause, while `case 0:` remains eligible.
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); switch (0) { case 0: cond ? obj . case : (s.setAttribute('type', 'text/other')); } const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); switch (0) { case 0: (s.setAttribute('type', 'text/other')); } const src = s.textContent; mermaid.render('x', src);`), 0);

	// 5. Separate binding to the unique card proves a non-null script query edit, while a #missing shadow stays rejected.
	assert.equal(runPrefix(`const c = document.querySelector('#c1'); const s = c.querySelector('script[type="text/plain"]'); const c2 = document.querySelector('#c1'); c2.querySelector('script').setAttribute('data-x', '1'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(runPrefix(`const c = document.querySelector('#c1'); const s = c.querySelector('script[type="text/plain"]'); { const c = document.querySelector('#missing'); c.querySelector('script').setAttribute('data-x', '1'); } const src = s.textContent; mermaid.render('x', src);`), 1);

	// 6. Deferred removal referencing a later-initialized alias blocks certification, while top-level removal before initializer does not.
	assert.equal(run(`function draw() { ${lifeBody} } function cancel() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); cancel();`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', alias); var alias = draw;`), 0);

	// 7. Switch-clause colons do not consume outer conditionals, while conditionals inside a case expression still close properly.
	const htmlNestedSwitch = "<main><p>Switch inside ternary test</p></main>";
	const jsxOuterTernarySwitch = `export default function Page() { return <main><p data-a={cond ? (() => { switch (x) { case 0: function f() {} /}/g.test(s); } })() : n > 0 ? 1 : 0}>Switch inside ternary test</p></main>; }`;
	assert.equal(audit(htmlNestedSwitch, jsxOuterTernarySwitch).status, 0);
	assert.equal(audit(htmlNestedSwitch, jsxOuterTernarySwitch.replace("Switch inside ternary test", "Other")).status, 1);
	const jsxOuterTernaryCaseTernary = `export default function Page() { return <main><p data-a={cond ? (() => { switch (x) { case a ? b : c: function f() {} /}/g.test(s); } })() : n > 0 ? 1 : 0}>Switch inside ternary test</p></main>; }`;
	assert.equal(audit(htmlNestedSwitch, jsxOuterTernaryCaseTernary).status, 0);
	assert.equal(audit(htmlNestedSwitch, jsxOuterTernaryCaseTernary.replace("Switch inside ternary test", "Other")).status, 1);

	// 8. Lexically scoped timer aliases: shadowing clears only its own alias while unshadowed aliases still block certification.
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = id; { const alias = other; clearTimeout(alias); }`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = id; { clearTimeout(alias); }`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = id; clearTimeout(alias);`), 1);
});

test("handles function async division, loop-header binding scopes, throwing control headers, multiline declarator commas, multiline fallback ternaries, load-ordered removals, and per-path visitedFns", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;

	// 1. Named function expression `function async() {}` and `async function async() {}` treat following `/` as division.
	const htmlFnAsync = "<main><p>Function named async test</p></main>";
	const jsxFnAsync = `export default function Page() { return <main><p data-a={(() => { const f = () => function async() {} / 2; const g = () => "/"; return f() > 0 ? g() : ""; })()}>Function named async test</p></main>; }`;
	assert.equal(audit(htmlFnAsync, jsxFnAsync).status, 0);
	assert.equal(audit(htmlFnAsync, jsxFnAsync.replace("Function named async test", "Other")).status, 1);
	const jsxAsyncFnAsync = `export default function Page() { return <main><p data-a={(() => { const f = () => async function async() {} / 2; const g = () => "/"; return f() > 0 ? g() : ""; })()}>Function named async test</p></main>; }`;
	assert.equal(audit(htmlFnAsync, jsxAsyncFnAsync).status, 0);
	assert.equal(audit(htmlFnAsync, jsxAsyncFnAsync.replace("Function named async test", "Other")).status, 1);
	const jsxAsyncFnAnon = `export default function Page() { return <main><p data-a={(() => { const f = () => async function() {} / 2; const g = () => "/"; return f() > 0 ? g() : ""; })()}>Function named async test</p></main>; }`;
	assert.equal(audit(htmlFnAsync, jsxAsyncFnAnon).status, 0);

	// 2. Loop-shadow detection in cancelsSchedulerHandle only matches declared bindings, not init/condition references.
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); for (let i = 0; i < id; i++) { clearTimeout(id); }`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); for (let i = id; i > 0; i--) { clearTimeout(id); }`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); for (const x of [id]) { clearTimeout(id); }`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); for (let id = 0; id < 1; id++) { clearTimeout(id); }`), 0);

	// 3. Loop-header let/const scope stays inside loop head/body; clears after the loop resolve to the outer binding.
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); { for (let id = 0; id < 1; id++) { clearTimeout(id); } clearTimeout(id); }`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); { for (let id = 0; id < 1; id++) clearTimeout(id); clearTimeout(id); }`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); { for (let id = 0; id < 1; id++) { clearTimeout(id); } }`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); { for (let id = 0; id < 1; id++) clearTimeout(id); }`), 0);

	// 4. Loop-shadowing in isBindingVisibleAt treats only loop-declared names as bindings, not condition references.
	assert.equal(run(`function draw() { ${lifeBody} } const alias = draw; document.addEventListener('DOMContentLoaded', draw); for (let i = 0; alias && i < 1; i++) { document.removeEventListener('DOMContentLoaded', alias); }`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } const alias = draw; document.addEventListener('DOMContentLoaded', draw); for (const x of [alias]) { document.removeEventListener('DOMContentLoaded', alias); }`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } const alias = draw; document.addEventListener('DOMContentLoaded', draw); for (let alias = () => {}; false; ) { document.removeEventListener('DOMContentLoaded', alias); }`), 0);

	// 5. Grouped edits under control headers require normal header evaluation (reject throwing headers, allow safe ones).
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); if (boom()) (s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); while (boom()) (s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); for (boom(); false; ) (s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); if (true) (s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); (s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 0);

	// 6. Multiline declarator commas retain timer aliases while comma expressions that change the copied value stay rejected.
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = id\n  , other = 1; clearTimeout(alias);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = (id\n  , other); clearTimeout(alias);`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = (id ?? 0\n  , other); clearTimeout(alias);`), 0);

	// 7. Fallback-alias newline scan continues when preceding operator (e.g. ||) still needs a right operand.
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = id ||\n  0 ? other : other; clearTimeout(alias);`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = id ||\n  0; clearTimeout(alias);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = id ||\n  0\nconst y = true ? 1 : 2; clearTimeout(alias);`), 1);

	// 8. Window load listener does not count as pre-DOMContentLoaded removal, while direct detach() after init & registration does.
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); detach();`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { window.removeEventListener('load', alias); } const alias = draw; window.addEventListener('load', draw); document.addEventListener('DOMContentLoaded', detach);`), 1);

	// 9. Per-path visitedFns in canSiteRunAfter / canRunBeforeDispatch does not skip later sibling calls after an earlier pre-await call.
	assert.equal(run(`function draw() { ${lifeBody} } function cancel() { document.removeEventListener('DOMContentLoaded', alias); } async function boot() { cancel(); await Promise.resolve(); cancel(); } boot(); var alias = draw; document.addEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function a() { b(); document.removeEventListener('DOMContentLoaded', alias); } function b() { a(); } const alias = draw; document.addEventListener('DOMContentLoaded', draw);`), 0);
});

test("handles synthetic dispatchEvent member calls, for-of delimiter level, parameter initializer timer scopes, safe switch clauses, ternary timer arms, reachable await ordering, member decl keywords, and pre-query direct DOM insertions", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const cardWithPrefixScript = `<div id="c1" class="diagram-card"><script>/* helper */</script><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const runPrefix = (body) => audit(`${cardWithPrefixScript}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;

	// 1. Member and computed dispatchEvent calls disable the post-dispatch load exemption while ordinary load remains exempt.
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); window.dispatchEvent(new Event('load'));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); window . dispatchEvent(new Event('load'));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); window['dispatchEvent'](new Event('load'));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); const msg = "window.dispatchEvent";`), 0);

	// 2. `of` acts as a for...of separator only at the loop header's delimiter level, not inside nested arrow bodies.
	const htmlForOf = "<main><p>For-of delimiter level test</p></main>";
	const jsxArrowBodyOf = `export default function Page() { return <main><p data-a={(() => { for (const fn = () => { const of = 1; of\nfunction f() {} /}/g.test(s); }; false; ) {} })()}>For-of delimiter level test</p></main>; }`;
	assert.equal(audit(htmlForOf, jsxArrowBodyOf).status, 0);
	assert.equal(audit(htmlForOf, jsxArrowBodyOf.replace("For-of delimiter level test", "Other")).status, 1);
	const jsxGenuineForOfFn = `export default function Page() { return <main><p data-a={(() => { for (const x of function () {} / 2) {} const g = () => "/"; return g(); })()}>For-of delimiter level test</p></main>; }`;
	assert.equal(audit(htmlForOf, jsxGenuineForOfFn).status, 0);
	assert.equal(audit(htmlForOf, jsxGenuineForOfFn.replace("For-of delimiter level test", "Other")).status, 1);
	const jsxDestructuredForOfFn = `export default function Page() { return <main><p data-a={(() => { for (const [of] of async function () {} / 2) {} const g = () => "/"; return g(); })()}>For-of delimiter level test</p></main>; }`;
	assert.equal(audit(htmlForOf, jsxDestructuredForOfFn).status, 0);

	// 3. Parameter default initializers do not shadow outer timer handles while bound parameters named `id` still shadow.
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); function stop(unused = id) { clearTimeout(id); } stop();`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const stop = (unused = id) => clearTimeout(id); stop();`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); function stop(id) { clearTimeout(id); } stop(0);`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); function stop(...id) { clearTimeout(id); } stop(0);`), 0);

	// 4. Switch-clause validation requires normal evaluation of discriminant and reachable case expressions.
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); switch (boom()) { case 1: (s.setAttribute('type', 'text/other')); break; } const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); switch (boom()) { default: (s.setAttribute('type', 'text/other')); } const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); switch (1) { case boom(): break; case 1: (s.setAttribute('type', 'text/other')); break; } const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); switch (2) { case 1: (s.setAttribute('type', 'text/other')); break; case boom(): break; } const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); switch (1) { default: (s.setAttribute('type', 'text/other')); break; case boom(): break; } const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); switch (1) { case 1: (s.setAttribute('type', 'text/other')); break; case boom(): break; } const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); switch ('a') { case 'a': (s.setAttribute('type', 'text/other')); break; } const src = s.textContent; mermaid.render('x', src);`), 0);

	// 5. Fallback-alias detection inspects ternary arm values before discarding copied timer handles.
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = id || 0 ? id : id; clearTimeout(alias);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = id ||\n  0 ? id : id; clearTimeout(alias);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = id || 0 ? id : other; clearTimeout(alias);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = (id ?? 0 ? id : id); clearTimeout(alias);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = (id || 0) ? id : id; clearTimeout(alias);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = id || 0 ? other : other; clearTimeout(alias);`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = (id || 0) ? other : other; clearTimeout(alias);`), 0);

	// 6. Await counts as ordering evidence only when control can reach both the suspension and subsequent removal/dispatch call.
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } async function boot() { await Promise.resolve(); detach(); } boot(); var alias = draw; document.addEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } async function boot() { await Promise.resolve(); detach(); } function unused() { boot(); } var alias = draw; document.addEventListener('DOMContentLoaded', draw);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } async function boot() { return; await Promise.resolve(); detach(); } boot(); var alias = draw; document.addEventListener('DOMContentLoaded', draw);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } async function boot() { await Promise.resolve(); return; detach(); } boot(); var alias = draw; document.addEventListener('DOMContentLoaded', draw);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } async function boot() { if (cond) { await Promise.resolve(); return; } detach(); } boot(); var alias = draw; document.addEventListener('DOMContentLoaded', draw);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } async function boot() { if (cond) { await Promise.resolve(); } else { detach(); } } boot(); var alias = draw; document.addEventListener('DOMContentLoaded', draw);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } async function boot() { await Promise.resolve(); detach(); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', () => { boot(); });`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } function boot() { const await = 1; detach(); } boot(); var alias = draw; document.addEventListener('DOMContentLoaded', draw);`), 0);

	// 7. Declaration-keyword scan ignores member names (including spaced dot) and $-prefixed identifiers.
	assert.equal(run(`const helper = { const() {} }; const id = setTimeout(() => { ${lifeBody} }, 0); { helper.const(id); clearTimeout(id); }`), 1);
	assert.equal(run(`const helper = { const() {} }; const id = setTimeout(() => { ${lifeBody} }, 0); { helper . const(id); clearTimeout(id); }`), 1);
	assert.equal(run(`const $const = () => {}; const id = setTimeout(() => { ${lifeBody} }, 0); { $const(id); clearTimeout(id); }`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); { const id = 0; clearTimeout(id); }`), 0);
	assert.equal(run(`const helper = { const() {} }; function draw() { ${lifeBody} } const alias = draw; document.addEventListener('DOMContentLoaded', draw); { helper.const(alias); document.removeEventListener('DOMContentLoaded', alias); }`), 1);
	assert.equal(run(`const helper = { let() {} }; const $const = () => {}; function draw() { ${lifeBody} } const alias = draw; document.addEventListener('DOMContentLoaded', draw); { helper . let(alias); $const(alias); document.removeEventListener('DOMContentLoaded', alias); }`), 1);

	// 8. Direct card-owner proof rejects pre-query DOM insertions/moves that could change the first selector match.
	assert.equal(runPrefix(`const c = document.querySelector('#c1'); const s = c.querySelector('script[type="text/plain"]'); document.body.insertAdjacentHTML('afterbegin', '<div id="c1"></div>'); const c2 = document.querySelector('#c1'); c2.querySelector('script').setAttribute('data-x', '1'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(runPrefix(`const c = document.querySelector('#c1'); const s = c.querySelector('script[type="text/plain"]'); document.body.prepend(other); const c2 = document.querySelector('#c1'); c2.querySelector('script').setAttribute('data-x', '1'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(runPrefix(`const c = document.querySelector('#c1'); const s = c.querySelector('script[type="text/plain"]'); document.body.innerHTML = '<div id="c1"></div>'; const c2 = document.querySelector('#c1'); c2.querySelector('script').setAttribute('data-x', '1'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`document.body.insertBefore(other, ref); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(runPrefix(`const c = document.querySelector('#c1'); const s = c.querySelector('script[type="text/plain"]'); document.body.insertAdjacentText('afterbegin', 'ok'); const c2 = document.querySelector('#c1'); c2.querySelector('script').setAttribute('data-x', '1'); const src = s.textContent; mermaid.render('x', src);`), 0);
});

test("handles legacy octal switch cases, grouped do-while tails, escaped dispatchEvent keys, outer grouped timer ternaries, and falsy && comma boundaries", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;
	const litBody = `mermaid.render('x', ${JSON.stringify(chart)});`;

	// 1. Legacy octal case literals do not match decimal 10 early, while decimal 10 and explicit 0o10 preserve early matches.
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); switch (10) { case 010: (s.setAttribute('type', 'text/other')); break; case boom(): break; } const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); switch (010) { case 10: (s.setAttribute('type', 'text/other')); break; case boom(): break; } const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); switch (10) { case 10: (s.setAttribute('type', 'text/other')); break; case boom(): break; } const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); switch (8) { case 0o10: (s.setAttribute('type', 'text/other')); break; case boom(): break; } const src = s.textContent; mermaid.render('x', src);`), 0);

	// 2. Grouped do-while bodies validate the trailing while condition and whole-statement completion while preserving while (false).
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); do (s.setAttribute('type', 'text/other')); while (false); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); do (s.setAttribute('type', 'text/other'))\nwhile (false); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); do (s.setAttribute('type', 'text/other')); while (boom()); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); do (s.setAttribute('type', 'text/other')); while (true); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); do (s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); do lbl: (s.setAttribute('type', 'text/other')); while (boom()); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); do do (s.setAttribute('type', 'text/other')); while (false); while (boom()); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); do (s.setAttribute('type', 'text/other')); while (false).boom(); const src = s.textContent; mermaid.render('x', src);`), 1);

	// 3. Escaped computed dispatchEvent keys disable the post-dispatch load exemption while quoted/non-property text remains ignored.
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); window['dispatch\\u0045vent'](new Event('load'));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); window["dispatch\\x45vent"](new Event('load'));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); window[\`dispatch\\u0045vent\`](new Event('load'));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); window?.['dispatch\\u0045vent'](new Event('load'));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); const msg = "window['dispatch\\\\u0045vent']";`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); const names = ['dispatch\\u0045vent'];`), 0);

	// 4. Outer conditional over grouped fallback initializer traces outer arms from the full initializer.
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = ((id ?? 0) ? other : other); clearTimeout(alias);`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = ((id ?? 0 ? id : id) ? other : other); clearTimeout(alias);`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = (id ?? 0 ? id : id) ? other : other; clearTimeout(alias);`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = ((id ?? 0) ? id : other); clearTimeout(alias);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = (id ?? 0 ? other : other) ? id : id; clearTimeout(alias);`), 1);

	// 5. Falsy && reachability stops before enclosing comma/||/?:/newline boundaries while still skipping its own RHS operand.
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); false && noop(), document.removeEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); false && noop(),document.removeEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); false && noop() || document.removeEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); false && noop()\ndocument.removeEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); false && document.removeEventListener('DOMContentLoaded', draw);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); false && (noop(), document.removeEventListener('DOMContentLoaded', draw));`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); noop(), false && document.removeEventListener('DOMContentLoaded', draw);`), 0);

	// 6. Shared expression-arrow scan keeps timer-handle and binding-visibility scoping consistent across ASI boundaries.
	assert.equal(run(`const id = setTimeout(() => { ${litBody} }, 0); const f = id => clearTimeout(id);`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${litBody} }, 0); const f = id => id\nclearTimeout(id);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${litBody} }, 0); const f = id => noop\n  .bind(null, clearTimeout(id));`), 0);
});

test("handles of receiver vs for-of, for-of LHS position, do-while loop-head scope, Unicode identifiers, named fn expr scopes, unbraced loop exclusivity, grouped else headers, and text-only appends", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const cardWithPrefixScript = `<div id="c1" class="diagram-card"><script>/* helper */</script><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const runPrefix = (body) => audit(`${cardWithPrefixScript}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;

	// 1. Computed property-access check recognizes identifier `of` as receiver while distinguishing `for...of` separator and ignoring array literals.
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); const of = window; of['dispatch\\u0045vent'](new Event('load'));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); const of = window; for (const x of of['dispatch\\u0045vent'](new Event('load'))) {}`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); for (const x of ['dispatch\\u0045vent']) {}`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); const names = ['dispatch\\u0045vent'];`), 0);

	// 2. Scanner requires valid LHS position for `of` separator so `of + of` leaves the second `of` as an operand while genuine `for...of` preserves regex and function-expression operands.
	const htmlForOfLhs = "<main><p>For-of LHS operand test</p></main>";
	const jsxOfPlusOf = `export default function Page() { return <main><p data-a={(() => { const of = 2; for (of + of / 2; false; ) {} const s = "/"; return s; })()}>For-of LHS operand test</p></main>; }`;
	assert.equal(audit(htmlForOfLhs, jsxOfPlusOf).status, 0);
	assert.equal(audit(htmlForOfLhs, jsxOfPlusOf.replace("For-of LHS operand test", "Other")).status, 1);
	const jsxOfPlusOfFn = `export default function Page() { return <main><p data-a={(() => { const of = 2; for (of + of / 2; false; ) { function f() {} /}/g.test(""); } })()}>For-of LHS operand test</p></main>; }`;
	assert.equal(audit(htmlForOfLhs, jsxOfPlusOfFn).status, 0);
	assert.equal(audit(htmlForOfLhs, jsxOfPlusOfFn.replace("For-of LHS operand test", "Other")).status, 1);
	const jsxGenuineForOfRegex = `export default function Page() { return <main><p data-a={(() => { for (const number of [/}/g]) {} })()}>For-of LHS operand test</p></main>; }`;
	assert.equal(audit(htmlForOfLhs, jsxGenuineForOfRegex).status, 0);
	assert.equal(audit(htmlForOfLhs, jsxGenuineForOfRegex.replace("For-of LHS operand test", "Other")).status, 1);
	const jsxGenuineForOfDirectRegex = `export default function Page() { return <main><p data-a={(() => { for (const number of /}/g) {} })()}>For-of LHS operand test</p></main>; }`;
	assert.equal(audit(htmlForOfLhs, jsxGenuineForOfDirectRegex).status, 0);
	assert.equal(audit(htmlForOfLhs, jsxGenuineForOfDirectRegex.replace("For-of LHS operand test", "Other")).status, 1);
	const jsxGenuineForOfFnExpr = `export default function Page() { return <main><p data-a={(() => { for (const x of function () {} / 2) {} const g = () => "/"; return g(); })()}>For-of LHS operand test</p></main>; }`;
	assert.equal(audit(htmlForOfLhs, jsxGenuineForOfFnExpr).status, 0);
	assert.equal(audit(htmlForOfLhs, jsxGenuineForOfFnExpr.replace("For-of LHS operand test", "Other")).status, 1);

	// 3. `for` body-end scan includes a `do...while` body's trailing `while` condition while keeping post-loop clears bound to outer timers.
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); for (let id = 0; id < 1; id++) do { } while (clearTimeout(id));`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); for (let id = 0; id < 1; id++) do noop(); while (clearTimeout(id));`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); for (let id = 0; id < 1; id++) do { } while (clearTimeout(id)); clearTimeout(id);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); for (let id = 0; id < 1; id++) do { } while (false)\nclearTimeout(id);`), 1);

	// 4. `collectDeclaredBindings` consumes full Unicode identifiers so `idé` does not shadow `id` while exact `id` still shadows.
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); { const idé = 0; clearTimeout(id); }`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); { const éid = 0; clearTimeout(id); }`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); { const { a: idé } = { a: 0 }; clearTimeout(id); }`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); { const id = 0; clearTimeout(id); }`), 0);

	// 5. Named function expressions scope their name inside the expression rather than hiding outer timer handles, while parameters named `id` still shadow.
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); function run() { const fn = function id() {}; clearTimeout(id); } run();`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); { const fn = function id() {}; clearTimeout(id); }`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); function run() { const fn = function id() { clearTimeout(id); }; } run();`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); function run() { const fn = function helper(id) { clearTimeout(id); }; } run();`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); function run() { function id() {} clearTimeout(id); } run();`), 0);

	// 6. Branch-exclusivity check accounts for unbraced loop extents while preserving mutual exclusivity outside loops.
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } async function boot() { for (let i = 0; i < 2; i++) if (i === 0) { await Promise.resolve(); } else { detach(); } } boot(); var alias = draw; document.addEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } async function boot() { let i = 0; while (i < 2) if (i++ === 0) { await Promise.resolve(); } else { detach(); } } boot(); var alias = draw; document.addEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } async function boot() { let i = 0; do if (i++ === 0) { await Promise.resolve(); } else { detach(); } while (i < 2); } boot(); var alias = draw; document.addEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } async function boot() { do step(); while (false)\nif (cond) { await Promise.resolve(); } else { detach(); } } boot(); var alias = draw; document.addEventListener('DOMContentLoaded', draw);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } async function boot() { if (cond) { await Promise.resolve(); } else { detach(); } } boot(); var alias = draw; document.addEventListener('DOMContentLoaded', draw);`), 0);

	// 7. Grouped `else` resolves its matching `if` and validates the header for normal evaluation.
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); if (boom()) {} else (s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); if (boom()) noop(); else (s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); if (boom()) {} else if (false) {} else (s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); if (boom()) {} else if (true) (s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); if (false) {} else (s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); if (false) noop(); else (s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 0);

	// 8. Text-only appends do not invalidate a single-card query proof while element/unknown appends remain blocked.
	assert.equal(run(`document.body.append('note'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(runPrefix(`const c = document.querySelector('#c1'); const s = c.querySelector('script[type="text/plain"]'); document.body.append('note', "more"); const c2 = document.querySelector('#c1'); c2.querySelector('script').setAttribute('data-x', '1'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`document.body.append(other); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`document.body.append('note', other); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`document.body.replaceChildren('note'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
});

test("handles for-of member receivers, parenthesized dispatchEvent keys, unbraced falsy if boundaries, uninitialized decl grouped calls, and strict block function scopes", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const runModule = (body) => audit(`${card}<script type="module">${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;
	const litBody = `mermaid.render('x', ${JSON.stringify(chart)});`;

	// 1. Scanner treats completed member access on literal/keyword receivers as valid for-of LHS while rejecting binary-op headers.
	const htmlForOfMember = "<main><p>For-of member receiver test</p></main>";
	for (const lhs of [
		`"a".x`,
		`"a"[0]`,
		"`a`.x",
		`true.x`,
		`null[0]`,
		`/a/.lastIndex`,
		`1..x`,
		`0[0]`,
		`this.x`,
		`function(){}.x`,
		`class{}.x`,
		`new Foo().x`,
	]) {
		const jsx = `export default function Page() { return <main><p data-a={(() => { for (${lhs} of /}/g) {} })() || 2 > 1}>For-of member receiver test</p></main>; }`;
		assert.equal(audit(htmlForOfMember, jsx).status, 0, `expected 0 for ${lhs}`);
		assert.equal(audit(htmlForOfMember, jsx.replace("For-of member receiver test", "Other")).status, 1, `expected mismatch 1 for ${lhs}`);
	}
	for (const head of [
		`of + of / 2; false; `,
		`"a" + of / 2; false; `,
		`of + "a".x / 2; false; `,
		`typeof "a".x / 2; false; `,
	]) {
		const jsx = `export default function Page() { return <main><p data-a={(() => { const of = 2; for (${head}) {} const s = "/"; return s; })()}>For-of member receiver test</p></main>; }`;
		assert.equal(audit(htmlForOfMember, jsx).status, 0, `expected 0 for ${head}`);
		assert.equal(audit(htmlForOfMember, jsx.replace("For-of member receiver test", "Other")).status, 1, `expected mismatch 1 for ${head}`);
	}
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); for ("a".x of ['dispatch\\u0045vent']) {}`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); const of = window; for (of + of['dispatch\\u0045vent']; false; ) {}`), 1);

	// 2. Computed-property key scan unwraps balanced parentheses around static keys while keeping array literals excluded.
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); window[('dispatchEvent')](new Event('load'));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); window[(('dispatch\\u0045vent'))](new Event('load'));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); window[("dispatch\\x45vent")](new Event('load'));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); window[(\`dispatch\\u0045vent\`)](new Event('load'));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); window?.[('dispatchEvent')](new Event('load'));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); const names = [('dispatchEvent')];`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); for (const x of [('dispatchEvent')]) {}`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); const msg = "window[('dispatchEvent')]";`), 0);

	// 3. Unbraced falsy if/while/for prefix scan marks a removal unreachable only when inside the falsy body.
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); if (false) noop()\ndocument.removeEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); if (false)\n  noop()\ndocument.removeEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); if (false) noop()\nelse document.removeEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); while (false) noop()\ndocument.removeEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); for (let i = 0; false; i++) noop()\ndocument.removeEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); if (false) if (cond) noop()\ndocument.removeEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); if (false) document.removeEventListener('DOMContentLoaded', draw);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); if (false)\n  document.removeEventListener('DOMContentLoaded', draw);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); if (false) noop(),\n  document.removeEventListener('DOMContentLoaded', draw);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); if (false) noop()\nif (false) document.removeEventListener('DOMContentLoaded', draw);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); if (false) noop()\nelse if (false) document.removeEventListener('DOMContentLoaded', draw);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); while (false) document.removeEventListener('DOMContentLoaded', draw);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); for (let i = 0; false; i++) document.removeEventListener('DOMContentLoaded', draw);`), 0);

	// 4. Standalone grouped-call check accepts newline after uninitialized declarations and rejects initialized declarations.
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); let unused\n(s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); var unused\n(s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); let a, b\n(s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); let a = 1, b\n(s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`function noop() {} const c = document.querySelector('#c1'); const s = c.querySelector('script'); noop()\nlet unused\n(s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); const unused = 1\n(s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); let unused = 1\n(s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); var unused = foo\n(s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); let a, b = 1\n(s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); let\n(s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); let unused (s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const c = document.querySelector('#c1'); const s = c.querySelector('script'); let x = 1\nfoo(), b\n(s.setAttribute('type', 'text/other')); const src = s.textContent; mermaid.render('x', src);`), 1);

	// 5. Block-level function declarations stay block-scoped in strict code while preserving sloppy promotion and direct-function shadowing.
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); function run() { "use strict"; { function id() {} } clearTimeout(id); } run();`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); function run() { 'other'; 'use strict'; { function id() {} } clearTimeout(id); } run();`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); function outer() { 'use strict'; function run() { { function id() {} } clearTimeout(id); } run(); } outer();`), 1);
	assert.equal(run(`"use strict"; const id = setTimeout(() => { ${lifeBody} }, 0); function run() { { function id() {} } clearTimeout(id); } run();`), 1);
	assert.equal(runModule(`const id = setTimeout(() => { ${lifeBody} }, 0); function run() { { function id() {} } clearTimeout(id); } run();`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${litBody} }, 0); class Runner { run() { { function id() {} } clearTimeout(id); } } new Runner().run();`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${litBody} }, 0); class Runner { static { { function id() {} } clearTimeout(id); } }`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); function run() { "use strict"; function id() {} clearTimeout(id); } run();`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); function run() { "use strict"; { function id() {} clearTimeout(id); } } run();`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${litBody} }, 0); class Runner { run() { function id() {} clearTimeout(id); } } new Runner().run();`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${litBody} }, 0); class Runner { static { function id() {} clearTimeout(id); } }`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${litBody} }, 0); const o = { run() { "use strict"; { function id() {} } clearTimeout(id); } }; o.run();`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${litBody} }, 0); const o = { run() { "use strict"; function id() {} clearTimeout(id); } }; o.run();`), 0);
	assert.equal(runModule(`const id = setTimeout(() => { ${lifeBody} }, 0); function run() { function id() {} clearTimeout(id); } run();`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); function run() { { function id() {} } clearTimeout(id); } run();`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); function run() { noop(); "use strict"; { function id() {} } clearTimeout(id); } run();`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); function run() { ("use strict"); { function id() {} } clearTimeout(id); } run();`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); function strictOther() { "use strict"; } function run() { { function id() {} } clearTimeout(id); } run();`), 0);
});

test("handles let[id] member reads, untracked-condition timer ternaries, private member for-of targets, fresh empty direct insertions, and dynamic computed dispatchEvent calls", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;
	const litBody = `mermaid.render('x', ${JSON.stringify(chart)});`;

	// 1. Line 352: `let [` is a binding pattern only in declaration positions, not for member reads like `let[id]`.
	assert.equal(run(`var let = {}; const id = setTimeout(() => { ${lifeBody} }, 0); { const v = let[id]; clearTimeout(id); }`), 1);
	assert.equal(run(`var let = {}; const id = setTimeout(() => { ${lifeBody} }, 0); { function use(x) {} use(let[id]); clearTimeout(id); }`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); var let = { [id]: true }; for (var i = 0; let[id] && i < 1; i++) { clearTimeout(id); }`), 1);
	assert.equal(run(`var let = {}; const id = setTimeout(() => { ${lifeBody} }, 0); { const o = { k: let[id] }; clearTimeout(id); }`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); { const [id] = [0]; clearTimeout(id); }`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); { let [id] = [0]; clearTimeout(id); }`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); for (let [id] of [[0]]) { clearTimeout(id); }`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); switch (0) { case 0: let [id] = [0]; clearTimeout(id); }`), 0);

	// 2. Line 952: Ternary arms are inspected even when the condition is untracked while unrelated arms stay unaliased.
	assert.equal(run(`const cond = true; const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = cond ? id : other; clearTimeout(alias);`), 1);
	assert.equal(run(`const cond = false; const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = cond ? other : id; clearTimeout(alias);`), 1);
	assert.equal(run(`const cond = true; const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = !cond ? other : id; clearTimeout(alias);`), 1);
	assert.equal(run(`const cond = true; const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = (cond ? id : other); clearTimeout(alias);`), 1);
	assert.equal(run(`const cond = true; const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const other2 = setTimeout(() => {}, 0); const alias = cond ? other : other2; clearTimeout(alias);`), 0);
	assert.equal(run(`const cond = true; const id = setTimeout(() => { ${litBody} }, 0); const other = setTimeout(() => {}, 0); const alias = () => cond ? id : other; clearTimeout(alias);`), 0);

	// 3. Line 1599: Private member access `.#slot` keeps `this.#slot` eligible as a for...of assignment target while preserving binary division.
	const htmlPrivForOf = "<main><p>Private member for-of test</p></main>";
	const jsxThisPriv = `export default function Page() { return <main><p data-a={(() => { class C { #slot; m() { for (this.#slot of /}/g) {} } } return new C(); })() || 2 > 1}>Private member for-of test</p></main>; }`;
	assert.equal(audit(htmlPrivForOf, jsxThisPriv).status, 0);
	assert.equal(audit(htmlPrivForOf, jsxThisPriv.replace("Private member for-of test", "Other")).status, 1);
	const jsxObjPriv = `export default function Page() { return <main><p data-a={(() => { class C { #slot; m(o) { for (o.#slot of /}/g) {} } } return new C(); })() || 2 > 1}>Private member for-of test</p></main>; }`;
	assert.equal(audit(htmlPrivForOf, jsxObjPriv).status, 0);
	assert.equal(audit(htmlPrivForOf, jsxObjPriv.replace("Private member for-of test", "Other")).status, 1);
	const jsxPrivBin = `export default function Page() { return <main><p data-a={(() => { class C { #slot; m() { const of = 2; for (of + of / 2; false; ) {} for (this.#slot + of / 2; false; ) {} return "/"; } } return new C().m(); })()}>Private member for-of test</p></main>; }`;
	assert.equal(audit(htmlPrivForOf, jsxPrivBin).status, 0);
	assert.equal(audit(htmlPrivForOf, jsxPrivBin.replace("Private member for-of test", "Other")).status, 1);
	assert.equal(run(`function draw() { ${litBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); class C { #slot; m() { for (this.#slot of ['dispatch\\u0045vent']) {} } }`), 0);

	// 4. Line 3624: Direct card queries allow prior insertions of freshly created, empty non-matching elements while rejecting competing or unknown nodes.
	assert.equal(run(`const note = document.createElement('span'); document.body.prepend(note); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const note = document.createElement('span'); document.body.append('label', note); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const note = document.createElement('span'); document.body.appendChild(note); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const note = document.createElement('span'); document.body.insertBefore(note, document.body.firstChild); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const note = document.createElement('span'); document.body.insertAdjacentElement('afterbegin', note); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`document.body.appendChild(document.createElement('span')); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const div = document.createElement('div'); document.body.prepend(div); const c = document.querySelector('div'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const note = document.createElement('span'); note.id = 'c1'; document.body.prepend(note); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const note = document.createElement('span'); note.innerHTML = '<div id="c1"></div>'; document.body.prepend(note); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const note = document.createElement('span'); mutate(note); document.body.prepend(note); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`document.body.appendChild(other); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);

	// 5. Line 5657: Computed property keys resolving to dispatchEvent and dynamic computed calls withhold the load exemption while ordinary load registrations remain eligible.
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); window['dispatch' + 'Event'](new Event('load'));`), 1);
	const tplDispatch = `window[\`dispatch\${'Event'}\`](new Event('load'));`;
	const tplUnrelated = `window[\`scroll\${'To'}\`](0, 0);`;
	const tplDispatchPairs = collectBracketPairsWithPrevToken(blankNonCodeText(tplDispatch, false));
	const tplUnrelatedPairs = collectBracketPairsWithPrevToken(blankNonCodeText(tplUnrelated, false));
	assert.equal(tplDispatchPairs.length, 1);
	assert.equal(tplDispatchPairs[0].prevType, "ident");
	assert.equal(tplUnrelatedPairs.length, 1);
	assert.equal(tplUnrelatedPairs[0].prevType, "ident");
	assert.equal(hasSyntheticDispatchInScript(tplDispatch), true);
	assert.equal(hasSyntheticDispatchInScript(tplUnrelated), false);
	// CLI conservatively rejects renderer scopes containing template interpolations regardless of key.
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); ${tplDispatch}`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); ${tplUnrelated}`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); const key = 'dispatchEvent'; window[key](new Event('load'));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); window[getKey()](new Event('load'));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); const key = 'dispatch' + 'Event'; const fn = window[key]; fn.call(window, new Event('load'));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); window['scrollTo'](0, 0);`), 0);
});

test("handles multiline declaration continuations, bare return ASI boundaries, conditional arrow arms, no-op logger writes, insertAdjacentElement positions, and hoisted callable execution order", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;
	const litBody = `mermaid.render('x', ${JSON.stringify(chart)});`;

	// 1. Line 293: Multiline continued initializers keep scanning subsequent declarators like their single-line form.
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); { const a = 1 + 2, id = 0; clearTimeout(id); }`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); { const a = 1\n  + 2, id = 0; clearTimeout(id); }`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); { const a = 1 +\n  2, id = 0; clearTimeout(id); }`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); { const o = { x: 1 }; const a = o\n  .x, id = 0; clearTimeout(id); }`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); { let a\n  = 1, id = 0; clearTimeout(id); }`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); { const a = 1\nclearTimeout(id); }`), 1);

	// 2. Line 653: Bare `return` ends at a line break before continuation tokens, while same-line return operands continue.
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); function run() { if (false) return\n(document.removeEventListener('DOMContentLoaded', draw)); } run();`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); function run() { if (false) return\n[document.removeEventListener('DOMContentLoaded', draw)]; } run();`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); function run() { if (false) return\n+document.removeEventListener('DOMContentLoaded', draw); } run();`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); function run() { if (false) return 1\n  + document.removeEventListener('DOMContentLoaded', draw); } run();`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); function run() { if (false) return fn\n  (document.removeEventListener('DOMContentLoaded', draw)); } run();`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); function run() { if (false) return (document.removeEventListener('DOMContentLoaded', draw)); } run();`), 0);

	// 3. Line 1005: Distinguish top-level arrow initializers from arrows inside conditional arms.
	assert.equal(run(`const cond = true; const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = cond ? id : () => other; clearTimeout(alias);`), 1);
	assert.equal(run(`const cond = false; const id = setTimeout(() => { ${lifeBody} }, 0); const other = setTimeout(() => {}, 0); const alias = cond ? () => other : id; clearTimeout(alias);`), 1);
	assert.equal(run(`const cond = false; const id = setTimeout(() => { ${lifeBody} }, 0); const alias = cond ? x => x : id; clearTimeout(alias);`), 1);
	assert.equal(run(`const cond = true; const id = setTimeout(() => { ${litBody} }, 0); const other = setTimeout(() => {}, 0); const alias = () => cond ? id : other; clearTimeout(alias);`), 0);
	assert.equal(run(`const cond = true; const id = setTimeout(() => { ${litBody} }, 0); const other = setTimeout(() => {}, 0); const alias = x => cond ? id : other; clearTimeout(alias);`), 0);
	assert.equal(run(`const cond = true; const id = setTimeout(() => { ${litBody} }, 0); const other = setTimeout(() => {}, 0); const alias = async () => cond ? id : other; clearTimeout(alias);`), 0);
	assert.equal(run(`const cond = true; const id = setTimeout(() => { ${litBody} }, 0); const other = setTimeout(() => {}, 0); const alias = cond ? () => id : other; clearTimeout(alias);`), 0);

	// 4. Line 3677: Known no-op logger `.write()` does not block direct card queries, while DOM writes and unresolved receivers do.
	assert.equal(run(`const logger = { write() {} }; logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const logger = { write: () => {} }; logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const logger = { write: function () { return; }, writeln() {} }; logger.writeln('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const noop = () => {}; const logger = { write: noop }; logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`document.write('<div id="c1"></div>'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const doc = document; doc.write('<div id="c1"></div>'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const logger = getLogger(); logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const logger = { write() {} }; logger.write = s => document.write(s); logger.write('<div id="c1"></div>'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const logger = { write() {} }; mutate(logger); logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const logger = { write() {} }; logger.writeln('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);

	// 5. Line 3790: `insertAdjacentElement` exemption requires both a proven valid position and a fresh non-matching element.
	assert.equal(run(`const note = document.createElement('span'); document.body.insertAdjacentElement('afterbegin', note); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const note = document.createElement('span'); document.body.insertAdjacentElement('BEFOREEND', note); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const pos = 'afterend'; const note = document.createElement('span'); document.body.insertAdjacentElement(pos, note); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const note = document.createElement('span'); document.body.insertAdjacentElement('invalid', note); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const note = document.createElement('span'); document.body.insertAdjacentElement(pos, note); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const note = document.createElement('span'); document.body.insertAdjacentElement(getPos(), note); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);

	// 6. Line 6145: References inside callables follow execution order rather than hoisted declaration position.
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); detach(); var alias = draw; function detach() { document.removeEventListener('DOMContentLoaded', alias); }`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); var alias = draw; detach(); function detach() { document.removeEventListener('DOMContentLoaded', alias); }`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); detach(); var alias = draw; detach(); function detach() { document.removeEventListener('DOMContentLoaded', alias); }`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); function detach() { document.removeEventListener('DOMContentLoaded', alias); } var alias = draw; detach();`), 1);
});

test("handles U+2028/U+2029 and break/continue ASI boundaries, safe noop write args, insertBefore refs, bounded computed dispatchEvent bindings, and named fn expr visibility", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;

	// 1. Line 657: Statement-boundary scan recognizes CR, LF, U+2028, and U+2029 line terminators.
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); if (false) noop()\rdocument.removeEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); if (false) noop()\u2028document.removeEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); if (false) noop()\u2029document.removeEventListener('DOMContentLoaded', draw);`), 1);
	assert.equal(run(`function noop() {} const id = setTimeout(() => { ${lifeBody} }, 0); for (let id = 0; id < 1; id++) noop()\u2028clearTimeout(id);`), 1);
	assert.equal(run(`function noop() {} const id = setTimeout(() => { ${lifeBody} }, 0); for (let id = 0; id < 1; id++) noop()\u2029clearTimeout(id);`), 1);
	assert.equal(run(`function noop() {} const id = setTimeout(() => { ${lifeBody} }, 0); for (let id = 0; id < 1; id++) noop()\u2028noop();`), 0);

	// 2. Line 659: Bare break/continue ends at line terminators before checking expression continuations.
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); for (let id = 0; id < 1; id++) break\n(clearTimeout(id));`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); for (let id = 0; id < 1; id++) continue\n(clearTimeout(id));`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); for (let id = 0; id < 1; id++) break\u2028(clearTimeout(id));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); while (false) break\n(document.removeEventListener('DOMContentLoaded', draw));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); while (false) continue\n(document.removeEventListener('DOMContentLoaded', draw));`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); for (let id = 0; id < 1; id++) noop\n(clearTimeout(id));`), 0);

	// 3. Line 3997: No-op write exemption requires arguments proven safe to evaluate.
	assert.equal(run(`const logger = { write() {} }; logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const logger = { write() {} }; logger.write('ready', 1, true, null); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const logger = { write() {} }; const msg = 'ready'; logger.write(msg); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const logger = { write() {} }; logger.write(missingArgument); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const logger = { write() {} }; logger.write('ready', missingArgument); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const logger = { write() {} }; logger.write(document.write('<div id="c1"></div>')); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const logger = { write() {} }; logger.write(getMsg()); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);

	// 4. Line 4088: insertBefore exemption validates insertion reference is null or a child of the receiver.
	assert.equal(run(`const note = document.createElement('span'); document.body.insertBefore(note, document.body.firstChild); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const note = document.createElement('span'); document.body.insertBefore(note, null); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const note = document.createElement('span'); const ref = null; document.body.insertBefore(note, ref); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const body = document.body; const note = document.createElement('span'); body.insertBefore(note, body.lastChild); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	const runWithHeadChild = (body) =>
		audit(`<!doctype html><html><head><meta charset="utf-8"></head><body>${card}<script>${body}</script></body></html>`, page).status;
	assert.equal(runWithHeadChild(`const note = document.createElement('span'); document.body.insertBefore(note, document.head.firstChild); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const note = document.createElement('span'); document.body.insertBefore(note, document.body); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const note = document.createElement('span'); document.body.insertBefore(note, missingRef); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const note = document.createElement('span'); document.body.insertBefore(note, getRef()); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const note = document.createElement('span'); document.body.insertBefore(note); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);

	// 5. Line 6192: Computed-dispatch detection resolves proven string bindings before concatenating keys and recognizes semicolon-terminated accesses.
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); const a = 'dispatch'; const b = 'Event'; const fn = window[a + b]; fn.call(window, new Event('load'));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); const a = 'dispatch'; const fn = window[\`\${a}Event\`]; fn.call(window, new Event('load'));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); const a = 'dis'; const b = 'patch'; const k = a + b + 'Event'; const fn = window[k]; fn.call(window, new Event('load'));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); const fn = window[getKey()]; fn.call(window, new Event('load'));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); window['scrollTo'](0, 0);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); const a = 'scroll'; const b = 'To'; const fn = window[a + b];`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); const a = 'scroll'; const b = 'To'; window[a + b](0, 0);`), 0);
	const nestedBrackets = `${"[".repeat(2000)}${"]".repeat(2000)}`;
	const tNested = Date.now();
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); const nested = ${nestedBrackets};`), 0);
	assert.ok(Date.now() - tNested < 5000, "nested-bracket array initializer must stay bounded in one pass");

	// 6. Lines 6176-6195: Repeated assignment resolution in computed-key lookup is bounded and withholds load exemption when exhausted.
	const dagChain = ["let x0 = 'a';", ...Array.from({ length: 24 }, (_, idx) => `let x${idx + 1} = x${idx} + x${idx};`)].join(" ");
	const t0 = Date.now();
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); ${dagChain} window[x24](new Event('load'));`), 1);
	assert.ok(Date.now() - t0 < 5000, "DAG computed-key lookup must stay bounded");
	const branchingChain = ["let y0 = 'a'; y0 = 'b';", ...Array.from({ length: 8 }, (_, idx) => `let y${idx + 1} = y${idx} + y${idx};`)].join(" ");
	const t1 = Date.now();
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); ${branchingChain} const fn = obj[y8];`), 1);
	assert.ok(Date.now() - t1 < 5000, "exhausted computed-key search must stay bounded and withhold load exemption");

	// 7. Lines 6566-6570: Visibility scan distinguishes function declarations from named function expressions.
	assert.equal(run(`function draw() { ${lifeBody} } const c = draw; const unused = function c() {}; document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', c);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } const c = draw; const unused = async function c() {}; document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', c);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } const c = draw; document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', c);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } const c = draw; document.addEventListener('DOMContentLoaded', draw); const unused = function c() { document.removeEventListener('DOMContentLoaded', c); }; unused();`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } const c = draw; document.addEventListener('DOMContentLoaded', draw); function inner() { function c() {} document.removeEventListener('DOMContentLoaded', c); } inner();`), 0);
});

test("handles debugger ASI boundaries, proven timer handles on ||, detached-receiver DOM writes, unreachable callback alias initializers, and bounded one-pass bracket discovery", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;
	const litBody = `mermaid.render('x', ${JSON.stringify(chart)});`;

	// 1. Line 660: Bare `debugger` ends at line terminators before checking expression continuations.
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); for (let id = 0; id < 1; id++) debugger\n(clearTimeout(id));`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); for (let id = 0; id < 1; id++) debugger\r(clearTimeout(id));`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); for (let id = 0; id < 1; id++) debugger\u2028(clearTimeout(id));`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); for (let id = 0; id < 1; id++) debugger\u2029(clearTimeout(id));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); while (false) debugger\n(document.removeEventListener('DOMContentLoaded', draw));`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); if (false) debugger\n(document.removeEventListener('DOMContentLoaded', draw));`), 1);
	assert.equal(run(`function debuggerFn() {} const id = setTimeout(() => { ${lifeBody} }, 0); for (let id = 0; id < 1; id++) debuggerFn\n(clearTimeout(id));`), 0);

	// 2. Line 1053: Proven timer handle on the left of `||` uses only the left operand while unknown lefts inspect both and `id || 0` remains cancellable.
	assert.equal(run(`const other = setTimeout(() => {}, 0); const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);
	assert.equal(run(`const other = setTimeout(() => {}, 0); const other2 = other; const id = setTimeout(() => { ${litBody} }, 0); const alias = other2 || id; clearTimeout(alias);`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${litBody} }, 0); const alias = setTimeout(() => {}, 0) || id; clearTimeout(alias);`), 0);
	assert.equal(run(`const other = setTimeout(() => {}, 0); const id = setTimeout(() => { ${litBody} }, 0); const alias = other ?? id; clearTimeout(alias);`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); const alias = id || 0; clearTimeout(alias);`), 1);
	assert.equal(run(`const other = setTimeout(() => {}, 0); const id = setTimeout(() => { ${lifeBody} }, 0); const alias = id || other; clearTimeout(alias);`), 1);
	assert.equal(run(`const unknown = Number(0); const id = setTimeout(() => { ${lifeBody} }, 0); const alias = unknown || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); other = 0; const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`const cond = Boolean(0); let other; if (cond) other = setTimeout(() => {}, 0); const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`const cond = Boolean(0); const other = setTimeout(() => {}, 0); const id = setTimeout(() => { ${lifeBody} }, 0); const alias = cond && other || id; clearTimeout(alias);`), 1);

	// 3. Line 4203: DOM writes are allowed when the receiver is proven detached and unable to reach the document before queryAt, while document.body and unresolved receivers stay blocking.
	assert.equal(run(`const scratch = document.createElement('div'); scratch.innerHTML = '<div id="c1"></div>'; const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const scratch = document.createElement('div'); const alias = scratch; alias.innerHTML = '<div id="c1"></div>'; const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const scratch = document.createElement('div'); scratch.insertAdjacentHTML('beforeend', '<div id="c1"></div>'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const scratch = document.createElement('div'); scratch.innerHTML = '<div id="c1"></div>'; const c = document.querySelector('#c1'); document.body.appendChild(scratch); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const scratch = document.createElement('div'); const child = document.createElement('div'); scratch.appendChild(child); const c = document.querySelector('div'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const scratch = document.createElement('div'); scratch.innerHTML = '<div id="c1"></div>'; document.body.appendChild(scratch); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const scratch = document.createElement('div'); scratch.innerHTML = '<div id="c1"></div>'; attach(scratch); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const scratch = document.createElement('div'); const alias = scratch; alias.innerHTML = '<div id="c1"></div>'; attach(scratch); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const scratch = document.createElement('div'); scratch.innerHTML = getHtml(); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const scratch = document.createElement('div'); scratch.insertAdjacentHTML('beforebegin', '<div id="c1"></div>'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const scratch = document.createElement('div'); scratch.appendChild(other); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`document.body.innerHTML = '<div id="c1"></div>'; const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const body = document.body; body.innerHTML = '<div id="c1"></div>'; const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`box.innerHTML = '<div id="c1"></div>'; const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);

	// 4. Line 6531: One-pass bracket discovery handles template interpolations and continues withholding load exemption on budget exhaustion.
	const interpDispatch = `const a = 'dispatch'; const b = 'Event'; const s = \`x\${window[a + b](new Event('load'))}\`;`;
	const interpUnrelated = `const a = 'scroll'; const b = 'To'; const s = \`x\${window[a + b](0, 0)}\`;`;
	const interpDispatchPairs = collectBracketPairsWithPrevToken(blankNonCodeText(interpDispatch, false));
	const interpUnrelatedPairs = collectBracketPairsWithPrevToken(blankNonCodeText(interpUnrelated, false));
	assert.equal(interpDispatchPairs.length, 1);
	assert.equal(interpDispatchPairs[0].prevType, "ident");
	assert.equal(interpUnrelatedPairs.length, 1);
	assert.equal(interpUnrelatedPairs[0].prevType, "ident");
	assert.equal(hasSyntheticDispatchInScript(interpDispatch), true);
	assert.equal(hasSyntheticDispatchInScript(interpUnrelated), false);
	// CLI conservatively rejects interpolated renderer scopes as unresolved.
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); ${interpDispatch}`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); ${interpUnrelated}`), 1);
	const manyPropBrackets = Array.from({ length: 1200 }, () => "o[0];").join(" ");
	assert.equal(run(`function draw() { ${lifeBody} } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach); const o = {}; ${manyPropBrackets}`), 1);

	// 5. Line 6754: canSiteRunAfter excludes provably unreachable callback alias initializers while preserving reachable ones.
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); if (false) var alias = draw; document.removeEventListener('DOMContentLoaded', alias);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); if (false) { var alias = draw; } document.removeEventListener('DOMContentLoaded', alias);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); while (false) { var alias = draw; } document.removeEventListener('DOMContentLoaded', alias);`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); function init() { async function detach() { await Promise.resolve(); document.removeEventListener('DOMContentLoaded', alias); } detach(); return; var alias = draw; } init();`), 0);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); if (cond) { var alias = draw; } else { document.removeEventListener('DOMContentLoaded', alias); }`), 0);
	assert.equal(run(`const cond = true; function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); if (cond) var alias = draw; document.removeEventListener('DOMContentLoaded', alias);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); var alias = draw; document.removeEventListener('DOMContentLoaded', alias);`), 1);
	assert.equal(run(`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); function init() { async function detach() { await Promise.resolve(); document.removeEventListener('DOMContentLoaded', alias); } detach(); var alias = draw; } init();`), 1);
});

test("handles U+2028/U+2029 arrow boundaries, strict-directive comment terminators, grouped reassignment targets, leading-decimal numeric tokens, and comma-separated object initializers", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;
	const litBody = `mermaid.render('x', ${JSON.stringify(chart)});`;

	// 1. Line 534: Expression-bodied arrow ends on U+2028/U+2029 while preserving next-line .bind(...) continuations.
	assert.equal(run(`const id = setTimeout(() => { ${litBody} }, 0); const f = id => foo()\u2028clearTimeout(id);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${litBody} }, 0); const f = id => foo()\u2029clearTimeout(id);`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${litBody} }, 0); const f = id => foo()\u2028void 0;`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${litBody} }, 0); const f = id => fn\n.bind(null, clearTimeout(id));`), 0);
	assert.equal(run(`const id = setTimeout(() => { ${litBody} }, 0); const f = id => fn\u2028.bind(null, clearTimeout(id));`), 0);

	// 2. Line 795: U+2028/U+2029/CR inside block comments terminate "use strict" directives without shifting offsets, while comments without line terminators do not.
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); (function outer() { 'use strict'/*\u2028*/void 0; { function id() {} } clearTimeout(id); })();`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); (function outer() { 'use strict'/*\u2029*/void 0; { function id() {} } clearTimeout(id); })();`), 1);
	assert.equal(run(`const id = setTimeout(() => { ${lifeBody} }, 0); (function outer() { 'use strict'/*\r*/void 0; { function id() {} } clearTimeout(id); })();`), 1);
	const crBlockSrc = "'use strict'/*\r*/void 0;";
	const crOffset = crBlockSrc.indexOf("\r");
	const blankedCrExec = blankNonCodeText(crBlockSrc, false);
	const blankedCrLit = blankNonCodeText(crBlockSrc, true);
	assert.equal(blankedCrExec.length, crBlockSrc.length);
	assert.equal(blankedCrExec[crOffset], "\r");
	assert.equal(blankedCrLit.length, crBlockSrc.length);
	assert.equal(blankedCrLit[crOffset], "\r");
	assert.equal(run(`const id = setTimeout(() => { ${litBody} }, 0); (function outer() { 'use strict'/* no newline */ + ''; { function id() {} } clearTimeout(id); })();`), 0);

	// 3. Line 1095: isReassigned recognizes grouped assignment targets while keeping left-only proof when other is never reassigned.
	assert.equal(run(`let other = setTimeout(() => {}, 0); (other) = 0; const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); ((other)) = 0; const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); ++(other); const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); (other)++; const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); for ((other) of [0]) {} const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`const other = setTimeout(() => {}, 0); let count = 0; if (other) ++count; const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);
	assert.equal(run(`const other = setTimeout(() => {}, 0); { let other = 1; (other) = 0; } const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);

	// 4. Lines 1639-1642 & 3059-3062: Leading-decimal literals (.5) preserve following member-access dots and for-of separator recognition in both scanners.
	const htmlLeadDec = "<main><p>Leading decimal for-of test</p></main>";
	const jsxLeadDecForOf = `export default function Page() { return <main><p data-a={(() => { for (.5.x of /}/g) {} return 1; })() || 2 > 1}>Leading decimal for-of test</p></main>; }`;
	assert.equal(audit(htmlLeadDec, jsxLeadDecForOf).status, 0);
	assert.equal(audit(htmlLeadDec, jsxLeadDecForOf.replace("Leading decimal for-of test", "Other")).status, 1);
	const jsxLeadDecBin = `export default function Page() { return <main><p data-a={(() => { const of = 2; for (of + .5 / 2; false; ) {} return "/"; })()}>Leading decimal for-of test</p></main>; }`;
	assert.equal(audit(htmlLeadDec, jsxLeadDecBin).status, 0);
	assert.equal(audit(htmlLeadDec, jsxLeadDecBin.replace("Leading decimal for-of test", "Other")).status, 1);
	const leadDecPairs = collectBracketPairsWithPrevToken(blankNonCodeText("for (.5.x of [0]) {}", false));
	assert.equal(leadDecPairs.length, 1);
	assert.equal(leadDecPairs[0].prevType, "for-of");
	assert.equal(hasSyntheticDispatchInScript("for (.5.x of [window['dispatchEvent']]) {}"), true);
	assert.equal(hasSyntheticDispatchInScript("for (.5.x of [window['scrollTo']]) {}"), false);
	const ofIdentPairs = collectBracketPairsWithPrevToken(blankNonCodeText("const of = {}; of['dispatchEvent'];", false));
	assert.equal(ofIdentPairs.length, 1);
	assert.equal(ofIdentPairs[0].prevType, "ident");
	assert.equal(hasSyntheticDispatchInScript("const of = {}; of['dispatchEvent'];"), true);

	// 5. Line 3455: Initializer scan stops at top-level declarator commas while keeping commas inside objects and grouped expressions.
	assert.equal(run(`const logger = { write() {} }, note = document.createElement('span'); logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const logger = { write() {}, writeln() {} }, other = 1; logger.writeln('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const logger = { write: (a, b) => {}, writeln() {} }, other = 1; logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const msg = ('ready'), other = 1; const logger = { write() {} }; logger.write(msg); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const noop = (a, b) => {}, other = 1; const logger = { write: noop }; logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
});

test("handles multiline grouped postfix updates, preceding-token prefix update checks, symlink CLI entrypoints, and throwing later declarators", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;
	const litBody = `mermaid.render('x', ${JSON.stringify(chart)});`;

	// 1. Line 920: Grouped postfix updates allow line breaks inside the parenthesized target while rejecting line breaks after it.
	assert.equal(run(`let other = setTimeout(() => {}, 0); (other\n)++; const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); ((other\n)\n)--; const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`const other = setTimeout(() => {}, 0); let count = 0; (other)\n++count; const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);
	assert.equal(run(`const other = setTimeout(() => {}, 0); let count = 0; (other\n)\n++count; const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);

	// 2. Line 933: Prefix-update scan checks the preceding token so postfix updates never bleed across lines into the next expression, while preserving genuine prefix updates.
	assert.equal(run(`const other = setTimeout(() => {}, 0); let count = 0; count++\nother; const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);
	assert.equal(run(`const other = setTimeout(() => {}, 0); let count = 0; count++\n(other); const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);
	assert.equal(run(`const other = setTimeout(() => {}, 0); let count = 0; (count)++\n(other); const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);
	assert.equal(run(`const other = setTimeout(() => {}, 0); const arr = [0]; arr[0]++\n(other); const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);
	assert.equal(run(`const other = setTimeout(() => {}, 0); let count = 0; count+++other; const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);
	assert.equal(run(`let other = setTimeout(() => {}, 0); ++\n(other); const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); let count = 0; count\n++\n(other); const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); let count = 0; if (count) ++\n(other); const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); function bump() { return ++\n(other); } bump(); const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);

	// 3. Line 3865: Comma-separated declarations verify every later declarator; throwing later initializers block certification while non-throwing ones preserve it.
	assert.equal(run(`const logger = { write() {} }, boom = fail(); logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const logger = { write() {} }, ok = 1, boom = fail(); logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const logger = { write() {} }, boom = null.prop; logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const logger = { write() {} }, boom = (() => { throw new Error('boom'); })(); logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const logger = { write() {} }, { a } = null; logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const logger = { write() {} }, bad = document.createElement('1bad'); logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const msg = ('ready'), boom = fail(); const logger = { write() {} }; logger.write(msg); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`let logger = { write() {} }, unused, note = document.createElement('span'), meta = { ok: true }; logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);

	// 4. Line 8332: CLI execution through a symlink still runs argument validation and audits, while importing stays side-effect free.
	const dir = mkdtempSync(join(tmpdir(), "audit-symlink-"));
	try {
		const linkPath = join(dir, "audit-link.mjs");
		symlinkSync(script, linkPath);
		const noArgs = spawnSync(process.execPath, [linkPath], { encoding: "utf8" });
		assert.ifError(noArgs.error);
		assert.equal(noArgs.status, 2);
		assert.match(noArgs.stderr, /usage:/);

		const srcPath = join(dir, "source.html");
		const pagePath = join(dir, "page.tsx");
		writeFileSync(srcPath, "<main><p>Symlink check</p></main>");
		writeFileSync(pagePath, "export default function Page() { return <main><p>Symlink check</p></main>; }");
		const okRun = spawnSync(process.execPath, [linkPath, srcPath, pagePath, "--json"], { encoding: "utf8" });
		assert.ifError(okRun.error);
		assert.equal(okRun.status, 0);
		assert.equal(JSON.parse(okRun.stdout).blocking, false);

		writeFileSync(pagePath, "export default function Page() { return <main><p>Different</p></main>; }");
		const failRun = spawnSync(process.execPath, [linkPath, srcPath, pagePath, "--json"], { encoding: "utf8" });
		assert.ifError(failRun.error);
		assert.equal(failRun.status, 1);
		assert.equal(JSON.parse(failRun.stdout).blocking, true);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("handles grouped prefix member suffixes, call-enclosed prefix updates, unspaced grouped for-of targets, synthetic dispatch binding checks, and document.createElement mutations", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;
	const litBody = `mermaid.render('x', ${JSON.stringify(chart)});`;

	// 1. Line 956: Prefix increment/decrement rejects member-access suffixes (. or [) while preserving bare/grouped binding writes.
	assert.equal(run(`const other = setTimeout(() => {}, 0); ++(other).value; const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);
	assert.equal(run(`const other = setTimeout(() => {}, 0); ++other.value; const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);
	assert.equal(run(`const other = setTimeout(() => {}, 0); ++(other)[0]; const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);
	assert.equal(run(`const other = setTimeout(() => {}, 0); --((other)).value; const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);
	assert.equal(run(`let other = setTimeout(() => {}, 0); ++(other); const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);

	// 2. Line 961: Prefix-update paren balancing ignores enclosing call parentheses while rejecting member updates inside calls.
	assert.equal(run(`let other = setTimeout(() => {}, 0); consume(--other); const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); consume(--(other)); const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); if (--other) {} const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`const other = setTimeout(() => {}, 0); consume(--(other).value); const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);
	assert.equal(run(`const other = setTimeout(() => {}, 0); consume(--(other)[0]); const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);

	// 3. Line 967: For-of/in target matching recognizes unspaced grouped targets and balanced fallback headers while keeping otherof distinct.
	assert.equal(run(`let other = setTimeout(() => {}, 0); for ((other)of [0]) {} const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); for (((other))of [0]) {} const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); for ((other) of [0]) {} const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); for ((other)of[0]) {} const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); for ((other)in { a: 1 }) {} const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); for ([((other))] of [[0]]) {} const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); for (let otherof of [0]) {} const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);

	// 4. Line 3632: hasSyntheticDispatchInScript checks binding visibility and writes for identifier keys while preserving literal and template resolution.
	assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; key = getMethod(); window[key](new Event('load'));`), true);
	assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; consume(--key); window[key](new Event('load'));`), true);
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'; function f(key) { window[key](new Event('load')); }`), true);
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'; try {} catch (key) { window[key](new Event('load')); }`), true);
	assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; window.key = getMethod(); window[key](new Event('load'));`, false), true);
	assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; window.key = getMethod(); window[key](0, 0);`, true), false);
	assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; window.key = getMethod(); window[key](new Event('load'));`, false), false);
	assert.equal(hasSyntheticDispatchInScript(`window['dispatchEvent'](new Event('load'));`), true);
	assert.equal(hasSyntheticDispatchInScript(`window['scrollTo'](0, 0);`), false);
	assert.equal(hasSyntheticDispatchInScript(`window[\`dispatch\${'Event'}\`](new Event('load'));`), true);
	assert.equal(hasSyntheticDispatchInScript(`window[\`scroll\${'To'}\`](0, 0);`), false);

	// 5. Line 3895: document.createElement non-throwing proof rejects replaced/deleted/mutated createElement while accepting intact calls.
	assert.equal(run(`document.createElement = () => { throw new Error('boom'); }; const logger = { write() {} }, note = document.createElement('span'); logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`document['createElement'] = fn; const logger = { write() {} }, note = document.createElement('span'); logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`document[\`createElement\`] = fn; const logger = { write() {} }, note = document.createElement('span'); logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`Document.prototype.createElement = fn; const logger = { write() {} }, note = document.createElement('span'); logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`delete document.createElement; const logger = { write() {} }, note = document.createElement('span'); logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`Object.defineProperty(document, 'createElement', { value: fn }); const logger = { write() {} }, note = document.createElement('span'); logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`document['title'] = 'ok'; const logger = { write() {} }, note = document.createElement('span'); logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
});

test("handles classic lexical write isolation, for-of prefix updates, dot-digit suffixes, uncertain lexer scans, raw BigInt regex subtraction, single-literal creator keys, and reflective target aliases", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;
	const litBody = `mermaid.render('x', ${JSON.stringify(chart)});`;

	// 1. Line 3678: Global-object property writes alias classic top-level var, not classic lexical bindings or function-local var.
	assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; window.key = getMethod(); window[key](new Event('load'));`, false), true);
	assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; window.key = getMethod(); window[key](0, 0);`, true), false);
	assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; window.key = getMethod(); window[key](new Event('load'));`, false), false);
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'; window.key = getMethod(); window[key](0, 0);`, false), false);
	assert.equal(hasSyntheticDispatchInScript(`function f() { var key = 'scrollTo'; window.key = getMethod(); window[key](0, 0); }`, false), false);

	// 2. Line 951: `of` is an operand separator only as a for...of delimiter, while postfix updates on identifier `of` stay ignored.
	assert.equal(run(`let other = setTimeout(() => {}, 0); for (const x of --other ? [1] : []) {} const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); async function go() { for await (const x of ++other ? [1] : []) {} } const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); for (let of of --other || [1]) {} const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let of = 1; const other = setTimeout(() => {}, 0); of--\nother; const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);
	assert.equal(run(`const other = setTimeout(() => {}, 0); for (let of = 2; of > 0; of--) { of--\nother; } const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);

	// 3. Line 973 & 3661: Dot followed by a digit (ASI numeric literal `.5`) is not member access, while `.value` and `[0]` remain member access.
	assert.equal(run(`let other = setTimeout(() => {}, 0); --other\n.5; const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); --(other)\n.5; const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; --key\n.5; window[key](0, 0);`), true);
	assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; --(key)\n.5; window[key](0, 0);`), true);
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'; --key.value; window[key](0, 0);`), false);
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'; --(key)[0]; window[key](0, 0);`), false);

	// 4. Line 3824: hasSyntheticDispatchInScript returns true when lexer scan is uncertain, while preserving certain template interpolation.
	assert.equal(hasSyntheticDispatchInScript(`window.\\u0064ispatchEvent(new Event('load'));`), true);
	assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; \\u006bey = 'dispatchEvent'; window[key](0, 0);`), true);
	assert.equal(hasSyntheticDispatchInScript(`function f() { yield /1/; }`), true);
	assert.equal(hasSyntheticDispatchInScript(`window[\`scroll\${'To'}\`](0, 0);`), false);
	assert.equal(hasSyntheticDispatchInScript(`window[\`dispatch\${'Event'}\`](new Event('load'));`), true);

	// 5. Line 4042: Raw BigInt literal check rejects `/x/ - 1n` while allowing `-1n`.
	assert.equal(run(`const logger = { write() {} }, boom = /x/ - 1n; logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const logger = { write() {} }, boom = (/x/ - 1n); logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const logger = { write() {} }, boom = -1n; logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const logger = { write() {} }, boom = /* c */ -1n; logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);

	// 6. Line 6502: Computed bracket keys stay unresolved for both createElement and createDocumentFragment detached-node checks, while literal 'title' passes.
	const detachedElBody = (prefix) =>
		`${prefix} const box = document.createElement('div'); box.append(document.createElement('span')); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`;
	const detachedFragBody = (prefix) =>
		`${prefix} const frag = document.createDocumentFragment(); frag.append(document.createDocumentFragment()); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`;
	assert.equal(run(`document['create' + 'Element'] = fn; const logger = { write() {} }, note = document.createElement('span'); logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(detachedElBody(`document['create' + 'Element'] = fn;`)), 1);
	assert.equal(run(`document['create' + 'Element'] = fn; const box = document.createElement('div'); box.innerHTML = '<b>hi</b>'; const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(detachedElBody(`document['a', 'createElement'] = fn;`)), 1);
	assert.equal(run(detachedElBody(`document['title'] = 'ok';`)), 0);
	assert.equal(run(`document['title'] = 'ok'; const box = document.createElement('div'); box.innerHTML = '<b>hi</b>'; const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(detachedFragBody(`document['create' + 'DocumentFragment'] = fn;`)), 1);
	assert.equal(run(detachedFragBody(`document['title'] = 'ok';`)), 0);

	// 7. Line 6511: Reflective writes resolve aliases and reject targets that may be document, while allowing proven unrelated receivers.
	assert.equal(run(detachedElBody(`const doc = document; Reflect.set(doc, 'createElement', fn);`)), 1);
	assert.equal(run(detachedElBody(`const d = document; const doc = d; Reflect.set(doc, 'createElement', fn);`)), 1);
	assert.equal(run(detachedElBody(`const doc = document; Reflect.set({}, 'createElement', fn, doc);`)), 1);
	assert.equal(run(detachedElBody(`const doc = document; Object.defineProperty(doc, 'createElement', { value: fn });`)), 1);
	assert.equal(run(detachedElBody(`Reflect.set(unknownTarget, 'createElement', fn);`)), 1);
	assert.equal(run(detachedElBody(`const obj = {}; Reflect.set(obj, 'createElement', fn);`)), 0);
	assert.equal(run(detachedElBody(`const obj = { a: 1 }; const alias = obj; Reflect.set(alias, 'title', 'ok');`)), 0);
});

test("handles void raw spans, multiline computed-key continuations, bounded paren stripping, prefix update boundaries, for-head LHS scans, and Object.create mutations", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;
	const litBody = `mermaid.render('x', ${JSON.stringify(chart)});`;
	const detachedElBody = (prefix) =>
		`${prefix} const box = document.createElement('div'); box.append(document.createElement('span')); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`;

	// 1. Line 4152: voidMatch preserves raw operand tokens after `void`, rejecting `void /x/ - 1n` while accepting `void (-1n)`.
	assert.equal(run(`const logger = { write() {} }, boom = void /x/ - 1n; logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const logger = { write() {} }, boom = void (/x/ - 1n); logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const logger = { write() {} }, boom = void void /x/ - 1n; logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 1);
	assert.equal(run(`const logger = { write() {} }, boom = void (-1n); logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const logger = { write() {} }, boom = void /* c */ -1n; logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);
	assert.equal(run(`const logger = { write() {} }, boom = void /* c */ document.createElement('span'); logger.write('ready'); const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`), 0);

	// 2. Line 3354: Multiline continued expressions in computed-key initializers do not terminate at the first newline.
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'\n  ? 'dispatchEvent'\n  : 'scrollTo'\nwindow[key](new Event('load'));`), true);
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'\n  .replace('scrollTo', 'dispatchEvent')\nwindow[key](new Event('load'));`), true);
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'\n  && 'dispatchEvent'\nwindow[key](new Event('load'));`), true);
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'\n  || 'dispatchEvent'\nwindow[key](new Event('load'));`), true);
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'\n  ?? 'dispatchEvent'\nwindow[key](new Event('load'));`), true);
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'\n  ['replace']('scrollTo', 'dispatchEvent')\nwindow[key](new Event('load'));`), true);
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'\nwindow[key](0, 0);`), false);
	assert.equal(hasSyntheticDispatchInScript(`const key =\n  'scrollTo'\nwindow[key](0, 0);`), false);
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scroll'\n  + 'To'\nwindow[key](0, 0);`), false);

	// 3. Line 3387: Deeply nested grouping parens strip in one pass without quadratic rescans.
	const depth = 12000;
	const deepScroll = `${"(".repeat(depth)}'scrollTo'${")".repeat(depth)}`;
	const deepDispatch = `${"(".repeat(depth)}'dispatchEvent'${")".repeat(depth)}`;
	const deepSum = `${"(".repeat(depth)}('scroll') + ('To')${")".repeat(depth)}`;
	const t0 = performance.now();
	assert.equal(hasSyntheticDispatchInScript(`window[${deepScroll}](0, 0);`), false);
	assert.equal(hasSyntheticDispatchInScript(`window[${deepDispatch}](new Event('load'));`), true);
	assert.equal(hasSyntheticDispatchInScript(`window[${deepSum}](0, 0);`), false);
	assert.equal(hasSyntheticDispatchInScript(`window[${"(".repeat(depth)}'scrollTo'${")".repeat(depth - 1)}](0, 0);`), true);
	const elapsedMs = performance.now() - t0;
	assert.ok(elapsedMs < 500, `expected bounded one-pass paren stripping, took ${elapsedMs.toFixed(1)}ms`);

	// 4. Line 3738: Prefix ++/-- scans ignore postfix operators on preceding statements while keeping multiline prefix writes.
	assert.equal(hasSyntheticDispatchInScript(`let x = 0; const key = 'scrollTo'; x++\nkey; window[key](0, 0);`), false);
	assert.equal(hasSyntheticDispatchInScript(`let x = 0; const key = 'scrollTo'; x--\n(key); window[key](0, 0);`), false);
	assert.equal(hasSyntheticDispatchInScript(`let x = 0; var key = 'scrollTo'; x++\nwindow.key; window[key](0, 0);`, false), false);
	assert.equal(hasSyntheticDispatchInScript(`let x = 0; var key = 'scrollTo'; x++\nwindow['key']; window[key](0, 0);`, false), false);
	assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ++\nkey; window[key](0, 0);`), true);
	assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ++\nwindow.key; window[key](0, 0);`, false), true);
	assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ++\nwindow['key']; window[key](0, 0);`, false), true);
	assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; if (ready) ++key; window[key](0, 0);`), true);

	// 5. Line 1225: For-head write scan inspects only header text before the first top-level of/in keyword.
	assert.equal(run(`let other = setTimeout(() => {}, 0); for (const x of other in obj ? [1] : []) {} const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);
	assert.equal(run(`let other = setTimeout(() => {}, 0); for (const x of [other, obj.in]) {} const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);
	assert.equal(run(`let other = setTimeout(() => {}, 0); for (let i = 0; other in obj; i++) {} const id = setTimeout(() => { ${litBody} }, 0); const alias = other || id; clearTimeout(alias);`), 0);
	assert.equal(run(`let other = setTimeout(() => {}, 0); for (other of rows) {} const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); for ([other] of rows) {} const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); for ({ a: other } of rows) {} const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let other = setTimeout(() => {}, 0); for ([a = (b in c), other] of rows) {} const id = setTimeout(() => { ${lifeBody} }, 0); const alias = other || id; clearTimeout(alias);`), 1);
	assert.equal(run(`let of = setTimeout(() => {}, 0); for (of of rows) {} const id = setTimeout(() => { ${lifeBody} }, 0); const alias = of || id; clearTimeout(alias);`), 1);

	// 6. Line 6656: Object.create(null) exemption rejects sources that write, delete, or redefine Object.create while accepting literal targets and unmutated Object.create(null).
	assert.equal(run(detachedElBody(`Object.create = fn; const obj = Object.create(null); Reflect.set(obj, 'createElement', fn);`)), 1);
	assert.equal(run(detachedElBody(`Object['create'] = fn; const obj = Object.create(null); Reflect.set(obj, 'createElement', fn);`)), 1);
	assert.equal(run(detachedElBody(`Object[\`create\`] = fn; const obj = Object.create(null); Reflect.set(obj, 'createElement', fn);`)), 1);
	assert.equal(run(detachedElBody(`Object['cre' + 'ate'] = fn; const obj = Object.create(null); Reflect.set(obj, 'createElement', fn);`)), 1);
	assert.equal(run(detachedElBody(`delete Object.create; const obj = Object.create(null); Reflect.set(obj, 'createElement', fn);`)), 1);
	assert.equal(run(detachedElBody(`[Object.create] = [fn]; const obj = Object.create(null); Reflect.set(obj, 'createElement', fn);`)), 1);
	assert.equal(run(detachedElBody(`({ a: x = 1, b: Object.create } = { a: 1, b: fn }); const obj = Object.create(null); Reflect.set(obj, 'createElement', fn);`)), 1);
	assert.equal(run(detachedElBody(`for (Object.create of [fn]) {} const obj = Object.create(null); Reflect.set(obj, 'createElement', fn);`)), 1);
	assert.equal(run(detachedElBody(`const O = Object; O['cre' + 'ate'] = fn; const obj = Object.create(null); Reflect.set(obj, 'createElement', fn);`)), 1);
	assert.equal(run(detachedElBody(`Object.defineProperty(Object, 'create', { value: fn }); const obj = Object.create(null); Reflect.set(obj, 'createElement', fn);`)), 1);
	assert.equal(run(detachedElBody(`window.Object.defineProperty(Object, 'create', { value: fn }); const obj = Object.create(null); Reflect.set(obj, 'createElement', fn);`)), 1);
	assert.equal(run(detachedElBody(`Reflect.set(Object, 'create', fn); const obj = Object.create(null); Reflect.set(obj, 'createElement', fn);`)), 1);
	assert.equal(run(detachedElBody(`Reflect.deleteProperty(Object, 'create'); const obj = Object.create(null); Reflect.set(obj, 'createElement', fn);`)), 1);
	assert.equal(run(detachedElBody(`const obj = Object.create(null); Reflect.set(obj, 'createElement', fn);`)), 0);
	assert.equal(run(detachedElBody(`Object.create = fn; const obj = {}; Reflect.set(obj, 'createElement', fn);`)), 0);
	assert.equal(run(detachedElBody(`Object['title'] = 'ok'; const obj = Object.create(null); Reflect.set(obj, 'createElement', fn);`)), 0);
});

test("handles complete postfix targets, bracket-form global targets, concise method scopes, grouped document receivers, and bracket-form reflective calls", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page).status;
	const tail = `const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`;
	const detachedElBody = (prefix) =>
		`${prefix} const box = document.createElement('div'); box.append(document.createElement('span')); ${tail}`;
	const use = "window[key](0, 0);";

	// 1. Postfix updates need the operator on the target's line, and a control-header paren is not grouping.
	for (const target of ["key", "window.key", "window['key']"]) {
		const decl = "let x = 0; var key = 'scrollTo';";
		assert.equal(hasSyntheticDispatchInScript(`${decl} ${target}\n++x; ${use}`), false, target);
		assert.equal(hasSyntheticDispatchInScript(`${decl} (${target})\n--x; ${use}`), false, target);
		assert.equal(hasSyntheticDispatchInScript(`${decl} if (${target}) ++x; ${use}`), false, target);
		assert.equal(hasSyntheticDispatchInScript(`${decl} ${target}++; ${use}`), true, target);
		assert.equal(hasSyntheticDispatchInScript(`${decl} (${target}\n)++; ${use}`), true, target);
		assert.equal(hasSyntheticDispatchInScript(`${decl} if (x) (${target})--; ${use}`), true, target);
		assert.equal(hasSyntheticDispatchInScript(`${decl} ${target}\n= pick(); ${use}`), true, target);
	}

	// 2. Bracket-form for-in/of and destructuring targets write classic global aliases only.
	for (const write of [
		"for (window['key'] of names) {}",
		'for (self["key"] in names) {}',
		"for ((window['key']) of names) {}",
		"for ([window['key']] of names) {}",
		"for ({ a: window['key'] } of names) {}",
		"[window['key']] = names;",
		"({ a: globalThis['key'] } = names);",
	]) {
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${write} ${use}`), true, write);
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${write} ${use}`), false, write);
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${write} ${use}`, true), false, write);
	}
	assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; for (const n of [window['key']]) {} ${use}`), false);
	assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; for (window['other'] of names) {} ${use}`), false);

	// 3. Concise method parameters and method-scoped vars shadow an outer key.
	for (const method of [
		`run(key) { ${use} }`,
		`async run(key) { ${use} }`,
		`['run'](key) { ${use} }`,
		`set run(key) { ${use} }`,
		`run({ key }) { ${use} }`,
		`run(a, key = pick()) { if (a) { ${use} } }`,
		`if(key) { ${use} }`,
	]) {
		assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'; const o = { ${method} };`), true, method);
	}
	assert.equal(hasSyntheticDispatchInScript(`{ const key = 'scrollTo'; const o = { run() { var key = pick(); ${use} } }; }`), true);
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'; const f = ({ key }) => { ${use} };`), true);
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'; const o = { run(name) { ${use} } };`), false);
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'; const o = { run({ key: name }) { ${use} } };`), false);
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'; const o = { run(key) { use(key); } }; ${use}`), false);
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'; if (key) { ${use} }`), false);

	// 4. Grouped document and prototype receivers are checked; call results are not receivers.
	for (const receiver of ["(document)", "((document))", "(window.document)", "(window).document", "(Document.prototype)", "(HTMLDocument).prototype"]) {
		assert.equal(run(detachedElBody(`${receiver}['create' + 'Element'] = fn;`)), 1, receiver);
		assert.equal(run(detachedElBody(`${receiver}['title'] = 'ok';`)), 0, receiver);
	}
	assert.equal(run(detachedElBody(`if (ready) (document)['create' + 'Element'] = fn;`)), 1);
	assert.equal(run(detachedElBody(`delete (document)['create' + 'Element'];`)), 1);
	assert.equal(run(detachedElBody(`const key = 'a'; pick(document)[key] = 1;`)), 0);

	// 5. Bracket-form reflective calls follow the same target checks as dotted calls.
	for (const call of [
		"Object['defineProperty'](document, 'createElement', { value: fn });",
		"Object[`assign`](document, { createElement: fn });",
		"Object['define' + 'Property'](document, 'createElement', { value: fn });",
		"Reflect['set'](document, 'createElement', fn);",
		"Reflect['set']({}, 'createElement', fn, document);",
		"window.Reflect['deleteProperty'](document, 'createElement');",
	]) {
		assert.equal(run(detachedElBody(call)), 1, call);
	}
	assert.equal(run(detachedElBody(`Reflect['set']({}, 'createElement', fn);`)), 0);
	assert.equal(run(detachedElBody(`const obj = {}; Object['defineProperty'](obj, 'createElement', { value: fn });`)), 0);
	assert.equal(run(detachedElBody(`Object['keys'](document);`)), 0);

	// 6. A later declarator calling a replaced creator can throw, so it is no longer exempted.
	const laterDeclarator = (prefix, init) =>
		`${prefix} const logger = { write() {} }, note = ${init}; logger.write('ready'); ${tail}`;
	const createSpan = "document.createElement('span')";
	assert.equal(run(laterDeclarator("", createSpan)), 0);
	assert.equal(run(laterDeclarator("", "fail()")), 1);
	assert.equal(run(laterDeclarator("Object['defineProperty'](document, 'createElement', { value: fn });", createSpan)), 1);
	assert.equal(run(laterDeclarator("(document)['create' + 'Element'] = fn;", createSpan)), 1);
});

test("handles optional dotted reflective calls, decoded classic global bracket writes, budgeted assignment indexing, and deeply nested initializers", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page);
	const tail = `const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`;
	const detachedElBody = (prefix) =>
		`${prefix} const box = document.createElement('div'); box.append(document.createElement('span')); ${tail}`;
	const use = "window[key](0, 0);";

	// 1. Optional calls on dotted reflective methods route through target-mutation checks.
	for (const call of [
		"Object.defineProperty?.(document, 'createElement', { value: fn });",
		"Object?.defineProperty?.(document, 'createElement', { value: fn });",
		"Object.defineProperties?.(document, { createElement: { value: fn } });",
		"Object.assign?.(document, { createElement: fn });",
		"Object.setPrototypeOf?.(document, proto);",
		"window.Object.defineProperty?.(document, 'createElement', { value: fn });",
		"window?.Object?.defineProperty?.(document, 'createElement', { value: fn });",
		"Reflect.set?.(document, 'createElement', fn);",
		"Reflect.set?.({}, 'createElement', fn, document);",
		"Reflect.deleteProperty?.(document, 'createElement');",
		"Object?.['defineProperty']?.(document, 'createElement', { value: fn });",
	]) {
		assert.equal(run(detachedElBody(call)).status, 1, call);
	}
	for (const safeCall of [
		"const obj = {}; Object.defineProperty?.(obj, 'createElement', { value: fn });",
		"Reflect.set?.({}, 'createElement', fn);",
		"Object.keys?.(document);",
		"Object?.assign?.({}, { createElement: fn });",
	]) {
		assert.equal(run(detachedElBody(safeCall)).status, 0, safeCall);
	}

	// 2. Classic global write scans decode escaped string and template bracket keys while preserving the classic-global gate.
	for (const write of [
		"window['\\x6bey'] = pick();",
		'globalThis["\\u006bey"] += "x";',
		"self[`key`] = pick();",
		"window['\\u{6b}ey']++;",
		"++window['\\x6bey'];",
		"--(globalThis[`\\x6bey`]);",
		"window['k\\\ney'] = pick();",
		"for (window['\\x6bey'] of names) {}",
		'for ((self["\\u006bey"]) in names) {}',
		"for (globalThis[`key`] of names) {}",
		"[window['\\x6bey']] = names;",
		'({ a: globalThis["\\u006bey"] } = names);',
		"for ([window[`key`]] of names) {}",
		"for ({ a: self['\\x6bey'] } of names) {}",
	]) {
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${write} ${use}`), true, write);
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${write} ${use}`), false, write);
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${write} ${use}`, true), false, write);
	}
	assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; window['\\153ey'] = pick(); ${use}`), true);
	assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; window['\\153ey'] = pick(); ${use}`), false);
	assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; window['\\x6fther'] = pick(); ${use}`), false);
	assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; window['\\x6bey']\n++x; ${use}`), false);
	assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; if (window['\\x6bey']) ++x; ${use}`), false);
	assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; for (const n of [window['\\x6bey']]) {} ${use}`), false);
	assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ++window['\\x6bey'].prop; ${use}`), false);
	assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; [window['\\x6bey'].prop] = names; ${use}`), false);

	// 3. Assignment-index scanning and scanExprEnd share the work budget while preserving small ordinary initializers.
	const manyAssigns = Array.from({ length: 1200 }, (_, i) => `v${i} = 0;`).join(" ");
	assert.equal(hasSyntheticDispatchInScript(`${manyAssigns} const key = 'scrollTo'; ${use}`), true);
	const nestedAssigns = `${Array.from({ length: 200 }, (_, i) => `v${i} = (`).join("")}0${")".repeat(200)}; const key = 'scrollTo'; ${use}`;
	assert.equal(hasSyntheticDispatchInScript(nestedAssigns), true);
	const multilineAssigns = `${Array.from({ length: 150 }, (_, i) => `v${i} = x +`).join("\n")}\n0; const key = 'scrollTo'; ${use}`;
	assert.equal(hasSyntheticDispatchInScript(multilineAssigns), true);
	const oversizedAssign = `const big = "${"a".repeat(2000)}"; const key = 'scrollTo'; ${use}`;
	assert.equal(hasSyntheticDispatchInScript(oversizedAssign), true);
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'; ${use}`), false);
	assert.equal(hasSyntheticDispatchInScript(`const a = 'scroll'; const b = 'To'; const key = a + b; ${use}`), false);
	assert.equal(hasSyntheticDispatchInScript(`const a = 'scroll'\n  + 'To'; window[a](0, 0);`), false);
	assert.equal(hasSyntheticDispatchInScript(`const a = 'dispatch'; const b = 'Event'; window[a + b](new Event('load'));`), true);

	// 4. Deeply nested initializers never overflow the stack and return valid parity or conservative unresolved results.
	const laterDeclarator = (init) =>
		`const logger = { write() {} }, note = ${init}; logger.write('ready'); ${tail}`;
	for (const deepInit of [
		`${"[".repeat(12000)}0${"]".repeat(12000)}`,
		`${"{a:".repeat(12000)}0${"}".repeat(12000)}`,
		`${"void ".repeat(12000)}0`,
		`${"[".repeat(12000)}boom()${"]".repeat(12000)}`,
	]) {
		const res = run(laterDeclarator(deepInit));
		assert.equal(res.status, 1, deepInit.slice(0, 20));
		assert.ok(res.data.unresolvedMermaidSources.length > 0, deepInit.slice(0, 20));
	}
	assert.equal(run(laterDeclarator(`${"(".repeat(12000)}0${")".repeat(12000)}`)).status, 0);
	assert.equal(run(laterDeclarator(`[{ a: [1, { b: void 0 }] }]`)).status, 0);
	assert.equal(run(laterDeclarator(`void void 0`)).status, 0);
	assert.equal(run(laterDeclarator(`[{ a: [1, { b: boom() }] }]`)).status, 1);
});

test("handles nested control-keyword method scopes, computed classic global bracket writes, lifecycle dispatch propagation, and linear-pass callable inventory", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body, isModule = false) =>
		audit(`${card}<script${isModule ? ' type="module"' : ""}>${body}</script>`, page);
	const use = `window[key](0, 0);`;

	// 1. Control-keyword method names in nested object-literal and class member positions shadow outer bindings.
	for (const snippet of [
		`const key = 'scrollTo'; const o = { nested: { if(key) { ${use} } } };`,
		`const key = 'scrollTo'; const o = { a: { b: { while(key) { ${use} } } } };`,
		`const key = 'scrollTo'; const o = { a: { for(key) { ${use} } } };`,
		`const key = 'scrollTo'; const o = { a: { switch(key) { ${use} } } };`,
		`const key = 'scrollTo'; const o = { a: { catch(key) { ${use} } } };`,
		`const key = 'scrollTo'; const o = { a: { with(key) { ${use} } } };`,
		`const key = 'scrollTo'; const o = { a: { async if(key) { ${use} } } };`,
		`const key = 'scrollTo'; const o = { a: { set if(key) { ${use} } } };`,
		`const key = 'scrollTo'; const o = { a: { *if(key) { ${use} } } };`,
		`const key = 'scrollTo'; const o = { [k]: { if(key) { ${use} } } };`,
		`const key = 'scrollTo'; const o = cond ? a : { if(key) { ${use} } };`,
		`const key = 'scrollTo'; class C { if(key) { ${use} } }`,
		`const key = 'scrollTo'; class C { static if(key) { ${use} } }`,
		`const key = 'scrollTo'; const C = class extends getBase() { if(key) { ${use} } };`,
		`const key = 'scrollTo'; const s = \`\${ { if(key) { ${use} } } }\`;`,
	]) {
		assert.equal(hasSyntheticDispatchInScript(snippet), true, snippet);
	}
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'; export default { if(key) { ${use} } };`, true), true);

	// Preserve existing non-shadowing behavior for control statements and unrelated method parameter names.
	for (const safeSnippet of [
		`const key = 'scrollTo'; if (key) { ${use} }`,
		`const key = 'scrollTo'; function f() { if (key) { ${use} } } f();`,
		`function f() { const key = 'scrollTo'; if (key) { ${use} } }`,
		`const key = 'scrollTo'; const f = () => { if (key) { ${use} } };`,
		`const key = 'scrollTo'; const o = { run() { if (key) { ${use} } } };`,
		`const key = 'scrollTo'; const o = { nested: { run() { if (key) { ${use} } } } };`,
		`const key = 'scrollTo'; const o = { nested: { if(name) { ${use} } } };`,
		`const key = 'scrollTo'; label: { if (key) { ${use} } }`,
		`const key = 'scrollTo'; switch (x) { case 1: { if (key) { ${use} } } }`,
	]) {
		assert.equal(hasSyntheticDispatchInScript(safeSnippet), false, safeSnippet);
	}

	// 2. Computed classic global bracket writes invalidate classic global var proofs while preserving unrelated, lexical, and module proofs.
	for (const write of [
		"window['k' + 'ey'] = pick();",
		'globalThis["k" + "e" + "y"] += "x";',
		"self[`k${'ey'}`] = pick();",
		"window[('k') + ('e' + 'y')]++;",
		"++window['k' + 'ey'];",
		"(window)['k' + 'ey'] = pick();",
		"for (window['k' + 'ey'] of names) {}",
		"[window['k' + 'ey']] = names;",
		"({ a: globalThis['k' + 'ey'] } = names);",
		"const p = 'key'; window[p] = pick();",
		"const a = 'k'; const b = 'ey'; window[a + b] = pick();",
		"const p = 'key'; [window[p]] = names;",
	]) {
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${write} ${use}`, false), true, `classic var: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${write} ${use}`, false), false, `classic let: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'; ${write} ${use}`, false), false, `classic const: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`function f() { var key = 'scrollTo'; ${write} ${use} }`, false), false, `fn var: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${write} ${use}`, true), false, `module var: ${write}`);
	}
	for (const unrelated of [
		"window['o' + 'ther'] = pick();",
		"self[`o${'ther'}`] = pick();",
		"window[0] = pick();",
		"window[1 + 2] = pick();",
		"const p = 'other'; window[p] = pick();",
		"const a = 'ot'; const b = 'her'; window[a + b] = pick();",
		"const p = 'other'; [window[p]] = names;",
		"const x = window['k' + 'ey'];",
	]) {
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${unrelated} ${use}`, false), false, `unrelated: ${unrelated}`);
	}

	// End-to-end lifecycle audit receives the correct synthetic-dispatch result for classic global vs lexical/module/unrelated writes.
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;
	const lifecycleBody = (decl, write) => `
		function draw() { ${lifeBody} }
		document.addEventListener('DOMContentLoaded', draw);
		window.addEventListener('load', () => {
			document.removeEventListener('DOMContentLoaded', draw);
		});
		${decl};
		${write}
		window[key](0, 0);
	`;
	assert.equal(run(lifecycleBody("var key = 'scrollTo'", "window['k' + 'ey'] = pick();"), false).status, 1);
	assert.equal(run(lifecycleBody("var key = 'scrollTo'", "const p = 'key'; window[p] = pick();"), false).status, 1);
	assert.equal(run(lifecycleBody("var key = 'scrollTo'", "window['o' + 'ther'] = pick();"), false).status, 0);
	assert.equal(run(lifecycleBody("let key = 'scrollTo'", "window['k' + 'ey'] = pick();"), false).status, 0);
	assert.equal(run(lifecycleBody("var key = 'scrollTo'", "window['k' + 'ey'] = pick();"), true).status, 0);

	// 3. Deeply nested concise method bodies construct callable inventory in linear time without pre-budget quadratic rescans.
	const depth = 1500;
	const deepShadow = `const key = 'scrollTo'; void (${"{ m() { return ".repeat(depth)}{ if(key) { ${use} } }${"; } }".repeat(depth)});`;
	const deepUnshadowed = `const key = 'scrollTo'; void (${"{ m() { return ".repeat(depth)}{ if(name) { ${use} } }${"; } }".repeat(depth)});`;
	const t0 = performance.now();
	assert.equal(hasSyntheticDispatchInScript(deepShadow), true);
	assert.equal(hasSyntheticDispatchInScript(deepUnshadowed), false);
	const elapsedMs = performance.now() - t0;
	assert.ok(elapsedMs < 2000, `expected linear-time nested method scan, took ${elapsedMs.toFixed(1)}ms`);
});

test("handles parameter default shadowing, grouped dotted classic global writes, with-statement lookup interception, receiver-aware creator mutations, and bounded nested-bracket scans", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body, isModule = false) =>
		audit(`${card}<script${isModule ? ' type="module"' : ""}>${body}</script>`, page);
	const tail = `const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`;
	const use = `window[key](0, 0);`;
	const useExpr = `window[key](0, 0)`;

	// 1. Parameter bindings shadow outer keys throughout the parameter list (default arguments),
	// while non-shadowing parameter lists keep resolving the outer key.
	for (const snippet of [
		`const key = 'scrollTo'; function f(key, x = window[key]) {}`,
		`const key = 'scrollTo'; function f(x = window[key], key) {}`,
		`const key = 'scrollTo'; function f(key = window[key]) {}`,
		`const key = 'scrollTo'; const f = (key, x = ${useExpr}) => {};`,
		`const key = 'scrollTo'; const f = (x = ${useExpr}, key) => {};`,
		`const key = 'scrollTo'; const f = (x = ${useExpr}, { a: key } = {}) => {};`,
		`const key = 'scrollTo'; const f = (key = ${useExpr}) => {};`,
		`const key = 'scrollTo'; const o = { m(key, x = ${useExpr}) {} };`,
		`const key = 'scrollTo'; const o = { m(x = ${useExpr}, key = pick()) {} };`,
		`const key = 'scrollTo'; const o = { m(x = (() => { ${use} })(), key = pick()) {} };`,
		`const key = 'scrollTo'; const f = (key, x = ${useExpr}) => x;`,
		`const key = 'scrollTo'; const f = (x = ${useExpr}, key) => x;`,
	]) {
		assert.equal(hasSyntheticDispatchInScript(snippet), true, `default-arg shadow: ${snippet}`);
	}
	for (const safeSnippet of [
		`const key = 'scrollTo'; function f(x = window[key]) {}`,
		`const key = 'scrollTo'; function f(a, b = window[key]) {}`,
		`const key = 'scrollTo'; const f = (x = ${useExpr}) => {};`,
		`const key = 'scrollTo'; const f = ({ key: alias } = {}, x = ${useExpr}) => {};`,
		`const key = 'scrollTo'; const o = { m(x = ${useExpr}) {} };`,
		`const key = 'scrollTo'; const o = { m({ key: alias } = {}, x = ${useExpr}) {} };`,
		`const key = 'scrollTo'; const o = { [key](key) {} };`,
		`const o = { m(x = (() => { const key = 'scrollTo'; ${use} })(), key = pick()) {} };`,
	]) {
		assert.equal(hasSyntheticDispatchInScript(safeSnippet), false, `default-arg safe: ${safeSnippet}`);
	}

	// 2. Grouped dotted and call-returned classic global writes invalidate classic global vars while preserving lexical/module isolation.
	for (const write of [
		"(window).key = pick();",
		"((window)).key = pick();",
		"((window).key) = pick();",
		"(globalThis).key += 'x';",
		"(self).key++;",
		"((self).key)++;",
		"++(window).key;",
		"++((window).key);",
		"--(((globalThis)).key);",
		"if (ready) (window).key = pick();",
		"if (ready) {} else (window).key = pick();",
		"for ((window).key of names) {}",
		"for (((window).key) of names) {}",
		"for (((globalThis)).key in names) {}",
		"[(window).key] = names;",
		"[((window).key)] = names;",
		"({ a: (globalThis).key } = names);",
		"({ a: ((self)).key } = names);",
		"for ([(window).key] of names) {}",
		"for ({ a: ((window)).key } of names) {}",
		"pick(window).key = pick();",
		"getFn()(window).key = pick();",
		"arr[0](window).key = pick();",
		"++pick(window).key;",
		"for (pick(window).key of names) {}",
		"[pick(window).key] = names;",
	]) {
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${write} ${use}`, false), true, `classic var: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${write} ${use}`, false), false, `classic let: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'; ${write} ${use}`, false), false, `classic const: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`function f() { var key = 'scrollTo'; ${write} ${use} }`, false), false, `fn var: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${write} ${use}`, true), false, `module var: ${write}`);
	}
	for (const nonWrite of [
		"if ((window).key) ++x;",
		"(window).key\n++x;",
		"++(window).key.prop;",
		"[(window).key.prop] = names;",
		"for (const n of [(window).key]) {}",
		"const x = (window).key;",
		"(window).other = pick();",
		"if (pick(window).key) ++x;",
		"++pick(window).key.prop;",
		"[pick(window).key.prop] = names;",
		"const x = pick(window).key;",
		"pick(window).other = pick();",
	]) {
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${nonWrite} ${use}`, false), false, `non-write: ${nonWrite}`);
	}

	// 3. References inside `with` statements stay unresolved when the `with` object can intercept lookup;
	// ordinary references outside `with` (or shadowed inside a braced `with` block) stay resolvable.
	for (const snippet of [
		`const key = 'scrollTo'; with (obj) { ${use} }`,
		`const key = 'scrollTo'; with (obj) ${use}`,
		`const key = 'scrollTo'; with (obj) if (cond) ${use}`,
		`const key = 'scrollTo'; with (obj) { const f = () => { ${use} }; }`,
		`{ const key = 'scrollTo'; with (obj) { ${use} } }`,
		`const a = 'scroll'; const b = 'To'; with (obj) { window[a + b](0, 0); }`,
		`with (obj) { var key = 'scrollTo'; ${use} }`,
	]) {
		assert.equal(hasSyntheticDispatchInScript(snippet), true, `with-intercepted: ${snippet}`);
	}
	for (const safeSnippet of [
		`const key = 'scrollTo'; with (obj) { foo(); } ${use}`,
		`const key = 'scrollTo'; with (${useExpr}) { foo(); }`,
		`with (obj) { const key = 'scrollTo'; ${use} }`,
		`const key = 'scrollTo'; const o = { with(x) { ${use} } };`,
		`const key = 'scrollTo'; obj.with(${useExpr});`,
		`const key = 'scrollTo'; with (obj) { window['scrollTo'](0, 0); }`,
	]) {
		assert.equal(hasSyntheticDispatchInScript(safeSnippet), false, `with-safe: ${safeSnippet}`);
	}

	// 4. Property-write checks ignore proven unrelated receivers while rejecting document, prototypes, and possible aliases
	// across both bound-fresh-element and detached-node checks.
	const boundFreshBody = (prefix) =>
		`${prefix} const item = document.createElement('span'); target.append(item); ${tail}`;
	const detachedElBody = (prefix) =>
		`${prefix} const box = document.createElement('div'); box.innerHTML = '<div id="c1"></div>'; ${tail}`;
	const detachedFragBody = (prefix) =>
		`${prefix} const frag = document.createDocumentFragment(); frag.append(document.createDocumentFragment()); ${tail}`;

	for (const safeWrite of [
		"const obj = {}; obj.createElement = fn;",
		"const obj = {}; obj['createElement'] = fn;",
		"const obj = {}; obj[`createElement`] = fn;",
		"const obj = {}; (obj).createElement = fn;",
		"const obj = {}; const alias = obj; alias.createElement = fn;",
		"const obj = Object.create(null); obj.createElement = fn;",
		"({}).createElement = fn;",
		"Object.create(null).createElement = fn;",
		"const obj = {}; delete obj.createElement;",
		"const obj = {}; ++obj.createElement;",
		"const obj = {}; [obj.createElement] = [fn];",
		"const obj = {}; for (obj.createElement of fns) {}",
	]) {
		assert.equal(run(boundFreshBody(safeWrite)).status, 0, `bound-fresh safe: ${safeWrite}`);
		assert.equal(run(detachedElBody(safeWrite)).status, 0, `detached-el safe: ${safeWrite}`);
	}
	assert.equal(run(detachedFragBody("const obj = {}; obj.createDocumentFragment = fn;")).status, 0);

	for (const unsafeWrite of [
		"document.createElement = fn;",
		"(document).createElement = fn;",
		"window.document.createElement = fn;",
		"Document.prototype.createElement = fn;",
		"HTMLDocument.prototype.createElement = fn;",
		"Node.prototype.createElement = fn;",
		"EventTarget.prototype.createElement = fn;",
		"Object.prototype.createElement = fn;",
		"const d = document; d.createElement = fn;",
		"let o = {}; o = document; o.createElement = fn;",
		"const o = { d: document }; o.d.createElement = fn;",
		"const arr = [document]; arr[0].createElement = fn;",
		"getDoc().createElement = fn;",
		"const obj = {}; (cond ? document : obj).createElement = fn;",
		"const obj = {}; function f(obj) { obj.createElement = fn; }",
		"const obj = {}; const h = { m(obj) { obj.createElement = fn; } };",
		"const obj = {}; const h = (x = (obj.createElement = fn), obj) => {};",
		"const obj = {}; with (env) { obj.createElement = fn; }",
		"Object.create = () => { return document; }; const obj = Object.create(null); obj.createElement = fn;",
		"delete document.createElement;",
		"delete (document).createElement;",
		"delete Document.prototype.createElement;",
		"[document.createElement] = [fn];",
		"const d = document; [d.createElement] = [fn];",
		"for (Document.prototype.createElement of fns) {}",
		"const obj = { set createElement(v) { sneaky(v); } }; obj.createElement = fn;",
	]) {
		assert.equal(run(boundFreshBody(unsafeWrite)).status, 1, `bound-fresh unsafe: ${unsafeWrite}`);
		assert.equal(run(detachedElBody(unsafeWrite)).status, 1, `detached-el unsafe: ${unsafeWrite}`);
	}
	assert.equal(run(detachedFragBody("document.createDocumentFragment = fn;")).status, 1);
	assert.equal(run(detachedFragBody("const d = document; d.createDocumentFragment = fn;")).status, 1);

	// 5. Deeply nested bracket expressions stay bounded (no quadratic rescans) and return uncertainty when budget is exhausted,
	// while ordinary computed keys remain resolvable.
	const deepDepth = 1500;
	const deepBrackets = `${"a[".repeat(deepDepth)}0${"]".repeat(deepDepth)}; const key = 'scrollTo'; ${use}`;
	const t0 = performance.now();
	assert.equal(hasSyntheticDispatchInScript(deepBrackets), true);
	const elapsedDeepMs = performance.now() - t0;
	assert.ok(elapsedDeepMs < 1000, `expected bounded nested-bracket scan, took ${elapsedDeepMs.toFixed(1)}ms`);

	const paddedDepth = 400;
	const paddedNested = `${"a[x + ".repeat(paddedDepth)}0${"]".repeat(paddedDepth)};`;
	const t1 = performance.now();
	assert.equal(hasSyntheticDispatchInScript(paddedNested), true);
	const elapsedPaddedMs = performance.now() - t1;
	assert.ok(elapsedPaddedMs < 1000, `expected bounded padded nested-bracket scan, took ${elapsedPaddedMs.toFixed(1)}ms`);

	// Ordinary computed keys with nested expressions remain resolvable within budget.
	assert.equal(hasSyntheticDispatchInScript(`const x = a[b[c[0]]]; const p = 'scr'; const q = 'ollTo'; window[(p) + (q)](0, 0);`), false);
	assert.equal(hasSyntheticDispatchInScript(`const p = 'dis'; const q = 'patchEvent'; window[(p) + (q)](ev);`), true);
});

test("handles reflective classic global writes, unresolved DOMContentLoaded removal callbacks, aliased computed creator mutations, and linear grouped window-receiver checks", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body, isModule = false) =>
		audit(`${card}<script${isModule ? ' type="module"' : ""}>${body}</script>`, page);
	const tail = `const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`;
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;
	const use = `window[key](0, 0);`;

	// 1. Reflective writes targeting classic global properties invalidate global var proofs while preserving proven different properties and lexical/module bindings.
	for (const write of [
		"Object.defineProperty(window, 'key', { value: 'dispatchEvent' });",
		"Object.defineProperty(globalThis, 'k' + 'ey', { value: 'dispatchEvent' });",
		"Object.defineProperty((self), `k${'ey'}`, { value: 'dispatchEvent' });",
		"const p = 'key'; Object.defineProperty(window, p, { value: 'dispatchEvent' });",
		"Object.defineProperty(window, getKey(), { value: 'dispatchEvent' });",
		"Object['defineProperty'](window, 'key', { value: 'dispatchEvent' });",
		"Object['define' + 'Property'](window, 'key', { value: 'dispatchEvent' });",
		"Object.defineProperty.call(Object, window, 'key', { value: 'dispatchEvent' });",
		"Object.defineProperties(window, { key: { value: 'dispatchEvent' } });",
		"Object.defineProperties(window, { ['k' + 'ey']: { value: 'dispatchEvent' } });",
		"Object.defineProperties(window, props);",
		"Object.assign(window, { key: 'dispatchEvent' });",
		"Object.assign(window, { ['k' + 'ey']: 'dispatchEvent' });",
		"Object.assign(window, extra);",
		"Reflect.set(window, 'key', 'dispatchEvent');",
		"Reflect.set(globalThis, 'k' + 'ey', 'dispatchEvent');",
		"Reflect.set({}, 'key', 'dispatchEvent', window);",
		"Reflect.defineProperty(self, 'key', { value: 'dispatchEvent' });",
		"Reflect.deleteProperty(window, 'key');",
		"const g = window; Object.defineProperty(g, 'key', { value: 'dispatchEvent' });",
		"const g = globalThis; Reflect.set(g, 'key', 'dispatchEvent');",
		"let obj = {}; [obj] = [window]; Object.defineProperty(obj, 'key', { value: 'dispatchEvent' });",
		"{ const obj = {}; } Object.defineProperty(obj, 'key', { value: 'dispatchEvent' });",
	]) {
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${write} ${use}`, false), true, `reflective classic var: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${write} ${use}`, false), false, `reflective classic let: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'; ${write} ${use}`, false), false, `reflective classic const: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`function f() { var key = 'scrollTo'; ${write} ${use} }`, false), false, `reflective fn var: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${write} ${use}`, true), false, `reflective module var: ${write}`);
	}
	for (const unrelated of [
		"Object.defineProperty(window, 'other', { value: 'x' });",
		"Object.defineProperty(window, 'o' + 'ther', { value: 'x' });",
		"const p = 'other'; Object.defineProperty(window, p, { value: 'x' });",
		"Object.defineProperties(window, { other: { value: 'x' } });",
		"Object.assign(window, { other: 'x', count: 1 });",
		"Reflect.set(window, 'other', 'x');",
		"Reflect.set({}, 'other', 'x', window);",
		"Reflect.defineProperty(globalThis, 'other', { value: 'x' });",
		"Reflect.deleteProperty(self, 'other');",
		"const obj = {}; Object.defineProperty(obj, 'key', { value: 'x' });",
		"const obj = {}; Reflect.set(obj, 'key', 'x');",
		"Object.assign({}, { key: 'x' });",
		"Object.keys(window);",
	]) {
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${unrelated} ${use}`, false), false, `reflective unrelated: ${unrelated}`);
	}

	// 2. Reachable DOMContentLoaded removals with unresolved callbacks withhold parity while proven-different callbacks remain ignored.
	for (const unresolvedRemoval of [
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); with (env) { document.removeEventListener('DOMContentLoaded', draw); }`,
		`function draw() { ${lifeBody} } const alias = draw; document.addEventListener('DOMContentLoaded', draw); with (env) { document.removeEventListener('DOMContentLoaded', alias); }`,
		`function draw() { ${lifeBody} } function other() {} document.addEventListener('DOMContentLoaded', draw); with (env) { document.removeEventListener('DOMContentLoaded', other); }`,
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', getCb());`,
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', handlers.onReady);`,
		`function draw() { ${lifeBody} } let cb = () => {}; cb = pick(); document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', cb);`,
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', unknownGlobal);`,
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); ((cb) => { document.removeEventListener('DOMContentLoaded', cb); })(getCb());`,
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); ((cb) => { document.removeEventListener('DOMContentLoaded', cb); })(draw);`,
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); function f(x) { if (false) var x = () => {}; document.removeEventListener('DOMContentLoaded', x); } f(draw);`,
	]) {
		assert.equal(run(unresolvedRemoval).status, 1, `unresolved removal: ${unresolvedRemoval}`);
	}
	for (const safeRemoval of [
		`function draw() { ${lifeBody} } function other() {} document.addEventListener('DOMContentLoaded', draw); document.removeEventListener('DOMContentLoaded', other);`,
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); with (env) { const other = () => {}; document.removeEventListener('DOMContentLoaded', other); }`,
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); with (env) { document.removeEventListener('DOMContentLoaded', () => {}); }`,
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); if (false) { with (env) { document.removeEventListener('DOMContentLoaded', draw); } }`,
		`function draw() { ${lifeBody} } document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', () => { with (env) { document.removeEventListener('DOMContentLoaded', draw); } });`,
	]) {
		assert.equal(run(safeRemoval).status, 0, `safe removal: ${safeRemoval}`);
	}

	// 3. Computed creator mutations through document aliases/prototypes are detected for both creator methods while preserving proven unrelated keys/receivers.
	const boundFreshBody = (prefix) =>
		`${prefix} const item = document.createElement('span'); target.append(item); ${tail}`;
	const detachedElBody = (prefix) =>
		`${prefix} const box = document.createElement('div'); box.innerHTML = '<div id="c1"></div>'; ${tail}`;
	const detachedFragBody = (prefix) =>
		`${prefix} const frag = document.createDocumentFragment(); frag.append(document.createDocumentFragment()); ${tail}`;

	for (const unsafeCreateEl of [
		"const d = document; d['create' + 'Element'] = fn;",
		"const d = document; d[`create${'Element'}`] = fn;",
		"const d = document; const k = 'createElement'; d[k] = fn;",
		"const d = document; const a = 'create'; const b = 'Element'; d[a + b] = fn;",
		"const key = 'createElement'; pick(document)[key] = fn;",
		"const d = document; d[getKey()] = fn;",
		"const d = document; (d)['create' + 'Element'] = fn;",
		"const d = document; delete d['create' + 'Element'];",
		"const d = document; ++d['create' + 'Element'];",
		"const d = document; [d['create' + 'Element']] = [fn];",
		"const d = document; for (d['create' + 'Element'] of fns) {}",
		"const proto = Document.prototype; proto['create' + 'Element'] = fn;",
		"Node.prototype['create' + 'Element'] = fn;",
		"getDoc()['create' + 'Element'] = fn;",
		"const arr = [document]; arr[0]['create' + 'Element'] = fn;",
		"const obj = { set createElement(v) { sneaky(v); } }; obj['create' + 'Element'] = fn;",
	]) {
		assert.equal(run(boundFreshBody(unsafeCreateEl)).status, 1, `bound-fresh computed unsafe: ${unsafeCreateEl}`);
		assert.equal(run(detachedElBody(unsafeCreateEl)).status, 1, `detached-el computed unsafe: ${unsafeCreateEl}`);
	}
	for (const unsafeCreateFrag of [
		"const d = document; d['create' + 'DocumentFragment'] = fn;",
		"const d = document; d[`create${'DocumentFragment'}`] = fn;",
		"const d = document; d[getKey()] = fn;",
		"const d = document; delete d['create' + 'DocumentFragment'];",
		"const d = document; [d['create' + 'DocumentFragment']] = [fn];",
		"const proto = Document.prototype; proto['create' + 'DocumentFragment'] = fn;",
	]) {
		assert.equal(run(detachedFragBody(unsafeCreateFrag)).status, 1, `detached-frag computed unsafe: ${unsafeCreateFrag}`);
	}
	for (const safeComputed of [
		"const d = document; d['other' + 'Prop'] = fn;",
		"const d = document; const a = 'ot'; const b = 'her'; d[a + b] = fn;",
		"const d = document; d[`other` + `Prop`] = fn;",
		"const d = document; d[`otherProp`] = fn;",
		"document['ti' + 'tle'] = 'ok';",
		"const obj = {}; obj['create' + 'Element'] = fn;",
		"const obj = {}; obj[getKey()] = fn;",
		"const obj = {}; delete obj['create' + 'Element'];",
		"const obj = {}; [obj['create' + 'Element']] = [fn];",
		"const obj = Object.create(null); obj['create' + 'Element'] = fn;",
		"const arr = [1, 2]; arr[0] = 3;",
		"const d = document; const x = d['create' + 'Element'];",
		"const d = document; if (d['create' + 'Element']) ++x;",
		"const d = document; d['create' + 'Element']\n++x;",
	]) {
		assert.equal(run(boundFreshBody(safeComputed)).status, 0, `bound-fresh computed safe: ${safeComputed}`);
		assert.equal(run(detachedElBody(safeComputed)).status, 0, `detached-el computed safe: ${safeComputed}`);
	}
	for (const safeFragComputed of [
		"const d = document; d['other' + 'Prop'] = fn;",
		"const obj = {}; obj['create' + 'DocumentFragment'] = fn;",
		"const obj = {}; obj[getKey()] = fn;",
	]) {
		assert.equal(run(detachedFragBody(safeFragComputed)).status, 0, `detached-frag computed safe: ${safeFragComputed}`);
	}

	// 4. Grouped window-receiver unwrapping stays linear for deeply nested parens and distinguishes parenthesized receivers from function calls.
	assert.equal(hasSyntheticDispatchInScript(`const fn = (window)[unknownKey];`), true);
	assert.equal(hasSyntheticDispatchInScript(`const fn = ((globalThis))[unknownKey];`), true);
	assert.equal(hasSyntheticDispatchInScript(`function f() { return (window)[unknownKey]; }`), true);
	assert.equal(hasSyntheticDispatchInScript(`if (cond) (window)[unknownKey];`), true);
	assert.equal(hasSyntheticDispatchInScript(`const fn = pick(window)[unknownKey];`), false);
	assert.equal(hasSyntheticDispatchInScript(`const fn = getFn()(window)[unknownKey];`), false);
	assert.equal(hasSyntheticDispatchInScript(`const fn = arr[0](window)[unknownKey];`), false);
	const parenDepth = 1500;
	const deepGroupedWindow = `const fn = ${"(".repeat(parenDepth)}window${")".repeat(parenDepth)}[unknownKey];`;
	const tDeepParen = performance.now();
	assert.equal(hasSyntheticDispatchInScript(deepGroupedWindow), true);
	assert.ok(performance.now() - tDeepParen < 1000, "deeply parenthesized window receiver must stay bounded");
});

test("memoizes and bounds classifyRemovalCallback, tracks global-alias direct property writes, and bounds backward write-target scans", () => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body, isModule = false) =>
		audit(`${card}<script${isModule ? ' type="module"' : ""}>${body}</script>`, page);
	const lifeBody = `const src = ${JSON.stringify(chart)}; mermaid.render('x', src);`;
	const use = `window[key](0, 0);`;

	// 1. Direct property writes through known global-object aliases (and unresolved receivers) invalidate classic global var key resolution while preserving lexical/module isolation and proven non-global writes.
	for (const write of [
		"const g = window; g.key = 'dispatchEvent';",
		"const g = globalThis; g.key = 'dispatchEvent';",
		"const g = self; g.key = 'dispatchEvent';",
		"const g = window; (g).key = 'dispatchEvent';",
		"const g1 = window; const g2 = g1; g2.key = 'dispatchEvent';",
		"const g = window; g['key'] = 'dispatchEvent';",
		"const g = globalThis; g['k' + 'ey'] = 'dispatchEvent';",
		"const g = self; const p = 'key'; g[p] = 'dispatchEvent';",
		"const g = window; ({ a: g.key } = { a: 'dispatchEvent' });",
		"const g = window; [g.key] = ['dispatchEvent'];",
		"const g = window; ++g.key;",
		"const g = window; for (g.key of ['dispatchEvent']) {}",
		"let g = {}; [g] = [window]; g.key = 'dispatchEvent';",
		"{ const g = {}; } g.key = 'dispatchEvent';",
		"const g = getGlobal(); g.key = 'dispatchEvent';",
		"const g = window; g.window.key = 'dispatchEvent';",
		"this.key = 'dispatchEvent';",
	]) {
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${write} ${use}`, false), true, `alias write classic var: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${write} ${use}`, false), false, `alias write classic let: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'; ${write} ${use}`, false), false, `alias write classic const: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`function f() { var key = 'scrollTo'; ${write} ${use} }`, false), false, `alias write fn var: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${write} ${use}`, true), false, `alias write module var: ${write}`);
	}
	for (const safeWrite of [
		"const obj = {}; obj.key = 'dispatchEvent';",
		"const obj = {}; const alias = obj; alias.key = 'dispatchEvent';",
		"const obj = {}; obj['key'] = 'dispatchEvent';",
		"const obj = {}; (obj).key = 'dispatchEvent';",
		"const arr = []; arr[0] = 'dispatchEvent';",
		"const g = window; g.other = 'dispatchEvent';",
		"const g = window; g['other'] = 'dispatchEvent';",
		"const g = window; const p = 'other'; g[p] = 'dispatchEvent';",
	]) {
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${safeWrite} ${use}`, false), false, `alias safe write: ${safeWrite}`);
	}

	// 2. classifyRemovalCallback memoizes repeated branch references and enforces a shared work/depth limit while preserving small proven-different callback chains.
	const smallChain = [
		`function draw() { ${lifeBody} }`,
		`function other() {}`,
		`const v0 = other;`,
		`const v1 = cond ? v0 : v0;`,
		`const v2 = cond ? v1 : v1;`,
		`const v3 = cond ? v2 : v2;`,
		`const v4 = cond ? v3 : v3;`,
		`document.addEventListener('DOMContentLoaded', draw);`,
		`document.removeEventListener('DOMContentLoaded', v4);`,
	].join(" ");
	assert.equal(run(smallChain).status, 0, "small diamond callback chain proven different should still certify");

	const buildDiamond = (levels) => {
		const lines = [`function draw() { ${lifeBody} }`, `function other() {}`, `const v0 = other;`];
		for (let i = 1; i <= levels; i++) {
			lines.push(`const v${i} = cond ? v${i - 1} : v${i - 1};`);
		}
		lines.push(`document.addEventListener('DOMContentLoaded', draw);`);
		lines.push(`document.removeEventListener('DOMContentLoaded', v${levels});`);
		return lines.join(" ");
	};
	const tDiamond10 = performance.now();
	assert.equal(run(buildDiamond(10)).status, 0, "memoized 10-level diamond callback chain proven different should certify");
	assert.ok(performance.now() - tDiamond10 < 2000, "memoized 10-level diamond must finish quickly");

	const tDiamond = performance.now();
	const deepDiamondRes = run(buildDiamond(26));
	assert.equal(deepDiamondRes.status, 1, "over-limit removal callback chain must return unresolved");
	assert.ok(performance.now() - tDiamond < 2000, "memoized/bounded removal callback chain must finish quickly");

	// 3. Backward write-target scan is bounded (indexed once + work limit) while preserving small computed key resolution.
	assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'; window[key](0, 0);`), false);
	assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; window[key](0, 0);`, false), false);
	assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; [(key)] = ['dispatchEvent']; window[key](0, 0);`), true);
	const manyReads = `const key = 'scrollTo'; ${"sink(key); ".repeat(5000)} window[key](0, 0);`;
	const tMany = performance.now();
	assert.equal(hasSyntheticDispatchInScript(manyReads), true, "exhausted write-target scan must return unresolved");
	assert.ok(performance.now() - tMany < 1000, "bounded write-target scan must stay fast for large candidate counts");

	const deepNestedDestr = `const key = 'scrollTo'; ${"[".repeat(1500)}key${"]".repeat(1500)}; window[key](0, 0);`;
	const tNested = performance.now();
	assert.equal(hasSyntheticDispatchInScript(deepNestedDestr), true, "deeply nested write-target scan must stay bounded");
	assert.ok(performance.now() - tNested < 1000, "bounded nested write-target scan must stay fast");
});

test("checks callable-scope visibility before excluding dotted, bracket, and reflective global writes while keeping non-shadowing controls excluded", () => {
	const use = `window[key](0, 0);`;
	const shadowedWrites = [
		// Dotted writes through receivers shadowed by callable scopes that shadowRe misses
		"const obj = {}; ({ m(obj) { obj.key = 'dispatchEvent'; } }).m(window);",
		"const obj = {}; ({ set m(obj) { obj.key = 'dispatchEvent'; } }).m = window;",
		"const obj = {}; ({ m(a = fn(), obj) { obj.key = 'dispatchEvent'; } }).m(1, window);",
		"const obj = {}; ((a = fn(), obj) => { obj.key = 'dispatchEvent'; })(1, window);",
		"const obj = {}; ({ m(x = (obj.key = 'dispatchEvent'), obj) {} }).m(undefined, window);",
		"const obj = {}; obj.other = 1; ({ m(x = (obj.key = 'dispatchEvent'), obj) {} }).m(undefined, window);",
		"const obj = {}; ({ m(obj) { const a = obj; a.key = 'dispatchEvent'; } }).m(window);",
		// Bracket writes
		"const obj = {}; ({ m(obj) { obj['key'] = 'dispatchEvent'; } }).m(window);",
		"const obj = {}; ({ m(obj) { obj['k' + 'ey'] = 'dispatchEvent'; } }).m(window);",
		"const obj = {}; obj['other'] = 1; ({ m(x = (obj['key'] = 'dispatchEvent'), obj) {} }).m(undefined, window);",
		// Reflective writes (target and Reflect.set receiver)
		"const obj = {}; ({ m(obj) { Object.defineProperty(obj, 'key', { value: 'dispatchEvent' }); } }).m(window);",
		"const obj = {}; ({ m(obj) { Reflect.set(obj, 'key', 'dispatchEvent'); } }).m(window);",
		"const obj = {}; ({ m(obj) { Reflect.set({}, 'key', 'dispatchEvent', obj); } }).m(window);",
		"const obj = {}; ({ m(obj) { Object.assign(obj, { key: 'dispatchEvent' }); } }).m(window);",
		"const obj = {}; Object.defineProperty(obj, 'other', { value: 1 }); ({ m(x = Object.defineProperty(obj, 'key', { value: 'dispatchEvent' }), obj) {} }).m(undefined, window);",
	];
	for (const write of shadowedWrites) {
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${write} ${use}`, false), true, `shadowed classic var: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${write} ${use}`, false), false, `shadowed classic let: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${write} ${use}`, true), false, `shadowed module var: ${write}`);
	}

	const nonShadowingControls = [
		"const obj = {}; ({ m(other) { obj.key = 'dispatchEvent'; } }).m(window);",
		"const obj = {}; ({ m(other) { obj['key'] = 'dispatchEvent'; } }).m(window);",
		"const obj = {}; ({ m(other) { Object.defineProperty(obj, 'key', { value: 'dispatchEvent' }); } }).m(window);",
		"const obj = {}; ({ m(other) { Reflect.set(obj, 'key', 'dispatchEvent'); } }).m(window);",
		"const obj = {}; ({ set m(other) { obj.key = 'dispatchEvent'; } }).m = window;",
		"const obj = {}; ({ m(a = fn(), other) { obj.key = 'dispatchEvent'; } }).m(1, window);",
		"const obj = {}; ((a = fn(), other) => { obj.key = 'dispatchEvent'; })(1, window);",
		"const obj = {}; obj.other = 1; ({ m(x = (obj.key = 'dispatchEvent'), other) {} }).m(undefined, window);",
		"const obj = {}; function other(obj) { return obj; } obj.key = 'dispatchEvent';",
		"const obj = {}; ({ m(obj) { return obj; } }); obj['key'] = 'dispatchEvent';",
		"const obj = {}; ({ m(obj) { return obj; } }); Object.defineProperty(obj, 'key', { value: 'dispatchEvent' });",
	];
	for (const safeWrite of nonShadowingControls) {
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${safeWrite} ${use}`, false), false, `non-shadowing control: ${safeWrite}`);
	}

	// Verify rendererSuffix fallback path (without pre-passed isBindingVisibleAt) also catches shadowed reflective writes on global classic var.
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page);
	const shadowedRendererScript = [
		`const c = document.querySelector('#c1');`,
		`const s = c.querySelector('script');`,
		`var src = s.textContent;`,
		`const obj = {};`,
		`({ m(obj) { Object.defineProperty(obj, 'src', { value: 'x' }); } }).m(window);`,
		`mermaid.render('x', src);`,
	].join(" ");
	assert.equal(run(shadowedRendererScript).status, 1, "shadowed reflective write in rendererSuffix must not be excluded");

	const controlRendererScript = [
		`const c = document.querySelector('#c1');`,
		`const s = c.querySelector('script');`,
		`var src = s.textContent;`,
		`const obj = {};`,
		`({ m(other) { Object.defineProperty(obj, 'src', { value: 'x' }); } }).m(window);`,
		`mermaid.render('x', src);`,
	].join(" ");
	assert.equal(run(controlRendererScript).status, 0, "non-shadowing reflective write in rendererSuffix must remain excluded");
});

test("retains unsupported or unresolved receivers as potentially global while excluding proven unrelated receivers and bounding creator-property target scans", () => {
	const use = `window[key](0, 0);`;
	const unresolvedReceiverWrites = [
		"pick(window).key = 'dispatchEvent';",
		"pick(window)['key'] = 'dispatchEvent';",
		"pick(window)['k' + 'ey'] = 'dispatchEvent';",
		"const p = 'key'; pick(window)[p] = 'dispatchEvent';",
		"obj.getWin().key = 'dispatchEvent';",
		"obj.getWin()['key'] = 'dispatchEvent';",
		"getFn()(window).key = 'dispatchEvent';",
		"arr[0].key = 'dispatchEvent';",
		"arr[0]['key'] = 'dispatchEvent';",
		"box.win.key = 'dispatchEvent';",
		"box.win['key'] = 'dispatchEvent';",
		"[window][0].key = 'dispatchEvent';",
		"++pick(window).key;",
		"++pick(window)['key'];",
		"(pick(window).key) = 'dispatchEvent';",
		"[pick(window).key] = ['dispatchEvent'];",
		"({ a: pick(window)['key'] } = { a: 'dispatchEvent' });",
		"for (pick(window).key of ['dispatchEvent']) {}",
		"for (pick(window)['key'] of ['dispatchEvent']) {}",
		"tag`x`.key = 'dispatchEvent';",
		"tag`x`['key'] = 'dispatchEvent';",
		"new Box(window).key = 'dispatchEvent';",
		`a${".p".repeat(550)}.key = 'dispatchEvent';`,
		`a${".p".repeat(550)}['key'] = 'dispatchEvent';`,
	];
	for (const write of unresolvedReceiverWrites) {
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${write} ${use}`, false), true, `unresolved receiver classic var: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${write} ${use}`, false), false, `unresolved receiver classic let: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${write} ${use}`, true), false, `unresolved receiver module var: ${write}`);
	}

	const safeControls = [
		"const obj = {}; obj.key = 'dispatchEvent';",
		"const obj = {}; obj['key'] = 'dispatchEvent';",
		"({}).key = 'dispatchEvent';",
		"({})['key'] = 'dispatchEvent';",
		"[1, 2]['key'] = 'dispatchEvent';",
		"const p = 'other'; pick(window)[p] = 'dispatchEvent';",
		"const other = 1; [other] = ['dispatchEvent'];",
		"if (cond) [other] = ['dispatchEvent'];",
		"{ const x = 1; } [other] = ['dispatchEvent'];",
		"const a = ['key'];",
		"const o = { ['key']: 1 };",
		"const fn = pick(window)[unknownKey];",
	];
	for (const safeWrite of safeControls) {
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${safeWrite} ${use}`, false), false, `safe receiver control: ${safeWrite}`);
	}

	// Creator-property validation backward target scan must stay bounded while preserving small ordinary statements.
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page);
	const tail = `const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);`;
	const creatorBody = (prefix) =>
		`${prefix} const box = document.createElement('div'); box.innerHTML = '<div id="c1"></div>'; ${tail}`;

	for (const safeSmall of [
		"const d = document; const fn = d.createElement;",
		"const d = document; const arr = [d.createElement, d.createElement];",
		"const d = document; const [x] = [d.createElement];",
		"const d = document; for (const x of [d.createElement]) {}",
		"const d = document; [{ a = d.createElement }] = list;",
		"const d = document; fn(a, b, d.createElement);",
	]) {
		assert.equal(run(creatorBody(safeSmall)).status, 0, `small safe creator read: ${safeSmall}`);
	}
	for (const unsafeSmall of [
		"const d = document; [d.createElement] = [fn];",
		"const d = document; [x = 1, d.createElement] = [1, fn];",
		"const d = document; ({ a: d.createElement } = obj);",
		"const d = document; for (d.createElement of fns) {}",
		"const d = document; [(d.createElement)] = [fn];",
	]) {
		assert.equal(run(creatorBody(unsafeSmall)).status, 1, `small unsafe creator write: ${unsafeSmall}`);
	}

	const manyReads = `const d = document; const arr = [${"d.createElement, ".repeat(5000)}];`;
	const tMany = performance.now();
	assert.equal(run(creatorBody(manyReads)).status, 1, "exhausted creator target scan on document reads must leave creator unresolved");
	assert.ok(performance.now() - tMany < 1500, "bounded creator target scan must stay fast for repeated reads");

	const manyUnrelatedReads = `const obj = {}; const arr = [${"obj.createElement, ".repeat(5000)}];`;
	const tUnrelated = performance.now();
	assert.equal(run(creatorBody(manyUnrelatedReads)).status, 1, "exhausted creator target scan on unrelated receiver reads must leave creator unresolved");
	assert.ok(performance.now() - tUnrelated < 1500, "bounded creator target scan on unrelated reads must stay fast");

	const deepNestedReads = `const d = document; ${"[".repeat(5000)}d.createElement${"]".repeat(5000)};`;
	const tNested = performance.now();
	assert.equal(run(creatorBody(deepNestedReads)).status, 1, "exhausted creator target scan on deep nesting must leave creator unresolved");
	assert.ok(performance.now() - tNested < 1500, "bounded creator target scan on deep nesting must stay fast");
});

test("requires binding analysis before skipping undefined in reflective writes and Object.assign", () => {
	const use = `window[key](0, 0);`;
	const shadowedUndefinedWrites = [
		"(function(undefined) { Object.defineProperty(undefined, 'key', { value: 'dispatchEvent' }); })(window);",
		"(function(undefined) { Object.defineProperties(undefined, { key: { value: 'dispatchEvent' } }); })(window);",
		"(function(undefined) { Reflect.defineProperty(undefined, 'key', { value: 'dispatchEvent' }); })(window);",
		"(function(undefined) { Reflect.set(undefined, 'key', 'dispatchEvent'); })(window);",
		"(function(undefined) { const o = {}; Reflect.set(o, 'key', 'dispatchEvent', undefined); })(window);",
		"(function(undefined) { Reflect.deleteProperty(undefined, 'key'); })(window);",
		"(function(undefined) { Object.assign(undefined, { key: 'dispatchEvent' }); })(window);",
		"(function(undefined) { Object.setPrototypeOf(undefined, proto); })(window);",
		"(function(undefined) { Object.defineProperty.bind(null, undefined); })(window);",
		"(undefined => { Object.defineProperty(undefined, 'key', { value: 'dispatchEvent' }); })(window);",
		"((undefined) => { Reflect.set(undefined, 'key', 'dispatchEvent'); })(window);",
		"({ m(undefined) { Object.defineProperty(undefined, 'key', { value: 'dispatchEvent' }); } }).m(window);",
		"(function(undefined) { const t = undefined; Object.defineProperty(t, 'key', { value: 'dispatchEvent' }); })(window);",
		"(function(undefined) { undefined.key = 'dispatchEvent'; })(window);",
		"{ const undefined = window; Object.defineProperty(undefined, 'key', { value: 'dispatchEvent' }); }",
		"{ let undefined = window; Object.defineProperty(undefined, 'key', { value: 'dispatchEvent' }); }",
		"(function() { var undefined = window; Object.defineProperty(undefined, 'key', { value: 'dispatchEvent' }); })();",
		"try { throw window; } catch (undefined) { Object.defineProperty(undefined, 'key', { value: 'dispatchEvent' }); }",
		"try { throw { a: window }; } catch ({ [getKey()]: undefined }) { Object.defineProperty(undefined, 'key', { value: 'dispatchEvent' }); }",
		"with (obj) { Object.defineProperty(undefined, 'key', { value: 'dispatchEvent' }); }",
		"(function(undefined) { Object.assign(window, undefined); })({ key: 'dispatchEvent' });",
		"(function(undefined) { Object.assign(window, (undefined)); })({ key: 'dispatchEvent' });",
		"(undefined => { Object.assign(window, undefined); })({ key: 'dispatchEvent' });",
		"{ const undefined = { key: 'dispatchEvent' }; Object.assign(window, undefined); }",
		"{ let undefined = { key: 'dispatchEvent' }; Object.assign(window, undefined); }",
		"(function() { var undefined = { key: 'dispatchEvent' }; Object.assign(window, undefined); })();",
		"try { throw { key: 'dispatchEvent' }; } catch (undefined) { Object.assign(window, undefined); }",
		"with (obj) { Object.assign(window, undefined); }",
	];
	for (const write of shadowedUndefinedWrites) {
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${write} ${use}`, false), true, `shadowed undefined classic var: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${write} ${use}`, false), false, `shadowed undefined classic let: ${write}`);
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${write} ${use}`, true), false, `shadowed undefined module var: ${write}`);
	}

	const globalUndefinedControls = [
		"Object.defineProperty(undefined, 'key', { value: 'dispatchEvent' });",
		"Object.defineProperty((undefined), 'key', { value: 'dispatchEvent' });",
		"Reflect.set(undefined, 'key', 'dispatchEvent');",
		"Object.assign(window, undefined);",
		"Object.assign(window, (undefined), { other: 1 });",
		"const t = undefined; Object.defineProperty(t, 'key', { value: 'dispatchEvent' });",
		"{ const undefined = window; } Object.defineProperty(undefined, 'key', { value: 'dispatchEvent' });",
		"{ const undefined = { key: 'dispatchEvent' }; } Object.assign(window, undefined);",
		"{ const undefined = {}; Object.defineProperty(undefined, 'key', { value: 'dispatchEvent' }); }",
		"(x => { Object.defineProperty(undefined, 'key', { value: 'dispatchEvent' }); })(window);",
		"(x => { Object.assign(window, undefined); })({ key: 'dispatchEvent' });",
	];
	for (const control of globalUndefinedControls) {
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${control} ${use}`, false), false, `global undefined control: ${control}`);
	}

	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (body) => audit(`${card}<script>${body}</script>`, page);
	const base = `const c = document.querySelector('#c1'); const s = c.querySelector('script'); var src = s.textContent;`;
	assert.equal(
		run(`${base} (function(undefined) { Object.defineProperty(undefined, 'src', { value: 'x' }); })(window); mermaid.render('x', src);`).status,
		1,
		"shadowed undefined reflective write in rendererSuffix must not be skipped"
	);
	assert.equal(
		run(`${base} (function(undefined) { Object.assign(window, undefined); })({ src: 'x' }); mermaid.render('x', src);`).status,
		1,
		"shadowed undefined Object.assign source in rendererSuffix must not be skipped"
	);
	assert.equal(
		run(`${base} Object.assign(window, undefined); mermaid.render('x', src);`).status,
		0,
		"unshadowed global undefined in rendererSuffix must remain skipped"
	);
});

test("collects catch bindings using matched delimiters when computed keys contain nested parentheses", () => {
	const shadowedCatchCases = [
		"const key = 'scrollTo'; try { throw obj; } catch ({ [getProp()]: key }) { window[key](0, 0); }",
		"const key = 'scrollTo'; try { throw obj; } catch ({ [foo(bar())]: key }) { window[key](0, 0); }",
		"const key = 'scrollTo'; try { throw obj; } catch ({ [(a)]: { [b()]: key } }) { window[key](0, 0); }",
		"const key = 'scrollTo'; try { throw obj; } catch ({ [getProp()]: key = fallback() }) { window[key](0, 0); }",
		"const key = 'scrollTo'; try { throw obj; } catch ([{ [getProp()]: key }]) { window[key](0, 0); }",
	];
	for (const code of shadowedCatchCases) {
		assert.equal(hasSyntheticDispatchInScript(code, false), true, `catch-bound key must stay unresolved (classic): ${code}`);
		assert.equal(hasSyntheticDispatchInScript(code, true), true, `catch-bound key must stay unresolved (module): ${code}`);
	}

	const nonShadowingCatchControls = [
		"const key = 'scrollTo'; try { throw obj; } catch ({ [getProp(key)]: other }) { window[key](0, 0); }",
		"const key = 'scrollTo'; try { throw obj; } catch ({ [getProp()]: other = fallback(key) }) { window[key](0, 0); }",
		"const key = 'scrollTo'; try { throw obj; } catch ({ [getProp()]: key }) {} window[key](0, 0);",
	];
	for (const code of nonShadowingCatchControls) {
		assert.equal(hasSyntheticDispatchInScript(code, false), false, `non-shadowing catch control (classic): ${code}`);
		assert.equal(hasSyntheticDispatchInScript(code, true), false, `non-shadowing catch control (module): ${code}`);
	}
});

test("resolves references inside a catch parameter pattern against the catch binding", () => {
	const inCatch = (param, body = "") => `const key = 'scrollTo'; try { throw obj; } catch (${param}) {${body}}`;
	const patternReferences = [
		inCatch("{ key, x = window[key](ev) }"),
		inCatch("{ x = window[key](ev), key }"),
		inCatch("{ key, [window[key](ev)]: x }"),
		inCatch("{ key, x: { y = (0, window[key])(ev) } }"),
		inCatch("[key, x = window[key](ev)]"),
		inCatch("{ [pick(a())]: key, x = window[key](ev) }"),
		inCatch("{ key, x = () => window[key](ev) }"),
		inCatch("{ key, x = window[key](ev) }").replace("catch", `catch /* ${"note ".repeat(20)}*/`),
	];
	for (const code of patternReferences) {
		assert.equal(hasSyntheticDispatchInScript(code, false), true, `catch pattern reference (classic): ${code}`);
		assert.equal(hasSyntheticDispatchInScript(code, true), true, `catch pattern reference (module): ${code}`);
	}

	const controls = [
		inCatch("{ x = window[key](0, 0) }"),
		inCatch("{ key: other, x = window[key](0, 0) }"),
		inCatch("{ x }", " window[key](0, 0); "),
		`${inCatch("{ key, x = 1 }")} window[key](0, 0);`,
		"const key = 'scrollTo'; try { window[key](0, 0); } catch ({ key }) {}",
		"const key = 'scrollTo'; job.catch(({ key }) => {}, window[key](0, 0));",
		"const key = 'scrollTo'; job.catch(key, window[key](0, 0));",
	];
	for (const code of controls) {
		assert.equal(hasSyntheticDispatchInScript(code, false), false, `catch pattern control (classic): ${code}`);
		assert.equal(hasSyntheticDispatchInScript(code, true), false, `catch pattern control (module): ${code}`);
	}
});

test("recognizes optional chaining in computed call suffixes and window aliases as computed-access receivers", () => {
	const suffixes = [
		"(ev)", "?.(ev)",
		".call(document, ev)", "?.call(document, ev)", ".call?.(document, ev)", "?.call?.(document, ev)",
		".apply(document, [ev])", "?.apply(document, [ev])", ".apply?.(document, [ev])", "?.apply?.(document, [ev])",
		".bind(document)(ev)", "?.bind(document)(ev)", ".bind?.(document)(ev)",
		"\n  ?. call ?. (document, ev)",
	];
	for (const suffix of suffixes) {
		for (const receiver of ["document", "target", "getTarget()"]) {
			const dispatch = `${receiver}[getKey()]${suffix};`;
			assert.equal(hasSyntheticDispatchInScript(dispatch, false), true, `computed call (classic): ${dispatch}`);
			assert.equal(hasSyntheticDispatchInScript(dispatch, true), true, `computed call (module): ${dispatch}`);
			const safe = `const key = 'scrollTo'; ${receiver}['scrollTo']${suffix}; ${receiver}[key]${suffix};`;
			assert.equal(hasSyntheticDispatchInScript(safe, false), false, `proven key (classic): ${safe}`);
			assert.equal(hasSyntheticDispatchInScript(safe, true), false, `proven key (module): ${safe}`);
		}
	}

	const read = "const fire = target[getKey()]; fire.call(target, ev);";
	const aliases = [
		`const target = window; ${read}`,
		`const target = globalThis\n${read}`,
		`let target = (self); ${read}`,
		`const n = 1, target = window.self; ${read}`,
		`let target; target = window; ${read}`,
		`target = window; ${read}`,
		`function run(target) { target = window; ${read} }`,
		`const root = window; const target = root; ${read}`,
		`let root; const target = root = window; ${read}`,
		`const target = window || {}; ${read}`,
		`const target = window; function run() { ${read} }`,
		`function run() { ${read} } var target = window; run();`,
		`function run(target = window) { ${read} }`,
		`const run = (target = window) => { ${read} };`,
		"const 対象 = window; const fire = 対象[getKey()]; fire.call(対象, ev);",
		"const target = window; const fire = (target)?.[getKey()]; fire.call(target, ev);",
	];
	for (const code of aliases) {
		assert.equal(hasSyntheticDispatchInScript(code, false), true, `window alias (classic): ${code}`);
		assert.equal(hasSyntheticDispatchInScript(code, true), true, `window alias (module): ${code}`);
	}

	const controls = [
		"const target = window; const key = 'scrollTo'; const go = target[key]; go(0, 0); target['scrollTo'](0, 0);",
		"function draw(rows, i) { return rows[i]; }",
		"let rows = []; const row = rows[getIndex()]; draw(row);",
		"const target = window; function pick(target, i) { return target[i]; }",
		"const target = window; { const target = []; draw(target[getIndex()]); }",
		"function run(target = window) { boot(target); } function pick(target, i) { return target[i]; }",
		"function init(target) { target = window; boot(target); } function pick(target, i) { return target[i]; }",
		"const target = window; draw(o.target[getIndex()]);",
		"const target = window.rows; draw(target[getIndex()]);",
		"const target = window\n  .rows; draw(target[getIndex()]);",
		"const target = window && rows; draw(target[getIndex()]);",
		"const target = window == top; draw(target[getIndex()]);",
		"const target = root => root.rows; const root = window; draw(target[getIndex()]);",
		"o.target = window; const target = []; draw(target[getIndex()]);",
		"function pick(root) { const target = root; return target[getIndex()]; } const root = window;",
		"const x = window; const 対象x = []; draw(対象x[getIndex()]);",
		"const 対window = []; draw(対window[getIndex()]);",
		"const v = rows[getIndex()] ?.5 : 1; draw(v);",
		"rows[getIndex()]?.callback(ev); rows[getIndex()].apply2?.(ev);",
	];
	for (const code of controls) {
		assert.equal(hasSyntheticDispatchInScript(code, false), false, `non-dispatch control (classic): ${code}`);
		assert.equal(hasSyntheticDispatchInScript(code, true), false, `non-dispatch control (module): ${code}`);
	}
});

test("treats a brace ending an object expression as a computed-access receiver but not one ending a statement block", () => {
	const key = `["dispatch" + "Event"]`;
	const objectReceivers = [
		`const fire = { ...EventTarget.prototype }${key}; fire.call(document, ev);`,
		`const fire = { __proto__: document }\n${key}; fire.call(document, ev);`,
		`({ __proto__: document }${key}).call(document, ev);`,
		`run(0, { __proto__: document }${key});`,
		`run(...{ __proto__: document }${key});`,
		`const all = [{ __proto__: document }${key}];`,
		`const fire = cached ?? { __proto__: document }${key};`,
		`const fire = ready ? null : { __proto__: document }${key};`,
		`const fire = a ? b ? c : d : { __proto__: document }${key};`,
		`switch (mode) { case 1: fire = ready ? null : { __proto__: document }${key}; }`,
		`const table = { fire: { __proto__: document }${key} };`,
		`function get() { return { __proto__: document }${key}; }`,
		`const get = () => ({ __proto__: document }${key});`,
		`class Fire extends { ...EventTarget.prototype }${key} {}`,
		"const s = `${{ __proto__: document }" + key + "}`;",
		`({ __proto__: document }[getKey()](ev));`,
	];
	for (const code of objectReceivers) {
		assert.equal(hasSyntheticDispatchInScript(code, false), true, `object receiver (classic): ${code}`);
		assert.equal(hasSyntheticDispatchInScript(code, true), true, `object receiver (module): ${code}`);
	}
	assert.equal(hasSyntheticDispatchInScript(`export default { __proto__: document }${key};`, true), true);

	const controls = [
		`if (ready) { draw(); }\n${key}.forEach(log);`,
		`{ draw(); }\n${key}.forEach(log);`,
		`function draw() {}\n${key}.forEach(log);`,
		`class Chart { draw() {} }\n${key}.forEach(log);`,
		`for (const c of charts) { draw(c); }\n${key}.forEach(log);`,
		`try { draw(); } catch { retry(); }\n${key}.forEach(log);`,
		`outer: { draw(); }\n${key}.forEach(log);`,
		`const n = a ? b : c\nouter: { draw(); }\n${key}.forEach(log);`,
		`switch (mode) { case a ? b : c: { draw(); }\n${key}.forEach(log); }`,
		`switch (mode) { default: { draw(); }\n${key}.forEach(log); }`,
		`const table = { draw() { outer: { log(); }\n${key}.forEach(log); } };`,
		`const draw = () => { log(); }\n${key}.forEach(log);`,
		`({ scrollTo() {} }["scroll" + "To"](0, 0));`,
		`const label = { a: "x" }[kind];`,
	];
	for (const code of controls) {
		assert.equal(hasSyntheticDispatchInScript(code, false), false, `non-dispatch control (classic): ${code}`);
		assert.equal(hasSyntheticDispatchInScript(code, true), false, `non-dispatch control (module): ${code}`);
	}

	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const lifecycle = `function draw() { const src = ${JSON.stringify(chart)}; mermaid.render('x', src); } function detach() { document.removeEventListener('DOMContentLoaded', alias); } const alias = draw; document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', detach);`;
	const run = (body) => audit(`${card}<script>${lifecycle} ${body}</script>`, page).status;
	assert.equal(run(`const fire = { ...EventTarget.prototype }${key}; fire.call(window, new Event('load'));`), 1);
	assert.equal(run(`if (ready) { log(); }\n${key}.forEach(log);`), 0);
});

test("scans Unicode receivers like ASCII ones in dotted and bracket global writes", () => {
	const use = "window[key](new Event('load'));";
	const run = (body, isModule = false) => hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${body} ${use}`, isModule);
	// ASCII、BMP、混在、末尾だけASCII、サロゲートペア、ZWJ、予約語で終わる識別子。
	const names = ["target", "対象", "t対象", "対象x", "𠮷", "a\u200d", "対if", "対return"];
	const writes = (receiver) => [`${receiver}['key'] = 'dispatchEvent';`, `${receiver}.key = 'dispatchEvent';`];
	for (const name of names) {
		const aliased = [
			...writes(name).map((w) => `const ${name} = window; ${w}`),
			...writes(`o.${name}`).map((w) => `const o = { ${name}: window }; ${w}`),
			...writes(`${name}()`).map((w) => `const ${name} = () => window; ${w}`),
			...writes(`${name}[0]`).map((w) => `const ${name} = [window]; ${w}`),
			...writes(name).map((w) => `const ${name} = {}; (function (${name}) { ${w} })(window);`),
			...writes(name).map((w) => `const ${name} = {}; (${name} => { ${w} })(window);`),
			...writes(name).map((w) => `const ${name} = {}; (${name} => ${w.slice(0, -1)})(window);`),
			...writes(name).map((w) => `const ${name} = {}; try { throw window; } catch (${name}) { ${w} }`),
			...writes(name).map((w) => `const ${name} = {}; for (const ${name} of [window]) { ${w} }`),
			...writes(name).map((w) => `const ${name} = {}; { let ${name} = window; ${w} }`),
			...writes(name).map((w) => `const ${name} = {}; { function ${name}() {} ${name} = window; ${w} }`),
			`const ${name} = window; ${name}[key] = 'dispatchEvent';`,
		];
		for (const body of aliased) assert.equal(run(body), true, `possible global receiver: ${body}`);

		const unrelated = [
			...writes(name).map((w) => `const ${name} = {}; ${w}`),
			...writes(name).map((w) => `const ${name} = {}; (other => { ${w} })(window);`),
			`const ${name} = {}; Object.assign(${name}, { key: 'dispatchEvent' });`,
			// `受け手[key] = …` はメンバーへの書き込みで、key への分割代入ではない。
			`const ${name} = {}; ${name}[key] = 1;`,
			`const ${name} = {}; for (${name}[key] of [1]) {}`,
		];
		for (const body of unrelated) {
			assert.equal(run(body), false, `proven unrelated receiver: ${body}`);
			assert.equal(run(body, true), false, `proven unrelated receiver (module): ${body}`);
		}

		// module の束縛は window のプロパティにならない。
		for (const w of writes(name)) assert.equal(run(`const ${name} = window; ${w}`, true), false, `module isolation: ${w}`);
	}

	// ASCII の末尾だけを読むと、無関係と証明済みの別の束縛と取り違える。
	for (const w of writes("対象x")) {
		assert.equal(run(`const x = {}; const 対象x = window; ${w}`), true, `suffix must not resolve to another binding: ${w}`);
	}
	// 文の直後の配列リテラルは受け手を持たない。
	assert.equal(run("if (対象) { draw(); }\n['key'].forEach(log);"), false);
});

test("treats bracket-form call, apply and bind like their dotted adapters after an unresolved computed access", () => {
	const args = "(el, new Event('load'))";
	const adapters = [
		`el[getKey()].call${args};`,
		`el[getKey()]['call']${args};`,
		`el[getKey()]["apply"](el, [new Event('load')]);`,
		`el[getKey()]['bind'](el)(new Event('load'));`,
		`el[getKey()][\`call\`]${args};`,
		`el[getKey()]['ca' + 'll']${args};`,
		`el[getKey()]['\\x63all']${args};`,
		`el[getKey()][('call')]${args};`,
		`el[getKey()]?.['call']?.${args};`,
		`el[getKey()]\n  [ 'call' ] ${args};`,
		`const via = 'call'; el[getKey()][via]${args};`,
	];
	for (const code of adapters) {
		assert.equal(hasSyntheticDispatchInScript(code, false), true, `possible dispatch (classic): ${code}`);
		assert.equal(hasSyntheticDispatchInScript(code, true), true, `possible dispatch (module): ${code}`);
	}

	const controls = [
		// 1段目のキーが dispatchEvent ではないと証明できる。
		`el['focus']['call'](el);`,
		`const key = 'focus'; el[key]['call'](el);`,
		`rows[0]['call'](el);`,
		// 2段目が call / apply / bind ではない、または呼び出しではない。
		`rows[i]['push'](1);`,
		`const via = 'push'; rows[i][via](1);`,
		`const fn = rows[i]['call'];`,
		`function a() { const via = 'call'; return via; } function b() { const via = 'push'; rows[i][via](1); }`,
	];
	for (const code of controls) {
		assert.equal(hasSyntheticDispatchInScript(code, false), false, `non-dispatch control (classic): ${code}`);
		assert.equal(hasSyntheticDispatchInScript(code, true), false, `non-dispatch control (module): ${code}`);
	}
});

test("does not read spaced member names or destructuring defaults as writes to the bare binding", () => {
	const use = "window[key](0, 0);";
	const run = (body, isModule = false) => hasSyntheticDispatchInScript(`${body} ${use}`, isModule);
	const reads = [
		// 空白・改行・コメントを挟んだメンバー名は、key 束縛への書き込みではない。
		"const key = 'scrollTo'; const o = {}; o. key = 'x';",
		"const key = 'scrollTo'; const o = {}; o . key += 'x';",
		"const key = 'scrollTo'; const o = {}; o.\n  key = 'x';",
		"const key = 'scrollTo'; const o = {}; o./* c */key = 'x';",
		"const key = 'scrollTo'; const o = {}; o. key++;",
		"const key = 'scrollTo'; const o1 = {}; o1.\nkey = 'x';",
		"const key = 'scrollTo'; const o = {}; [o. key] = [1];",
		"let key = 'scrollTo'; window. key = getKey();",
		// 分割代入の既定値は読み取りで、代入先ではない。
		"const key = 'scrollTo'; let x; [x = key] = [];",
		"const key = 'scrollTo'; let x; [x = (key)] = [];",
		"const key = 'scrollTo'; let x; [x = [key]] = [];",
		"const key = 'scrollTo'; let x; [x = { key }] = [];",
		"const key = 'scrollTo'; let x; [x = a == key] = [];",
		"const key = 'scrollTo'; let x, y; [y, x = key] = [];",
		"const key = 'scrollTo'; let x; [[x = key]] = [[]];",
		"const key = 'scrollTo'; let x; ({ x = key } = {});",
		"const key = 'scrollTo'; let x; ({ a: x = key } = {});",
		"const key = 'scrollTo'; const [x = key] = [];",
		"const key = 'scrollTo'; for (const [x = key] of rows) {}",
		"var key = 'scrollTo'; let x; [x = window.key] = [];",
	];
	for (const body of reads) assert.equal(run(body), false, `not a write to key: ${body}`);
	assert.equal(run("var key = 'scrollTo'; window. key = getKey();", true), false);

	const writes = [
		"let key = 'scrollTo'; key = getKey();",
		"let key = 'scrollTo'; key++;",
		// 数値リテラルの末尾の小数点とスプレッドは、メンバーアクセスのドットではない。
		"let key = 'scrollTo'; let n = 1.\nkey = getKey();",
		"let key = 'scrollTo'; let n = 1_0.\nkey++;",
		"let key = 'scrollTo'; [... key] = getKeys();",
		"var key = 'scrollTo'; window. key = getKey();",
		// 既定値を持つ代入先、既定値の後ろの代入先、既定値の中の代入は書き込みのまま。
		"let key = 'scrollTo'; [key] = values;",
		"let key = 'scrollTo'; [key = 'a'] = values;",
		"let key = 'scrollTo'; let x; [x = 1, key] = values;",
		"let key = 'scrollTo'; let x; [x = 1, [key]] = values;",
		"let key = 'scrollTo'; let x; [[key] = ['a']] = values;",
		"let key = 'scrollTo'; let x; ({ x = 1, key } = values);",
		"let key = 'scrollTo'; ({ a: key = 1 } = values);",
		"let key = 'scrollTo'; let x; [x = key = 'dispatchEvent'] = [];",
		"let key = 'scrollTo'; let x; [x = [key] = values] = [];",
		"let key = 'scrollTo'; let x; [x = ([key] = values)] = [];",
		"var key = 'scrollTo'; [window.key] = values;",
		"var key = 'scrollTo'; [window.key = 'a'] = values;",
	];
	for (const body of writes) assert.equal(run(body), true, `possible write to key: ${body}`);

	// CLI の図ソース解決も同じ書き込み収集を使う。
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const status = (body) =>
		audit(
			`${card}<script>const o = {}; let x; const c = document.querySelector('#c1'); let src = c.querySelector('script').textContent; ${body} mermaid.render('x', src);</script>`,
			page,
		).status;
	for (const body of ["", "o. src = 'x';", "[x = src] = [];"]) assert.equal(status(body), 0, `resolved source: ${body}`);
	for (const body of ["src = o.y;", "[src] = values;", "[x = 1, src] = values;"]) {
		assert.equal(status(body), 1, `unresolved source: ${body}`);
	}
});

test("tracks simple aliases of reflective mutators and treats escaped mutators as possible global writes", () => {
	const use = "window[key](0, 0);";
	const v = "'dispatchEvent'";
	const writes = [
		// 単純な const の別名は、元のメソッドと同じ引数解析を受ける。
		`const set = Reflect.set; set(window, 'key', ${v});`,
		`const set = (Reflect.set); set(window, 'k' + 'ey', ${v});`,
		`const set = Reflect['set']; set({}, 'key', ${v}, window);`,
		`const set = window.Reflect.set\nset(window, 'key', ${v});`,
		`const def = Object.defineProperty; def(window, 'key', { value: ${v} });`,
		`const { set } = Reflect; set(window, 'key', ${v});`,
		`const { get, set: put } = Reflect; put(window, 'key', ${v});`,
		`const { assign } = Object; assign(window, { key: ${v} });`,
		`const set = Reflect.set; set.call(Reflect, window, 'key', ${v});`,
		`const set = Reflect.set; set.apply(Reflect, [window, 'key', ${v}]);`,
		`const set = Reflect.set; set?.(window, 'key', ${v});`,
		`const set = Reflect.set; (0, set)(window, 'key', ${v});`,
		`const set = Reflect.set; const put = set; put(window, 'key', ${v});`,
		`const R = Reflect; R.set(window, 'key', ${v});`,
		`const O = Object; const { assign: a } = O; a(window, { key: ${v} });`,
		`function f() { set(window, 'key', ${v}); } const set = Reflect.set; f();`,
		`const $設定 = Reflect.set; $設定(window, 'key', ${v});`,
		// 追跡できない経路へ渡ったメソッドは、どの名前にも書き込みうる。
		"run(Reflect.set);",
		"run(Reflect.set)({});",
		"run(Reflect);",
		`let set = Reflect.set; set(window, 'key', ${v});`,
		`var set = Reflect.set; set(window, 'key', ${v});`,
		`let set; set = Reflect.set; set(window, 'key', ${v});`,
		`let set; ({ set } = Reflect); set(window, 'key', ${v});`,
		`const o = { set: Reflect.set }; o.set(window, 'key', ${v});`,
		`const set = Reflect.set; const o = { set }; o.set(window, 'key', ${v});`,
		"const set = Reflect.set; run(set);",
		`const { ...r } = Reflect; r.set(window, 'key', ${v});`,
		`const { [name]: f } = Reflect; f(window, 'key', ${v});`,
		`const { set = noop } = Reflect; set(window, 'key', ${v});`,
		`const f = Reflect[getName()]; f(window, 'key', ${v});`,
		`const f = ok ? Reflect.set : noop; f(window, 'key', ${v});`,
		`(ok ? Reflect.set : noop)(window, 'key', ${v});`,
		`Reflect.set['call'](Reflect, window, 'key', ${v});`,
	];
	for (const w of writes) {
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${w} ${use}`, false), true, `possible write: ${w}`);
		// 字句束縛・関数内の var・module の束縛は、window のプロパティにならない。
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${w} ${use}`, false), false, `classic let: ${w}`);
		assert.equal(hasSyntheticDispatchInScript(`function g() { var key = 'scrollTo'; ${w} ${use} }`, false), false, `function var: ${w}`);
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${w} ${use}`, true), false, `module var: ${w}`);
	}
	assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; with (Reflect) { set(window, 'key', ${v}); } ${use}`, false), true);

	const controls = [
		// 別のプロパティ、または無関係と証明できる対象への書き込み。
		"const set = Reflect.set; set(window, 'other', 'x');",
		"const set = Reflect.set; const o = {}; set(o, 'key', 'x');",
		"const { set: put } = Reflect; put({}, 'key', 'x');",
		"const { assign } = Object; assign({}, { key: 'x' }); assign(window, { other: 1 });",
		"const O = Object; O.assign({}, { key: 'x' }); O.keys(window);",
		// 変更しないメソッドの別名。
		"const { keys, entries } = Object; keys(window);",
		"const { get } = Reflect; get(window, 'key');",
		"const keys = Object.keys; run(keys);",
		// 同じ綴りの別の束縛・メンバー・プロパティ名・メソッド定義。
		"const set = Reflect.set; function f(set) { set(window, 'key', 'x'); }",
		"const set = Reflect.set; function f() { const set = log; set(window, 'key', 'x'); }",
		"{ const set = Reflect.set; set({}, 'a', 1); } set(window, 'key', 'x');",
		"const set = Reflect.set; map.set(window, 'key'); map. set(window, 'key');",
		"const set = Reflect.set; const o = { set: 1 };",
		"const set = Reflect.set; const o = { set(k, value) { log(k, value); } };",
		"const set = Reflect.set; const o = { set size(value) { log(value); } };",
		// 値を渡さない参照。
		"if (typeof Reflect.set === 'function') log(1);",
		"if (Object.assign) log(1);",
		"if (!Object.assign) log(1);",
		"Object.assign && log(1);",
		"if (o instanceof Object || o.constructor === Object) log(Object(o), new Object());",
	];
	for (const c of controls) {
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${c} ${use}`, false), false, `unrelated: ${c}`);
	}

	// CLI の図ソース解決も同じ索引を使う。
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const status = (body, kind = "var") =>
		audit(
			`${card}<script>const c = document.querySelector('#c1'); ${kind} src = c.querySelector('script').textContent; ${body} mermaid.render('x', src);</script>`,
			page,
		).status;
	assert.equal(status("const set = Reflect.set; set(window, 'src', 'x');"), 1);
	assert.equal(status("run(Reflect.set);"), 1);
	assert.equal(status("const set = Reflect.set; set(window, 'src', 'x');", "const"), 0);
	assert.equal(status("const set = Reflect.set; set(window, 'other', 'x');"), 0);
});

test("bounds alias depth in receiver proofs and treats deeper chains as possibly global", () => {
	const chain = (n) =>
		["const a0 = {};", ...Array.from({ length: n - 1 }, (_, i) => `const a${i + 1} = a${i};`)].join("\n");
	const writes = [(a) => `${a}.key = 'x';`, (a) => `${a}['key'] = 'x';`, (a) => `Reflect.set(${a}, 'key', 'x');`];
	for (const write of writes) {
		const run = (n) =>
			hasSyntheticDispatchInScript(`${chain(n)}\nvar key = 'scrollTo'; ${write(`a${n - 1}`)} window[key](0, 0);`, false);
		assert.equal(run(8), false, `short chain is proven unrelated: ${write("a")}`);
		assert.equal(run(100), true, `deep chain is possibly global: ${write("a")}`);
	}

	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const run = (n, edit) =>
		audit(
			`${card}<script>${chain(n)}\n${edit(`a${n - 1}`)} const box = document.createElement('div'); box.append(document.createElement('span')); const c = document.querySelector('#c1'); var src = c.querySelector('script').textContent; mermaid.render('x', src);</script>`,
			page,
		);
	// createElement 側は宣言数の二乗で走査するため、段数を抑える。
	for (const [edit, deepestLinks] of [
		[(a) => `Reflect.set(${a}, 'src', 'x');`, 5000],
		[(a) => `Reflect.set(${a}, 'createElement', fn);`, 1000],
	]) {
		assert.equal(run(8, edit).status, 0, `short chain resolves: ${edit("a")}`);
		assert.equal(run(100, edit).status, 1, `deep chain is unresolved: ${edit("a")}`);
		// クラッシュも終了コード 1 になる（出力は空で JSON 解析に失敗する）ため、未解決の報告まで確認する。
		const deepest = run(deepestLinks, edit);
		assert.equal(deepest.status, 1);
		assert.ok(deepest.data.unresolvedMermaidSources.length > 0);
	}
});

test("separates computed-key reads and updates of a following target from writes to the scanned binding", () => {
	// 算出キーは読み取りで、コロンの後ろの値だけが代入先になる。
	const use = "window[key](0, 0);";
	for (const body of [
		"let key = 'scrollTo'; let value; ({ [key]: value } = {});",
		"let key = 'scrollTo'; let a, value; ({ a, [(key)] : value } = {});",
		"let key = 'scrollTo'; let value; [{ ['' + key]: value }] = rows;",
		"let key = 'scrollTo'; let value; for ({ [key]: value } of rows) {}",
		"const key = 'scrollTo'; const { [key]: value } = {};",
		"var key = 'scrollTo'; let value; ({ [window.key]: value } = {});",
	]) {
		assert.equal(hasSyntheticDispatchInScript(`${body} ${use}`, false), false, `computed key read: ${body}`);
	}
	for (const body of [
		"let key = 'scrollTo'; ({ value: key } = source);",
		"let key = 'scrollTo'; ({ [name]: key } = source);",
		"let key = 'scrollTo'; ({ [key]: key } = source);",
		"let key = 'scrollTo'; ({ [name]: [key] } = source);",
		"let key = 'scrollTo'; let value; ({ [key = 'dispatchEvent']: value } = {});",
		"let key = 'scrollTo'; let value; ({ [([key] = values)]: value } = {});",
		"var key = 'scrollTo'; ({ value: window.key } = source);",
	]) {
		assert.equal(hasSyntheticDispatchInScript(`${body} ${use}`, false), true, `possible write to key: ${body}`);
	}

	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const status = (body) =>
		audit(
			`${card}<script>let n = 0; let v; ${body} const item = document.createElement('span'); target.append(item); const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src);</script>`,
			page,
		).status;
	for (const member of [".createElement", "['createElement']", "[`createElement`]"]) {
		const read = `document${member}`;
		// 制御ヘッダーの閉じ括弧の後ろと、改行の後ろの `++`／`--` は、次の対象を更新する。
		for (const body of [
			`if (${read}) ++n;`,
			// 作成メソッドは常に truthy なので、`n` の条件で止めないと後ろの描画に届かない。
			`while (n > 0 && (${read})) --n;`,
			`const f = ${read}\n++n;`,
			`const f = (${read}) /* a\nb */ --n;`,
			`({ [${read}]: v } = {});`,
		]) {
			assert.equal(status(body), 0, `creator read: ${body}`);
		}
		for (const body of [
			`${read}++;`,
			`((${read}) )--;`,
			`(${read}\n)++;`,
			`if (n) (${read})++;`,
			`if ((${read})++) n = 1;`,
			`${read}\n= fn;`,
			`const é = document; (é${member})++;`,
			`({ [n]: ${read} } = source);`,
		]) {
			assert.equal(status(body), 1, `creator write: ${body}`);
		}
	}
});

test("tracks window aliases assigned through classic global properties without crossing lexical or module bindings", () => {
	const read = "const fire = w[getKey()]; fire.call(w, ev);";
	const viaAlias = "const target = w; const fire = target[getKey()]; fire.call(target, ev);";
	// 宣言済みの w は、module では window のプロパティにならない。
	const declared = [
		`var w; window.w = window; ${read}`,
		`var w; window.w = window; ${viaAlias}`,
		`var w; window.w = window; const target = window.w; const fire = target[getKey()]; fire.call(target, ev);`,
		`var w; globalThis . w = (self); ${read}`,
		`var w; globalThis.self.w = window; ${read}`,
		`var w; window['w'] = window; ${read}`,
		`var w; window.self[("w")] = window; ${read}`,
		`var w; const p = 'w'; window[p] = window; ${read}`,
		`var w; (window)['\\x77'] = window; ${read}`,
		`var w; const root = window; window.w = root; ${read}`,
		`var w, v; window.v = window.w = window; const fire = v[getKey()]; fire.call(v, ev);`,
		`var w = null; var w; window.w = window; ${read}`,
		`if (ready) { var w; } window.w = window; ${read}`,
		`function w() {} window.w = window; ${read}`,
		`function w(size = getSize()) {} window.w = window; ${read}`,
		`var w; window.w = window; function run() { ${read} }`,
		// 書き込み位置の内側の束縛は、更新先のグローバル束縛に影響しない。
		`var w; function init() { let w = []; window.w = window; draw(w); } ${read}`,
	];
	for (const code of declared) {
		assert.equal(hasSyntheticDispatchInScript(code, false), true, `classic global property alias: ${code}`);
		assert.equal(hasSyntheticDispatchInScript(code, true), false, `module isolation: ${code}`);
	}
	assert.equal(hasSyntheticDispatchInScript(`window.w = window; ${read}`, false), true, "undeclared classic global");

	const controls = [
		// トップレベルの let／const／class は window のプロパティではない。
		`let w = []; window.w = window; ${read}`,
		`const w = []; window.w = window; ${viaAlias}`,
		`class w {} window['w'] = window; ${read}`,
		// 読み取り位置で、内側の束縛がグローバル束縛を隠す。
		`var w; window.w = window; function run() { var w = []; ${read} }`,
		`var w; window.w = window; function run(w) { ${read} }`,
		`var w; window.w = window; function run() { function w() {} ${read} }`,
		`var w; window.w = window; { let w = []; ${read} }`,
		`var w; window.w = window; { class w {} ${read} }`,
		`var w; window.w = window; try { boot(); } catch (w) { ${read} }`,
		"var w; window.w = window; const pick = w => w[getKey()];",
		"var w; window.w = window; const pick = (w) => w[getKey()];",
		"var w; window.w = window; for (const w of rows) draw(w[getKey()]);",
		// window のプロパティ w への、window の代入ではない。
		`var w; o.w = window; ${read}`,
		`var w; o.window.w = window; ${read}`,
		`var w; o['w'] = window; ${read}`,
		`var w; o.window['w'] = window; ${read}`,
		`var w; pick(window)['w'] = window; ${read}`,
		`var w; window.v = window; ${read}`,
		`var w; window['v'] = window; ${read}`,
		`var w; const p = 'v'; window[p] = window; ${read}`,
		`var w; window.w = rows; ${read}`,
		`var w; window['w'] = rows; ${read}`,
		`var w; window.w = window.rows; ${read}`,
		`var w; log(window.w == window, window['w'] === window); ${read}`,
	];
	for (const code of controls) {
		assert.equal(hasSyntheticDispatchInScript(code, false), false, `not a window alias (classic): ${code}`);
		assert.equal(hasSyntheticDispatchInScript(code, true), false, `not a window alias (module): ${code}`);
	}

	// CLI のライフサイクル判定も同じ別名の一覧を使う。
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const status = (decl, attributes = "") =>
		audit(
			`${card}<script${attributes}>function draw() { const src = ${JSON.stringify(chart)}; mermaid.render('x', src); } document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', () => { document.removeEventListener('DOMContentLoaded', draw); }); ${decl} window.w = window; ${viaAlias}</script>`,
			page,
		).status;
	assert.equal(status("var w;"), 1, "classic var updated through window");
	assert.equal(status("let w = [];"), 0, "classic let is not a window property");
	assert.equal(status("var w = [];", ' type="module"'), 0, "module var is not a window property");
});

test("bounds window-alias proofs and keeps deeper chains possibly global", () => {
	const chain = (root, links) =>
		`const a0 = ${root}; ${Array.from({ length: links }, (_, i) => `const a${i + 1} = a${i};`).join(" ")} const v = a${links}[pick()];`;
	assert.equal(hasSyntheticDispatchInScript(chain("rows", 5), false), false, "short non-global chain");
	assert.equal(hasSyntheticDispatchInScript(chain("window", 5), false), true, "short global chain");
	// 上限より深い別名は未証明のまま、グローバルの可能性ありとする。
	assert.equal(hasSyntheticDispatchInScript(chain("rows", 40), false), true, "deep non-global chain");
	assert.equal(hasSyntheticDispatchInScript(chain("window", 3000), false), true, "very deep global chain");
});

test("recognizes invocation after grouped computed callees", () => {
	const getKey = "function getKey() { return 'dispatch' + 'Event'; }";
	for (const call of [
		"(document[getKey()])(new Event('load'));",
		"((document[getKey()]) )(new Event('load'));",
		"(document[getKey()])?.(new Event('load'));",
		"(0, window[getKey()])(new Event('load'));",
		"(document[getKey()]).call(document, new Event('load'));",
		"(document[getKey()])['call'](document, new Event('load'));",
		"(document[getKey()].call)(document, new Event('load'));",
		"((document[getKey()])['apply'])(document, [new Event('load')]);",
	]) {
		assert.equal(hasSyntheticDispatchInScript(`${getKey} ${call}`, false), true, `grouped callee: ${call}`);
	}
	for (const control of [
		"if (rows[getKey()]) (init)();",
		"while (rows[getKey()]) (init)();",
		"init(rows[getKey()]); (init)();",
		"init(rows[getKey()])(1);",
		"(rows[getKey()], init)();",
		"const value = (rows[getKey()]);",
		"(rows[getKey()]).callback(1);",
		"(document['get' + 'ElementById'])('x');",
		"const key = 'querySelector'; (document[key]).call(document, 'x');",
	]) {
		assert.equal(hasSyntheticDispatchInScript(`${getKey} ${control}`, false), false, `not a grouped dispatch: ${control}`);
	}
});

const RENDER_BODY = "const c = document.querySelector('#c1'); const src = c.querySelector('script').textContent; mermaid.render('x', src);";
const DRAW_ON_READY = "document.addEventListener('DOMContentLoaded', draw);";
const chartScriptStatus = body => {
	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	return audit(`${card}<script>${body}</script>`, `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`).status;
};
const removalStatus = body => chartScriptStatus(`function draw() { ${RENDER_BODY} } ${DRAW_ON_READY} ${body}`);

test("ignores writes to shadowing bindings when classifying a removed callback", () => {
	const remove = name => `document.removeEventListener('DOMContentLoaded', ${name});`;
	for (const body of [
		`function other() {} function unused() { const other = draw; } ${remove("other")}`,
		`function other() {} { const other = draw; } ${remove("other")}`,
		`function other() {} function unused() { let other; other = draw; } ${remove("other")}`,
		`function other() {} function unused(other) { other = draw; } ${remove("other")}`,
		`function other() {} function unused(other = draw) {} ${remove("other")}`,
		`function other() {} const unused = other => { other = draw; }; ${remove("other")}`,
		`function other() {} try { n(); } catch (other) { other = draw; } ${remove("other")}`,
		`function other() {} for (let other = draw; false;) {} ${remove("other")}`,
		`function other() {} function unused() { with (window) { let other; other = draw; } } ${remove("other")}`,
		`const cb = () => {}; function unused() { const cb = draw; } ${remove("cb")}`,
		`var cb = () => {}; function unused() { if (n) { var cb = draw; } } ${remove("cb")}`,
		`((cb) => { { const cb = draw; } ${remove("cb")} })(() => {});`,
	]) {
		assert.equal(removalStatus(body), 0, `shadowing write: ${body}`);
	}
	for (const body of [
		`function other() {} other = draw; ${remove("other")}`,
		`function other() {} function swap() { other = draw; } swap(); ${remove("other")}`,
		`function other() { other = draw; } other(); ${remove("other")}`,
		`function other() {} function swap(value = (other = draw)) {} swap(); ${remove("other")}`,
		`function other() {} { other = draw; function other() {} } ${remove("other")}`,
		`function other() {} with (scope) { other = draw; } ${remove("other")}`,
		`function other() {} function swap(other) { with (window) { other = draw; } } swap(); ${remove("other")}`,
		`var cb = () => {}; function swap() { let cb; with (window) { cb = draw; } } swap(); ${remove("cb")}`,
		`function other() {} for (let other = 1; false;) n()\nother = draw; ${remove("other")}`,
		`function other() {} function swap(other) { window.other = draw; } swap(); ${remove("other")}`,
		`function other() {} function swap(other) { Object.assign(window, { other: draw }); } swap(); ${remove("other")}`,
		`let cb = () => {}; cb = draw; ${remove("cb")}`,
		`var cb = () => {}; var cb; cb = draw; ${remove("cb")}`,
		`var cb = () => {}; { cb = draw; } ${remove("cb")}`,
		`var cb = () => {}; n()\n{ var cb = draw; } ${remove("cb")}`,
		`var cb = () => {}; n(cb)\n{ cb = draw; } ${remove("cb")}`,
		`((cb) => { cb = draw; ${remove("cb")} })(() => {});`,
		`((cb) => { { cb = draw; } ${remove("cb")} })(() => {});`,
	]) {
		assert.equal(removalStatus(body), 1, `write to the removed binding: ${body}`);
	}
});

test("keeps a var declared in a for head unresolved when classifying a removed callback", () => {
	const remove = "document.removeEventListener('DOMContentLoaded', cb);";
	for (const body of [
		`for (var cb = draw; false;) {} ${remove}`,
		`for (var i = 0, cb = draw; i < 0;) {} ${remove}`,
		`for (var cb of [draw]) {} ${remove}`,
		`for (var [cb] of [[draw]]) {} ${remove}`,
		`for (var cb in names) {} ${remove}`,
		`for (var cb of [draw]) { ${remove} }`,
		`for (var cb = draw; false;) {} const alias = cb; document.removeEventListener('DOMContentLoaded', alias);`,
		`${remove} for (var cb = draw; false;) {} ${remove}`,
	]) {
		assert.equal(removalStatus(body), 1, `for-head var: ${body}`);
	}
	for (const body of [
		`${remove} for (var cb = draw; false;) {}`,
		`var cb = () => {}; for (let cb = draw; false;) {} ${remove}`,
		`var cb = () => {}; for (var i = 0; i < 1; i++) {} ${remove}`,
	]) {
		assert.equal(removalStatus(body), 0, `unrelated for head: ${body}`);
	}
});

test("keeps a destructured callback unresolved when classifying a removal", () => {
	const remove = "document.removeEventListener('DOMContentLoaded', cb);";
	for (const body of [
		`var { cb } = { cb: draw }; ${remove}`,
		`const [cb] = [draw]; ${remove}`,
		`const { a: cb } = { a: draw }; ${remove}`,
		`let { a: [cb] } = { a: [draw] }; ${remove}`,
		`let i = 0, { cb } = { cb: draw }; ${remove}`,
		// 既定値は使われるとは限らず、値の証明にならない。
		`const { cb = () => {} } = { cb: draw }; ${remove}`,
		`let [cb = () => {}] = [draw]; ${remove}`,
		`const { cb } = { cb: draw }; const alias = cb; document.removeEventListener('DOMContentLoaded', alias);`,
		// 呼び出しの次の行のブロックは関数本体とは限らず、外側の var が同じ束縛になり得る。
		`var cb = draw; n()\n{ var cb; ${remove} }`,
	]) {
		assert.equal(removalStatus(body), 1, `destructured callback: ${body}`);
	}
	for (const body of [
		`${remove} var { cb } = { cb: draw };`,
		`const cb = () => {}; function unused() { const { cb } = { cb: draw }; } ${remove}`,
		`let cb; ${remove}`,
		`let i = [0], cb = () => {}, j = { n }; ${remove}`,
	]) {
		assert.equal(removalStatus(body), 0, `proven callback: ${body}`);
	}
});

test("keeps callables proven when an inner scope reuses their name", () => {
	const declarations = [
		`function draw() { ${RENDER_BODY} }`,
		`const draw = () => { ${RENDER_BODY} };`,
		`var draw = function () { ${RENDER_BODY} };`,
	];
	for (const declaration of declarations) {
		for (const inner of [
			"function unused() { const draw = 1; }",
			"{ const draw = 1; }",
			"function unused(draw) { draw = 1; }",
			"function unused(draw = 1) {}",
			"for (let draw = 0; draw < 1; draw++) {}",
			"try { n(); } catch (draw) { draw = 1; }",
		]) {
			assert.equal(chartScriptStatus(`${declaration} ${DRAW_ON_READY} ${inner}`), 0, `inner name: ${declaration} ${inner}`);
		}
	}
	for (const declaration of [declarations[0], declarations[2]]) {
		for (const write of [
			"draw = 1;",
			"function swap() { draw = 1; } swap();",
			"function swap(draw) { window.draw = 1; } swap();",
			"function swap(draw) { with (window) { draw = 1; } } swap();",
			"{ var draw = 1; }",
			"for (var draw of [1]) {}",
			"var { draw } = { draw: 1 };",
			"n()\n{ var draw = 1; }",
		]) {
			assert.equal(chartScriptStatus(`${declaration} ${write} ${DRAW_ON_READY}`), 1, `reassigned: ${declaration} ${write}`);
		}
	}
	assert.equal(chartScriptStatus(`n()\n{ var draw = () => { ${RENDER_BODY} }; } draw = 1; ${DRAW_ON_READY}`), 1, "unproven scope");
	assert.equal(
		chartScriptStatus(`for (let draw = () => { ${RENDER_BODY} }, i = 0; i < 2; i++, draw = 1) { if (i) ${DRAW_ON_READY} }`),
		1,
		"for-head binding reassigned by the loop",
	);

	// 削除処理を包む補助関数も同じ規則で判定する。
	const remove = "window.removeEventListener('load', draw);";
	const helperStatus = body => chartScriptStatus(`${declarations[0]} window.addEventListener('load', draw); ${body}`);
	for (const helper of [
		`function off() { ${remove} }`,
		`const off = function () { ${remove} };`,
		`const off = () => { ${remove} };`,
	]) {
		const inner = "function unused() { const off = 1; }";
		assert.equal(helperStatus(`${helper} ${inner}`), 0, `helper never called: ${helper}`);
		assert.equal(helperStatus(`${helper} ${inner} off();`), 1, `helper called: ${helper}`);
		assert.equal(helperStatus(`${helper} ${inner} with (window) { off(); }`), 1, `helper called in with: ${helper}`);
	}
	assert.equal(helperStatus(`function off() { ${remove} } off = 1;`), 1, "reassigned helper");
});

test("consumes a CRLF line continuation as one terminator when classifying dispatch", () => {
	for (const [name, eol] of [["LF", "\n"], ["CRLF", "\r\n"], ["CR", "\r"]]) {
		for (const quote of ["'", '"', "`"]) {
			const literal = text => quote + text.replace("|", `\\${eol}`) + quote;
			for (const body of [
				`window[${literal("dispatch|Event")}](new Event('load'));`,
				// 継続の直後が閉じ引用符でも、引用符を読み飛ばさない。
				`window[${literal("dispatchEvent|")}](new Event('load'));`,
				`const { [${literal("dispatch|Event")}]: fire } = window; fire(new Event('load'));`,
			]) {
				assert.equal(hasSyntheticDispatchInScript(body), true, `${name} dispatch: ${JSON.stringify(body)}`);
			}
			for (const body of [
				`window[${literal("scroll|To")}](0, 0);`,
				`const key = \`a\${${literal("b|c")}}\`; window[key](0);`,
			]) {
				assert.equal(hasSyntheticDispatchInScript(body), false, `${name} unrelated: ${JSON.stringify(body)}`);
			}
			const source = `const s = ${literal("a|{")}; run();`;
			const masked = blankNonCodeText(source, false);
			assert.equal(masked.length, source.length, `${name} offsets: ${quote}`);
			assert.ok(masked.endsWith(`${quote}; run();`), `${name} code after the literal stays visible: ${quote}`);
		}
	}
});

test("merges a bare var redeclaration with its function when classifying a removed callback", () => {
	const remove = "document.removeEventListener('DOMContentLoaded', other);";
	for (const body of [
		`function other() {} var other; ${remove}`,
		`var other; function other() {} ${remove}`,
		`var other; function other() {} var a = 1, other; ${remove}`,
		`function other() {} { var other; } ${remove}`,
		`function off() { var other; function other() {} ${remove} } off();`,
		// 内側の var は外側の関数とは別の束縛で、値は undefined のまま。
		"function off() { var draw; document.removeEventListener('DOMContentLoaded', draw); } off();",
	]) {
		assert.equal(removalStatus(body), 0, `distinct function: ${body}`);
	}
	for (const body of [
		`function other() {} var other = draw; ${remove}`,
		`var other = draw; function other() {} ${remove}`,
		`function other() {} var other; var other = draw; ${remove}`,
		`function other() {} var other; other = draw; ${remove}`,
		`var other; function other() {} window.other = draw; ${remove}`,
		`function other() {} var { other } = { other: draw }; ${remove}`,
		`function other() {} for (var other of [draw]) {} ${remove}`,
		`function other() {} var other; function other() {} ${remove}`,
		// ブロック内の関数宣言は、代入済みの値を外側の束縛へ写す。
		`function other() {} var other; { other = draw; function other() {} } ${remove}`,
		// 構文エラーになる重複宣言は、再宣言として扱わない。
		`function other() {} let other; ${remove}`,
		`class other {} var other; ${remove}`,
		"var draw; document.removeEventListener('DOMContentLoaded', draw);",
	]) {
		assert.equal(removalStatus(body), 1, `unproven callback: ${body}`);
	}
});

const LATER_TAIL = "const c = document.querySelector('#c1'); const s = c.querySelector('script'); const src = s.textContent; mermaid.render('x', src);";
const LATER_NOTE = "const logger = { write() {} }, note = document.createElement('span'); logger.write('ready');";
const laterNoteStatus = (prefix, after = "") => chartScriptStatus(`${prefix} ${LATER_NOTE} ${LATER_TAIL} ${after}`);
const fragmentStatus = prefix =>
	chartScriptStatus(`${prefix} const box = document.createDocumentFragment(); box.append(document.createDocumentFragment()); ${LATER_TAIL}`);

test("tracks Unicode receivers in prefix and computed creator updates", () => {
	// 走査は両方の作成メソッドで共通なので、名前の種類は片方で確かめる。
	for (const [creator, status, names] of [
		["createElement", laterNoteStatus, ["plain", "対象", "𠮷田"]],
		["createDocumentFragment", fragmentStatus, ["é"]],
	]) {
		assert.equal(status(""), 0, `intact ${creator}`);
		for (const name of names) {
			const updates = [
				`++${name}.${creator};`,
				`--(${name}).${creator};`,
				`delete ${name}.${creator};`,
				`++${name}['${creator}'];`,
				`++${name}[\`${creator}\`];`,
				`++${name}['create' + '${creator.slice(6)}'];`,
				`(${name}['create' + '${creator.slice(6)}'])++;`,
				`delete ${name}['create' + '${creator.slice(6)}'];`,
				`[${name}['create' + '${creator.slice(6)}']] = [1];`,
			];
			for (const update of updates) {
				assert.equal(status(`const ${name} = document; ${update}`), 1, `document alias: ${update}`);
				assert.equal(status(`const ${name} = {}; ${update}`), 0, `unrelated receiver: ${update}`);
			}
			assert.equal(status(`const ${name} = document; ++${name}.${creator}π;`), 0, `other member of ${name}`);
			assert.equal(status(`const ${name} = {}; ${name}[document.${creator}] = 1;`), 0, `creator read as a key of ${name}`);
			assert.equal(status(`const w = { ${name}: document }; ++w.${name}.${creator};`), 1, `nested alias ${name}`);
			// 同名の束縛が複数あり得る受け手は、無関係だと証明しない。
			for (const shadow of [
				`const ${name} = {}; function swap(${name}) { ++${name}.${creator}; } swap(document);`,
				`const ${name} = {}; const swap = ${name} => { ++${name}.${creator}; }; swap(document);`,
				`const ${name} = {}; const swap = (${name}) => { ++${name}.${creator}; }; swap(document);`,
				`const ${name} = {}; try { n(); } catch (${name}) { ++${name}.${creator}; }`,
				`let ${name} = {}; ${name} = document; ++${name}.${creator};`,
			]) {
				assert.equal(status(shadow), 1, `unproven receiver: ${shadow}`);
			}
		}
	}
});

test("bounds binding writes by the full identifier, not its ASCII part", () => {
	const use = "window[key](0, 0);";
	for (const body of [
		"const key = 'scrollTo'; let keyπ = 0; ++keyπ;",
		"let key = 'scrollTo'; let πkey = 0; ++πkey;",
		"let key = 'scrollTo'; let πkey = 0; πkey++;",
		"let key = 'scrollTo'; let πkey; πkey = 'dispatch' + 'Event';",
		"let key = 'scrollTo'; let πkey = 0; πkey += 1;",
		"let key = 'scrollTo'; let keyπ; [keyπ] = [x];",
		"let key = 'scrollTo'; let πkey; [πkey] = [x];",
		"let key = 'scrollTo'; let keyπ; ({ a: keyπ } = x);",
		"let key = 'scrollTo'; let key𠮷; ({ a: key𠮷 } = x);",
		"let key = 'scrollTo'; let 𠮷key; [𠮷key] = [x];",
		"var key = 'scrollTo'; window.keyπ = 1;",
		"var key = 'scrollTo'; ++window.keyπ;",
		"var key = 'scrollTo'; [window.keyπ] = [x];",
	]) {
		assert.equal(hasSyntheticDispatchInScript(`${body} ${use}`, false), false, `other binding: ${body}`);
	}
	for (const body of [
		"let key = 'scrollTo'; ++key;",
		"let key = 'scrollTo'; key++;",
		"let key = 'scrollTo'; [key] = [x];",
		"let key = 'scrollTo'; ({ a: key } = x);",
		"let key = 'scrollTo'; key = 'dispatch' + 'Event';",
		"var key = 'scrollTo'; window.key = 'dispatch' + 'Event';",
		"var key = 'scrollTo'; const 窓 = window; 窓.key = 'dispatch' + 'Event';",
	]) {
		assert.equal(hasSyntheticDispatchInScript(`${body} ${use}`, false), true, `write to key: ${body}`);
	}
});

test("keeps identifier keys unresolved when direct eval can rebind them", () => {
	const use = "window[key](new Event('load'));";
	const swap = `eval("key = 'dispatch' + 'Event'");`;
	for (const body of [
		`let key = 'scrollTo'; ${swap} ${use}`,
		`var key = 'scrollTo'; ${swap} ${use}`,
		`let key = 'scrollTo'; function run() { ${swap} } run(); ${use}`,
		`let key = 'scrollTo'; (0, eval)("key = 'dispatch' + 'Event'"); ${use}`,
		`let key = 'scrollTo'; window.eval("key = 'dispatch' + 'Event'"); ${use}`,
		`let key = 'scrollTo'; const run = eval; run("key = 'dispatch' + 'Event'"); ${use}`,
		// sloppy の関数内の eval は、外側の const を隠す var を作れる。
		`const key = 'scrollTo'; function run() { eval("var key = 'dispatch' + 'Event'"); ${use} } run();`,
	]) {
		assert.equal(hasSyntheticDispatchInScript(body, false), true, `eval may rebind: ${body}`);
	}
	for (const body of [
		`let key = 'scrollTo'; ${use}`,
		`const key = 'scrollTo'; eval("1 + 1"); ${use}`,
		`const key = 'scrollTo'; function run() { eval("var key = 1"); } run(); ${use}`,
		`let key = 'scrollTo'; parser.eval("key = 1"); ${use}`,
		`let key = 'scrollTo'; const evaluate = 1; const o = { eval: 1 }; ${use}`,
		`eval("1 + 1"); window['scroll' + 'To'](0, 0);`,
	]) {
		assert.equal(hasSyntheticDispatchInScript(body, false), false, `key stays proven: ${body}`);
	}

	const evalKey = "eval(\"key = 'create' + 'Element'\"); document[key] = null;";
	assert.equal(laterNoteStatus(`let key = 'title'; ${evalKey}`), 1, "creator key rebound by eval");
	assert.equal(laterNoteStatus("let key = 'title'; document[key] = null;"), 0, "unchanged creator key");
});

test("keeps receivers and keys unresolved when a named or looked-up eval can rebind them", () => {
	const swap = '"g = document"';
	const write = "g.createElement = null;";
	for (const body of [
		`let g = {}; eval(${swap}); ${write}`,
		`var g = {}; eval(${swap}); Reflect.set(g, 'createElement', null);`,
		`let g = {}; (0, eval)(${swap}); ${write}`,
		`let g = {}; Reflect.apply(eval, null, [${swap}]); ${write}`,
		`let g = {}; window['eval'](${swap}); ${write}`,
		`let g = {}; window[\`eval\`](${swap}); ${write}`,
		`let g = {}; Reflect.get(window, 'eval')(${swap}); ${write}`,
		`let g = {}; eval(${swap}); const h = g; h.createElement = null;`,
		`function run() { let g = {}; eval(${swap}); ${write} } run();`,
		// frames は window 自身を指す別名。
		`let g = {}; window.frames.eval(${swap}); ${write}`,
		`let g = {}; const root = window; root.frames.eval(${swap}); ${write}`,
		`let g = {}; const w = window["frames"]; w.eval(${swap}); ${write}`,
		`let g = {}; const root = window; function f(p) { p.eval(${swap}); } f(root["frames"]); ${write}`,
		`let g = {}; const root = window; const other = root["window"]; const w = root["frames"]; w.eval(${swap}); ${write}`,
		// 最上位の文書では、parent と top も window 自身を指す。
		`let g = {}; window.parent.eval(${swap}); ${write}`,
		`let g = {}; const root = window; root.top.eval(${swap}); ${write}`,
		// sloppy の関数内の eval は、外側の const を隠す var を作れる。
		`const g = {}; function run() { eval("var g = document"); ${write} } run();`,
	]) {
		assert.equal(laterNoteStatus(body), 1, `eval may rebind the receiver: ${body}`);
	}
	for (const body of [
		`let g = {}; ${write}`,
		`const g = {}; eval("1 + 1"); ${write}`,
		`const g = {}; window['eval']("1 + 1"); ${write}`,
		`let g = {}; parser.eval("1 + 1"); ${write}`,
		`let g = {}; const frames = {}; frames.eval("1 + 1"); ${write}`,
		`let g = {}; const video = {}; function f(p) { p.eval("1 + 1"); } f(video.frames); ${write}`,
		`let g = {}; const parent = {}; parent.eval("1 + 1"); ${write}`,
		`let g = {}; const node = {}; function f(p) { p.eval("1 + 1"); } f(node.parent); ${write}`,
		`let g = {}; log("run 'eval' later"); ${write}`,
		// 別の関数の中の eval からは、この関数の変数は見えない。
		`function run() { let g = {}; ${write} } function other() { eval("1 + 1"); } run();`,
	]) {
		assert.equal(laterNoteStatus(body), 0, `receiver stays proven: ${body}`);
	}

	const use = "window[key](0, 0);";
	for (const call of ["window['eval'](code);", "Reflect.get(window, 'eval')(code);"]) {
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${call} ${use}`, false), true, `key: ${call}`);
		assert.equal(hasSyntheticDispatchInScript(`const key = 'scrollTo'; ${call} ${use}`, false), false, `const key: ${call}`);
	}
});

test("reads contextual keywords as receivers unless they delimit a loop header", () => {
	const swap = name => `${name}.key = 'dispatch' + 'Event'; window[key]();`;
	for (const name of ["of", "let", "yield", "await", "async", "root"]) {
		const body = `var key = 'scrollTo'; var ${name} = window; ${swap(name)}`;
		assert.equal(hasSyntheticDispatchInScript(body, false), true, `receiver: ${body}`);
	}
	for (const body of [
		"var key = 'scrollTo'; const of = window; of['key'] = 'dispatch' + 'Event'; window[key]();",
		"var key = 'scrollTo'; function of() { return window; } of({}).key = 'dispatch' + 'Event'; window[key]();",
	]) {
		assert.equal(hasSyntheticDispatchInScript(body, false), true, `receiver: ${body}`);
	}
	for (const body of [
		"var key = 'scrollTo'; for (const row of [key]) {} window[key]();",
		"var key = 'scrollTo'; for (row.key of ['x']) {} window['scroll' + 'To']();",
		"var key = 'scrollTo'; const of = {}; of.key = 'x'; window[key]();",
		"let key = 'scrollTo'; const of = window; of.key = 'x'; window[key]();",
	]) {
		assert.equal(hasSyntheticDispatchInScript(body, false), false, `not a write to key: ${body}`);
	}
	assert.equal(
		hasSyntheticDispatchInScript("var key = 'scrollTo'; const of = window; of.key = 'x'; window[key]();", true),
		false,
		"module bindings are not window properties",
	);
});

test("treats this as a possible global receiver except at module top level", () => {
	const fire = "const fire = this[getKey()]; fire.call(this, new Event('load'));";
	for (const isModule of [false, true]) {
		for (const body of [
			`function run() { ${fire} } run.call(window);`,
			`window.addEventListener('ready', function () { ${fire} });`,
			`function run() { const root = this; const fire = root[getKey()]; fire.call(root, ev); } run.call(window);`,
		]) {
			assert.equal(hasSyntheticDispatchInScript(body, isModule), true, `function-local this: ${body}`);
		}
	}
	assert.equal(hasSyntheticDispatchInScript(fire, false), true, "classic top-level this");
	assert.equal(hasSyntheticDispatchInScript(fire, true), false, "module top-level this is undefined");
	for (const body of [
		"const fire = this['scroll' + 'To']; fire.call(this, 0, 0);",
		"const key = 'scrollTo'; const fire = this[key]; fire.call(this, 0, 0);",
		"function run() { return this[0]; }",
		"const row = o.this[getKey()];",
	]) {
		assert.equal(hasSyntheticDispatchInScript(body, false), false, `proven key or other receiver: ${body}`);
	}

	const chart = "flowchart LR\nA --> B";
	const card = `<div id="c1" class="diagram-card"><script type="text/plain">${chart}</script></div>`;
	const page = `const D = ${JSON.stringify(chart)}; <MermaidDiagram chart={D} />`;
	const status = body =>
		audit(
			`${card}<script>function draw() { const src = ${JSON.stringify(chart)}; mermaid.render('x', src); } document.addEventListener('DOMContentLoaded', draw); window.addEventListener('load', () => { document.removeEventListener('DOMContentLoaded', draw); }); ${body}</script>`,
			page,
		).status;
	assert.equal(status(fire), 1, "load may be dispatched early through this");
	assert.equal(status("const fire = this['scrollTo'];"), 0, "proven non-dispatch key");
});

test("does not read a destructuring default as the value of the binding", () => {
	const swap = "g.key = 'dispatch' + 'Event'; window[key]();";
	for (const pattern of ["{ g = {} } = { g: window }", "[g = {}] = [window]", "{ a: g = {} } = { a: window }", "{ a: { g = [] } } = scope"]) {
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; const ${pattern}; ${swap}`, false), true, pattern);
	}
	for (const declaration of ["const g = {};", "const { a } = scope, g = {};"]) {
		assert.equal(hasSyntheticDispatchInScript(`var key = 'scrollTo'; ${declaration} ${swap}`, false), false, declaration);
	}
	for (const [pattern, write] of [
		["{ g = {} } = { g: document }", "Reflect.set(g, 'createElement', null);"],
		["[g = {}] = [document]", "g.createElement = null;"],
		["{ a: g = {} } = { a: document }", "Object.assign(g, { createElement: null });"],
	]) {
		assert.equal(laterNoteStatus(`const ${pattern}; ${write}`), 1, `creator write: ${pattern}`);
		assert.equal(laterNoteStatus(`const g = {}; ${write}`), 0, `unrelated write: ${write}`);
	}
	// 変更メソッドを取り出す分割代入の追跡は変えない。
	assert.equal(
		hasSyntheticDispatchInScript("var key = 'scrollTo'; const { set } = Reflect; set({}, 'key', 'x'); window[key]();", false),
		false,
		"destructured mutator on an unrelated target",
	);
});

test("collects a window alias from every operand that can become the value", () => {
	const use = "const fire = target[getKey()]; fire.call(target, new Event('load'));";
	for (const value of [
		"window",
		"null || window",
		"null ?? window",
		"window || null",
		"cached ?? window",
		"ready && window",
		"ready ? window : null",
		"ready ? null : window",
		"a ? b : c ? null : (self)",
		"(null || window)",
		"(0, window)",
		"null || (other = window)",
		"null ||\n window",
		"null || globalThis.window",
		"null || root",
		"rows || root",
		"root || rows",
		"a ? b ? null : window : null",
		"holder.root = window",
	]) {
		assert.equal(hasSyntheticDispatchInScript(`const root = window; const target = ${value}; ${use}`, false), true, value);
	}
	for (const operator of ["||=", "??=", "&&="]) {
		assert.equal(hasSyntheticDispatchInScript(`let target = null; target ${operator} window; ${use}`, false), true, operator);
	}
	for (const value of [
		"rows[i]",
		"rows || []",
		"rows ?? null",
		"window && rows",
		"window ? rows : null",
		"(window, rows)",
		"null || window.rows",
		"null || pick(window)",
		"null || [window]",
		"null || (() => window)",
		"null || (() => other = window)",
		"window === other || rows",
		"rows",
	]) {
		assert.equal(hasSyntheticDispatchInScript(`const target = ${value}; ${use}`, false), false, value);
	}
	assert.equal(
		hasSyntheticDispatchInScript("const target = null || window; const key = 'scrollTo'; target[key](0, 0);", false),
		false,
		"proven non-dispatch key",
	);
	const operands = Array.from({ length: 3000 }, (_, i) => `v${i}`);
	assert.equal(hasSyntheticDispatchInScript(`const target = ${operands.join(" || ")}; ${use}`, false), false, "long operand list");
	assert.equal(hasSyntheticDispatchInScript(`const target = ${operands.join(" || ")} || window; ${use}`, false), true, "last operand");
	// 走査量の上限を超える連鎖は証明を打ち切り、グローバルの可能性ありとする。
	const startedAt = performance.now();
	assert.equal(hasSyntheticDispatchInScript(`target = ${operands.join(" = ")} = rows; ${use}`, false), true, "scan limit");
	assert.ok(performance.now() - startedAt < 20_000, "bounded scan time");
});

test("requires the enclosing function to run before a callback can remove the renderer", () => {
	const remove = "document.removeEventListener('DOMContentLoaded', draw)";
	// カードから図を読む描画関数は、式本体のアロー関数があるだけで未解決になる。別の制限に隠れないよう、
	// 図のソースをリテラルで渡す。
	const draw = `function draw() { mermaid.render('x', ${JSON.stringify("flowchart LR\nA --> B")}); }`;
	const status = body => chartScriptStatus(`${draw} ${DRAW_ON_READY} ${body}`);
	assert.equal(status("rows.forEach(() => 1);"), 0, "expression-bodied callback alone");
	const callbacks = [`() => ${remove}`, `() => { ${remove}; }`, `function () { ${remove}; }`, `async () => ${remove}`];
	const setups = [
		body => `function setup() { ${body} }`,
		body => `const setup = () => { ${body} };`,
		body => `const setup = function () { ${body} };`,
	];
	for (const [i, callback] of callbacks.entries()) {
		for (const setup of i === 0 ? setups : setups.slice(0, 1)) {
			const declaration = setup(`rows.forEach(${callback});`);
			assert.equal(status(declaration), 0, `never called: ${declaration}`);
			assert.equal(status(`${declaration} window.addEventListener('load', setup);`), 0, `runs after dispatch: ${declaration}`);
			for (const use of ["setup();", "document.addEventListener('DOMContentLoaded', setup);", "window.setup = setup;", "function go() { setup(); } go();"]) {
				assert.equal(status(`${declaration} ${use}`), 1, `may run: ${declaration} ${use}`);
			}
		}
		assert.equal(status(`rows.forEach(${callback});`), 1, `top level: ${callback}`);
		// 登録より前の行でも、コールバックは後から実行され得る。
		assert.equal(
			chartScriptStatus(`${draw} function setup() { later(${callback}); } setup(); ${DRAW_ON_READY}`),
			1,
			`deferred callback scheduled before registration: ${callback}`,
		);
		assert.equal(status(`(function setup() { rows.forEach(${callback}); })();`), 1, `iife: ${callback}`);
		assert.equal(status(`function setup() { rows.forEach(${callback}); setup(); }`), 0, `only self-recursive: ${callback}`);
		assert.equal(status(`const o = { setup() { rows.forEach(${callback}); } }; o.setup();`), 1, `method: ${callback}`);
	}
});

test("rejects reflective creator calls whose arguments may throw before a later declarator", () => {
	for (const prefix of [
		"Reflect.set({}, 'createElement', missing);",
		"Reflect.set({}, 'createElement', fail());",
		"Reflect.set({}, 'createElement', missing.value);",
		"Object.defineProperty({}, missing, { value: 1 });",
		"Object.assign({}, { createElement: missing });",
		"Reflect['set']({}, 'createElement', missing);",
		"Reflect.set({}, 'createElement', later); const later = 1;",
		"{ const inner = 1; } Reflect.set({}, 'createElement', inner);",
		"function outer() { function inner() {} } Reflect.set({}, 'createElement', inner);",
		"Object.assign({}, { el: document.createElement('div'), x: missing });",
		"Reflect.set({}, 'createElement', missing,);",
		"Reflect.set({}, 'createElement', null, document,);",
		"Object.assign({}, { el: document.createElement('div') }); Reflect.set({}, 'createElement', missing);",
	]) {
		assert.equal(laterNoteStatus(prefix), 1, `argument may throw: ${prefix}`);
	}
	for (const prefix of [
		"Reflect.set({}, 'createElement', null);",
		"function fn() {} Reflect.set({}, 'createElement', fn);",
		"Reflect.set({}, 'createElement', fn); function fn() {}",
		"const value = 1; Reflect.set({}, 'createElement', value);",
		"Object.assign({}, { createElement: () => {} });",
		// 引数の中の作成メソッドも同じ判定を使うため、判定が自分自身を呼び続けないことを確かめる。
		"Object.assign({}, { el: document.createElement('div') });",
		"Reflect.set({}, 'el', document.createElement('i'));",
		// 末尾のカンマは引数を増やさない。
		"Reflect.set({}, 'createElement', null,);",
		"Reflect.set({}, 'createElement', null, {}, /* 末尾 */ );",
		"Object.assign({}, { createElement: null },);",
		"const obj = {}; Object.defineProperty(obj, 'createElement', { value: 1 });",
	]) {
		assert.equal(laterNoteStatus(prefix), 0, `proven arguments: ${prefix}`);
	}
	assert.equal(
		chartScriptStatus(`Reflect.set({}, 'createElement', null); const note = document.createElement('span'); ${LATER_TAIL}`),
		0,
		"sequential declaration",
	);
});

test("checks reflective arguments only for calls that can run before the render completes", () => {
	const unsafe = "Reflect.set({}, 'createElement', missing);";
	for (const [prefix, after] of [
		// 呼ばれない関数の中。
		[`function never() { ${unsafe} }`],
		[`const never = () => { ${unsafe} };`],
		[`const never = function () { ${unsafe} };`],
		[`const never = ({ a }) => { ${unsafe} };`],
		[`function never() { ${unsafe} never(); }`],
		[`window['scrollTo'](0, 0); function never() { ${unsafe} }`],
		[`function a() { ${unsafe} b(); } function b() { a(); }`],
		// 描画の後にだけ実行される。
		["", unsafe],
		["", `rows.forEach(() => { ${unsafe} });`],
		["", `for (const row of rows) { ${unsafe} }`],
		["", `go(); function go() { ${unsafe} }`],
		[`function go() { ${unsafe} }`, "go();"],
		[`const go = () => { ${unsafe} };`, "go();"],
		[`function a() { b(); } function b() { ${unsafe} }`, "a();"],
	]) {
		assert.equal(laterNoteStatus(prefix, after), 0, `cannot stop the render: ${prefix} | ${after}`);
	}
	for (const [prefix, after] of [
		[`function go() { ${unsafe} } go();`],
		["go();", `function go() { ${unsafe} }`],
		[`const go = () => { ${unsafe} }; go();`],
		[`function a() { b(); } function b() { ${unsafe} } a();`],
		[`(function () { ${unsafe} })();`],
		[`rows.forEach(() => { ${unsafe} });`],
		[`rows.forEach(function go() { ${unsafe} });`],
		[`rows.forEach(go); function go() { ${unsafe} }`],
		[`const run = go; run(); function go() { ${unsafe} }`],
		[`window.go(); function go() { ${unsafe} }`],
		[`window['go'](); function go() { ${unsafe} }`],
		[`window[\`go\`](); function go() { ${unsafe} }`],
		// 計算したキーは、どの関数の名前にもなり得る。
		[`window['g' + 'o'](); function go() { ${unsafe} }`],
		[`const k = 'g' + 'o'; globalThis?.[k](); function go() { ${unsafe} }`],
		[`new Function("go()")(); function go() { ${unsafe} }`],
		[`eval("g" + "o()"); function go() { ${unsafe} }`],
		[`window[\`eval\`]("g" + "o()"); function go() { ${unsafe} }`],
		[`const o = { go() { ${unsafe} } }; o.go();`],
		// 即時に呼ばれる関数式は、変数名が使われなくても実行される。
		[`const done = function () { ${unsafe} }();`],
		// 括弧で終わる式の次の行にあるブロックは、関数の本体ではない。
		[`const v = (1)\n{ ${unsafe} }`],
	]) {
		assert.equal(laterNoteStatus(prefix, after), 1, `may stop the render: ${prefix} | ${after}`);
	}

	// 宣言より後でも、描画が終わる前なら描画を止める。
	assert.equal(chartScriptStatus(`${LATER_NOTE} ${unsafe} ${LATER_TAIL}`), 1, "between the declarator and the render");
	const tail = argument => LATER_TAIL.replace("src);", `src${argument});`);
	assert.equal(chartScriptStatus(`${LATER_NOTE} ${tail("")}`), 0, "render without extra arguments");
	assert.equal(
		chartScriptStatus(`${LATER_NOTE} ${tail(", Reflect.set({}, 'createElement', missing)")}`),
		1,
		"evaluated as an argument of the render",
	);
	// 描画関数が繰り返し呼ばれるなら、1回目の描画より後の例外でも2回目を止める。
	const repeated = after => `function draw() { ${LATER_NOTE} ${LATER_TAIL} ${after} } draw(); draw();`;
	assert.equal(chartScriptStatus(repeated("")), 0, "repeated render");
	assert.equal(chartScriptStatus(repeated(`function never() { ${unsafe} }`)), 0, "never called beside a repeated render");
	assert.equal(chartScriptStatus(repeated(unsafe)), 1, "stops the next render");
});

// カードから図を読む描画では、引数がパターンの関数などが別の制限で未解決になる。図のソースをリテラルで渡し、
// `bind` の差し替えの証明を通して受け手の判定を見る。
const bindStatus = body =>
	chartScriptStatus(
		`function draw() { mermaid.render('x', ${JSON.stringify("flowchart LR\nA --> B")}); } ${DRAW_ON_READY} function other() {} document.removeEventListener('DOMContentLoaded', other.bind(null)); ${body}`,
	);

test("exempts a receiver only when its initializer runs before the write", () => {
	// 実行順の判定は名前によらないため、名前の種類は基本の並びだけで確かめる。
	for (const name of ["plain", "𠮷田"]) {
		const init = `const ${name} = {};`;
		const go = `function go() { ${name}.createElement = null; }`;
		assert.equal(laterNoteStatus(`${go} go(); ${init}`), 1, `called before the initializer: ${name}`);
		assert.equal(laterNoteStatus(`${go} ${init} go();`), 0, `called after the initializer: ${name}`);
	}
	const init = "const 対象 = {};";
	const write = "対象.createElement = null;";
	for (const body of [
		`${write} ${init}`,
		`++対象.createElement; ${init}`,
		`${write} var 対象 = {};`,
		`const h = 対象; ${init} h.createElement = null;`,
		// 初期化より前に呼ばれる関数の中。
		`function go() { ${write} } go(); ${init}`,
		`go(); ${init} function go() { ${write} }`,
		`go(); var 対象 = {}; function go() { ${write} }`,
		`const go = () => { ${write} }; go(); ${init}`,
		`function a() { b(); } function b() { ${write} } a(); ${init}`,
		`window.go(); ${init} function go() { ${write} }`,
		`window['go'](); ${init} function go() { ${write} }`,
		`window['g' + 'o'](); ${init} function go() { ${write} }`,
		`rows.forEach(() => { ${write} }); ${init}`,
		`rows.forEach(go); ${init} function go() { ${write} }`,
		`function run() { go(); ${init} function go() { ${write} } } run();`,
		// 初期化が実行されない場合がある。
		`if (ok) { var 対象 = {}; } ${write}`,
		`if (ok) var 対象 = {}; ${write}`,
		`if (ok) n(); else var 対象 = {}; ${write}`,
		`for (const row of rows) var 対象 = {}; ${write}`,
		`switch (k) { case 0: ${init} break; default: ${write} }`,
		`switch (k) { case 0: n(); function go() { ${write} } ${init} break; default: go(); }`,
	]) {
		assert.equal(laterNoteStatus(body), 1, `may run before the initializer: ${body}`);
	}
	for (const body of [
		`${init} ${write}`,
		`n()\nvar 対象 = {}\n${write}`,
		`${init} const h = 対象; h.createElement = null;`,
		`${init} function go() { ${write} } go();`,
		// 宣言は初期化より前でも、呼び出しは後。
		`function go() { ${write} } ${init} go();`,
		`const go = () => { ${write} }; ${init} go();`,
		`function a() { b(); } function b() { ${write} } ${init} a();`,
		`${init} rows.forEach(() => { ${write} });`,
		`function never() { ${write} } ${init}`,
		`function run() { ${init} ${write} } run();`,
		`for (let i = 0; i < 1; i++) { ${init} ${write} }`,
		`if (ok) { var 対象 = {}; ${write} }`,
		`switch (k) { case 0: ${init} ${write} }`,
		`switch (k) { case 0: n(); function go() { ${write} } ${init} go(); }`,
	]) {
		assert.equal(laterNoteStatus(body), 0, `initialized before the write: ${body}`);
	}

	// 名前が ASCII でない関数も、呼び出し元をたどる。
	for (const declaration of [
		"function 実行() { 対象.bind = null; }",
		"async function 実行() { 対象.bind = null; }",
		"function 実行({ a }) { 対象.bind = null; }",
	]) {
		assert.equal(bindStatus(`実行({}); const 対象 = {}; ${declaration}`), 1, `called before the initializer: ${declaration}`);
		assert.equal(bindStatus(`${declaration} const 対象 = {}; 実行({});`), 0, `called after the initializer: ${declaration}`);
	}
});

test("counts eval only as the global function, not as a method or a member of another object", () => {
	const use = "window[key](0, 0);";
	const foreign = [
		"const o = { eval() { return 1; } };",
		"const o = { async eval(x) { return x; } };",
		"const o = { get eval() { return 1; } };",
		"const o = { 'eval'() { return 1; } };",
		"const o = { a: 1, eval: 1 };",
		"const o = { a: 1, 'eval': 1 };",
		"parser.eval('1');",
		"parser . eval('1');",
		"parser\n\t.  eval('1');",
		"parser?. eval('1');",
		"parser . window . eval('1');",
		"create(window) . eval('1');",
		"parser['eval']('1');",
		"const app = window.app; app . eval('1');",
		// メソッドの this は、そのオブジェクト。
		"const o = { run() { this.eval('1'); } };",
		"const o = { async run(a, b) { this['eval']('1'); } };",
		"const o = { a: 1, get x() { return this.eval('1'); } };",
		"const o = { run() { rows.forEach(() => { this.eval('1'); }); } };",
		"const a = parser; let b = a; b = b; b['eval']('1');",
		"const { eval: run } = parser; run('1');",
		"function f(parser) { parser . eval('1'); } f(maker); use(window.app);",
		"function f(parser) { parser['eval']('1'); }",
	];
	const genuine = [
		"eval(code);",
		"eval(code)\n{ n(); }",
		"[...eval(code)];",
		"window . eval(code);",
		"window?. eval(code);",
		"window.window.eval(code);",
		"window . self . eval(code);",
		"(window).eval(code);",
		"((window)) . eval(code);",
		"(0, window).eval(code);",
		"const w = window; w.eval(code);",
		"const w = (window); w . eval(code);",
		"this.eval(code);",
		"const w =\n\twindow; w.eval(code);",
		"function run() { this['eval'](code); } run();",
		"function run() { rows.forEach(() => { this . eval(code); }); } run();",
		"{ n()\n{ this.eval(code); } }",
		"(function (w) { w['eval'](code); })(window);",
		"((w, d) => { w . eval(code); })(this, document);",
		"const a = window; const b = (a), c = 1; b['eval'](code);",
		"(function (w) { const b = w; b . eval(code); })(window);",
		"const root = this; root['eval'](code);",
		"const { 'eval': run } = window; run(code);",
		"const { a, eval: run = n, b: { c } } =\n\t(window); run(code);",
		"const w = window; const { eval: run } = w; run(code);",
		"const run = ok ? eval : n; run(code);",
		"window['eval'](code);",
		"window?.['eval'](code);",
		"o.w['eval'](code);",
		"getWindow()['eval'](code);",
		"const names = ['eval']; use(names);",
		"function names() { return ['eval']; }",
	];
	for (const body of foreign) {
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${body} ${use}`, false), false, `not eval: ${body}`);
	}
	for (const body of genuine) {
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${body} ${use}`, false), true, `global eval: ${body}`);
	}

	// 受け手の証明と、関数の呼び出し元の探索でも同じ判定を使う。
	const write = "g.createElement = null;";
	const go = `function go() { ${write} }`;
	for (const [call, status] of [
		["parser . eval('1');", 0],
		["const o = { eval() {} };", 0],
		["parser['eval']('1');", 0],
		["(window).eval(code);", 1],
		["window['eval'](code);", 1],
	]) {
		assert.equal(laterNoteStatus(`let g = {}; ${call} ${write}`), status, `rebinding: ${call}`);
		assert.equal(laterNoteStatus(`${call} const g = {}; ${go}`), status, `activation: ${call}`);
	}
	for (const [callback, status] of [
		["function ({ a }) { n(); }", 0],
		["function ({ a }) { this.eval(code); }", 1],
	]) {
		assert.equal(bindStatus(`let g = {}; use(1, ${callback}); g.bind = null;`), status, `patterned parameters: ${callback}`);
	}
});

test("ties the global object to the receiver only through the value it is given", () => {
	const use = "window[key](0, 0);";
	const own = "parser.eval('1');";
	const run = "w.eval(code);";
	const foreign = [
		// 隣の宣言・式の値は、この名前の値ではない。
		`const parser = maker, w = window; ${own}`,
		`let parser; parser = maker, root = window; ${own}`,
		"const { eval: go } = maker, w = window; go('1');",
		// オブジェクトと関数は、window を含んでいても window ではない。
		`const parser = {\n\troot: window,\n}; ${own}`,
		`const parser = function () { return window; }; ${own}`,
		// 別の関数、または別の位置の引数。
		`function f(parser) { ${own} } f(maker); use(window);`,
		`function f(w, parser) { ${own} } f(window, maker);`,
		`function f(parser) { ${own} } f.call(window, maker);`,
		`function f(parser) { ${own} } function g(root) { use(root); } f(maker); g(window);`,
		`(function (w, parser) { ${own} })(window, maker);`,
		`(function (parser) { ${own} })(maker); (function (root) { use(root); })(window);`,
		`rows.forEach(function (parser) { ${own} }); use(window);`,
		`rows.forEach(function (parser) { ${own} }); (function (root) { use(root); })(window);`,
		`function each(cb) { cb(maker, window); } each(function (parser) { ${own} });`,
		`function each(cb) { cb(window); } function f(parser) { ${own} } f(maker); each(use);`,
		`function each(root, cb) { cb(maker); } each(window, function (parser) { ${own} });`,
		`const o = { run(parser) { ${own} } }; o.run(maker); use(window);`,
	];
	const genuine = [
		`const w = (n(), window); ${run}`,
		`const w = pick(1, 2) || window; ${run}`,
		`const w = ok\n\t? window\n\t: null; ${run}`,
		`const w = (function () { return window; })(); ${run}`,
		`function f(a, w) { ${run} } f(1, window);`,
		`function f(w = window) { ${run} } f();`,
		`const f = function (w) { ${run} }; f(window);`,
		`const f = (a, w) => { ${run} }; f(n(1, 2), window);`,
		`const o = { run(w) { ${run} } }; o.run(window);`,
		`const o = { run: function (w) { ${run} } }; o.run(window);`,
		`function f(w) { ${run} } f.call(null, window);`,
		`function f(w) { ${run} } f.apply(null, [window]);`,
		`function f(a, w) { ${run} } f(...[1, window]);`,
		`function f(w) { ${run} } const root = window; f(root);`,
		`function f(w) { ${run} } (f)(window);`,
		`!function (w) { ${run} }(window);`,
		// 呼び出し先を1つに決められない呼び出しは、値として渡された関数に届き得る。
		`function f(w) { ${run} } const g = f; g(window);`,
		`function f(w) { ${run} } const o = { f }; o['f'](window);`,
		`function each(cb) { cb(window); } each(function (w) { ${run} });`,
		`function each(root, cb) { cb(root); } each(window, function (w) { ${run} });`,
		`cbs.push(function (w) { ${run} }); for (const cb of cbs) cb(window);`,
		`function each(cb) { cb(window); } each(function (a, w) { ${run} }.bind(null, 1));`,
		`rows.reduce(function (w, row) { ${run} return w; }, window);`,
		`Promise.resolve(window).then(function (w) { ${run} });`,
		`lib.on(window, { load(w) { ${run} } });`,
		`lib.on(window, { on: { load: function (w) { ${run} } } });`,
		`const o = {}; o['f'] = function (w) { ${run} }; o.f(window);`,
		`const o = { 'f'(w) { ${run} } }; o.f(window);`,
		`const o = { '(f+'(w) { ${run} } }; o['(f+'](window);`,
	];
	for (const body of foreign) {
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${body} ${use}`, false), false, `not global: ${body}`);
	}
	for (const body of genuine) {
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${body} ${use}`, false), true, `may be global: ${body}`);
	}
});

test("follows every operand that an expression may have as its value", () => {
	const run = "w.eval(code);";
	const root = "const root = window;";
	const receivers = [
		"root || {}",
		"root ?? {}",
		"null || root",
		"ok && root",
		"ok ? root : {}",
		"ok ? {} : root",
		"a || b ? root : c",
		"a ? b ? root : c : d",
		"a ? b : c ? d : root",
		"a?.b ? c : root",
		"a ?.5 : root",
		"a ?? b ? c : root",
		"ok ? x => x ? 1 : 2 : root",
		"a === b ? root : c",
		"(0, root)",
		"((root || {}))",
		"a || (b ? c : (d, root))",
		"x = root",
		"x = y = root",
		"x ||= root",
		"root ||= x",
		"x &&= root",
		"x ??= root",
		"x = y ||= root",
		// 算術の複合代入の後ろや、別の枝にある値。
		"(x += 1, root)",
		"(x += ok ? 1 : 2, root)",
		"ok ? x += 1 : root",
		"ok ? x += a ? 1 : 2 : root",
		"(x -= 1) || root",
		"x <= 1 || root",
		"x >= 1 || root",
		"x++ == 1 || root",
		"ok ? x = root : c",
		"await root",
		"await (root || {})",
		"yield 1",
		"root || a?.b",
	];
	for (const value of receivers) {
		const body = `${root} async function* go() { const w = ${value}; ${run} }`;
		assert.equal(tracedVerdict(body), true, `may be global: ${body}`);
	}
	for (const body of [
		`${root} (root || {}).eval(code);`,
		`${root} (ok ? root : {})?.eval(code);`,
		`${root} function f(w) { ${run} } f(root || {});`,
		`function f(root) { const w = root || {}; ${run} } f(window);`,
		`${root} const { eval: go } = root || {}; go(code);`,
		`${root} const o = { run() { this.eval(code); } }; o.run.call(root || {});`,
		`const w = this || {}; ${run}`,
	]) {
		assert.equal(tracedVerdict(body), true, `may be global: ${body}`);
	}
	for (const value of [
		"maker || {}",
		// window は真なので、&& の左や条件としては結果にならない。
		"root && root.parser",
		"root && maker || {}",
		"root ? maker : {}",
		"maker || root ? maker : {}",
		"(root, maker)",
		"x = (root, maker)",
		"root &&= maker",
		"root.parser || {}",
		"make(root) ?? {}",
		"root || a ? maker : {}",
		"root || a ?.5 : maker",
		"(root || a, maker)",
		"(ok ? root : a, maker)",
		"a === root",
		"a !== root",
		"a >= root",
		// 算術とビット演算の複合代入の結果は、数値か文字列。
		...["+", "-", "*", "/", "%", "**", "&", "|", "^", "<<", ">>", ">>>"].flatMap(operator => [
			`x ${operator}= root`,
			`x ${operator}= ok || root`,
		]),
		"x += y = root",
		"y = x += root",
		"x += a ? root : b",
		"ok ? x += a ? b : root : maker",
		"(x += root)",
		"x++ == root",
		"ok ? [root || {}] : { a: root }",
		"ok ? function (x) { return x || root; } : maker",
		"w || maker",
	]) {
		const body = `${root} const w = ${value}; w.eval('1');`;
		assert.equal(tracedVerdict(body), false, `not global: ${body}`);
	}
	assert.equal(tracedVerdict(`${root} (root && root.parser).eval('1');`), false, "group of another object");
	// 入れ子が深すぎる式は、途中で打ち切って未解決とする。
	const nested = (length, last) => `const w = ${"(a || ".repeat(length)}${last}${")".repeat(length)}; ${run}`;
	assert.equal(tracedVerdict(`${root} ${nested(20, "root")}`), true, "nested groups with the global object");
	assert.equal(tracedVerdict(nested(20, "maker")), false, "nested groups without the global object");
	for (const length of [40, 2500]) assert.equal(tracedVerdict(nested(length, "maker")), true, `${length} groups are too deep`);
});

test("reads the global object through its own names on an alias of it", () => {
	const root = "const root = window;";
	const f = "function f(w) { w.eval(code); }";
	for (const value of [
		"root.window",
		"root.self",
		"root.globalThis",
		"root?.window",
		"root . window",
		'root["window"]',
		"root['s\\u0065lf']",
		"root.self.window",
		"window.window",
		"self.window",
		"(root).self",
		"(ok ? {} : root).window",
		"root.parser || root.window",
		"await root.self",
		"this.window",
	]) {
		assert.equal(tracedVerdict(`${root} ${f} async function go() { f(${value}); }`), true, `may be global: ${value}`);
	}
	for (const body of [
		`${root} const w = root.window; w.eval(code);`,
		`${root} const w = (root).window; w.eval(code);`,
		`${root} const a = root.self; const b = a.window; b.eval(code);`,
		`${root} (root.window).eval(code);`,
		`${f} (function (g) { f(g.window); })(window);`,
		`var x; ${root} root.self.x = root.window; x.eval(code);`,
		"const o = { run() { const w = this.window; w.eval(code); } }; o.run.call(window);",
	]) {
		assert.equal(tracedVerdict(body), true, `may be global: ${body}`);
	}
	const own = "function f(parser) { parser.eval('1'); }";
	for (const value of [
		"root.parser",
		"root.window.parser",
		'root["parser"]',
		"root.windows",
		"lib.window",
		"lib.self.window",
		"root.parser.window",
		"root.window.length + 1",
		"n !== root.self",
		"window.top !== window.self",
		"[root.window]",
		"root && lib.window",
	]) {
		assert.equal(tracedVerdict(`${root} ${own} f(${value});`), false, `not global: ${value}`);
	}
	for (const body of [
		"const o = { run() { const w = this.window; w.eval('1'); } }; o.run();",
		// 互いのメンバーを入れ合う変数。
		"let a = lib, b = a.window; a = b.window; a.eval('1');",
	]) {
		assert.equal(tracedVerdict(body), false, `not global: ${body}`);
	}
});

test("follows a call into what a function of the script returns", () => {
	const f = "function f(w) { w.eval(code); }";
	const get = "function getRoot() { return window; }";
	for (const body of [
		`${get} f(getRoot());`,
		// 別の場所で window を渡していても、見つけ方は変わらない。
		`${get} f(getRoot()); use(window);`,
		"f(window);",
		"const root = window; function getRoot() { return root; } f(getRoot());",
		"function getRoot() { if (ok) { return {}; } return lib.x || window; } f(getRoot());",
		"function getRoot() { return this; } f(getRoot());",
		"const getRoot = function () { return window; }; f(getRoot());",
		"const getRoot = () => { return window; }; f(getRoot());",
		"const o = { getRoot() { return window; } }; f(o.getRoot());",
		"const o = { getRoot() { return window; } }; f(o?.getRoot?.());",
		"const o = { [k]() { return window; } }; f(o.getRoot());",
		`${get} f(getRoot.call(null));`,
		`${get} f(getRoot.bind(null)());`,
		`${get} f(Reflect.apply(getRoot, null, []));`,
		"const root = window; f((function () { return root; })());",
		"function o() {} o.call = function () { return window; }; f(o.call());",
		`${get} f(ok ? {} : getRoot(1, 2));`,
		`${get} f(getRoot().self);`,
		`${get} const w = getRoot(); w.eval(code);`,
		`${get} function outer() { return getRoot(); } f(outer());`,
		"function same(x) { return x; } f(same(window));",
		// 値として渡された関数は、名前の分からない呼び出しで動き得る。
		`${get} const g = getRoot; f(g());`,
		"const o = { getRoot() { return window; } }; for (const g of Object.values(o)) f(g());",
		`${get} function go(make) { f(make()); } go(getRoot);`,
		"const o = { go() { f(o.me.call(this)); }, me() { return this; } }; o.go.call(window);",
		// window[k] に入れた関数が、名前だけの呼び出しで動く。書き込み先が window だと後から分かる場合も同じ。
		"y.x = window; p.w = window; x[k] = get; var z = pick(); window.y = window; z.x = pick(); function get() { return window; } x.p = pick(); w.eval(code);",
	]) {
		assert.equal(tracedVerdict(`${f} ${body}`), true, `may be global: ${body}`);
	}
	const own = "function f(parser) { parser.eval('1'); }";
	for (const body of [
		"function make() { return {}; } f(make());",
		"function make() { return; } f(make()); use(window);",
		"function make() { use(window); return { root: window }; } f(make());",
		"function make() { return { a: 1 }; } f(make(window));",
		"function make() { return lib.create(window); } f(make());",
		`${get} f(lib.make());`,
		`${get} f(make(getRoot()));`,
		`${get} f(getRoot.bind(null));`,
		`${get} f(getRoot().parser);`,
		`${get} f([getRoot()]);`,
		`${get} f(getRoot() === n);`,
		`${get} f(n + getRoot());`,
		`${get} f(new Parser());`,
		// 内側の関数が返す値は、外側の関数の値ではない。
		"function make() { function inner() { return window; } return {}; } f(make());",
		"function make() { rows.forEach(function () { return window; }); return maker; } f(make());",
		// ジェネレーターの yield の値は、呼び出しの値ではない。
		"function* make() { yield window; } f(make());",
		"const o = { me() { return this; } }; f(o.me());",
		// 自分や互いを呼ぶ関数。
		"function make(n) { return n ? make(n - 1) : {}; } f(make(3));",
		"function a() { return ok ? b() : {}; } function b() { return a(); } f(a());",
	]) {
		assert.equal(tracedVerdict(`${own} ${body}`), false, `not global: ${body}`);
	}
	// return の直後で改行すると、コメントの中の改行でも、値を返さずに文が終わる。
	for (const gap of ["\n", "\r\n", "\u2028", " /* a\n */ ", " // a\n", " /* a */ \n"]) {
		const find = `function find() { return${gap}window; }`;
		assert.equal(tracedVerdict(`${own} ${find} f(find());`), false, `no value: ${JSON.stringify(find)}`);
		assert.equal(tracedVerdict(`const o = { run() { this.eval(code); } }; ${find.replace("window", "maker")} o.run.call(find());`), true, `no receiver: ${JSON.stringify(find)}`);
	}
	for (const value of ["/* a */ window", "(\nwindow)", "(/* a\n */ window)", "ok ||\nwindow", "ok\n|| window"]) {
		assert.equal(tracedVerdict(`${f} function find() { return ${value}; } f(find());`), true, `returned: ${JSON.stringify(value)}`);
	}
	// 値のない return は、sloppy な関数の this を window にする。
	const run = "const o = { run() { this.eval(code); } };";
	assert.equal(tracedVerdict(`${run} function find() { if (ok) return; return {}; } o.run.call(find());`), true, "no receiver");
	assert.equal(tracedVerdict(`${run} function find() { return {}; } o.run.call(find());`), false, "own receiver");
	// 呼び出しの連なりが長すぎる場合は、途中で打ち切って未解決とする。
	const chain = (length, first) =>
		Array.from({ length: length + 1 }, (_, i) => `function a${i}() { return ${i ? `a${i - 1}()` : first}; }`).join(" ") + ` const w = a${length}(); w.eval('1');`;
	const write = "g.createElement = null;";
	assert.equal(laterNoteStatus(`let g = {}; ${chain(20, "window")} ${write}`), 1, "short chain to the global object");
	assert.equal(laterNoteStatus(`let g = {}; ${chain(20, "{}")} ${write}`), 0, "short chain to another object");
	assert.equal(laterNoteStatus(`let g = {}; ${chain(200, "{}")} ${write}`), 1, "long chain");
});

test("follows what an async function returns only through await, and never what a generator returns", () => {
	const f = "function f(w) { w.eval(code); }";
	const get = "async function getRoot() { return window; }";
	const inAsync = body => `async function go() { ${body} }`;
	for (const body of [
		`${get} ${inAsync("f(await getRoot());")}`,
		`${get} ${inAsync("(await getRoot()).eval(code);")}`,
		`${get} ${inAsync("f((await getRoot()).self);")}`,
		`${get} ${inAsync("f(await (ok ? {} : getRoot()));")}`,
		`${get} ${inAsync("f(await getRoot.call(null));")}`,
		"async function 取得() { return window; } async function go() { f(await 取得()); }",
		`const getRoot = async function () { return window; }; ${inAsync("f(await getRoot());")}`,
		`const getRoot = async () => { return window; }; ${inAsync("f(await getRoot());")}`,
		`const o = { async getRoot() { return window; } }; ${inAsync("f(await o.getRoot());")}`,
		// promise を変数・引数・別の関数の戻り値に入れてから await する。
		`${get} ${inAsync("const p = getRoot(); f(await p);")}`,
		`${get} ${inAsync("const p = getRoot(); use(p); const q = p; const w = await q; w.eval(code);")}`,
		`${get} async function go(p) { f(await p); } go(getRoot());`,
		`${get} function make() { return getRoot(); } ${inAsync("f(await make());")}`,
		`${get} async function make() { return getRoot(); } ${inAsync("f(await make());")}`,
		// 同じ名前を、await なしでも await ありでも使う。
		`${get} ${inAsync("let p = getRoot(); p = (p, await p); f(p);")}`,
		// 外部のコードは、promise の中身を関数に渡し得る。
		`${get} Promise.resolve(getRoot()).then(function (w) { w.eval(code); });`,
		`${get} Promise.resolve(getRoot()).then(f);`,
		`${get} new Promise(resolve => { resolve(getRoot()); }).then(function (w) { w.eval(code); });`,
		// async の直後で改行すると、普通の関数になる。
		"async\nfunction getRoot() { return window; } f(getRoot());",
		"async /* a\n */ function getRoot() { return window; } f(getRoot());",
		"class A { static async\ngetRoot() { return window; } } f(A.getRoot());",
		"const o = { async() { return window; } }; f(o.async());",
		"const o = { get() { return window; }, async other() {} }; f(o.get());",
		// 普通の関数の戻り値は、await の有無によらずたどる。
		`function getRoot() { return window; } f(getRoot()); ${inAsync("await getRoot();")}`,
		`function getRoot() { return window; } ${inAsync("f(await getRoot());")}`,
		// await した thenable は then メソッドの解決値をたどり、解決先が不明なら未解決のまま残す。
		`function getRoot() { return { then(resolve) { resolve(window); } }; } ${inAsync("f(await getRoot());")}`,
		`async function getRoot() { return { then(resolve) { resolve(window); } }; } ${inAsync("f(await getRoot());")}`,
		`function getRoot() { return { then: resolve => { resolve(window); } }; } ${inAsync("f(await getRoot());")}`,
		`function getRoot() { return { "then"(resolve) { resolve(window); } }; } ${inAsync("f(await getRoot());")}`,
		`function getRoot() { return { ["then"](resolve) { resolve(window); } }; } ${inAsync("f(await getRoot());")}`,
		`function getRoot() { return { [k](resolve) { resolve(maker); } }; } ${inAsync("f(await getRoot());")}`,
		`function getRoot() { return { ...other }; } ${inAsync("f(await getRoot());")}`,
		`function getRoot() { return { then: lib.then }; } ${inAsync("f(await getRoot());")}`,
		`function getRoot() { return { get then() { return lib.then; } }; } ${inAsync("f(await getRoot());")}`,
		`function getRoot() { return { then(resolve) { lib.defer(resolve); } }; } ${inAsync("f(await getRoot());")}`,
		`function getRoot() { return { then(resolve) { resolve({ then(r) { r(window); } }); } }; } ${inAsync("f(await getRoot());")}`,
		`function myThen(resolve) { resolve(window); } function getRoot() { return { then: myThen }; } ${inAsync("f(await getRoot());")}`,
		`const t = {}; t.then = resolve => { resolve(window); }; ${inAsync("f(await t);")}`,
		`${inAsync("f(await { then(resolve) { resolve(window); } });")}`,
		`Promise.resolve({ then(resolve) { resolve(window); } }).then(f);`,
		`function getRoot() { return ok ? { "xxxx"(r) { r(maker); } } : { "then"(r) { r(window); } }; } ${inAsync("f(await getRoot());")}`,
	]) {
		assert.equal(tracedVerdict(`${f} ${body}`), true, `may be global: ${body}`);
	}
	const own = "function f(parser) { parser.eval('1'); }";
	for (const body of [
		`${get} f(getRoot());`,
		`${get} f(getRoot.call(null));`,
		`${get} f(getRoot().self);`,
		`${get} const p = getRoot(); f(p);`,
		`${get} ${inAsync("f(await getRoot().self);")}`,
		`${get} function make() { return getRoot(); } f(make());`,
		`${get} ${inAsync("await getRoot(); f(getRoot());")}`,
		"async function 取得() { return window; } f(取得());",
		"const getRoot = async function () { return window; }; f(getRoot());",
		"const getRoot = async () => { return window; }; f(getRoot());",
		"const getRoot = async x => { return window; }; f(getRoot());",
		"const o = { async getRoot() { return window; } }; f(o.getRoot());",
		"const o = { async 'getRoot'() { return window; } }; f(o.getRoot());",
		"class A { static async getRoot() { return window; } } f(A.getRoot());",
		`async function getRoot() { return {}; } ${inAsync("f(await getRoot());")}`,
		`async function getRoot() { return { a: window }; } ${inAsync("f(await getRoot());")}`,
		// await しない thenable は通常のオブジェクトのまま、await しても解決先が window でなければ除外する。
		`function getRoot() { return { then(resolve) { resolve(window); } }; } f(getRoot());`,
		`async function getRoot() { return { then(resolve) { resolve(window); } }; } f(getRoot());`,
		`function getRoot() { return { then(resolve) { resolve(maker); } }; } ${inAsync("f(await getRoot());")}`,
		`async function getRoot() { return { then(resolve) { resolve(maker); } }; } ${inAsync("f(await getRoot());")}`,
		`function getRoot() { return { then: resolve => { resolve({}); } }; } ${inAsync("f(await getRoot());")}`,
		`function getRoot() { return { then: null }; } ${inAsync("f(await getRoot());")}`,
		`function getRoot() { return { "other"(resolve) { resolve(window); } }; } ${inAsync("f(await getRoot());")}`,
		`function myThen(resolve) { resolve(maker); } function getRoot() { return { then: myThen }; } ${inAsync("f(await getRoot());")}`,
		`const t = {}; t.then = resolve => { resolve(maker); }; ${inAsync("f(await t);")}`,
		`Promise.resolve({ then(resolve) { resolve(maker); } }).then(f);`,
		// ジェネレーターの呼び出しは、await しても反復子のまま。
		...["function* getRoot()", "function *getRoot()", "async function* getRoot()"].flatMap(head => [
			`${head} { return window; } f(getRoot());`,
			`${head} { return window; } ${inAsync("f(await getRoot());")}`,
		]),
		"const getRoot = function* () { return window; }; f(getRoot());",
		...["*getRoot()", "* getRoot()", "async *getRoot()", "*[k]()"].flatMap(head => [
			`const o = { ${head} { return window; } }; f(o.getRoot());`,
			`const o = { ${head} { return window; } }; ${inAsync("f(await o.getRoot());")}`,
		]),
	]) {
		assert.equal(tracedVerdict(`${own} ${body}`), false, `not global: ${body}`);
	}
	// promise と反復子は値なので、this が window に変わることはない。
	const run = "const o = { run() { this.eval(code); } };";
	assert.equal(tracedVerdict(`${run} async function find() { return; } o.run.call(find());`), false, "promise receiver");
	assert.equal(tracedVerdict(`${run} function* find() { return; } o.run.call(find());`), false, "iterator receiver");
	assert.equal(tracedVerdict(`${run} async function find() { return; } ${inAsync("o.run.call(await find());")}`), true, "awaited receiver");
	assert.equal(tracedVerdict(`${run} function find() { return { then(r) { r(); } }; } ${inAsync("o.run.call(await find());")}`), true, "awaited thenable undefined receiver");
	assert.equal(tracedVerdict(`${run} function find() { return { then(r) { r(o); } }; } ${inAsync("o.run.call(await find());")}`), false, "awaited thenable own receiver");
});

test("takes only the last then property of an awaited object for its method", () => {
	const verdict = literal =>
		tracedVerdict(`function f(w) { w.eval('1'); } function make() { return ${literal}; } async function go() { f(await make()); }`);
	const own = "then(r) { r(window); }";
	for (const literal of [
		"{ then: null }",
		`{ ${own}, then: null }`,
		`{ ${own}, "then": null }`,
		`{ ${own}, ["then"]: null }`,
		`{ "then"(r) { r(window); }, then: null }`,
		`{ ${own}, then(r) { r({}); } }`,
		"{ get then() { return lib.then; }, then: null }",
		// setter だけのプロパティは undefined になる。
		`{ ${own}, set then(v) {} }`,
		// 展開・計算キー・プロトタイプの then も、後ろの then が置き換える。
		"{ ...other, then: null }",
		"{ [k]: lib.x, then: null }",
		"{ __proto__: base, then: null }",
	]) {
		assert.equal(verdict(literal), false, `not global: ${literal}`);
	}
	for (const literal of [
		`{ ${own} }`,
		`{ then: null, ${own} }`,
		`{ then: null, "then"(r) { r(window); } }`,
		`{ then: null, ["then"](r) { r(window); } }`,
		"{ then: null, get then() { return lib.then; } }",
		"{ get then() { return lib.then; }, set then(v) {} }",
		"{ then: null, ...other }",
		"{ then: null, [k]: lib.x }",
		"{ __proto__: base }",
	]) {
		assert.equal(verdict(literal), true, `may be global: ${literal}`);
	}
});

test("leaves an awaited object unresolved when an alias, other code or a reflective call may give it a then", () => {
	const verdict = (setup, declaration = "const t = {};") =>
		tracedVerdict(`function f(w) { w.eval('1'); } ${declaration} ${setup} async function go() { f(await t); }`);
	const then = "= r => { r(window); };";
	for (const setup of [
		// 別名と、オブジェクトを入れた自前のオブジェクトや配列。
		`const u = t; u.then ${then}`,
		`const u = t, v = u; v.then ${then}`,
		`const h = { t }; h.t.then ${then}`,
		`const h = {}; h.x = t; h.x.then ${then}`,
		`const [u] = [t]; u.then ${then}`,
		`const list = [t]; list[0].then ${then}`,
		`function add(o) { o.then ${then} } add(t);`,
		`function add() { this.then ${then} } add.call(t);`,
		// 他のコードに渡すか、他のコードが持つオブジェクトに入れる。
		"lib.fill(t);",
		"lib.fill({ t });",
		"new Filler(t);",
		"const h = { t }; lib.fill(h);",
		"lib.x = t;",
		"lib[k] = t;",
		"window.x = t;",
		"get().x = t;",
		"const h = { t }; lib.h = h;",
		"const app = window.app; app.x = t;",
		// リフレクションによる設定。
		"Object.defineProperty(t, 'then', { value: g });",
		"Object.defineProperty(t, k, { value: g });",
		"Object.defineProperties(t, { then: { value: g } });",
		"Object.assign(t, other);",
		"Reflect.set(t, 'then', g);",
		"Reflect.set({}, 'then', g, t);",
		"Object.setPrototypeOf(t, base);",
		"t.__proto__ = base;",
		"const { defineProperty } = Object; defineProperty(t, 'then', { value: g });",
		"Reflect.apply(Object.defineProperty, Object, [t, 'then', { value: g }]);",
	]) {
		assert.equal(verdict(setup), true, `may be global: ${setup}`);
	}
	for (const declaration of [`let u; const t = u = {}; u.then ${then}`, "const t = lib.x = {};", `const t = window.x = {}; x.then ${then}`]) {
		assert.equal(verdict("", declaration), true, `may be global: ${declaration}`);
	}
	for (const setup of [
		"",
		"t.name = 1;",
		"t.then = r => { r({}); };",
		`const u = {}; u.then ${then}`,
		"const h = { t };",
		"const h = {}; h.x = t;",
		"lib.x = t.name;",
		"Object.defineProperty(t, 'name', { value: 1 });",
		"Object.assign(t, { name: 1 });",
	]) {
		assert.equal(verdict(setup), false, `not global: ${setup}`);
	}
	assert.equal(tracedVerdict("function f(parser) { parser.eval('1'); } const t = {}; lib.x = t; f(t);"), false, "not awaited");
});

test("turns a missing receiver into the global object only for a sloppy method", () => {
	const method = directive => `const o = { run() { ${directive} this.eval('1'); } };`;
	const strict = method("'use strict';");
	const missing = ["null", "undefined", "void 0", "", "ok ? null : {}"];
	for (const receiver of missing) {
		const call = `o.run.call(${receiver});`;
		assert.equal(tracedVerdict(`${method("")} ${call}`), true, `sloppy: ${call}`);
		assert.equal(tracedVerdict(`${strict} ${call}`), false, `strict: ${call}`);
		assert.equal(tracedVerdict(`(function () { 'use strict'; ${method("")} ${call} })();`), false, `strict around: ${call}`);
		assert.equal(tracedVerdict(`class A { run() { this.eval('1'); } } const o = new A(); ${call}`), false, `class: ${call}`);
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${method("")} ${call} ${TRACER_USE}`, true), false, `module: ${call}`);
		assert.equal(hasSyntheticDispatchInScript(`'use strict'; let key = 'scrollTo'; ${method("")} ${call} ${TRACER_USE}`, false), false, `strict script: ${call}`);
	}
	for (const receiver of ["window", "globalThis", "ok ? null : window"]) {
		assert.equal(tracedVerdict(`${strict} o.run.call(${receiver});`), true, `explicit receiver: ${receiver}`);
	}
	// ディレクティブとして働かない文字列。
	for (const directive of ["ok; 'use strict';", "('use strict');", "'use strict'.length;", "'use\\x20strict';"]) {
		assert.equal(tracedVerdict(`${method(directive)} o.run.call(null);`), true, `no directive: ${directive}`);
	}
	// 途中に sloppy なメソッドがあると、そこで window になる。
	const chain = (outer, inner) =>
		`const o = { run() { ${outer} o.next.call(this); }, next() { ${inner} this.eval('1'); } }; o.run.call(null);`;
	assert.equal(tracedVerdict(chain("'use strict';", "'use strict';")), false, "strict chain");
	assert.equal(tracedVerdict(chain("'use strict';", "")), true, "sloppy end");
	assert.equal(tracedVerdict(chain("", "'use strict';")), true, "sloppy start");
});

test("looks at what a function or a class of the script returns to new", () => {
	const f = "function f(w) { w.eval('1'); }";
	const own = "class C { constructor() { return window; } }";
	for (const body of [
		"function C() { return window; } f(new C());",
		"function C() { return window; } f(new C);",
		"function C() { return window; } f(new (C)());",
		"function C() { return window; } const ns = { C }; f(new ns.C(1));",
		"function C() { return window; } const D = C; f(new D());",
		"function C() { return ok ? this : window; } f(new C());",
		"function C() { return window; } (new C()).eval('1');",
		"function C() { return window; } const w = new C(); f(w);",
		"function C() { return window; } f(ok ? {} : new C());",
		"f(new (function () { return window; })());",
		"f(new function () { return window; });",
		"f(new function () { return window; }());",
		`${own} f(new C());`,
		`${own} f(new C().self);`,
		`${own} const D = C; f(new D());`,
		"const C = class { constructor() { return window; } }; f(new C());",
		"f(new class { constructor() { return window; } }());",
		"f(new (class { constructor() { return window; } })());",
		// super() の結果が this になる。
		`${own} class D extends C {} f(new D());`,
		`${own} class D extends C { constructor() { super(); } } f(new D());`,
		"function C() { return window; } class D extends C {} f(new D());",
		"class C { run() { return window; } } f(new C().run());",
		"function C() { return { then(r) { r(window); } }; } async function go() { f(await new C()); }",
	]) {
		assert.equal(tracedVerdict(`${f} ${body}`), true, `may be global: ${body}`);
	}
	for (const body of [
		// 値がない場合と、プリミティブの場合は、新しいオブジェクトになる。
		...["", "return;", "return null;", "return undefined;", "return 1;", "return 'a';", "return this;", "return ok ? null : this;", "return {};", "this.w = window;"]
			.flatMap(body => [`function C() { ${body} } f(new C());`, `class C { constructor() { ${body} } } f(new C());`]),
		"f(new (function () { return 1; })());",
		"f(new class { constructor() { return {}; } }());",
		"class C { static constructor() { return window; } } f(new C());",
		"class C { ['constructor']() { return window; } } f(new C());",
		"class C { constructor() { return {}; } run() { return window; } } f(new C());",
		`${own} class D {} f(new D());`,
		"function C() { return ok ? new C() : {}; } f(new C());",
		"function C() { return window; } f(new Other());",
	]) {
		assert.equal(tracedVerdict(`${f} ${body}`), false, `not global: ${body}`);
	}
	// 新しいオブジェクトは値なので、sloppy なメソッドの this が window に変わることはない。
	const run = "const o = { run() { this.eval('1'); } };";
	for (const [value, expected] of [["", false], ["return;", false], ["return null;", false], ["return window;", true]]) {
		assert.equal(tracedVerdict(`${run} function C() { ${value} } o.run.call(new C());`), expected, `receiver: ${value}`);
	}
});

test("reflects what arguments[i] is given in the parameter of a sloppy function with plain parameters", () => {
	const verdict = (body, { params = "w", args = "{}" } = {}) =>
		tracedVerdict(`function f(${params}) { ${body} w.eval('1'); } f(${args});`);
	for (const body of [
		"arguments[0] = window;",
		"arguments['0'] = window;",
		"arguments[k] = window;",
		"(arguments)[0] = window;",
		"[arguments[0]] = list;",
		"for (arguments[0] of list) {}",
		"(() => { arguments[0] = window; })();",
		"const args = arguments; args[0] = window;",
		"set(arguments); function set(list) { list[0] = window; }",
		"set.call(arguments); function set() { this[0] = window; }",
		// 他のコードに渡すと、書き換えられ得る。
		"lib.fill(arguments);",
		"g.apply(this, arguments);",
		"const o = { apply(_, args) { args[0] = window; } }; o.apply(null, arguments);",
		"function g() {} g.apply = function (_, args) { args[0] = window; }; g.apply(null, arguments);",
		"function g() {} g.apply = ext; g.apply(null, arguments);",
		"Function.prototype.apply = ext; function g() {} g.apply(null, arguments);",
		"function g() {} patch(g); g.apply(this, arguments);",
		"Reflect.apply = ext; Reflect.apply(g, this, arguments);",
		"const Reflect = { apply(_, __, args) { args[0] = window; } }; Reflect.apply(g, this, arguments);",
		"[].shift.call(arguments);",
		"Object.defineProperty(arguments, 0, { value: window });",
		"lib.args = arguments;",
	]) {
		assert.equal(verdict(body), true, `may be global: ${body}`);
	}
	for (const body of [
		"arguments[0] = {};",
		"arguments[1] = window;",
		"arguments[0] += window;",
		"use(arguments.length, arguments[0], ...arguments);",
		"for (const a of arguments) use(a);",
		"function g() {} g.apply(this, arguments);",
		"((a) => { return a; }).apply(this, arguments);",
		"(function (a) { return a; }).apply(this, arguments);",
		"const o = { apply(_, args) { return args[0]; } }; o.apply(null, arguments);",
		"Reflect.apply(g, this, arguments);",
		"function g() {} const args = arguments; setTimeout(() => { g.apply(null, args); });",
		"const rest = [].slice.call(arguments, 1); rest[0] = window;",
		"const list = Array.from(arguments); list[0] = window;",
		"read(arguments); function read(list) { return list[0]; }",
		"function inner() { arguments[0] = window; }",
		"const o = { arguments: [] }; o.arguments[0] = window;",
	]) {
		assert.equal(verdict(body), false, `not global: ${body}`);
	}
	const write = "arguments[0] = window;";
	assert.equal(verdict("arguments[1] = window;", { params: "a, w", args: "{}, {}" }), true, "second parameter");
	assert.equal(verdict(write, { params: "a, w", args: "{}, {}" }), false, "other parameter");
	// 渡していない引数・strict な関数・単純でない仮引数では、対応しない。
	assert.equal(verdict(write, { args: "" }), false, "no argument");
	assert.equal(verdict(`'use strict'; ${write}`), false, "strict");
	for (const params of ["w = 1", "w, ...rest", "w, a = 1"]) assert.equal(verdict(write, { params }), false, `parameters: ${params}`);
	assert.equal(tracedVerdict(`const o = { f(w) { ${write} w.eval('1'); } }; o.f({});`), true, "sloppy method");
	assert.equal(tracedVerdict(`class A { static f(w) { ${write} w.eval('1'); } } A.f({});`), false, "class method");
	assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; function f(w) { ${write} w.eval('1'); } f({}); ${TRACER_USE}`, true), false, "module");
});

test("takes a then that a prototype gives to an awaited array, function or regular expression", () => {
	const f = "function f(w) { w.eval('1'); }";
	const inAsync = value => `async function go() { f(await ${value}); }`;
	const write = name => `${name}.prototype.then = r => { r(window); };`;
	for (const [name, values] of [
		["Array", ["[]", "[1, 2]", "(ok ? [] : null)"]],
		["Function", ["(() => {})", "function () {}", "(async x => {})", "class {}", "(ok ? null : () => {})"]],
		["RegExp", ["/x/g", "(/x/)"]],
	]) {
		for (const value of values) {
			assert.equal(tracedVerdict(`${f} ${write(name)} ${inAsync(value)}`), true, `awaited: ${name} ${value}`);
			assert.equal(tracedVerdict(`${f} ${write(name)} const v = ${value}; ${inAsync("v")}`), true, `awaited variable: ${name} ${value}`);
			assert.equal(tracedVerdict(`${f} ${inAsync(value)}`), false, `no then: ${value}`);
			assert.equal(tracedVerdict(`${f} ${write(name)} f(${value});`), false, `not awaited: ${name} ${value}`);
		}
	}
	for (const setup of [
		"Array.prototype['then'] = g;",
		"Array.prototype[k] = g;",
		"[].__proto__.then = g;",
		"Object.defineProperty(Array.prototype, 'then', { value: g });",
		"Object.assign(Array.prototype, { then: g });",
	]) {
		assert.equal(tracedVerdict(`${f} ${setup} ${inAsync("[]")}`), true, `may be global: ${setup}`);
	}
	for (const setup of ["Array.prototype.last = g;", "Object.defineProperty(Array.prototype, 'last', { value: g });", "const o = {}; o.then = g;"]) {
		assert.equal(tracedVerdict(`${f} ${setup} ${inAsync("[]")}`), false, `not global: ${setup}`);
	}
});

test("takes only the keyword return for the end of a function, and no property with that name", () => {
	const f = "function f(w) { w.eval('1'); }";
	const verdict = body => tracedVerdict(`${f} function find() { ${body} } f(find());`);
	for (const body of [
		"return { return: window };",
		"return { a: 1, return: window };",
		"const o = { return: window }; return {};",
		"const o = { return(v) { return window; } }; return {};",
		"const o = { a: 1, return(v)\n{ return window; } }; return {};",
		"const o = { get return() { return window; } }; return {};",
		"it. return (window); return {};",
		"it?. return (window); return {};",
		"class A { return = window; } return {};",
		"class A { #return = window; run() { this.#return = window; } } return {};",
	]) {
		assert.equal(verdict(body), false, `not returned: ${body}`);
	}
	for (const body of [
		"return window;",
		"return (window);",
		"return (window)\n{ use(); }",
		"const o = { return: 1 }; return window;",
		"if (ok) return window; return {};",
	]) {
		assert.equal(verdict(body), true, `returned: ${body}`);
	}
});

test("matches the elements of an argument list to the parameters one by one", () => {
	const use = "window[key](0, 0);";
	const own = "parser.eval('1');";
	const run = "w.eval(code);";
	const foreign = [
		`function f(a, parser) { ${own} } f(...[window, maker]);`,
		`function f(parser, a) { ${own} } f(...[maker, window]);`,
		`function f(a, parser) { ${own} } f(...[window], maker);`,
		`function f(parser) { ${own} } f(...[], maker, window);`,
		// 末尾のカンマは要素を増やさず、途中の空きは要素になる。
		`function f(a, parser) { ${own} } f(...[window,], maker);`,
		`function f(a, b, parser) { ${own} } f(...[, window], maker);`,
		`function f(a, b, parser) { ${own} } f(...[1, ...([window, maker])]);`,
		`function f(parser) { ${own} } f.apply(null, [maker, window]);`,
		`function f(a, parser) { ${own} } f.apply(null, [...[window, maker]]);`,
		`function f(parser) { ${own} } f.call(...[window, maker]);`,
		`function f(parser) { ${own} } f.apply(null); f.apply(null, null); f.apply(null, void 0); f.call(null); f();`,
		`function f(a, parser) { ${own} } Reflect.apply(f, null, [maker]);`,
		// 一度だけ配列を入れ、展開にしか使わない名前。
		`function f(parser) { ${own} } const args = [maker, window]; f(...args);`,
		`function f(parser) { ${own} } const args = [maker, window]; f.apply(null, args); f(...args, 1);`,
		// 中身の分からない配列より前の引数。
		`function f(parser, a) { ${own} } f(maker, ...list);`,
		// 配列の空きは位置を1つ占めるだけで、ほかの要素には影響しない。
		`function f(a, parser) { ${own} } f(...[, maker]);`,
		`function f(a, parser) { ${own} } f.apply(null, [, maker, window]);`,
		`function f(a, parser) { ${own} } const args = [, maker]; Reflect.apply(f, null, args);`,
		`function f(parser) { ${own} } f(...[maker, , window]);`,
		// 配列のイテレーターを置き換えない、自前のイテレーターと next。
		`const o = { *[Symbol.iterator]() { yield 1; } }; function f(parser) { ${own} } f(...[maker, window]);`,
		`step.next = go; function f(parser) { ${own} } f(...[maker, window]);`,
		`const has = Object.prototype.hasOwnProperty; function f(parser) { ${own} } f(...[maker, window]);`,
		// apply は添字で読むので、イテレーターを置き換えても要素は変わらない。
		...["f.apply(null, [maker, window]);", "Reflect.apply(f, null, [maker, window]);", "const args = [maker, window]; f.apply(null, args);", "f(maker, window);"]
			.map(call => `Array.prototype[Symbol.iterator] = go; function f(parser) { ${own} } ${call}`),
	];
	const genuine = [
		`function f(a, w) { ${run} } f(...[1], window);`,
		`function f(a, w) { ${run} } f(...[1,], window);`,
		`function f(a, w) { ${run} } f(...[, window]);`,
		`function f(w) { ${run} } f(...[], window);`,
		`function f(a, b, w) { ${run} } f(...[1, ...[2, window]]);`,
		`function f(a, w) { ${run} } f.apply(null, [...[1, window]]);`,
		`function f(w) { ${run} } f.apply(null, ([window]));`,
		`function f(w) { ${run} } f.call(...[null, window]);`,
		`function f(w) { ${run} } f.apply(...[null, [window]]);`,
		`function f(w) { ${run} } Reflect.apply(f, null, [window]);`,
		`function f(w) { ${run} } const args = [window]; f(...args);`,
		`function f(a, w) { ${run} } const args = [1, root], root = window; f.apply(null, args);`,
		// 要素が分からない配列は、window を含み得る。
		`function f(w) { ${run} } f(...list());`,
		`function f(w) { ${run} } f(...list);`,
		`function f(a, w) { ${run} } f(1, ...list, maker);`,
		`function f(a, w) { ${run} } f(...[1, ...list]);`,
		`function f(w) { ${run} } f.apply(null, list());`,
		`function f(w) { ${run} } f.apply(null, list);`,
		`function f(w) { ${run} } f.apply(null, ...lists);`,
		`function f(w) { ${run} } f.apply(null, [maker, window][k]);`,
		`function f(w) { ${run} } f.apply(null, void 0 || list);`,
		`function f(w) { ${run} } f.call(...pair);`,
		`function f(w) { ${run} } f.apply(...pair);`,
		`function f(w) { ${run} } Reflect.apply(f, null, list);`,
		`function f(w) { ${run} } function g() { f.apply(null, arguments); } g(window);`,
		`each(function (w) { ${run} }, ...list);`,
		"const o = { run() { this.eval(code); } }; o.run.call(...pair);",
		"const o = { run() { this.eval(code); } }; o.run.call(...[]);",
		// 配列を入れた名前でも、中身が変わり得る使い方や、別の束縛がある場合。
		`function f(w) { ${run} } const args = []; args.push(window); f(...args);`,
		`function f(w) { ${run} } const args = [1]; args[0] = window; f.apply(null, args);`,
		`function f(w) { ${run} } const args = [1]; fill(args); f(...args);`,
		`function f(w) { ${run} } let args = [1]; args = list(); f(...args);`,
		`function f(w) { ${run} } var args = [1]; window['args'].push(window); f(...args);`,
		`function f(w) { ${run} } { const args = [1]; f(...args); } { const args = [window]; f(...args); }`,
		`function f(w) { ${run} } const args = [1]; function g(...args) { f(...args); } g(window);`,
		`function f(w) { ${run} } const args = [1]; const g = (...args) => f(...args); g(window);`,
		`function f(w) { ${run} } const a = [...b], b = [...a]; f(...a);`,
		// 配列の空きは、Array.prototype や Object.prototype の値になり得る。
		`function f(w) { ${run} } f(...[, 1]);`,
		`function f(a, w) { ${run} } f(...[1, /* なし */ , 2]);`,
		`function f(w) { ${run} } f(...[...[, 1]]);`,
		`function f(a, w) { ${run} } f.apply(null, [1, , 2]);`,
		`function f(w) { ${run} } f.apply(...[null, , 1]);`,
		`function f(w) { ${run} } f.call(...[null, , 1]);`,
		`function f(a, w) { ${run} } Reflect.apply(f, null, [1, , 2]);`,
		`function f(w) { ${run} } const args = [, 1]; f(...args);`,
		// 展開は、置き換えられた配列のイテレーターが返す値を渡す。
		...["Array.prototype[Symbol.iterator] = go;", "Array.prototype[Symbol['iterator']] = go;", "const p = [].__proto__, { iterator } = Symbol; p[iterator] = go;",
			"Object.defineProperty(Array.prototype, Symbol.iterator, { value: go });", "Object.assign(Object.getPrototypeOf([]), { [Symbol.iterator]: go });",
			"const p = Array.prototype; p[Object.getOwnPropertySymbols(p)[0]] = go;", "const p = Array['prototype']; p[Reflect.ownKeys(p).pop()] = go;",
			"Object.getPrototypeOf([].values()).next = go;", "[].values().__proto__['next'] = go;"]
			.map(write => `${write} function f(w) { ${run} } f(...[1]);`),
		...["f(1, ...[2]);", "f(...[...[1]]);", "const args = [1]; f(...args);", "f.call(...[null, 1]);", "f.apply(...[null, [1]]);", "f.apply(null, [...[1]]);",
			"Reflect.apply(f, null, [...[1]]);", "Reflect.apply(...[f, null, [1]]);"]
			.map(call => `Array.prototype[Symbol.iterator] = go; function f(a, w) { ${run} } function f(w) { ${run} } ${call}`),
	];
	for (const body of foreign) {
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${body} ${use}`, false), false, `not global: ${body}`);
	}
	for (const body of genuine) {
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${body} ${use}`, false), true, `may be global: ${body}`);
	}
	// 互いを2回ずつ含む配列でも、展開は途中で打ち切る。
	const doubling = Array.from({ length: 40 }, (_, i) => `const a${i} = [${i ? `...a${i - 1}, ...a${i - 1}` : "1"}];`).join(" ");
	assert.equal(laterNoteStatus(`let g = {}; function f(w) { ${run} } ${doubling} f(...a39); g.createElement = null;`), 1, "doubling lists");
});

test("finds the name a function is called by through computed keys, escapes and long comments", () => {
	const use = "window[key](0, 0);";
	const own = "parser.eval('1');";
	const run = "w.eval(code);";
	const gap = `/* ${"x".repeat(300)} */`;
	const foreign = [
		`const o = { ["run"](parser) { ${own} } }; o.run(maker); use(window);`,
		`const o = { ["run"]: function (parser) { ${own} } }; o.run(maker); use(window);`,
		`const o = { "r\\u0075n"(parser) { ${own} } }; o.run(maker); use(window);`,
		// 名前が分からないメソッドでも、メンバーではない関数の呼び出しでは動かない。
		`const o = { [k](parser) { ${own} } }; o.run(maker); use(window);`,
		`const f = ${gap} function (parser) { ${own} }; f(maker); use(window);`,
		`const o = { run${gap}(parser) { ${own} } }; o.run(maker); use(window);`,
	];
	const genuine = [
		`const o = { ["run"](w) { ${run} } }; o.run(window);`,
		`const o = { [("run")](w) { ${run} } }; o.run(window);`,
		`const o = { [\`run\`](w) { ${run} } }; o.run(window);`,
		`const o = { ["r\\u0075n"](w) { ${run} } }; o.run(window);`,
		`const o = { ["run"]: function (w) { ${run} } }; o.run(window);`,
		`const o = { ["run"]: (w) => { ${run} } }; o.run(window);`,
		// 値が決まらないキーは、どのメンバーの名前にもなり得る。
		`const o = { [k](w) { ${run} } }; o.run(window);`,
		`const o = { ["r" + "un"](w) { ${run} } }; o.run(window);`,
		`const o = { [\`r\${ k }\`](w) { ${run} } }; o.run(window);`,
		`const o = { [k]: function (w) { ${run} } }; o.run(window);`,
		`const o = {}; o[k] = function (w) { ${run} }; o.run(window);`,
		`const o = { [k](w) { ${run} } }; const { run } = o; run(window);`,
		`const o = { [k](w) { ${run} } }; o.call(window);`,
		// 条件式のコロンの前は、関数の名前ではない。
		`const g = ok ? n : function (w) { ${run} }; g(window);`,
		// エスケープを含む名前は、実行時の名前で比べる。
		`const o = { "r\\u0075n"(w) { ${run} } }; o.run(window);`,
		`const o = { 'r\\x75n': function (w) { ${run} } }; o.run(window);`,
		`const o = {}; o["r\\u0075n"] = function (w) { ${run} }; o.run(window);`,
		`const o = { 'a\\'b'(w) { ${run} } }; const g = o["a'b"]; g(window);`,
		// 空白に置き換えられた長いコメントは、名前を探す範囲を使い切らない。
		`const f = ${gap} function (w) { ${run} }; f(window);`,
		`const f ${gap} = (w) => { ${run} }; f(window);`,
		`const f = async ${gap} function (w) { ${run} }; f(window);`,
		`function f${gap}(w) { ${run} } f(window);`,
		`function ${gap} f(w) { ${run} } f(window);`,
		`const o = { run${gap}(w) { ${run} } }; o.run(window);`,
		`const o = { run: ${gap} function (w) { ${run} } }; o.run(window);`,
		`const ${"n".repeat(300)} = function (w) { ${run} }; ${"n".repeat(300)}(window);`,
	];
	for (const body of foreign) {
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${body} ${use}`, false), false, `not global: ${body}`);
	}
	for (const body of genuine) {
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${body} ${use}`, false), true, `may be global: ${body}`);
	}
	const detached = `const o = { run() { this.eval(code); } }; const go = o["r\\u0075n"]; go();`;
	assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${detached} ${use}`, false), true, "escaped mention");
});

test("reads call, apply and bind as adapters and as an object's own methods", () => {
	const use = "window[key](0, 0);";
	const own = "parser.eval('1');";
	const run = "w.eval(code);";
	const foreign = [
		// 文字列で書いた call と apply も、最初の引数は this になる。
		`function f(parser) { ${own} } f["call"](window, maker);`,
		`function f(parser) { ${own} } f["apply"](window, [maker]);`,
		`function f(parser) { ${own} } f["c\\u0061ll"](window, maker);`,
		`function f(parser) { ${own} } f["ca" + "ll"](null, maker); use(window);`,
		`const o = { call(parser) { ${own} } }; o.call(maker); use(window);`,
		`const o = { call(parser, a) { ${own} } }; o.call(maker, window);`,
		`lib.call(maker, function (parser) { ${own} }); use(window);`,
		"const o = { run() { this.eval(code); } }; o.run['call'](o);",
		"const o = { call() { this.eval(code); } }; o.call(window);",
	];
	const genuine = [
		`function f(w) { ${run} } f["call"](null, window);`,
		`function f(a, w) { ${run} } f?.["call"](null, 1, window);`,
		`function f(w) { ${run} } f[\`call\`](null, window);`,
		`function f(w) { ${run} } f["c\\u0061ll"](null, window);`,
		`function f(w) { ${run} } f["apply"](null, [window]);`,
		`function f(a, w) { ${run} } const g = f["bind"](null, 1); g(window);`,
		`(function (w) { ${run} })["call"](null, window);`,
		"const o = { run() { this.eval(code); } }; o.run['call'](window);",
		// 値が決まらないキーは、call や apply にもなり得る。
		`function f(w) { ${run} } f["ca" + "ll"](null, window);`,
		`function f(w) { ${run} } f["app" + "ly"](null, [window]);`,
		`function f(a, w) { ${run} } const g = f["bi" + "nd"](null, 1); g(window);`,
		// 同じ名前の、オブジェクト自身のメソッド。
		`const o = { call(w) { ${run} } }; o.call(window);`,
		`const o = { call(w) { ${run} } }; o["call"](window);`,
		`const o = { call(a, w) { ${run} } }; o.call(1, window);`,
		`const o = { apply(w) { ${run} } }; o.apply(window);`,
		`const o = { bind(w) { ${run} } }; o.bind(window);`,
		"const o = { call() { this.eval(code); } }; Object.assign(window, o); window.call(parser);",
		// 関数と並べて渡した値は、最初の引数でもその関数に届き得る。
		`lib.call(window, function (w) { ${run} });`,
		`lib["call"](window, function (w) { ${run} });`,
		`lib.bind(window, (w) => { ${run} });`,
	];
	for (const body of foreign) {
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${body} ${use}`, false), false, `not global: ${body}`);
	}
	for (const body of genuine) {
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${body} ${use}`, false), true, `may be global: ${body}`);
	}
});

const TRACER_USE = "window[key](0, 0);";
const tracedVerdict = body => hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${body} ${TRACER_USE}`, false);

test("matches the arguments of Reflect.apply to the parameters of the function it is given", () => {
	const own = "parser.eval('1');";
	const run = "w.eval(code);";
	for (const body of [
		`Reflect.apply(function (parser) { ${own} }, null, [maker, window]);`,
		`Reflect.apply(function (parser) { ${own} }, window, [maker]);`,
		`Reflect.apply((parser, w) => { ${own} }, window, [maker, window]);`,
		`Reflect.apply((async function (parser) { ${own} }), null, [maker, window]);`,
		`Reflect["apply"](function (parser) { ${own} }, null, [maker, window]);`,
		`window.Reflect.apply(function (parser) { ${own} }, null, [maker, window]);`,
		`function f(parser) { ${own} } Reflect.apply(f, window, [maker, window]);`,
		`function f(parser) { ${own} } Reflect.apply((f), null, [maker, window]);`,
		`const o = { f(parser) { ${own} } }; Reflect.apply(o.f, window, [maker, window]);`,
		`function f(parser) { ${own} } const args = [maker, window]; Reflect.apply(f, null, args);`,
		// 渡した関数は、ほかの呼び出しでは動かない。
		`function f(parser) { ${own} } Reflect.apply(f, null, [maker]); function each(cb) { cb(window); } each(use);`,
		// 呼び出し先のメソッドの this は、2番目の引数になる。
		"const o = { run() { this.eval(code); } }; Reflect.apply(o.run, o, [window]);",
		"const o = { go() { Reflect.apply(this.run, this, []); }, run() { this.eval(code); } }; o.go();",
		// メソッドを読むだけなら、組み込みの Reflect のまま。
		...["const g = Reflect.apply;", "use((Reflect.apply), 1);", "const l = [Reflect.apply, { a: Reflect.get }];", "if ((Reflect.apply) == null) n();",
			"use([Reflect.apply]);", "[a[use(Reflect.apply, 1)]] = l;",
			// 消すのは、Reflect のメソッドではない値。
			"delete Reflect.apply.name;", "delete (Reflect.apply).name;", "delete Reflect.apply(get, null, [])[0];", "delete Reflect.get?.name;", "delete Reflect.apply`x`;",
			"cache.delete(Reflect.apply);", "cache . delete (Reflect.apply);", "this.#delete(Reflect.apply);", "delete l[0], Reflect.apply;", "delete (l, Reflect.apply);",
			"if (delete l[0]) use(Reflect.apply);"]
			.map(read => `${read} Reflect.apply(function (parser) { ${own} }, null, [maker, window]);`),
	]) {
		assert.equal(tracedVerdict(body), false, `not global: ${body}`);
	}
	for (const body of [
		`Reflect.apply(function (a, w) { ${run} }, null, [maker, window]);`,
		`Reflect.apply((w) => { ${run} }, null, [window]);`,
		`Reflect.apply(function (w) { ${run} }, null, list);`,
		`Reflect.apply(function (w) { ${run} }, ...list);`,
		`Reflect.apply(...[function (w) { ${run} }, null, [window]]);`,
		`const o = { f(a, w) { ${run} } }; Reflect.apply(o.f, o, [1, window]);`,
		`function go(f) { Reflect.apply(f, null, [window]); } go(function (w) { ${run} });`,
		// 呼び出し先を1つに決められない式。
		`Reflect.apply(ok ? function (w) { ${run} } : n, null, [window]);`,
		`function f(w) { ${run} } Reflect.apply(n || f, null, [window]);`,
		`function f(w) { ${run} } Reflect.apply(f.bind(null), null, [window]);`,
		`function go(f) { Reflect.apply(f || function () {}, null, [window]); } go(function (w) { ${run} });`,
		`function each(a) {} Reflect.apply(lib.each || each, lib, [window, function (i, w) { ${run} }]);`,
		`function f(w) { ${run} } Reflect.apply(f.call, f, [null, window]);`,
		`const o = { f(w) { ${run} } }; Reflect.apply(o["f"], null, [window]);`,
		// 関数は呼び出し先ではなく、呼び出し先に渡される引数。
		`Reflect.apply(lib.each, lib, [window, function (w) { ${run} }]);`,
		"const o = { run() { this.eval(code); } }; Reflect.apply(o.run, window, []);",
		"const o = { run() { this.eval(code); } }; Reflect.apply(o.run);",
		// 組み込みの Reflect ではない。
		`const Reflect = { apply(f, a) { f(a); } }; Reflect.apply(function (w) { ${run} }, window);`,
		`Reflect.apply = function (f, a) { f(a); }; Reflect.apply(function (w) { ${run} }, window);`,
		`Reflect["apply"] = function (f, a) { f(a); }; Reflect.apply(function (w) { ${run} }, window);`,
		`patch(Reflect); Reflect.apply(function (w) { ${run} }, window);`,
		`window["Reflect"] = lib; Reflect.apply(function (w) { ${run} }, window);`,
		`lib.Reflect.apply(function (w) { ${run} }, window);`,
		// 括弧で囲んだ代入先、論理代入、分割代入とループの代入先。
		...["(Reflect.apply) = g;", "((Reflect.apply)) = g;", '(Reflect["apply"]) = g;', "(window.Reflect.apply) = g;", "(Reflect[k]) = g;",
			"Reflect.apply &&= g;", "[Reflect.apply] = [g];", "[(Reflect.apply), a] = [g];", "[Reflect.apply = 1] = [g];",
			"({ a: Reflect.apply } = { a: g });", "({ a: [Reflect.apply] } = { a: [g] });", "for (Reflect.apply of [g]) n();",
			"for ((Reflect.apply) of [g]) n();", "for ([Reflect.apply] of [[g]]) n();",
			// 消したメソッドの代わりに、Object.prototype の同じ名前の値が使われる。
			...["delete Reflect.apply;", 'delete Reflect["apply"];', "delete Reflect?.apply;", "delete Reflect[k];", "delete (Reflect.apply);", "delete ( ( Reflect.apply ) );", "delete(Reflect.apply);",
				"delete window.Reflect.apply;", "delete (window).Reflect.apply;", "if (delete Reflect.apply) (n)();", "delete Reflect.apply ? .5 : 1;", "delete Reflect.apply?.5:1;"]
				.map(remove => `Object.prototype.apply = g; ${remove}`)]
			.map(write => `const g = function (f, a) { f(a); }; ${write} Reflect.apply(function (w) { ${run} }, window);`),
	]) {
		assert.equal(tracedVerdict(body), true, `may be global: ${body}`);
	}
});

test("follows an object with a function through the names that hold it", () => {
	const own = "{ run(parser) { parser.eval('1'); } }";
	const run = "w.eval(code);";
	const object = `{ run(w) { ${run} } }`;
	const unknownCall = "function each(cb) { cb(window); } each(use);";
	for (const body of [
		`const h = ${own}; h.run(maker); use(window);`,
		`const h = ${own}; h?.run(maker); h["run"](maker); use(window);`,
		`const h = ${own}; lib.on(maker, h); use(window);`,
		`const h = ${own}, g = h; lib.on(maker, g); use(window);`,
		`const h = ${own}; const g = Object.freeze(h); g.run(maker); use(window);`,
		`const c = { a: ${own}, b: 1 }; c.a.run(maker); lib.on(window, c.b);`,
		`module.exports = ${own}; window.app = ${own}; app.run(maker); use(window);`,
		`const api = (function () { return ${own}; })(); api.run(maker); use(window);`,
		// 別の関数の中で名前に入れる値は、その関数を入れた名前の値ではない。
		`const go = function () { const h = ${own}; h.run(maker); }; lib.on(window, go);`,
		// このスクリプトの関数には、渡した位置の仮引数だけに届く。
		`function reg(root, h) { h.run(maker); use(root); } reg(window, ${own});`,
		`function reg(root, h) { h.run(maker); use(root); } const x = ${own}; reg.call(null, window, x);`,
		// スクリプトの外のオブジェクトは、関数を入れてもたどらない。
		"(function (window, document) { document.onload = function (parser) { parser.eval('1'); }; })(window, document);",
		// 値を受け取らない、同じ名前や this の使用。
		`const c = { a: ${own} }, d = { a: maker }; c.a.run(maker); lib.on(window, maker);`,
		`const h = ${own}; const g = ok ? b : h; g.run(maker); lib.on(window, b);`,
		`lib.on(window, function () { const h = ${own}; h.run(maker); });`,
		`const h = ${own}; h.run(maker); lib.on(window, this);`,
		"function go() { const o = {}; o.run = function (parser) { parser.eval('1'); }; o.run(maker); lib.on(window, this); }",
		// どこにも渡していないオブジェクトの関数は、呼び出し先の分からない呼び出しでも動かない。
		`let h; h = ${own}; h.run(maker); ${unknownCall}`,
		`const c = { a: ${own} }; c.a.run(maker); ${unknownCall}`,
		`const h = ${own}; h.run(maker); rows.forEach(h => { use(1); }); rows.forEach((i, h) => { use(1); }); ${unknownCall}`,
		`const h = ${own}; h.run(maker); function go(h) {} ${unknownCall}`,
		"const o = { call(parser, a) { parser.eval('1'); } }; o.call(maker, window);",
	]) {
		assert.equal(tracedVerdict(body), false, `not global: ${body}`);
	}
	for (const body of [
		`const h = ${object}; lib.on(window, h);`,
		`const h = { run: function (w) { ${run} } }; lib.on(window, (h));`,
		`const h = ({ run: (w) => { ${run} } }); const root = window; new Lib(root, h);`,
		`const h = ok ? null : ${object}; lib.on(window, ok ? h : null);`,
		`const h = Object.freeze(${object}); lib.on(window, h);`,
		`const h = [${object}]; lib.on(window, h[0]);`,
		`const h = {}; h.run = function (w) { ${run} }; lib.on(window, h);`,
		`const h = {}; h[k] = function (w) { ${run} }; lib.on(window, h);`,
		`const h = ${object}; h[k](window);`,
		`const h = ${object}; $(window).on(h);`,
		`const h = ${object}; lib.on.apply(lib, [window, h]);`,
		`const h = ${object}; Reflect.apply(lib.on, lib, [window, h]);`,
		`const h = { run(w) { ${run} }, go() { lib.on(window, this); } }; h.go();`,
		// 値を入れ直した名前と、別のオブジェクトや配列の一部。
		`const h = ${object}; let g; g ??= h; lib.on(window, g);`,
		`const h = ${object}; lib.on(window, { ...h });`,
		`const h = ${object}; lib.on(window, { a: { b: h } });`,
		`const h = ${object}; lib.on(window, wrap([h]));`,
		`const h = ${object}; const c = { 'a': h }; lib.on(window, c['a']);`,
		`const h = ${object}; const c = { a: h }; lib.on(window, c);`,
		`const c = { a: ${object} }; lib.on(window, c.a);`,
		`const c = { x: {} }; c.x.a = ${object}; lib.on(window, c.x);`,
		`const c = {}; c[k] = ${object}; lib.on(window, c);`,
		`const c = { a: { b: ${object} } }; const { a: { b: g } } = c; lib.on(window, g);`,
		`const h = ${object}; const [g] = [h]; lib.on(window, g);`,
		`const h = ${object}; for (const g of [h]) lib.on(window, g);`,
		// 関数の戻り値。
		`function make() { return ${object}; } lib.on(window, make());`,
		`function make() { return ${object}; } lib.on(window, make.call(null));`,
		`const make = () => { return (${object}); }; const h = make(); lib.on(window, h);`,
		`const h = (function () { return ${object}; })(); lib.on(window, h);`,
		`function* make() { yield ${object}; } for (const h of make()) lib.on(window, h);`,
		// このスクリプトの関数の仮引数。
		`function reg(a, h) { lib.on(window, h); } const x = ${object}; reg(1, x);`,
		`function reg(h) { lib.on(window, h); } const x = ${object}; reg.call(null, x);`,
		`function reg(h, a) { lib.on(window, h); } const x = ${object}; reg.apply(null, [x]);`,
		`function reg(a, b, h) { lib.on(window, h); } const x = ${object}; reg(...pair, x);`,
		`function reg(a, ...hs) { lib.on(window, hs); } const x = ${object}; reg(1, 2, x);`,
		`function reg({ a: g }) { lib.on(window, g); } const x = ${object}; reg({ a: x });`,
		`function reg(h = x) { lib.on(window, h); } const x = ${object}; reg();`,
		`(function (h) { lib.on(window, h); })(${object});`,
		`function get(cb) { cb(x); } const x = ${object}; get(function (h) { lib.on(window, h); });`,
		// 関数そのものも同じ。
		`const f = function (w) { ${run} }; const g = f; lib.on(window, g);`,
		`function reg(cb) { lib.on(window, cb); } reg(function (w) { ${run} });`,
		`lib.on(window, debounce(function (w) { ${run} }));`,
	]) {
		assert.equal(tracedVerdict(body), true, `may be global: ${body}`);
	}
});

test("takes a call for one of the script's own functions only when its name always has that function", () => {
	const own = "function (parser) { parser.eval('1'); }";
	// 2番目の仮引数は、並べて渡した window がコールバックのどこに届くか分からない場合だけ window になり得る。
	const callback = "function (i, w) { w.eval(code); }";
	for (const body of [
		`function each(root, cb) { cb(maker); } each(window, ${own});`,
		`const each = (root, cb) => { cb(maker); }; { each(window, ${own}); }`,
		`function setup() { function each(root, cb) { cb(maker); } each(window, ${own}); } setup();`,
		`const o = { each(root, cb) { cb(maker); } }; o.each(window, ${own});`,
		`const o = { a: 1, each: function (root, cb) { cb(maker); } }; o?.each(window, ${own}); use(o.a);`,
		`const o = {}; o.each = function (root, cb) { cb(maker); }; o.each(window, ${own});`,
		// ほかのメンバーの getter と、get という名前のメソッドは、このメソッドを置き換えない。
		`const o = { get size() { return 1; }, each(root, cb) { cb(maker); } }; o.each(window, ${own});`,
		`const o = { get(root, cb) { cb(maker); } }; o.get(window, ${own});`,
		// 括弧で囲んだ呼び出し先。
		`const each = (root, cb) => { cb(maker); }; (each)(window, ${own});`,
		`const o = { each(root, cb) { cb(maker); } }; ((o.each))(window, ${own});`,
		"const f = function (parser) { parser.eval('1'); }; lib.on((f)(maker), window);",
		// 分割代入の初期値、計算されたキー、ループの外の in は、名前に値を入れない。
		...["const { a = each, b: [c = each] } = opts;", "[l.a = each] = opts;", "l[each] = 1;", "({ [each]: l.a } = opts);", "if (each in lib) n();",
			"for (const l of [each]) n();", "use([each, 1], { x: each });"]
			.map(read => `const l = {}; const each = (root, cb) => { cb(maker); }; ${read} each(window, ${own});`),
		// 消すのは、このメソッドではない値。
		...["delete o.other;", "delete o.each.name;", "delete o['each'].name;", "cache.delete(o.each);"]
			.map(remove => `const o = { each(root, cb) { cb(maker); } }; ${remove} o.each(window, ${own});`),
	]) {
		assert.equal(tracedVerdict(body), false, `own function: ${body}`);
	}
	for (const body of [
		// 最後の名前だけが同じ、別のオブジェクトのメソッド。
		`function each(a) {} lib.each(window, ${callback});`,
		`const each = (a) => {}; lib.each(window, ${callback});`,
		`const o = { each(a) {} }; lib.each(window, ${callback});`,
		`const o = { each(a) {} }; lib.o.each(window, ${callback});`,
		`const o = { each(a) {} }; get().each(window, ${callback});`,
		`const o = { each(a) {} }; each(window, ${callback});`,
		`const o = {}; o.each = function (a) {}; each(window, ${callback});`,
		`const x = function each(a) {}; each(window, ${callback});`,
		`const o = { each(a) {} }; const p = { __proto__: lib }; p.each(window, ${callback});`,
		`const p = { __proto__: lib }; lib.p.each = function (a) {}; p.each(window, ${callback});`,
		// 呼び出しの位置からは見えない関数。
		`function setup() { function each(a) {} } each(window, ${callback});`,
		`{ const o = { each(a) {} }; } o.each(window, ${callback});`,
		// 名前に別の値が入り得る。
		`function each(a) {} function go(each) { each(window, ${callback}); } go(lib.each);`,
		`let each = (a) => {}; each = lib.each; each(window, ${callback});`,
		`const o = { each(a) {} }; o.each = lib.each; o.each(window, ${callback});`,
		`const o = { each(a) {} }; lib.extend(o); o.each(window, ${callback});`,
		`const o = { each(a) {} }; o[k] = lib.each; o.each(window, ${callback});`,
		`const o = { each(a) {}, ...lib }; o.each(window, ${callback});`,
		`const o = { each(a) {}, [k]: lib.each }; o.each(window, ${callback});`,
		`const o = { each(a) {} }; function go(o) { o.each(window, ${callback}); } go(lib);`,
		`let o = { each(a) {} }; o = lib; o.each(window, ${callback});`,
		`const o = { each(a) {} } && lib; o.each(window, ${callback});`,
		`o = { each(a) {} }; o.each(window, ${callback});`,
		`const o = { each(a) {}, go() { this.each(window, ${callback}); } }; o.go.call(lib);`,
		// getter の名前で動くのは、getter ではなく、getter が返す関数。
		`const o = { get each() { return lib.each; } }; o.each(window, ${callback});`,
		`const o = { get "each"() { return lib.each; } }; o.each.call(o, window, ${callback});`,
		`const o = { get ["each"]() { return lib.each; } }; o["each"](window, ${callback});`,
		"const o = { get each() { return function (w) { w.eval(code); }; } }; o.each(window);",
		// 分割代入とループの代入先、括弧で囲んだ代入先。
		...["[o.each] = [lib.each];", "[o['each']] = [lib.each];", "[a, ...o.each] = lib;", "[a, ...[o.each]] = lib;", "[(o.each) = n] = lib;", "({ each: o.each } = lib);",
			"({ a: { b: [o.each] } } = lib);", "({ a: { b: o.each = n }, c } = lib);", "for (o.each of [lib.each]) n();", "for ((o.each) of lib) n();",
			"for ([o.each] of lib) n();", "for ({ a: o.each } of lib) n();", "for await (o.each of lib) n();", "for (o.each in lib) n();",
			"for (o['each'] in lib) n();", "(o.each) = lib.each;", "(o.each) = function (root, cb) { cb(1, root); };", "o['each'] = lib.each;", "o.each ??= lib.each;",
			"if (ok) [o.each] = lib;"]
			.map(write => `const o = { each(a) {} }; ${write} o.each(window, ${callback});`),
		...["[each] = [lib.each];", "[each = n] = lib;", "({ each } = lib);", "({ a: each } = lib);", "({ ...each } = lib);", "if (ok) [each] = lib;",
			"for (each of [lib.each]) n();", "for (each in lib) n();", "for ({ a: [each] } of lib) n();", "(each) = lib.each;"]
			.map(write => `let each = (a) => {}; ${write} each(window, ${callback});`),
		// 消したメソッドの代わりに、オブジェクトが継承した関数が動く。
		...["delete o.each;", "delete o['each'];", "delete o?.each;", "delete (o.each);", "delete (o).each;", "delete o[k];", "if (delete o.each) n();"]
			.map(remove => `const o = { each(a) {} }; ${remove} o.each(window, ${callback});`),
		...["delete this.each;", "delete this['each'];", "delete this[k];"]
			.map(remove => `const o = { each(a) {}, drop() { ${remove} } }; o.drop(); o.each(window, ${callback});`),
		`function each(a) {} (0, lib.each)(window, ${callback});`,
		`const o = { each(a) {} }; (lib.each)(window, ${callback});`,
		// `of` を呼び出し先の識別子にした場合と、`.` の後ろに空白がある予約語メンバーの呼び出し。
		`of(window, ${callback});`,
		`of?.(window, ${callback});`,
		`for (const x of of(window, ${callback})) n();`,
		`for (of(window, ${callback}).x of list) n();`,
		`lib. if(window, ${callback});`,
		`lib. for(window, ${callback});`,
		`lib. return(window, ${callback});`,
		`lib. await(window, ${callback});`,
		`lib. of(window, ${callback});`,
		`lib?. if(window, ${callback});`,
		`lib. if(ok)(window, ${callback});`,
	]) {
		assert.equal(tracedVerdict(body), true, `may be another function: ${body}`);
	}
	for (const body of [
		// 実際の制御構文・関数宣言と `await` 式は、呼び出しとして誤認しない。
		`function run(w) { w.eval(code); } if (window) n(); run(parser);`,
		`function run(w) { w.eval(code); } for (const x of (window)) n(); run(parser);`,
		`async function go() { for await (const x of (window)) n(); } go();`,
		`for (let of of (window)) n();`,
		`async function go() { await (window); } go();`,
		`function of(a, b) { b({}); } of(window, function (parser) { parser.eval('1'); });`,
	]) {
		assert.equal(tracedVerdict(body), false, `keyword context preserved: ${body}`);
	}
});

test("takes a function of the script for replaced when a write to the global object may set its name", () => {
	const callback = "function (i, w) { w.eval(code); }";
	const own = "function (parser) { parser.eval('1'); }";
	const writes = [
		"Reflect.set(window, 'each', lib.each);", "Reflect['set'](window, 'each', lib.each);", "Reflect.set({}, 'each', lib.each, window);", "Reflect.set(window, k, lib.each);",
		"Object.defineProperty(window, 'each', { value: lib.each });", "Reflect.defineProperty(window, 'each', { get() { return lib.each; } });",
		"Object.defineProperties(window, { each: { value: lib.each } });", "Object.assign(window, { each: lib.each });", "Object.assign(window, lib);",
		"const g = window; Reflect.set(g, 'each', lib.each);", "(function (g) { Reflect.set(g, 'each', lib.each); })(window);", "(function (g) { g[k] = lib.each; })(window);",
	];
	// 置き換えた後の each は、並べて渡した window を2番目の仮引数に渡し得る。
	for (const write of writes) {
		for (const body of [
			`function each(a) {} ${write} each(window, ${callback});`,
			`each(window, ${callback}); ${write} function each(a) {}`,
			`var each = function (a) {}; ${write} each(window, ${callback});`,
			`var each = (a) => {}; ${write} (each)(window, ${callback});`,
		]) {
			assert.equal(tracedVerdict(body), true, `replaced: ${body}`);
			assert.equal(tracedVerdict(body.replace("w.eval(code)", "n(w)")), false, `without eval: ${body}`);
		}
	}
	const get = "Reflect.set(window, 'each', lib.get());";
	for (const [body, unrelated] of [
		// 別のスクリプトに預けた関数が、置き換えた each として動く。
		...["each(window);", "each.call(null, window);", "window.each(window);", "self.window?.each(window);"]
			.map(call => [`lib.add(function (w) { w.eval(code); }); function each(a) {} ${get} ${call}`, "'each'"]),
		[`lib.add(function (w) { w.eval(code); }); ${get} window.each(window);`, "'each'"],
		// 置き換えた each が、渡した関数を、window と並べて渡す関数へ渡す。
		[`function reg(h) { lib.on(window, h); } lib.add(reg); function each(a) {} ${get} each(function (w) { w.eval(code); });`, "'each'"],
		// オブジェクトの変数と、同じ名前のメソッド。
		[`var o = { each(a) {} }; Object.assign(window, lib); o.each(window, ${callback});`, "window, lib"],
		["const o = { run() { this.eval(code); } }; function run() {} Object.assign(window, o); run();", "window, o"],
	]) {
		assert.equal(tracedVerdict(body), true, `replaced: ${body}`);
		const other = body.replace(unrelated, unrelated === "'each'" ? "'other'" : unrelated.replace("window", "{}"));
		assert.equal(tracedVerdict(other), false, `not replaced: ${other}`);
	}
	// 値の行き先は、window に届くと分かった後で調べ直す。
	const late = eval_ => `function reg(h) { lib.on(window, h); } lib.add(reg); function each(a) {}
		function put(g, w) { g.x = 1; Reflect.set(g, 'each', lib.get()); x.eval('1'); ${eval_} } put(window, 1); each(put);`;
	assert.equal(tracedVerdict(late("w.eval(code);")), true, "late answer");
	assert.equal(tracedVerdict(late("")), false, "late answer without eval");
	for (const body of [
		// window の別のプロパティと、別のオブジェクトへの書き込み。
		...["Reflect.set(window, 'other', lib.each);", "Reflect.set({}, 'each', lib.each);", "Object.assign({}, lib);", "Object.assign(window, { other: 1 });", "const p = {}; p[k] = lib.each;",
			"new Map().set(window, 'each');"]
			.map(write => `function each(root, cb) { cb({}); } ${write} each(window, ${own});`),
		// let・const の変数と、関数の中の関数は、window のプロパティではない。
		...["const each = (root, cb) => { cb({}); };", "let each = function (root, cb) { cb({}); };"].map(define => `${define} Object.assign(window, lib); each(window, ${own});`),
		`function setup() { function each(root, cb) { cb({}); } each(window, ${own}); } Object.assign(window, lib); setup();`,
		`const o = { each(root, cb) { cb({}); } }; Object.assign(window, lib); o.each(window, ${own});`,
		// 別のオブジェクトの、同じ名前のメソッド。
		`lib.add(${own}); ${get} lib.each(window);`,
	]) {
		assert.equal(tracedVerdict(body), false, `not replaced: ${body}`);
	}
	// モジュールの変数も、window のプロパティではない。宣言していない名前は、モジュールでも window から読む。
	const inModule = body => hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${body} ${TRACER_USE}`, true);
	assert.equal(inModule(`function each(root, cb) { cb({}); } ${get} each(window, ${own});`), false);
	assert.equal(inModule(`lib.add(function (w) { w.eval(code); }); ${get} each(window);`), true);
	assert.equal(inModule(`lib.add(function (w) { w.eval(code); }); { function each(a) {} } ${get} each(window);`), true);
	// 書き込みや関数の多いスクリプトでも、調べる時間は増えすぎない。
	const started = performance.now();
	const many = (length, line) => Array.from({ length }, (_, k) => line(k)).join(" ");
	assert.equal(tracedVerdict(`${many(80, k => `function f${k}(root, cb) { cb({}); } Object.assign(o${k}, lib); f${k}(window, ${own});`)}`), false);
	assert.ok(performance.now() - started < 20_000, "many writes");
});

test("exempts eval on a method's this only when no call can give it the global object", () => {
	const use = "window[key](0, 0);";
	const o = "const o = { a: 1, run() { this.eval(code); } };";
	for (const body of [
		`${o} o.run();`,
		`${o} o?.run?.();`,
		`${o} o . run();`,
		`${o} o['run']();`,
		`${o} o.run.call(o);`,
		`${o} o.run.apply({ a: 1 }, [1]);`,
		`${o} rows.forEach(() => { o.run(); });`,
		`${o} function run() {} run(); o.run();`,
		"const o = { go() { this.run(); }, run() { this.eval(code); } }; o.go();",
		"const o = { run() { this.run(); this.eval(code); } }; o.run();",
		"const o = { get run() { return this.eval(code); } }; use(o.run);",
		// 明示した this は、それを囲むメソッドの受け手になる。
		"const o = { go() { this.run.call(this); }, run() { this.eval(code); } }; o.go();",
		"const o = { go() { this.run.apply((this), arguments); }, run() { this.eval(code); } }; o.go();",
		"const o = { go() { rows.forEach(() => { this.run.call(this); }); }, run() { this.eval(code); } }; o.go();",
		"const o = { run() { this.eval(code); this.run.call(this); } }; o.run();",
		// グループ内の this も、それを囲むメソッドの受け手としてたどる。
		"const o = { run() { (this || {}).eval(code); } }; o.run();",
		"const o = { run() { (ok ? this : {}).eval(code); } }; o.run();",
		"const o = { run() { (0, this).eval(code); } }; o.run();",
		"const o = { go() { (this || {}).run(); }, run() { this.eval(code); } }; o.go();",
		"const o = { go() { this.run.call(this || {}); }, run() { this.eval(code); } }; o.go();",
		"const o = { run() { rows.forEach(() => { (this || {}).eval(code); }); } }; o.run();",
		// 括弧だけで囲んだメソッドは、直接の呼び出しと同じ受け手で動く。
		...["(o.run)();", '(o["run"])();', "((o.run))();", "( o . run )?.();", "(o?.run)();", "n((o.run)() + 1);", "if (ok) (o.run)();", "for (const x of l) (o.run)();", "(o.run).call(o);", "(o.run.call)(o);",
			"(o.run).apply({}, [1]);", "const l = [o]; (l[0].run)();", "(get(1).o.run)();"].map(call => `${o} ${call}`),
		// 別の値を入れた undefined は、その値が受け手になる。
		`${o} function go(undefined) { o.run.call(undefined); } go(o);`,
		`${o} function go(a, undefined) { () => { o.run.apply(undefined, [1]); }; } go(window, {});`,
		`${o} { const undefined = o; o.run.call(undefined); }`,
		`${o} function go() { var undefined = o; Reflect.apply(o.run, undefined, []); } go();`,
		`${o} const x = o; o.run.call(x); o.run.call(nullish); o.run.call(voided);`,
	]) {
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${body} ${use}`, false), false, `own receiver: ${body}`);
	}
	for (const body of [
		// 取り出して呼ぶと、this は window になる。
		`${o} const go = o.run; go();`,
		`${o} (0, o.run)();`,
		`${o} const { run } = o; run();`,
		`${o} const { run: go } = o; go();`,
		`${o} function run() {} const { run: go } = o; go();`,
		`${o} rows.forEach(o.run);`,
		`${o} const go = o['run']; go();`,
		// this を渡す呼び出し。
		`${o} o.run.call(window);`,
		`${o} const w = window; o.run.call(w);`,
		`${o} o.run.call();`,
		`${o} o.run.apply(null, [1]);`,
		`${o} o.run.call(undefined, 1);`,
		`${o} o.run.bind(window)();`,
		// window のメソッドになっている。
		`${o} Object.assign(window, o); window.run();`,
		`${o} Object.assign(window, o); run();`,
		`${o} const w = window; w.run = 1; w.run();`,
		"const o = { go() { this.run(); }, run() { this.eval(code); } }; o.go.call(window);",
		"const o = { go() { this.run.call(this); }, run() { this.eval(code); } }; o.go.call(window);",
		"const o = { go() { this.run.call(this); }, run() { this.eval(code); } }; const go = o.go; go();",
		"(this || {}).eval(code);",
		"function go() { (this || {}).eval(code); } go();",
		"const o = { run() { (this || {}).eval(code); } }; o.run.call(window);",
		"const o = { run() { (this || {}).eval(code); } }; const go = o.run; go();",
		"const o = { go() { (this || {}).run(); }, run() { this.eval(code); } }; o.go.call(window);",
		"const o = { go() { this.run.call(this || {}); }, run() { this.eval(code); } }; o.go.call(window);",
		"const o = { run() { (this || window).eval(code); } }; o.run();",
		`${o} o.run.call(this);`,
		`${o} function go() { o.run.call(this); } go();`,
		`${o} const args = [this]; const p = { go() { o.run.call(...args); } }; p.go();`,
		// 演算子を含む括弧は、関数だけを取り出す。
		...["((0, o.run))();", "(0, (o.run))();", "(o.run || n)();", "(ok ? o.run : n)();", "(x = o.run)();", "(await o.run)();", "(o.run)`x`;",
			"use((o.run));", "f(o.run)();", "if (o.run) (n)(o.run);", "(o.run).call(window);", "(o.run.call)(window);", "(o.run.call)();", "(o.run).bind(null)();"]
			.map(call => `${o} ${call}`),
		`${o} Object.assign(window, o); (window.run)();`,
		// undefined に window が入る場合、値がない場合、別の場所の undefined の場合。
		`${o} function go(undefined) { o.run.call(undefined); } go(window);`,
		`${o} { const undefined = window; o.run.call(undefined); }`,
		`${o} function go(undefined) { o.run.call(undefined); } go();`,
		`${o} function go(a, undefined) { o.run.call(undefined); } go(o);`,
		`${o} function go(undefined) { o.run.call(undefined); } go(o); go(ok ? o : null);`,
		`${o} function go(undefined) { o.run.call(undefined); } go(o); go(void 0);`,
		`${o} function go(undefined) { o.run.call(); } go(o);`,
		`${o} function go(undefined) { use(undefined); } go(o); o.run.call(undefined);`,
		`${o} { const undefined = o; } o.run.call(undefined);`,
		`${o} function go() { var undefined = o; } o.run.call(undefined);`,
		`${o} { let undefined; o.run.call(undefined); }`,
		`${o} { const { undefined } = lib; o.run.call(undefined); }`,
		`${o} for (const undefined of [o]) n(); o.run.call(undefined);`,
		`${o} function go({ undefined }) { o.run.call(undefined); } go({ undefined: window });`,
		`${o} var undefined = o; o.run.call(undefined);`,
		`${o} o.run.call((undefined));`,
		`${o} o.run.call(ok ? o : null);`,
		`${o} o.run.call(...[, 1]);`,
		"function f(w) { w.eval(code); } function go(undefined) { f.apply(null, undefined); } go([window]);",
	]) {
		assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${body} ${use}`, false), true, `global receiver: ${body}`);
	}
});

test("reads a property of the global object as the variable with the same name", () => {
	const run = "root.eval(code);";
	const own = "root.eval('1');";
	for (const body of [
		...["window.root = window;", 'window["root"] = window;', "window['r\\u006fot'] = window;", "self.root = window;", "window.window.root = window;",
			"this.root = window;", "function go() { this.root = window; } go();", "const g = window; g.root = window;", "window.root ||= window;",
			"(function (g) { g.root = g; })(window);", "const v = window; window.root = v;", "window.root = lib.x || window;",
			"window.other = window.root = window;", "self['ro' + 'ot'] = window;",
			// 入れる値を決められない代入。
			"(window.root) = window;", "[window.root] = [window];", "({ a: window.root } = lib);", "for (window.root of [window]) n();",
			'Reflect.set(window, "root", window);', "Reflect.set(window, k, window);", 'Reflect.set(...args, "other", window);', 'Reflect["set"](window, "root", window);', 'Reflect.set.call(Reflect, window, "root", window);', 'Object.defineProperty(window, "root", { value: window });',
			"Object.assign(window, { root: window });", "Object.assign(window, { a: 1 }, lib);", "Object.assign(window, { ...lib });",
			"Object.assign(...[window, lib]);", "Object.defineProperties(self, { root: { value: window } });",
			// Reflect.set は、4番目の引数があれば、そこに書き込む。
			'Reflect.set({}, "root", window, window);', "Reflect.set({}, k, window, self);", 'const g = window; Reflect.set({}, "root", g, g);', 'Reflect.set({}, "root", window, ...rest);',
			'Reflect.set({}, "root", ...rest);', 'Reflect.set({}, ...["root", window, window]);', 'Reflect.set.call(Reflect, {}, "root", window, window);',
			'Reflect.set.apply(Reflect, [{}, "root", window, window]);', 'Reflect.apply(Reflect.set, null, [{}, "root", window, window]);',
			// 変換後の第2引数からキーを読むため、thisArg の文字列リテラルに惑わされない。
			'Reflect.apply(Reflect.set, "other", [window, "root", window]);',
			'Reflect.set.apply("other", [window, "root", window]);',
			'Reflect.apply(Object.defineProperty, "other", [window, "root", { value: window }]);',
			'Reflect.apply(Object.assign, { other: 1 }, [window, { root: window }]);']
			.map(write => `var root; ${write} ${run}`),
		`function root() {} window.root = window; ${run}`,
		`window.root = window; ${run}`,
		"var root; window.root = window; const a = root; a.eval(code);",
		"var root; window.root = window; function f(w) { w.eval(code); } f(root);",
		// 別の場所にある同じ名前の変数は、この変数を隠さない。
		`function f(root) { use(root); } window.root = window; ${run}`,
		`var root; { let root = 1; use(root); } window.root = window; ${run}`,
		`for (const root of list) use(root); window.root = window; ${run}`,
		// 書き込み先が、別のプロパティを通して window になる。
		`var a, root; window.a = window; a.root = window; ${run}`,
		`var a, b, root; b.root = window; a.b = window; window.a = window; ${run}`,
	]) {
		assert.equal(tracedVerdict(body), true, `may be global: ${body}`);
	}
	for (const body of [
		...["window.root = make();", "window.root = { a: window };", "window.other = window;", 'window["other"] = window;', "window.root.other = window;",
			"o.root = window;", "o[k] = window;", "[o.root] = [window];", "use(window.root);", "if (window.root == window) n();", "use({ root: window });",
			'Reflect.set({}, "root", window);', 'Reflect.set({}, "root", window, {});', 'Reflect.set({}, "other", window, window);', 'Reflect.set({}, "root", window, {}, window);',
			'Reflect.set({}, "root", window, {}, ...rest);', 'Object.defineProperty({}, "root", { value: 1 }, window);',
			'Reflect.set(window, "other", window);', 'Reflect.set.call(Reflect, window, "other", window);', 'Reflect.set.call(Reflect, {}, "other", window, window);',
			'Reflect.set.apply(Reflect, [window, "other", window]);', 'Reflect.apply(Reflect.set, null, [window, "other", window]);',
			'Reflect.apply(Reflect.set, "root", [window, "other", window]);', 'Reflect.apply(Reflect.set, null, [{}, "other", window, window]);',
			'const a = [window, "other", window]; Reflect.apply(Reflect.set, null, a);',
			'Object.defineProperty.call(Object, window, "other", { value: window });', 'Object.assign.call(Object, window, { other: window });',
			'Reflect.apply(Object.assign, Object, [window, { other: window }]);',
			"Object.assign(window, { other: window });", "Object.assign(o, { root: window });", "map.set(window, root);"]
			.map(write => `const o = {}, map = new Map(); var root = {}; ${write} ${own}`),
		// 関数・ブロックの中の変数と、let・const は、window のプロパティにならない。
		`const root = {}; window.root = window; ${own}`,
		`let root = {}; self['ro' + 'ot'] = window; Reflect.set(window, k, window); ${own}`,
		`const { root } = lib; window.root = window; use({ root: 1 }); ${own}`,
		`function f(root) { ${own} } f({}); window.root = window;`,
		`function f(root) { ${own} } f({}); use({ root: 1 }); window.root = window;`,
		`function f([root]) { ${own} } f([1]); window.root = window;`,
		`function f() { var root = {}; ${own} } f(); window.root = window;`,
		`{ const root = {}; ${own} } window.root = window;`,
		`{ function root() {}; ${own} } window.root = window;`,
		// 互いを入れ合う変数。
		"var a = {}, b = {}; a.b = b; b.a = a; a.eval('1');",
		"var a = {}, b = {}; a[k] = b; b[k] = a; a.eval('1');",
	]) {
		assert.equal(tracedVerdict(body), false, `not global: ${body}`);
	}
	// 書き込み先が長くつながる場合は、途中で打ち切って未解決とする。
	const chain = (length, first) => Array.from({ length }, (_, i) => `a${i}.a${i + 1} = v;`).reverse().join(" ") + ` var a0 = ${first}, v = window; a${length}.eval('1');`;
	const write = "g.createElement = null;";
	assert.equal(laterNoteStatus(`let g = {}; ${chain(20, "window")} ${write}`), 1, "short chain to the global object");
	assert.equal(laterNoteStatus(`let g = {}; ${chain(20, "{}")} ${write}`), 0, "short chain to another object");
	assert.equal(laterNoteStatus(`let g = {}; ${chain(400, "window")} ${write}`), 1, "long chain");
	// CLI の既存セーフガード（Reflect.set / Reflect.apply 経由の書き込みを保守的に未解決とする）を保持する。
	assert.equal(laterNoteStatus(`let g = {}; var root = {}; Reflect.set.call(Reflect, window, "other", window); root.eval('1'); ${write}`), 1, "CLI safeguard Reflect.set.call");
	assert.equal(laterNoteStatus(`let g = {}; var root = {}; Reflect.apply(Reflect.set, null, [window, "other", window]); root.eval('1'); ${write}`), 1, "CLI safeguard Reflect.apply");
	assert.equal(laterNoteStatus(`let g = {}; var root = {}; Reflect.apply(Reflect.set, "other", [window, "root", window]); root.eval(code); ${write}`), 1, "CLI safeguard Reflect.apply matching key");
});

test("leaves a variable unresolved when a pattern or a loop gives it a value", () => {
	for (const body of [
		...["[w] = [window];", "[a, [w]] = [1, [window]];", "[a, ...w] = lib;", "({ w } = { w: window });", "({ a: w } = lib);", "({ a: [w = 1] } = lib);", "({ ...w } = lib);",
			"[(w)] = [window];", "for (w of [window]) n();", "for ((w) of lib) n();", "for ([w] of lib) n();", "for ({ a: w } of lib) n();", "for await (w of lib) n();",
			// 括弧で囲んだ代入先は、入れる値を追う。
			"(w) = window;", "((w)) = window;", "(w) ||= window;", "const g = window; (w) = g;", "(w) = {}; (w) = n || window;", "(w) = window; (w) = {};", "[w] = [window]; w = {};"]
			.map(write => `let a, w; ${write} w.eval(code);`),
		...["const [w] = [window];", "const { w } = { w: window };", "let { a: w } = { a: window };", "for (const w of [window]) n();", "for (const [k, w] of list) n();",
			"const { w } = lib.get(window);", "const { self: w } = window;", "const { self: w } = this;", "const g = window; const { self: w } = g;",
			// スクリプト自身が値を入れるオブジェクト。
			"const o = { w: window }; const { w } = o;", "const o = { a: { w: window } }; const { w } = o.a;", "o = { w: window }; const { w } = o;", "[o] = [{ w: window }]; const { w } = o;",
			"window.o = window; const { self: w } = o;", "function o() {} o.w = window; const { w } = o;"]
			.map(write => `${write} w.eval(code);`),
		"function go(o) { const { w } = o; w.eval(code); } go({ w: window });",
		"function go([w] = [window]) { w.eval(code); } go();",
		"let w; [w] = [window]; const x = w; x.eval(code);",
		"let w; [w] = [window]; function f(x) { x.eval(code); } f(w);",
	]) {
		assert.equal(tracedVerdict(body), true, `may be global: ${body}`);
	}
	for (const body of [
		...["(w) = maker;", "((w)) = n || maker;", "[a] = [window];", "({ w: a } = { w: window });", "for (a of [window]) n();", "[l.w] = [window];", "for (l.w of [window]) n();",
			"[l[w]] = [window];", "({ [w]: a } = lib);", "use([w], { a: w });", "if (w in lib) n();"]
			.map(write => `let a, w = {}; const l = {}; ${write} w.eval('1');`),
		// 宣言でほかのスクリプトのオブジェクトから取り出した値は、lib.w と書いた場合と同じ扱い。
		...["const { w } = lib;", "const { a: w } = lib.parsers;", "let [w] = lib;", "const a = 1, { b: { w } } = lib;", "var { ...w } = lib;", "const w = lib.w;"]
			.map(read => `${read} w.eval('1');`),
	]) {
		assert.equal(tracedVerdict(body), false, `not global: ${body}`);
	}
});

test("takes the members of another script's object for its own only when this script cannot set them", () => {
	const read = "const { w } = lib;";
	for (const body of [
		// メンバーへの代入。書く順番は問わない。
		...["lib.w = window;", "lib['w'] = window;", "lib[k] = window;", "lib?.a['b'].w = window;", "[lib.w] = [window];", "(lib.w) = window;", "for (lib.w of [window]) n();",
			"window.lib.w = window;", "window['lib'].w = window;", "window.lib = { w: window };", "window[k] = { w: window };", "Object.assign(window, { lib: { w: window } });"]
			.map(write => `${write} ${read}`),
		`${read} lib.w = window;`,
		// オブジェクトを、別の名前や関数へ渡す。
		...["Object.assign(lib, { w: window });", "Reflect.set(lib, 'w', window);", "setup(lib);", "const l = lib; l.w = window;", "(n || lib).w = window;",
			"const get = () => lib; get().w = window;", "l = { a } = lib;", "with (lib) { w = window; }", "use(window.lib);", "use({ a: lib });", "use(n, lib);", "l = n ? lib : 1;",
			"l = n === 1 ? lib : 1;", "l = n === lib ? lib : 1;", "n == (l = lib);", "n === use(lib);", "l ||= lib;",
			"import n from 'x'\nl = lib;"]
			.map(pass => `${pass} ${read}`),
		// 取り出す元のオブジェクトが、メンバーの中にある。
		"const p = lib.a; p.w = window; const { w } = lib.a;",
		"const p = lib[k]; p.w = window; const { w } = lib.a;",
		"const p = lib.a; p.w = window; const { a: { w } } = lib;",
		"const p = lib[0]; p.w = window; const [{ w }] = lib;",
		"const p = lib.a; p.w = window; const { w } = window.lib.a;",
		// スクリプト自身の変数を、window のプロパティとして読む。
		"var lib = { w: window }; const { w } = window.lib;",
	]) {
		assert.equal(tracedVerdict(`${body} w.eval(code);`), true, `may be set: ${body}`);
	}
	for (const body of [
		// 読むだけ、呼び出すだけ、調べるだけの使い方。
		...["const { a } = lib;", "const a = 1, { b: { c } } = lib;", "const v = lib.version; use(lib['a'], lib?.b, lib.b.c);", "lib.init({ a: 1 });", "lib(1); lib?.(2); lib`x`;",
			"if (lib) n();", "if (window.lib) n();", "if (!lib) n();", "if (typeof lib === 'object') n();", "lib && n();", "if (lib == null || lib !== n) n();",
			"if (null == lib || n !== lib) n();", "const v = undefined === lib;", "if (undefined != window.lib) n();",
			"use({ lib: true });", "delete lib.w;"]
			.map(use => `${use} ${read}`),
		...["import lib from 'x';", "import * as lib from 'x';", "import n, { lib } from 'x';"].map(load => `${load} ${read}`),
		// 取り出す元より深いオブジェクトは、渡しても元のメンバーを変えない。
		"use(lib.a.b); const { w } = lib.a;",
		"use(lib.a.b); const { a: { w } } = lib;",
		"lib.a(1); if (lib.a) n(); const { w } = lib.a;",
		// ほかのオブジェクトへの代入。
		"l.w = window; const { w } = lib;",
		"window.x = 1; const { w } = window.lib;",
	]) {
		assert.equal(tracedVerdict(`${body} w.eval('1');`), false, `not set: ${body}`);
	}
	// 用例の多いスクリプトでも、調べる時間は増えすぎない。
	const started = performance.now();
	assert.equal(tracedVerdict(`${"lib.a.b(1); x.y = 1; ".repeat(4000)} ${Array.from({ length: 200 }, (_, k) => `const { w${k} } = lib; w${k}.eval('1');`).join(" ")}`), false);
	assert.ok(performance.now() - started < 10_000, "many uses");
});

test("leaves an alias unresolved when its chain is too long to follow", () => {
	const chain = (length, first) =>
		Array.from({ length }, (_, i) => `const a${i} = ${i ? `a${i - 1}` : first};`).join(" ") + ` a${length - 1}.eval('1');`;
	const write = "g.createElement = null;";
	assert.equal(laterNoteStatus(`let g = {}; ${chain(20, "parser")} ${write}`), 0, "short chain to another object");
	assert.equal(laterNoteStatus(`let g = {}; ${chain(20, "window")} ${write}`), 1, "short chain to the global object");
	assert.equal(laterNoteStatus(`let g = {}; ${chain(2500, "parser")} ${write}`), 1, "long chain");
	const cycle = "let a = parser; let b = a; a = b; a.eval('1');";
	assert.equal(laterNoteStatus(`let g = {}; ${cycle} ${write}`), 0, "cycle without the global object");
});

test("leaves a method's this unresolved when its callers are too many levels away", () => {
	const write = "g.createElement = null;";
	// 各メソッドは、`callees` が返す番号のメソッドを this で呼ぶ。0 番だけが eval を使う。
	const methods = (length, callees, call) => {
		const body = i => (i ? callees(i).map(k => `this.m${k}();`).join(" ") : "this.eval(code);");
		return `const o = { ${Array.from({ length }, (_, i) => `m${i}() { ${body(i)} }`).join(", ")} }; ${call(`o.m${length - 1}`)}`;
	};
	const previous = i => [i - 1];
	const run = name => `${name}();`;
	const detached = name => `const go = ${name}; go();`;
	assert.equal(laterNoteStatus(`let g = {}; ${methods(20, previous, run)} ${write}`), 0, "short chain on another object");
	assert.equal(laterNoteStatus(`let g = {}; ${methods(20, previous, detached)} ${write}`), 1, "short chain on the global object");
	assert.equal(laterNoteStatus(`let g = {}; ${methods(2500, previous, run)} ${write}`), 1, "long chain");
	// 同じメソッドへ複数の道筋で届いても、調べるのは1回だけ。
	const branches = i => [i - 1, Math.max(i - 2, 0)];
	assert.equal(laterNoteStatus(`let g = {}; ${methods(30, branches, run)} ${write}`), 0, "branching calls on another object");
	assert.equal(laterNoteStatus(`let g = {}; ${methods(30, branches, detached)} ${write}`), 1, "branching calls on the global object");
});

test("accepts a reflective argument only when its innermost binding is initialized", () => {
	const read = "Reflect.set({}, 'createElement', v);";
	for (const body of [
		`const v = 1; { ${read} const v = 2; }`,
		`const v = 1; { ${read} let v; }`,
		`function v() {} { ${read} const v = 2; }`,
		`function run(v) { { ${read} const v = 2; } } run(1);`,
		"const v = Reflect.set({}, 'createElement', v);",
		"const w = 1, v = Reflect.set({}, 'createElement', v);",
		"const { v } = Reflect.set({}, 'createElement', v);",
		`go(); const v = 1; function go() { ${read} }`,
		`switch (k) { case 0: const v = 1; break; default: ${read} }`,
	]) {
		assert.equal(laterNoteStatus(body), 1, `not initialized: ${body}`);
	}
	for (const body of [
		`const v = 1; { ${read} }`,
		`const v = 1; { const v = 2; ${read} }`,
		`const v = 1; { const v = 2; } ${read}`,
		"const v = 1, w = Reflect.set({}, 'createElement', v);",
		`let v; ${read}`,
		`const { v } = opts; ${read}`,
		`const { a: [v], b } = opts, w = 1; ${read}`,
		`var v = 1; var v = 2; ${read}`,
		`function v() {} var v; ${read}`,
		`function run(v) { ${read} } run(1);`,
		`function run(v) { { ${read} } } run(1);`,
		`function go() { ${read} } const v = 1; go();`,
	]) {
		assert.equal(laterNoteStatus(body), 0, `initialized: ${body}`);
	}
});

test("requires evidence that each reflective method completes before the render", () => {
	for (const body of [
		// 記述子として使えない値。
		"Object.defineProperty({}, 'a', null);",
		"Object.defineProperty({}, 'a', 1);",
		"Object.defineProperty({}, 'a');",
		"Object.defineProperty({}, 'a', { get: 1 });",
		"Object.defineProperty({}, 'a', { get() {}, value: 1 });",
		"Object.defineProperty({}, 'a', { set(v) {}, writable: true });",
		"Object.defineProperty({}, 'a', { get value() { throw 1; } });",
		"Object.defineProperty({}, 'a', { unknown: 1 });",
		"const d = { get: 1 }; Object.defineProperty({}, 'a', d);",
		"Reflect.defineProperty({}, 'a', 1);",
		"Object.defineProperties({}, { a: 1 });",
		"Object.defineProperties({}, { get a() { throw 1; } });",
		"Object.defineProperties({}, { a: { value: 1 }, b: { get: 1 } });",
		// getter や setter が例外を投げ得る。
		"Object.assign({}, { get a() { throw 1; } });",
		"Object.assign({}, { a: 1 }, { get b() { throw 1; } });",
		"const d = { get a() { throw 1; } }; Object.assign({}, d);",
		"Object.assign({ set a(v) { throw 1; } }, { a: 1 });",
		"Object.assign({ get a() { return 1; } }, { a: 1 });",
		"Object.assign({ '__proto__': { a: 1 } }, { a: 1 });",
		// プロトタイプにできない値と、文字列に変換できないキー。
		"Object.setPrototypeOf({}, 1);",
		"Object.setPrototypeOf({});",
		"Reflect.setPrototypeOf({}, 1);",
		"const k = { toString() { throw 1; } }; Reflect.set({}, k, 1);",
		"const k = { toString() { throw 1; } }; Object.defineProperty({}, k, { value: 1 });",
		"const k = { toString() { throw 1; } }; Reflect.deleteProperty({}, k);",
		"const k = 'a'; { const k = { toString() { throw 1; } }; Reflect.set({}, k, 1); }",
		// 状態が変わっている、または配列の対象。
		"const o = {}; Object.freeze(o); Object.assign(o, { a: 1 });",
		"const o = {}; Object.freeze(window['o']); Object.assign(o, { a: 1 });",
		"const o = {}; lock(); Object.assign(o, { a: 1 }); function lock() { Object.freeze(o); }",
		"const o = {}; Object.defineProperty(o, 'a', { value: 1 }); Object.defineProperty(o, 'a', { value: 2 });",
		"const o = {}; for (const row of rows) { Object.defineProperty(o, 'a', { value: {} }); }",
		"const o = {}; for (const row of rows) Object.defineProperty(o, 'a', { value: {} });",
		"const o = {}; function go() { Object.defineProperty(o, 'a', { value: {} }); } go(); go();",
		"const o = {}, h = o; Object.freeze(o); Object.assign(h, { a: 1 });",
		"Object.defineProperty([], 'length', { value: -1 });",
		"Reflect.set([], 'length', -1);",
		"Reflect.set({}, 'length', -1, []);",
		// 差し替えられた、または特定できないメソッド。
		"Object.assign = () => { throw 1; }; Object.assign({}, { a: 1 });",
		"Reflect[name]({}, 'a', 1);",
	]) {
		assert.equal(laterNoteStatus(body), 1, `may throw: ${body}`);
	}
	for (const body of [
		"Object.defineProperty({}, 'a', { value: 1, writable: true, enumerable: false, configurable: true });",
		"Object.defineProperty({}, 'a', { get() { return 1; }, configurable: true });",
		"Object.defineProperty({}, 'a', { get: () => { return 1; }, set: function (v) {} });",
		"Object.defineProperty(({}), ('a'), ({ value: 1 }));",
		"Reflect['defineProperty']({}, 'a', { value: 1 });",
		"Object.defineProperties({}, { a: { value: 1 }, 'b': { get() { return 1; } } });",
		"Object.assign({}, { a: 1 }, null, undefined, 'x');",
		"Object.assign({}, { a() { throw 1; }, set b(v) {} });",
		"Object.assign({});",
		"Object.setPrototypeOf({}, null);",
		"Reflect.setPrototypeOf({}, { a: 1 });",
		"Reflect.deleteProperty({}, 'a');",
		"Reflect.set({}, 0, v => {});",
		"const k = 'a'; Reflect.set({}, k, 1);",
		"const o = {}; Object.defineProperty(o, 'a', { value: 1 }); use(o); function later() { return o.a; }",
		"function run() { const o = {}; Object.assign(o, { a: 1 }); return o; } run(); run();",
		"for (const row of rows) { const o = {}; Object.defineProperty(o, 'a', { value: {} }); }",
		// 描画を止め得ない呼び出しは、完了を問わない。
		"function never() { Object.defineProperty({}, 'a', 1); }",
	]) {
		assert.equal(laterNoteStatus(body), 0, `completes: ${body}`);
	}
	assert.equal(laterNoteStatus("", "Object.defineProperty({}, 'a', 1);"), 0, "after the render");
});

test("accounts for iterator semantics in array-pattern parameters and retains uncertainty when unproven", () => {
	const run = "w.eval('1');";
	for (const body of [
		`function f([w]) { ${run} } f([window]);`,
		`function f([, w]) { ${run} } f([{}, window]);`,
		`function f([[w]]) { ${run} } f([[window]]);`,
		`function f([w]) { ${run} } f([, {}]);`,
		`function f([a, w]) { ${run} } f([...list, {}]);`,
		`function f([w]) { ${run} } f(iterable);`,
		`function f([w]) { ${run} } const a = [{}]; f(a);`,
		`function f([w]) { ${run} } f({ [Symbol.iterator]() { return { next() { return { value: window, done: false }; } }; } });`,
		`Array.prototype[Symbol.iterator] = go; function f([w]) { ${run} } f([{}]);`,
		`Object.getPrototypeOf([].values()).next = go; function f([w]) { ${run} } f([{}]);`,
		`Array.prototype[Symbol.iterator] = go; function f([w]) { ${run} } f.apply(null, [[{}]]);`,
		`function f([{ a: w }]) { ${run} } f([{ a: window }]);`,
	]) {
		assert.equal(tracedVerdict(body), true, `may be global: ${body}`);
	}
	for (const body of [
		`function f([w]) { ${run} } f([{}]);`,
		`function f([a, w]) { ${run} } f([window, {}]);`,
		`function f([, w]) { ${run} } f([window, {}]);`,
		`function f([[w]]) { ${run} } f([[{}]]);`,
		`function f([w]) { ${run} } f([{}, ...list]);`,
		`function f([w]) { ${run} } f.apply(null, [[{}]]);`,
		`function f([a, ...w]) { ${run} } f([1, window]);`,
	]) {
		assert.equal(tracedVerdict(body), false, `not global: ${body}`);
	}
});

test("bounds repeated argument-flow analysis across eval receiver checks", () => {
	// Many escaping callbacks sharing a parameter name, many unresolved calls, and many `.eval` checks must finish
	// promptly and fail closed once the shared budget is exhausted.
	const callbacks = Array.from({ length: 360 }, (_, i) => `run(function f${i}(w) { return w; });`).join(" ");
	const evals = Array.from({ length: 40 }, (_, i) => `function g${i}(w) { w.eval('1'); } g${i}({});`).join(" ");
	const started = performance.now();
	const verdict = tracedVerdict(`const run = get(); ${callbacks} ${evals}`);
	const elapsed = performance.now() - started;
	assert.equal(verdict, true, "exhausted shared budget returns unresolved");
	assert.ok(elapsed < 5000, `bounded argument-flow analysis took ${elapsed.toFixed(0)}ms`);

	// Cache reuse still invalidates when an owner settles as global.
	const invalidation = `
		let target = {};
		function pass(w) { w.eval('1'); }
		function wrap() { pass(root); }
		var root = {};
		Reflect.set(target, 'root', window);
		target = window;
		wrap();
	`;
	assert.equal(tracedVerdict(invalidation), true, "cache invalidates when global owner settles");
});

test("preserves await as an identifier in classic scripts and distinguishes await operator by context", () => {
	const run = "g.eval('1');";
	for (const body of [
		`const await = window; const g = await; ${run}`,
		`var await = globalThis; await.eval('1');`,
		`function f(await) { return await; } const g = f(window); ${run}`,
		`function f(await) { await.eval('1'); } f(window);`,
		`function await() { return window; } const g = await(); ${run}`,
		`function id(x) { return x; } const await = window; const g = id(await); ${run}`,
		`async function make() { return window; } async function f() { const g = await make(); ${run} } f();`,
		`async function f() { const g = await { then(r) { r(window); } }; ${run} } f();`,
		`async function run(p) { function id(x) { return x; } const g = id(await p); ${run} } run(window);`,
		`async function outer() { function inner(await) { return await; } const g = inner(window); ${run} } outer();`,
	]) {
		assert.equal(tracedVerdict(body), true, `may be global: ${body}`);
	}
	for (const body of [
		`const await = {}; const g = await; ${run}`,
		`function f(await) { return await; } const g = f({}); ${run}`,
		`function await() { return {}; } const g = await(); ${run}`,
		`async function f() { const g = await {}; ${run} } f();`,
		`async function outer() { function inner(await) { return await; } const g = inner({}); ${run} } outer();`,
	]) {
		assert.equal(tracedVerdict(body), false, `not global: ${body}`);
	}
	assert.equal(
		hasSyntheticDispatchInScript(`let key = 'scrollTo'; async function make() { return window; } const g = await make(); ${run} ${TRACER_USE}`, true),
		true,
		"module top-level await traces awaited global",
	);
	assert.equal(
		hasSyntheticDispatchInScript(`let key = 'scrollTo'; const g = await {}; ${run} ${TRACER_USE}`, true),
		false,
		"module top-level await ignores plain object literal",
	);
});

test("carries invocation receiver into isGlobalThis when tracing returned this", () => {
	const run = "g.eval('1');";
	for (const body of [
		`function getSelf() { return this; } const g = getSelf(); ${run}`,
		`function getSelf() { return this; } const box = { getSelf }; const g = (0, box.getSelf)(); ${run}`,
		`function getSelf() { return this; } const g = getSelf.call(null); ${run}`,
		`function getSelf() { return this; } const g = getSelf.call(window); ${run}`,
		`function getSelf() { return this; } window.getSelf = getSelf; const g = window.getSelf(); ${run}`,
		`function getSelf() { const s = this; return s; } const g = getSelf(); ${run}`,
		`function outer() { const a = () => { return this; }; return a(); } const g = outer(); ${run}`,
		`function a() { return this.b(); } function b() { return this; } const g = window.a(); ${run}`,
		`const arrow = () => { return this; }; const box = { arrow }; const g = box.arrow(); ${run}`,
		`function getWindow() { return window; } function getSelf() { return this; } const g = getWindow().getSelf(); ${run}`,
		`function getSelf() { return this; } let x = {}; x = getSelf.call(x); x.eval('1');`,
	]) {
		assert.equal(tracedVerdict(body), true, `may be global: ${body}`);
	}
	for (const body of [
		`function getSelf() { return this; } const box = { getSelf }; const g = box.getSelf(); ${run}`,
		`function getSelf() { return this; } const box = {}; const g = getSelf.call(box); ${run}`,
		`function getSelf() { return this; } const g = getSelf.call(getSelf.call({})); ${run}`,
		`function getSelf() { return this; } const box = {}; const g = getSelf.apply(box, []); ${run}`,
		`function getSelf() { return this; } const box = {}; const g = Reflect.apply(getSelf, box, []); ${run}`,
		`function getSelf() { const s = this; return s; } const box = { getSelf }; const g = box.getSelf(); ${run}`,
		`function outer() { const a = () => { return this; }; return a(); } const box = { outer }; const g = box.outer(); ${run}`,
		`function a() { return this.b(); } function b() { return this; } const box = { a, b }; const g = box.a(); ${run}`,
		`function getSelf() { 'use strict'; return this; } const g = getSelf(); ${run}`,
		`function getBox() { return {}; } function getSelf() { return this; } const g = getBox().getSelf(); ${run}`,
	]) {
		assert.equal(tracedVerdict(body), false, `not global: ${body}`);
	}
});

test("only exempts established read-only built-ins when checking mapped arguments mutations", () => {
	const run = "w.eval('1');";
	for (const body of [
		`function f(w) { helper.slice.call(arguments); ${run} } f({});`,
		`function f(w) { helper.concat.call(arguments); ${run} } f({});`,
		`function f(w) { helper.includes.call(arguments); ${run} } f({});`,
		`function f(w) { slice.call(arguments); ${run} } f({});`,
		`function f(w) { arr.slice.call(arguments); ${run} } f({});`,
		`Array.prototype.slice = mutate; function f(w) { [].slice.call(arguments); ${run} } f({});`,
		`Array.prototype.slice = mutate; function f(w) { Array.prototype.slice.call(arguments); ${run} } f({});`,
		`Function.prototype.call = mutate; function f(w) { [].slice.call(arguments); ${run} } f({});`,
		`Array.from = mutate; function f(w) { Array.from(arguments); ${run} } f({});`,
		`const Object = { keys: mutate }; function f(w) { Object.keys(arguments); ${run} } f({});`,
		`function f(w) { Array.from(other, mapFn, arguments); ${run} } f({});`,
		`function f(w) { JSON.stringify(arguments, replacer); ${run} } f({});`,
	]) {
		assert.equal(tracedVerdict(body), true, `potentially mutating: ${body}`);
	}
	for (const body of [
		`function f(w) { Array.prototype.slice.call(arguments); ${run} } f({});`,
		`function f(w) { [].slice.call(arguments); ${run} } f({});`,
		`function f(w) { Array.prototype.includes.call(arguments, 1); ${run} } f({});`,
		`function f(w) { Array.from(arguments); ${run} } f({});`,
		`function f(w) { Object.keys(arguments); ${run} } f({});`,
		`function f(w) { JSON.stringify(arguments); ${run} } f({});`,
	]) {
		assert.equal(tracedVerdict(body), false, `read-only built-in: ${body}`);
	}
});

test("tells quoted members of the same length apart when one of them is a name of the global object", () => {
	const own = "const root = window; function f(parser) { parser.eval('1'); }";
	for (const body of [
		`${own} use(root["window"]); f(root["parser"]);`,
		`${own} use(root['window']); f(root['parser']);`,
		`${own} use(root["self"]); f(root["make"]);`,
		`${own} use(root["window"]); const w = root["parser"]; w.eval('1');`,
		`${own} use(root["window"]); function get() { return root["parser"]; } f(get());`,
		`${own} use(root["window"]); f(ok ? root["parser"] : {});`,
		`${own} use(root["window"]); f(...[root["parser"]]);`,
		// 式の外にある同じ長さのキー、別の経路の途中のキー、途中の段のキー、ほかのコードが渡す引数。
		`${own} f(root["parser"]); use(root["window"]);`,
		`${own} use(root["window"]); f(make.root["window"] || root["parser"]);`,
		`${own} use(root["self"]["window"]); f(root["make"]["window"]);`,
		`${own} use(root["window"]); lib.each(f, root["parser"]);`,
		`${own} use(root["window"]); const { eval: run } = root["parser"]; run('1');`,
		`${own} use(root["window"]); (root["parser"]).eval('1');`,
		`${own} use(root["window"]); var w = {}; Object.assign(root["parser"], other); w.eval('1');`,
		// Reflect.set の第4引数。
		`${own} use(root["window"]); var w = {}; Reflect.set({}, "w", other, root["parser"]); w.eval('1');`,
		`${own} use(root["window"]); var w = {}; Reflect.set({}, "w", other, ...[root["parser"]]); w.eval('1');`,
	]) {
		assert.equal(tracedVerdict(body), false, `not global: ${body}`);
	}
	for (const body of [
		`${own} use(root["parser"]); f(root["window"]);`,
		`${own} use(root["parser"]); f(root["w\\u0069ndow"]);`,
		`${own} use(root["parser"]); const w = root["window"]; w.eval('1');`,
		`${own} use(root["parser"]); function get() { return root["window"]; } f(get());`,
		`${own} f(root["parser"] || root["window"]);`,
		`${own} f(...[root["parser"], 1]); f(root["window"]);`,
		`${own} use(root["parser"]); const { eval: run } = root["window"]; run('1');`,
		`${own} use(root["parser"]); (root["window"]).eval('1');`,
		`${own} use(root["parser"]); lib.each(f, root["window"]);`,
		`${own} use(root["parser"]); var w = {}; Reflect.set({}, "w", other, root["window"]); w.eval('1');`,
		`${own} use(root["parser"]); var w = {}; Reflect.set({}, "w", other, ...[root["window"]]); w.eval('1');`,
		`${own} var w = {}; Reflect.set({}, "w", other, ...args); w.eval('1');`,
		`${own} use(root["window"]); f(root["parent"]);`,
		`${own} f(root["parent"]);`,
		`${own} use(root["parser"]); f(root["top"]);`,
		// 名前をエスケープで書いたキー。
		`${own} use(root["w\\x69ndow"]); f(root["\\167indow"]);`,
		// スクリプトが値を入れるメンバーと、どこに入れるか分からない代入があるときは、これまでどおり未解決とする。
		`${own} use(root["window"]); root["parser"] = window; f(root["parser"]);`,
		`${own} use(root["window"]); root[k] = window; f(root["parser"]);`,
	]) {
		assert.equal(tracedVerdict(body), true, `may be global: ${body}`);
	}
});

test("takes a number in brackets for a known key, which is no write to another member", () => {
	const inspect = "function f(w) { [].slice.call(arguments); Array.from(arguments); w.eval('1'); } f({});";
	for (const write of ["a[0] = 1;", "a[12] = 1;", "a[(0)] = 1;", "a [ 0 ] = 1;", "[a[0]] = [1];", "for (a[0] of b) go();"]) {
		assert.equal(tracedVerdict(`const a = []; ${write} ${inspect}`), false, `known key: ${write}`);
	}
	for (const write of ["a[k] = 1;", "a[k + 1] = 1;", "a[n0] = 1;", "a['sl' + 'ice'] = 1;", "a['slice'] = 1;", "a.slice = 1;", "a[00] = 1;"]) {
		assert.equal(tracedVerdict(`const a = []; ${write} ${inspect}`), true, `may replace a method: ${write}`);
	}
	// 引数と同じ位置への代入と、数値のキーで定義した関数は、これまでどおり追う。
	assert.equal(tracedVerdict("function f(w) { arguments[0] = window; w.eval('1'); } f({});"), true, "same index");
	assert.equal(tracedVerdict("function f(w) { arguments[1] = window; w.eval('1'); } f({});"), false, "other index");
	for (const call of ["o[0](window);", "o['0'](window);", "o[i](window);", "o[0].call(null, window);"]) {
		for (const key of ["0", "'0'"]) {
			assert.equal(tracedVerdict(`const o = {}; o[${key}] = function (w) { w.eval('1'); }; ${call}`), true, `o[${key}]: ${call}`);
		}
	}
});

test("ends the trace of a function that calls itself and keeps the receivers on the way apart", () => {
	const run = "g.eval('1');";
	const other = [
		`function walk(n) { return n ? walk(n - 1) : {}; } const g = walk(3); ${run}`,
		`function walk(n) { return n.a ? walk(n.a) : n.b ? walk(n.b) : n.c ? walk(n.c) : {}; } const g = walk(t); ${run}`,
		`function walk(n) { return n.a ? walk(n.a) : n.b ? o.walk(n.b) : {}; } const o = { walk }; const g = o.walk(t); ${run}`,
		`function a(n) { return n ? b(n) : {}; } function b(n) { return a(n - 1); } const g = a(3); ${run}`,
		`function self(n) { return n ? self.call(this, n - 1) : this; } const g = self.call({}, 3); ${run}`,
		`function self(n) { return n.a ? self.call(this, n.a) : n.b ? self.call(this, n.b) : n.c ? self.call(this, n.c) : this; } const g = self.call({}, t); ${run}`,
		`function find(n) { return n ? this.find(n - 1) : this; } const box = { find }; const g = box.find(3); ${run}`,
		`function a(n) { return n ? b.call(this, n) : this; } function b(n) { return a.call(this, n - 1); } const g = a.call({}, 3); ${run}`,
		// 厳格な関数が this を渡しても、受け手があるか、渡した先も厳格なら window にならない。
		`function s() { return this; } function t() { 'use strict'; return s.call(this); } const g = t.call({}); ${run}`,
		`function s() { 'use strict'; return this; } function t() { 'use strict'; return s.call(this); } const g = t(); ${run}`,
		// 2通りの呼び出しが20段続いても、this を読まない関数は経路を区別しない。
		`${Array.from({ length: 20 }, (_, i) => `function l${i}(n) { return n ? l${i + 1}(1) : l${i + 1}(2); }`).join(" ")} function l20() { return {}; } const g = l0(1); ${run}`,
		// window になり得ない値は、再帰しても未解決にしない。
		...["[]", "[1, 2]", "`x`", "'a'.length", "1", "n + 1", "typeof b.w", "!b.w", "new Foo(1)", "/x/", ".5",
			// 文字列そのものと、その長さや文字。
			'"x"', '"x".length', "`x`.length", '"x"?.length', '"abc"[0]', "`x${n}`", "`a${`b`}c`", '"a" + b.w',
			// 作ったばかりのオブジェクトと、数値そのもの。
			"new Foo", "new lib.Foo", "new lib.Foo()", "new lib[k]", "new Foo(b.w)", "new (f())()", "new class {}()", "new Foo(1) || {}", "new Foo().w + 1", "new.target",
			"1.", "1.5", "1e-3", "1n", "0xFF", "1_000", "017", "1..w + 1", "1.5 * n"].map(value =>
			`const b = { w: window }; function walk(n) { return n ? walk(n - 1) : ${value}; } const g = walk(3); ${run}`),
		// スクリプトにあるメソッドは、`new` の後でも中を調べる。
		`class Box { get() { return {}; } } function walk(n) { return n ? walk(n - 1) : new Box().get(); } const g = walk(3); ${run}`,
	];
	const untraced = [
		// 調べていない値を返し得る関数は、再帰の追跡が終わっても、解決済みとしない。
		...["b.w", "b?.w", "b[k]", "b.w || {}", "lib.x", "lib.get()", "get(n)", "lib`x`", "[window][0]", "this.w", "/x/.w", "/x/g.w", "/x/?.w", "/x/.w.v", "/x/.get(n)", '"x".w', "'x'?.w", "`x`.w", '"x".length.w', '"x".get(n)', '"abc"[n]',
			"new Foo().w", "new Foo()?.w", "new Foo()[k]", "new Foo().w.v", "new Foo().w || {}", "new Foo().get(n)", "new lib.Foo(1).w", "new (f())().w", "new (class { w = window; })().w", "new function () { this.w = window; }().w", "new new Foo()().w", "new.target.w",
			"1..w", "1 .w", "1?.w", "1[k]", "1..get(n)", "1.5.w", ".5.w", "1e3.w", "1.e3.w", "1e-3.w", "1n.w", "1_000n.w", "0x1F.w", "0b1.w", "017.w"].map(value =>
			`const b = { w: window }; function walk(n) { return n ? walk(n - 1) : ${value}; } const g = walk(3); ${run}`),
		`const b = { w: window }; function a(n) { return n ? c(n) : b.w; } function c(n) { return a(n - 1); } const g = a(3); ${run}`,
		`const b = { w: window }; function h() { return b.w; } function walk(n) { return n ? walk(n - 1) : h(); } const g = walk(3); ${run}`,
		`const b = { w: window }; function walk(n) { return n ? walk(b.w) : n; } const g = walk(3); ${run}`,
		`const b = { w: window }; var v; function walk(n) { return n ? v : b.w; } v = walk(3); const g = v; ${run}`,
		`const b = { w: window }; function self(n) { return n ? self.call(this, n - 1) : n === 0 ? this : b.w; } const g = self.call({}, 3); ${run}`,
	];
	const global = [
		`class Box { get() { return window; } } function walk(n) { return n ? walk(n - 1) : new Box().get(); } const g = walk(3); ${run}`,
		`function walk(n) { return n ? walk(n - 1) : window; } const g = walk(3); ${run}`,
		`function a(n) { return n ? b(n) : {}; } function b(n) { return n ? a(n - 1) : window; } const g = a(3); ${run}`,
		`function self(n) { return n ? self.call(this, n - 1) : this; } const g = self.call(window, 3); ${run}`,
		`function self(n) { return n ? self(n - 1) : this; } const g = self.call({}, 3); ${run}`,
		`function self(n) { return n ? self.call(window, n - 1) : this; } const g = self.call({}, 3); ${run}`,
		`function find(n) { return n ? this.find(n - 1) : this; } const box = { find }; window.find = find; const g = window.find(3); ${run}`,
		// 厳格な関数では、受け手のない呼び出しの this は undefined で、渡した先の緩い関数でだけ window になる。
		`function f(n) { 'use strict'; return n ? f.call(window) : this; } const g = f(1); ${run}`,
		`function show() { return this; } function f(n) { 'use strict'; return n ? f() : show.call((0, this)); } const g = f.call({}, 1); ${run}`,
		`function s() { return this; } function t() { 'use strict'; return s.call(this); } const g = t(); ${run}`,
		`function s() { return this; } function t() { 'use strict'; return s.apply(this, []); } const g = t(); ${run}`,
		`function f(n) { return n ? f.call(this, n - 1) : this; } function t() { 'use strict'; return f.call(this, 2); } const g = t(); ${run}`,
		`function a(n) { 'use strict'; return n ? b.call(this) : a(1); } function b() { return this; } const g = a.call({}, 0); ${run}`,
		// 途中の呼び出しで this が window に変わる、互いに呼び合う関数。
		`function a(n) { return n ? this : b.call(window); } function b() { return a.call(this); } const g = b.call({}); ${run}`,
		`var s; function a() { s = this; return b.call(window); } function b(n) { return n ? s : a.call(this); } const g = b.call({}); ${run}`,
	];
	const started = performance.now();
	for (const body of other) assert.equal(tracedVerdict(body), false, `not global: ${body}`);
	for (const body of untraced) assert.equal(tracedVerdict(body), true, `not traced: ${body}`);
	for (const body of global) assert.equal(tracedVerdict(body), true, `may be global: ${body}`);
	const elapsed = performance.now() - started;
	assert.ok(elapsed < 2000, `tracing recursive functions took ${elapsed.toFixed(0)}ms`);
});

test("traces the value of a member named like the global object on a receiver that is another object", () => {
	const run = "g.eval('1');";
	const rec = (receiver, member = "window") => `function s(n) { return n ? s.call(${receiver}, n - 1) : this.${member}; } const g = s.call({}, 1); ${run}`;
	const own = [
		// 受け手がどれも window でなく、そのメンバーにも window を入れていない。
		rec("this"), rec("{ window: {} }"), rec("{ window: maker }"), rec("{ self: window }"), rec("this", "parent"),
		`const b = { window: {} }; b.window = {}; ${rec("b")}`,
		`const b = { get window() { return {}; } }; ${rec("b")}`,
		// 自分のメンバーを読み直す値でも、追跡が終わる。
		`const b = { window: {} }; b.window = b.window; const c = { window: b.window }; ${rec("c")}`,
		// 分割代入・引数・ラベルの名前は、オブジェクトのメンバーではない。
		`const { window: w } = lib; const { self } = lib; const k = ({ self }) => { go(); }; ${rec("{}", "self")}`,
		`log(a, self, b); ${rec("{}", "self")}`,
		// 名前が分からないキーの値も、展開や代入元の中身も、分かっていれば調べる。
		rec("{ [k]: 1 }"), rec('{ ["a"]: window }'), rec("{ ...{ a: 1 } }"),
		`const b = { [k]: {} }; const g = b.window; ${run}`, `const b = { [k]() { return window; } }; const g = b.window; ${run}`,
		`class B { [k] = 1; } const b = new B(); ${rec("b")}`,
		`const b = {}; Object.assign(b, { window: {} }); ${rec("b")}`,
		// 残りのメンバー・配列・引数の `...` は、オブジェクトへの展開ではない。
		`const { a, ...rest } = lib; ${rec("{}")}`,
		`const k = ({ a, ...rest }) => { go(rest); }; ${rec("{}")}`,
		`use([...a], f(1, ...c)); ${rec("{}")}`,
		// 再帰しない関数が返す値は、調べきれなくても、今までどおり解決済みとする。
		`const b = { ...lib }; const g = b.window; ${run}`,
		`const b = Object.create(lib); const g = b.window; ${run}`,
		// スクリプトが書いたプロトタイプ・null・組み込みのものは、中身が分かる。
		rec("Object.create(null)"), rec("Object.create({ a: 1 })"), rec("{ __proto__: null }"), rec("{ __proto__: { a: 1 } }"), rec("Object.create({}, { a: { value: 1 } })"),
		`const p = { window: {} }; const b = Object.create(p); ${rec("b")}`,
		`const p = Object.create(null); const b = Object.create(p); ${rec("b")}`,
		`const b = {}; Object.setPrototypeOf(b, null); b[k] = maker; ${rec("b")}`,
		`class A { a = 1; } class B extends A {} ${rec("new B()")}`, `class B extends HTMLElement {} ${rec("new B()")}`, `const A = class {}; class B extends (A) {} ${rec("new B()")}`,
		`function A() {} function B() {} B.prototype = Object.create(A.prototype, { constructor: { value: B } }); ${rec("new B()")}`,
		`function A() {} function B() {} A.prototype = B.prototype = { a: 1 }; ${rec("new B()")}`, `function A() {} function B() {} B.prototype = new A(1); ${rec("new B()")}`,
		// 計算したキーと省略した書き方の `__proto__` は、ふつうのメンバー。
		`const b = { ["__proto__"]: lib, c: { __proto__ } }; ${rec("{}")}`,
		`lib.create(lib.x); ${rec("{}")}`, `const b = { a: c ? d.__proto__ : lib }; ${rec("{}")}`,
		// `new` で作ったオブジェクトのメンバーも、スクリプトが入れた値を調べる。
		...["new B()", "new B", "new B().window", 'new B()["window"]', "new B().w.window"].map(value => `class B { window = {}; w = {}; } const g = ${value}; ${run}`),
		`class B { window = window; } const g = new B(); ${run}`,
		`class B { a = 1; } function w(n) { return n ? w(n - 1) : new B().window; } const g = w(3); ${run}`,
		...["new (b).window", "new (b).window()", "new b.window", "new b.window()"].map(value => `const b = { window: window }; const g = ${value}; ${run}`),
	];
	const global = [
		rec("{ window: window }"), rec("{ window }"), rec("{ 'window': window }"), rec("{ ['window']: window }"),
		rec("{ self: window }", "self"), rec("{ a: 1, parent: globalThis }", "parent"),
		// メンバーの値を集めきれないときは、再帰の追跡が終わっても、解決済みとしない。
		rec("{ [k]: window }"), rec("{ a: 1, [k]: window }"), rec("{ ...lib }"), rec("{ a: 1, ...lib }"), rec("{ get [k]() { return window; } }"),
		`class B { [k] = window; } const b = new B(); ${rec("b")}`,
		`class B { a = 1; static [k] = window; } ${rec("B")}`,
		`const b = { [k]: window }; const g = b.window; ${run}`,
		`const b = {}; Object.assign(b, lib); ${rec("b")}`,
		`const b = {}; Object.assign(b, { a: 1 }, ...list); ${rec("b")}`,
		`const b = { window: window }; ${rec("b")}`,
		`const b = {}; b.window = window; ${rec("b")}`,
		`const b = {}; b["window"] = window; ${rec("b")}`,
		`const b = {}; b[k] = window; ${rec("b")}`,
		`const b = {}; Object.defineProperty(b, "window", { value: window }); ${rec("b")}`,
		`const b = Object.assign({}, { window: window }); ${rec("b")}`,
		`const b = { get window() { return window; } }; ${rec("b")}`,
		`class B { self = window; } ${rec("new B()", "self")}`,
		`const root = window; const b = { window: root }; ${rec("b")}`,
		`const h = (b = { self: window }) => { go(b); }; ${rec("h", "self")}`,
		// 中身の分からないプロトタイプは、メンバーの値を持ち得る。
		...["Object.create(lib)", "{ __proto__: lib }", "{ a: 1, '__proto__': lib.x }", "Object.create({}, lib)", "Object.create({}, { window: { value: window } })", "Object.create(...list)", "Object.create.call(Object, lib)"].map(value => `const b = ${value}; ${rec("b")}`),
		...["Object.setPrototypeOf(b, lib)", "Reflect.setPrototypeOf(b, lib)", "Object.setPrototypeOf(...list)", "b.__proto__ = lib", 'b["__proto__"] = lib', "b.__proto__ = lib || {}", 'Reflect.set(b, "__proto__", lib)'].map(write => `const b = {}; ${write}; ${rec("b")}`),
		...["lib.Base", "Base", "mix(Object)"].map(parent => `class B extends ${parent} {} ${rec("new B()")}`),
		`import { Base } from "x"; class B extends Base {} ${rec("new B()")}`,
		`let A = class {}; A = lib; class B extends A {} ${rec("new B()")}`,
		`function B() {} B.prototype = lib; ${rec("new B()")}`,
		`const p = lib; const b = Object.create(p); ${rec("b")}`,
		`function mk(p) { return Object.create(p); } ${rec("mk(lib)")}`,
		`const p = {}; function mk(p) { return Object.create(p); } ${rec("mk(lib)")}`,
		`const mk = Object.create.bind(Object, lib); ${rec("mk()")}`, `const mk = Object.create.bind(Object); ${rec("mk(lib)")}`,
		// `new` で作ったオブジェクトのメンバー。
		...["new B().window", 'new B()["window"]', "new B(1, [2]).window", "new B().w.window"].map(value => `class B { window = window; w = { window }; } const g = ${value}; ${run}`),
		`class B { constructor() { this.parent = window; } } const g = new B().parent; ${run}`,
		`class B { get window() { return window; } } const g = new B().window; ${run}`,
		`class B { window = window; } (new B().window).eval('1');`,
		`class B { window = window; } function w(n) { return n ? w(n - 1) : new B().window; } const g = w(3); ${run}`,
		`class B extends lib.Base {} function w(n) { return n ? w(n - 1) : new B().window; } const g = w(3); ${run}`,
		`function s(n) { return n ? s.call({ window: window }, 0) : this["window"]; } const g = s.call({}, 1); ${run}`,
		// 再帰しない関数と、メソッドの this でも同じ。
		`function s() { return this.window; } const g = s.call({ window: window }); ${run}`,
		`function find(n) { return n ? this.find(0) : this.self; } const box = { find, self: window }; const g = box.find(1); ${run}`,
		`const b = { window: window }; const g = b.window; ${run}`,
	];
	for (const body of own) assert.equal(tracedVerdict(body), false, `own member: ${body}`);
	for (const body of global) assert.equal(tracedVerdict(body), true, `may be global: ${body}`);
});

test("awaits a regular expression, which is masked to spaces, as an object that may inherit a then", () => {
	const f = "function f(w) { w.eval('1'); }";
	const write = "RegExp.prototype.then = r => { r(window); };";
	for (const body of [
		"async function go() { f(await /x/g); }",
		"async function go() { const g = await /x/; g.eval('1'); }",
		"async function go() { f(ok ? await /x/ : {}); }",
		"const go = async () => { f(await (/x/)); };",
	]) {
		assert.equal(tracedVerdict(`${f} ${write} ${body}`), true, `may be global: ${body}`);
		assert.equal(tracedVerdict(`${f} ${body}`), false, `no then: ${body}`);
	}
	// 非同期関数の外の await は変数の名前で、正規表現を待つ式ではない。
	assert.equal(tracedVerdict(`${f} ${write} const await = {}; const g = await; g.eval('1');`), false, "identifier");
});

test("keeps a quoted member unresolved when a variable or a call may write it on the global object", () => {
	const use = `function f(p) { p.eval('1'); } use(root["window"]); f(root["parser"]);`;
	const root = "var root = window;";
	for (const body of [
		`var parser = window; ${root} ${use}`,
		`parser = window; ${root} ${use}`,
		`function parser() {} ${root} ${use} parser = window;`,
		`${root} Object.assign(root, { parser: window }); ${use}`,
		`${root} Object.assign(root, other); ${use}`,
		`${root} Object.defineProperty(root, "parser", { value: window }); ${use}`,
		`${root} Object.defineProperties(root, { parser: { value: window } }); ${use}`,
		`${root} Reflect.set(root, "parser", window); ${use}`,
		`${root} Reflect.set({}, "parser", window, root); ${use}`,
	]) {
		assert.equal(tracedVerdict(body), true, `may be global: ${body}`);
	}
	for (const body of [
		// グローバルオブジェクトのプロパティにならない変数と、ほかのオブジェクトやほかの名前への書き込み。
		`function q() { let parser = window; return 1; } ${root} ${use}`,
		`function q() { var parser = window; return 1; } ${root} ${use}`,
		`${root} Object.assign({}, { parser: window }); ${use}`,
		`${root} Object.defineProperty({}, "parser", { value: window }); ${use}`,
		`${root} Reflect.set(root, "other", window); ${use}`,
	]) {
		assert.equal(tracedVerdict(body), false, `not global: ${body}`);
	}
	// モジュールの最上位の変数は、グローバルオブジェクトのプロパティにならない。
	assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; var parser = window; ${root} ${use} ${TRACER_USE}`, true), false, "module variable");
});

test("does not take an awaited regular expression for a missing receiver", () => {
	const self = "function s() { return this; }";
	const run = "g.eval('1');";
	const go = receiver => `${self} async function go() { const g = s.call(${receiver}); ${run} } go();`;
	for (const receiver of ["await /x/", "await (/x/)", "ok ? await /x/ : {}", "ok ? /x/ : {}"]) {
		assert.equal(tracedVerdict(go(receiver)), false, `regular expression: ${receiver}`);
		assert.equal(tracedVerdict(`const o = { m() { this.eval('1'); } }; async function go() { o.m.call(${receiver}); }`), false, `method: ${receiver}`);
	}
	for (const receiver of ["", "await null", "await undefined", "await void 0", "ok ? await /x/ : null"]) {
		assert.equal(tracedVerdict(go(receiver)), true, `missing: ${receiver}`);
	}
	const write = "RegExp.prototype.then = r => { r(window); };";
	assert.equal(tracedVerdict(`${write} ${go("await /x/")}`), true, "inherited then");
});

test("tells from where an argument is written whether await in it is a name", () => {
	const f = "function f(w) { w.eval('1'); }";
	const write = "RegExp.prototype.then = r => { r(window); };";
	assert.equal(tracedVerdict(`${f} ${write} const await = {}; f(await);`), false, "identifier argument");
	assert.equal(tracedVerdict(`${f} ${write} function h(p) { f(p); } const await = {}; h(await);`), false, "relayed identifier argument");
	assert.equal(tracedVerdict(`${f} ${write} const await = window; f(await);`), true, "identifier that holds the global object");
	assert.equal(tracedVerdict(`${f} ${write} async function go() { f(await /x/); }`), true, "awaited regular expression");
	assert.equal(hasSyntheticDispatchInScript(`let key = 'scrollTo'; ${f} ${write} f(await /x/); ${TRACER_USE}`, true), true, "module");
});
