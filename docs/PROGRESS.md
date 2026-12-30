# プロジェクト進捗・ステータス (PROGRESS.md)

> 本ファイルは Next.js 移行完了後の保守・改善フェーズにおける開発の進捗（特にテスト関連）および品質チェックのルールを記録する。
>
> - 最終更新日: **Updated 2026-12-30**
> - 過去の移行進捗・旧ルール: [`docs/archive/MIGRATION_PROGRESS.md`](archive/MIGRATION_PROGRESS.md)
> - 移行計画アーカイブ: [`docs/archive/NEXTJS_PHASE_A_F_PLAN.md`](archive/NEXTJS_PHASE_A_F_PLAN.md)

## レビュー17件: 消したメソッドと外部オブジェクトへの代入、OpenAI の括弧の金額、ガイドの承認設定（2026-12-30）

17件すべてを有効と確認して修正した。未コミット。

- 原本監査（`audit_source_parity.mjs`）:
  - `delete o.each` のように消したメソッドの呼び出しは、スクリプト自身の関数とみなさない。消した後は、継承した別の関数が動き得る。`delete this.each`・`delete o["each"]` も同じ。`delete o.other` と `delete o.each.name` は対象にしない。
  - `const { w } = lib` の `w` を対象から外すのは、スクリプトが `lib` のメンバーを変えられない場合だけにした。`lib.w = window`・`window.lib.w = window`・`setup(lib)`・`const l = lib` のように、代入するか、オブジェクトを別の名前や関数へ渡す場合は未解決とする。メンバーの読み取り、メソッドの呼び出し、`if (lib)` のような確認、`import` は、これまでどおり対象にしない。
- `providers/openai.py`:
  - `Batch:` の後ろの金額は、同じ段落・セルの中にあるものだけを区分の金額とみなす。`Batch:</div><div>USD $0.55` では fallback にする。
  - `Input ($3.10)`・`Input: ($3.10 / 1M tokens)` のように括弧で囲んだ金額も、次の欄の金額として認める。括弧の中は、金額と標準の単位だけのものに限る。`$1.05 / 1M input ($0.55 cached)` は、これまでどおり fallback にする。
- ガイド原稿（Claude の3件は公式ページで確認）:
  - デスクトップ版: Manual でも Always allow のコネクタは確認なしで動くこと、確実に確認するには Always ask を使うこと、Manual は会話を始めるたびに選ぶことを明記した（出典 S20）。
  - Google Drive: 作成・アップロードで必ず確認する設定、プロジェクトに追加したファイルの消し方、出所が不明なファイルを読むときの Web アクセスの制限を追加した。チャットや Drive の元ファイルを消したときの、プロジェクト側のファイルの扱いは公式ページに記載がないため、そのように書いた。
  - Slack: 読み取りにも承認が必要な定期タスクは、承認待ちになるか、Slack を使わずに終わることと、`Allow for all scheduled runs` の使い方・使えない場合を追加した。Claude Tag の導入の流れに、クレジットの購入（`Buy now`）と、`Skip` した場合の購入の手順を追加した。
  - Gemini 4 Neon（HTML）: 11個の図を、名前付きの領域としてキーボードでスクロールできるようにした。メニューのボタンに `aria-expanded`・`aria-controls` を付け、開閉に合わせてラベルを変える。
  - Gemini Helium: ブロックされた応答と、途中で切れた応答を、回答や履歴に使わないようにした。計画・提案・統合の例は、`status` が `completed` でない応答を後の手順へ渡さず、例外で止める。
- `docs/PROGRESS.md`: レビュー11件の修正をコミット済みに直し、最新実装 HEAD を `51f073f7` へ更新した。
- 検証: コードの指摘は、修正前に失敗することを確認した。追加・変更した条件46か所は、1か所ずつ壊すとテストが失敗する。監査 **285件**（テスト単位の6分割で並列実行）、pytest **806件＋39 subtests**（`uv.lock` と同じ版の隔離環境）が成功。リポジトリ内の HTML 20件の監査出力と、その中のスクリプト22本の dispatch 判定は修正前と同一。Neon のメニューと図の領域は jsdom で、Helium の3つの例は偽の SDK で動作を確認した。変更した Markdown の図23件は構文解析に成功し、lint は0件。
- `web-next/` は変更していないため、Vitest・型検査・lint は再実行していない。
- 未検証: 実際の料金ページでの抽出、`bun run build`、Neon の実ブラウザ（Safari を含む）での表示とキーボード操作、Helium の例の実 API での実行、Claude の各設定の実機での操作。
- 注意:
  - `<td>Batch:</td><td>$1.55</td>` のように、区分名と金額が別のセルにある表は、手前の価格を fallback にする。
  - 指摘の対象外で未対応: `Batch input:</div><div>$0.55` のように、区分名に `input`・`output` が付くと、金額が次のブロックにあっても区分の金額とみなす。
  - 指摘の対象外で未対応: `lib.w = window; const w = lib.w;` のようにメンバーを直接読む値、`lib.set("w", window)` のように外部のメソッドが入れる値、メソッドの中で `lib.extend(this)` のように渡したオブジェクトのメソッドの置き換え。いずれも `window` が届くことを見逃す。

## レビュー11件: 分割代入とループの値、`Reflect.set` の受け手、OpenAI の単位の見出し（2026-12-30）

11件すべてを有効と確認して修正した。コミット済み（監査 `3ee04597`、OpenAI `463a7995`、ガイド原稿 `51f073f7`）。

- 原本監査（`audit_source_parity.mjs`）:
  - `delete Reflect.apply` のように `Reflect` のメソッドを消すスクリプトでは、`Reflect.apply` を組み込みのものとみなさない。括弧で囲んだ形も同じ。`delete Reflect.apply.name` と `cache.delete(Reflect.apply)` は対象にしない。
  - `Reflect.set({}, "root", window, window)` は、4番目の引数にも書き込むものとして扱う。その位置を含み得る未知の展開は未解決とする。
  - 配列のイテレーターを置き換え得るスクリプトでは、`f(...[1])` の展開を未解決のまま残す。`apply` の引数の配列は添字で読まれるので、これまでどおり要素に置き換える。
  - `[w] = [window]`・`for (w of list)`・`(w) = window` のように、分割代入・ループ・括弧付きの代入で入れた変数の値も追う。値を決められなければ未解決とする。`const { w } = lib` のように、スクリプトが値を入れない外部のオブジェクトから宣言で取り出した値は、`lib.w` と同じく対象にしない。
- `providers/openai.py`:
  - `Batch: $TBD`・`Batch input: $` のように金額の数字がない区分名は、次の欄とみなさず fallback にする。`Batch: USD $<b>1.55</b>` は、これまでどおり次の欄として認める。
  - `1M tokens`・`1 MTok` のように、100万トークン単位だけの見出しは、同じレコードの欄とみなす。`1M tokens free`・`1M`・`1K tokens` の見出しは、これまでどおり別の節として扱う。
- ガイド原稿（Cowork と Helium は公式ページで確認）:
  - Google Drive: STEP 7 の冒頭に、デスクトップ版の Cowork には有料プランが必要だと追記した。
  - Gemini 4 Neon（HTML）: 35個の表のラッパーを、名前付きの領域としてキーボードでスクロールできるようにした。計測スクリプトは、検証と終了コードを備えた Markdown 版と同じ内容にした。
  - Gemini Helium: Cloud の Interactions API で `background=True` を使う場合は、`processing` を省略すると `STATIC` になることを追記した。AI Studio の案内は `auto` としており、公式ページの間で説明が異なる。
- `docs/PROGRESS.md`: レビュー16件の修正をコミット済みに直し、最新実装 HEAD を `3e1d0897` へ更新した。
- 検証: コードの指摘は、修正前に失敗することを確認した。追加・変更した条件59か所は、1か所ずつ壊すとテストが失敗する。監査 **284件**（テスト単位の6分割で並列実行）、pytest **779件＋39 subtests**（`uv.lock` と同じ版の隔離環境）が成功。リポジトリ内の HTML 20件の監査出力と、その中のスクリプト24本の dispatch 判定は修正前と同一。計測スクリプトは、偽の `curl` で通信失敗・HTTP エラー・未完了・数値でない使用量など9通りを確認した。変更した Markdown の lint は0件。
- `web-next/` は変更していないため、Vitest・型検査・lint は再実行していない。
- 未検証: 実際の料金ページでの抽出、`bun run build`、Neon の実ブラウザでの表示とキーボード操作、計測スクリプトの実 API での実行。
- 注意:
  - `node --test --test-shard` はファイル単位の分割なので、監査テストは速くならない。テスト単位で分けて並列実行する。
  - 指摘の対象外で未対応: `const o = { a: window }; const w = o.a;` のようにオブジェクトのメンバーを経由する値、`Reflect.set` が受け手を `this` にして呼ぶ setter、`Array['proto' + 'type']` のように組み立てた名前によるイテレーターの置き換え。いずれも `window` が届くことを見逃す。

## レビュー16件: 括弧で囲んだ呼び出し、`window` のプロパティへの代入、OpenAI の単位の注記（2026-12-30）

16件すべてを有効と確認して修正した。コミット済み（監査 `a05c56f7`、OpenAI `4e15a958`、ガイド原稿 `81859ef4`・`3e1d0897`）。

- 原本監査（`audit_source_parity.mjs`）:
  - `(o.run)()`・`(o["run"])()` は、`o.run()` と同じ受け手で動く呼び出しとして扱う。`(0, o.run)()` は、これまでどおり受け手を失う。`if (ok) (o.run)()` の括弧は、`(ok)` の呼び出しと読まない。
  - `[o.each] = [lib.each]`・`for (o.each of …)`・`(o.each) = …` のように、分割代入・ループ・括弧で囲んだ形で代入した名前は、スクリプト自身の関数とみなさない。
  - `undefined` は、同じ名前の仮引数や変数がある場所では、その値を追う。
  - `window.root = window` は、同じ名前のグローバル変数への代入としても扱う。`window["root"]`・`Reflect.set`・`Object.assign`・`Object.defineProperty` も同じ。書き込み先や値を決められなければ未解決とする。
  - `f(...[, 1])` の空きは、位置を1つ占める未知の値として扱う。
- `providers/openai.py`:
  - `per on-demand session` の `on` のように、ハイフンでつながる語の一部は、説明文の語とみなさない。
  - 単位の前後の `(1024x1024)`・`[1]`・`*`・`<sup>1</sup>` は、単位の一部とみなして fallback にする。`Per image (1024x1024) pricing is separate` のような説明文と、`Per image (HD): $0.04` のように自分の金額を持つ欄は、これまでどおり除く。
  - `Input: (text) $3.10` のように、ラベルの注記がコロンの後ろにある欄も、次の欄として認める。
- ガイド原稿（Linux と Slack は公式ページで確認）:
  - デスクトップ版: `curl` や `gpg` がない Linux 環境で、先に入れる手順を追加した（出典 S19）。
  - Google スプレッドシート: 突き合わせの数式は、`raw` と `summary` の両方に売上の数値があるときだけ `OK` にする。
  - Slack: 導入の途中で利用クレジットを購入する場合は、起動後に利用設定で上限を設定する流れを追加した。
  - Gemini 4 Neon（HTML）: コードブロックをキーボードでスクロールできるようにし、閉じたモバイルメニューへフォーカスが移らないようにした。キャッシュ書き込みの料金は、基準入力単価の「合計1.25倍（25%の割増）」へ訂正した。状態確認の図は、`queued`／`in_progress` だけを繰り返し、`incomplete` などは別に終了する。
- 検証: コードの指摘は、修正前に失敗することを確認した。追加・変更した条件60か所は、1か所ずつ壊すとテストが失敗する（速度だけに関わる1か所を除く）。監査 **283件**（6分割で並列実行）、pytest **740件＋39 subtests**（`uv.lock` と同じ版の隔離環境）が成功。リポジトリ内の HTML 20件の監査出力と、その中のスクリプトの dispatch 判定は修正前と同一。Neon のメニューとコードブロックは jsdom で動作を確認し、変更した2ファイルの図17件は構文解析に成功。変更した Markdown の lint は0件。
- `web-next/` は変更していないため、Vitest・型検査・lint は再実行していない。
- 未検証: 実際の料金ページでの抽出、`bun run build`、Neon の実ブラウザでの表示とキーボード操作、Google スプレッドシートでの数式の実行。
- 注意:
  - 監査を7分割で実行すると、実行時間の上限を見るテスト2件が負荷で失敗した。単独と6分割では成功する。
  - 単独の変数への分割代入・ループ・括弧付きの代入（`[root] = [window]`・`(w) = window`）は、指摘の対象外で未対応。`window` が届くことを見逃す（同日のレビュー11件で対応済み）。
  - 関数宣言の `}` の直後にある `(o.run)()` は、関数の呼び出しと区別できず、未解決になる。

## レビュー9件: getter と `Reflect` への代入、式の値の追跡、OpenAI の隠れた要素と空白（2026-12-29）

9件すべてを有効と確認して修正した。コミット済み（監査 `71233041`、OpenAI `60c01725`、ガイド原稿 `6a918a41`）。

- 原本監査（`audit_source_parity.mjs`）:
  - `{ get run() { return lib.each; } }` の `h.run(window, f)` は、getter ではなく、getter が返す関数の呼び出しとして扱う。返す関数は特定しないため、外部の呼び出しと同じく未解決になる。以前は getter 自身を呼ぶとみなし、`f` に `window` が届くことを見逃していた。
  - `Reflect` のメンバーへの代入は、`(Reflect.apply) = f` のように括弧で囲んだ形も検出する。分割代入・`for…of`・`&&=` も同じ見逃しを再現したため含めた。
  - 別名は、`root || {}`・`ok ? root : x`・`(0, root)`・`x = root`・`await root` のように、式の値になり得る部分をすべて追う。`(root || {}).eval(…)` のように直接書いた形も同じ。`yield` の値と、32段を超える入れ子は未解決とする。
- `providers/openai.py`:
  - コメント・`script`・`style`・`template`（入れ子を含む）は、最初にページから除く。以前は、隠れた見出しが節の境界になっていた。隠れた価格を標準価格として採用する誤りも再現し、同じ修正で直った。
  - 空白の並びは、最初に1つにまとめる。以前は、整形用の空白が単位や区分を探す範囲を使い切り、`per agent … session` の価格を100万トークン単位として採用していた。
  - 単位の表記を上限まで読んでも説明文と分からない場合は、価格を採用せず fallback にする。
- ガイド原稿（公式ページで確認）:
  - Slack: 「Needs approval」は、Auto モードでは確認なしで使われ得ると明記した。毎回確認するには「Always ask」を選ぶか、Manual モードも使う。Step 7 の Manual は、その手順で作ったタスクだけに効く。
  - Gemini Helium: `enterprise=True` の例には ADC とバケットの読み取り権限が必要なこと、暗黙的キャッシュのヒットは保証されないこと、検索の上限が既定で1プロジェクトあたり1日1,500リクエストであることを追記した（出典 S17・S18）。
- 検証: コードの指摘は、修正前に失敗することを確認した。追加・変更した条件37か所は、1か所ずつ壊すとテストが失敗する（結果が変わらない1か所を除く）。監査 **282件**（6分割で並列実行）、pytest **678件＋39 subtests**（`uv.lock` と同じ版の隔離環境）が成功。リポジトリ内の HTML 20件の監査出力と、その中のスクリプト22本の dispatch 判定は修正前と同一。変更した Markdown の lint は0件。
- `web-next/` は変更していないため、Vitest・型検査・lint は再実行していない。
- 未検証: 実際の料金ページでの抽出、`bun run build`、Helium の例を使った実 API の呼び出し。
- 注意:
  - 監査を13分割で実行すると、実行時間の上限を見るテスト2件が負荷で失敗した。単独と6分割では成功する。
  - `Reflect` 以外の名前への括弧付きの代入（`(w) = window`・`(o.each) = lib.each`）と、setter への代入（`h.run = window`）は、指摘の対象外で未対応。どちらも `window` が届くことを見逃す。

## レビュー8件: `Reflect.apply` の引数の対応、関数を持つオブジェクトの追跡、OpenAI の単位と区分の節（2026-12-29）

8件すべてを有効と確認して修正した。コミット済み（監査 `412ca962`、OpenAI `48a1252d`、ガイド原稿 `b0dff7ee`）。

- 原本監査（`audit_source_parity.mjs`）:
  - `Reflect.apply(f, x, [a, b])` は、`f` の呼び出しとして扱い、リストの要素を仮引数の位置に対応させる。以前は、要素のどれかが `window` なら、どの仮引数も `window` になり得るとしていた。
  - 関数を持つオブジェクトは、変数・プロパティ・配列・分割代入・`for…of`・戻り値・自前の関数の仮引数を通して、その使用箇所まで追う。`const handlers = { run(w) {…} }; lib.on(window, handlers)` は未解決になる。以前は、呼び出しに直接書いたオブジェクトだけを見ていた。
  - `lib.each(window, function (w) {…})` は、同じ名前の関数がスクリプトにあっても、外部の呼び出しとして扱う。スクリプト自身の関数の呼び出しとみなすのは、常にその関数を指す変数か、宣言済みのオブジェクトのメソッドの場合だけ。
- `providers/openai.py`:
  - 単位だけのブロックは、`per hour.` のように句読点や注記の記号で終わるものも認める。`Per minute limits apply to requests.` のような説明文は、これまでどおり単位とみなさない。
  - 区分の節の終わりは、入力と出力のそれぞれに対応する価格があるかで決める。以前は、両方のラベルと2つの金額を含むだけの説明文で節が終わり、後ろに続く区分の価格を標準価格として読んでいた。
- ガイド原稿（Gemini Helium）:
  - Search グラウンディングの課金の単位は、リクエスト数ではなく検索クエリの数だと明記した。
  - チェックリストの SDK の版を分けた。long decode は `google-genai` 2.34.0 以上。処理モードを省略して `AUTO` を既定にする場合は、GenerateContent が 3.7.0 以上、Interactions API が 2.34.0 以上。どちらも公式ページで確認した。
- 本書: 実装 HEAD・レビュー14件のコミット状況・再開プロンプトを、コミット済みの `371b4c19`・`bcbd7656` に合わせた。
- 検証: コードの指摘は、修正前に失敗することを確認した。追加・変更した条件は、1か所ずつ壊すとテストが失敗する。監査 **281件**（6分割で並列実行）、pytest **644件＋39 subtests**（`uv.lock` と同じ版の隔離環境）が成功。リポジトリ内の HTML 19件の監査出力と、その中のスクリプト21本の dispatch 判定は修正前と同一。変更した Markdown の lint は0件。
- `web-next/` は変更していないため、Vitest・型検査・lint は再実行していない。
- 未検証: 実際の料金ページでの抽出、`bun run build`。
- 注意:
  - 外部のコードへの呼び出しは、その呼び出しで一緒に渡した値だけを結び付ける。`lib.handlers = handlers; lib.fire(window)` や、`list.push(handlers)` の後の `list.forEach(…)` は追わない。
  - 名前はスコープを区別せずに比べる。`this.each(window, f)` も自前の関数とはみなさない。このため、実際には問題のないスクリプトが未解決になることがある。

## レビュー14件: 関数名の特定と `call`／`apply` の解釈、OpenAI の単位・区分の節・通貨表記（2026-12-29）

14件すべてを有効と確認して修正した。コミット済み（監査 `371b4c19`、OpenAI `bcbd7656`、ガイド原稿 `6a82c9bd`）。

- 原本監査（`audit_source_parity.mjs`）:
  - 計算されたキーの関数（`{ ["run"](w) {…} }`・`o["run"] = …`）は、文字列1つのキーなら実行時の名前で追う。`[k]` や `["r" + "un"]` のように決められないキーは、どのメンバー呼び出しからも届き得るものとして未解決にする。
  - 引用符付きの名前と、その名前の使用箇所は、エスケープを復号してから比べる（`"r\u0075n"` は `run`）。
  - 空白に置き換えられた長いコメントが、名前を探す256文字の範囲を使い切らないようにした。
  - `f["call"](…)`・`f["apply"](…)`・`f["bind"](…)` は、ドットの形と同じように引数を対応させる。`f["ca" + "ll"](…)` は、渡した値のどれもが仮引数に届き得るとみなす。
  - `o.call(window)` は、`call` という名前の自前のメソッドの呼び出しとしても調べる。`lib.call(window, function (w) {…})` の `window` も、並べて渡した関数に届き得る値とみなす。
  - `this.run.call(this)` の `this` は、それを囲むメソッドの受け手としてたどる。以前は常に `window` になり得るとしていた。
- `providers/openai.py`:
  - 単位だけのブロックは、`per session`・`per day`・`/ GB-day` のような1語の単位なら名前を問わず認める。2語以上は、`per agent session` のように単位の名前で終わるものに限る。`Per session pricing` などの説明文は、これまでどおり単位とみなさない。末尾の `&nbsp;` は空白として扱う。
  - 区分の節は、見出しと一部の価格だけを囲む `div` が閉じても終わらせず、区分の見出しで始まる外側の要素が閉じるまで除く。外側が別の見出しや標準価格で始まる場合は、これまでどおり内側の `div` で終わる。
  - 次の欄の金額は、`Output: USD $15.10`・`US$15.10` のように通貨の表記が付いていても認める。`Batch: USD $…` は指摘になかったが、同じ誤りを再現したため含めた。
- ガイド原稿:
  - Google Sheets: 境界のテストは、本番のシートではなくテスト用のコピーで行うと明記した。
  - Gemini Helium: 1.3% は、攻撃の件数ではなくシナリオの平均であることを、Gray Swan の公開ページの定義で確認して追記した（出典 S16）。ストリーミングの例は、終了理由が `STOP` 以外なら未完了と表示する。
- 本書: 実装 HEAD・コミット状況・再開プロンプトを、コミット済みのレビュー19件に合わせた。
- 検証: コードの指摘は、修正前に失敗することを確認した。追加・変更した処理の条件30か所は、1か所ずつ壊すとテストが失敗する。監査 **278件**、pytest **615件＋39 subtests**（`uv.lock` と同じ版の隔離環境）が成功。リポジトリ内の HTML 19件の監査出力と、その中のスクリプト73本の dispatch 判定は修正前と同一。Hydrogen・Carbon の原本監査は exit 0。変更した Markdown の lint は0件。
- `web-next/` は変更していないため、Vitest・型検査・lint は再実行していない。
- 未検証: 実際の料金ページでの抽出、`bun run build`、Helium の例を使った実 API の呼び出し。
- 注意: 区分の見出しが最初に来る `div` の中に、見出しのない標準価格が続くページでは、区分の価格と見分けられないため fallback にする。

## レビュー19件: 引数リストの展開、OpenAI の単位・見出し、ガイド原稿4件の訂正（2026-12-29）

19件すべてを有効と確認して修正した。コミット済み（監査 `0e8940e8`、OpenAI `3069371a`、ガイド原稿 `df2c11c4`・`414cd6f9`）。

- 原本監査（`audit_source_parity.mjs`）:
  - `f(...[window, maker])` は、要素を1つずつ引数の位置に対応させる。以前は、展開した要素のどれかが `window` なら、どの仮引数も `window` とみなしていた。一度だけ配列を入れ、展開と `apply` にしか使わない名前（`const args = [maker, window]; f(...args)`）も展開する。
  - 要素が分からないリスト（`f(...list())`・`f.apply(null, list)`・`arguments`・後から `push` した配列）は未解決とする。以前は `window` ではない証拠として扱い、見逃していた。`Reflect.apply(f, null, [window])` も検出する。
  - メソッドの中の `this` は、再帰ではなくキューで呼び出し元をたどり、32段で打ち切って未解決とする。以前は2,500段の連鎖でスタックがあふれて監査が落ち、枝分かれのある28個のメソッドで約20秒かかっていた。
- `providers/openai.py`:
  - 単位だけのブロックとして `hour`・`hours` を認め、`<h4>per image</h4>` のような見出しも対象にした。入力と出力の両方に効く。
  - `Input cost`・`Cost per 1M tokens` などの見出しは、同じレコードの欄とみなす。`Input fees` は、これまでどおり別の節とする。
  - 次の欄の金額は、`$<b>15.10</b>` のように `$` と数字の間にタグや空白があっても認める。
  - 区分の節の終わりを決めるとき、`script`・`style`・`template` とコメントの中の価格を数えない。コメントは指摘になかったが、同じ誤りを再現したため含めた。
- ガイド原稿（未移行の Markdown 4件）:
  - Claude Desktop: 参照番号の表記（MD011・MD052）、表の左寄せ、既存の `mcpServers` への追記方法を訂正。
  - Google Sheets: 手動設定に Google Sheets API と Sheets MCP API の有効化を追加。Slack: `@Claude connect` の実行者を Slack ワークスペースの管理者とし、公開チャンネルの選択と起動を、非公開チャンネルでのテストより前に置いた。どちらも公式ページで確認した。
  - Gemini Helium: 出典 S1〜S15 を参照リンクにし、最終更新日を追加。評価例は部分一致ではなく完全一致で採点する。並列ワーカーの例は、提案を書かせるだけで実装とテストは行わないと明記した。
- 本書: 実装 HEAD と再開プロンプトを、コミット済みの `d05bca7d` に合わせた。
- 検証: コードの指摘は、代表のケースが修正前に失敗することを確認した。追加した条件は、1か所ずつ壊すとテストが失敗することで確かめた（結果が変わらない1か所を除く）。監査 **276件**（7分割で並列実行）、pytest **575件＋39 subtests**（`uv.lock` と同じ版の隔離環境）が成功。リポジトリ内の HTML 18件の監査出力と、その中のスクリプト72本の dispatch 判定は修正前と同一（末尾に `eval` の呼び出しを足した比較を含む）。Hydrogen・Carbon の原本監査は exit 0。変更した Markdown の lint は0件、Slack・Helium の図12件は構文解析に成功。
- `web-next/` は変更していないため、Vitest・型検査・lint は再実行していない。
- 未検証: 実際の料金ページでの抽出、`bun run build`、Helium の Python 例の実行（構文だけ確認）。
- 注意: 単位だけの見出しの後ろに金額が続く並び（`<h4>Per image</h4><div>$0.04</div>`）は、どちらの価格の単位か決められないため、手前の価格を採用せず fallback にする。

## レビュー11件: `eval` の受け手の追跡、OpenAI の単位・見出し・節の範囲、レールのスクロールバー（2026-12-28）

11件すべてを有効と確認して修正した。コミット済み（監査 `f457bc85`、OpenAI `4dd69550`、レール `654c8988`、Robotics `d05bca7d`）。

- 原本監査（`audit_source_parity.mjs`）:
  - 引数で渡る `window` は、呼び出し先の関数と引数の位置が合う場合だけ、その名前の値とみなす。`function f(parser) { parser.eval('1'); } f(maker); use(window);` を `window.eval` と判定していた。呼び出し先を1つに決められない呼び出し（コールバックや別名）は、値として渡された関数に届き得るものとして扱う。
  - 代入の値は、カンマや括弧を区別して式の終わりまでを読む。`const a = parser, w = window;` の `w` を `a` の値に含めていた。複数行にわたる式も読む。
  - 別名の連鎖は32段で打ち切り、未解決とする。以前は3,000段の連鎖でスタックがあふれ、監査が落ちていた。
  - メソッドの中の `this.eval(…)` は、名前の使われ方がすべて `window` 以外を受け手とする呼び出しの場合だけ数えない。`const r = o.run; r();`・`o.run.call(window)`・`const { run } = o` は数える。
- `providers/openai.py`:
  - 価格の後ろの単位は、同じブロックの中だけを見る。`<div>Input: $3.10</div><div>Per image pricing …</div>` の価格を捨てていた。ただし `<div>$1.05</div><div>/ 1K tokens</div>` のように単位だけのブロックは、これまでどおり手前の価格の単位とする。指摘どおり一律にブロックで止めると、1,000トークン単位の価格を標準価格として採用してしまうため。
  - モデル名から価格までの探索は、別の節の見出し（`<h2>Fees</h2>` など）を越えない。`Input`・`Price` などの欄の見出しは越えてよい。指摘は入力側だけだったが、出力側と、価格が先に来る並びでも再現したため、すべてに適用した。
  - `$2.10 / 1M input: standard` のように、後ろのラベルにコロンだけが付いて金額が続かない価格は、そのラベルの欄の価格とみなす。
  - `<h2>Batch</h2>` などの節は、見出しと価格を囲む要素が閉じたところで終わる。以前は次の見出しまで除いていたため、閉じた節の後ろにある見出しのない標準価格まで捨てていた。囲む要素がない場合は、これまでどおり次の見出しまでを除く。
- `globals.css`: メガメニューのレールに `direction: rtl` を付け、スクロールバーを左端に置く。幅を取るスクロールバーがカテゴリとパネルの間にあると、右へ移動する途中でホバーが外れ、既定のカテゴリに戻っていた。
- `Gemini-robotics-2-5-guide.html`: `.code-block pre code.hljs` に `overflow: visible` を付けた。highlight.js が `code` をスクロール領域にするため、フォーカスした `pre` を矢印キーで横スクロールできなかった。
- 本書: 実装 HEAD と再開プロンプトを、コミット済みの `2a7a226e`・`ac372a72` に合わせた。
- 検証: 指摘ごとに代表のケースが修正前に失敗することを確認した（CSS は契約テスト、Robotics の HTML はテスト対象外）。追加した条件は、1か所ずつ壊すとテストが失敗することで確かめた。監査 **274件**（5分割で並列実行）、pytest **533件＋39 subtests**（`uv.lock` と同じ版の隔離環境）、型検査、lint（674 files）、`site-header-css.test.ts` の19件が成功。原本38件の監査出力とスクリプト20本の dispatch 判定は修正前と同一（ただし `eval` を含むスクリプトはなく、末尾に `eval` を足した比較でも差がないことを確認した）。Hydrogen・Carbon の原本監査は exit 0。
- 全体 Vitest **246 files／3,245 tests** が成功（24分割、2つずつ並列実行。2026-12-29 実測）。1・2番目の分割は、実行中に検証環境がスリープして初回は失敗し、再実行で成功した。
- 型検査は、メモリ8 GBの環境では既定のヒープ上限に近づいて極端に遅くなる。`NODE_OPTIONS=--max-old-space-size=4096` を付けて単独で実行すると約3分で終わる。
- 未検証: 実際の料金ページでの抽出、`bun run build`、実ブラウザでのレールとコードブロックの表示・操作。
- 未対応: 監査は、オブジェクトのメソッドを名前を書かずに取り出す呼び出し（`Object.values(o).forEach(f => f())`）と、`for (const w of [window])` のような配列経由の `window` を検出しない。

## レビュー6件: 監査の `eval`・引数・メソッドの完了と、OpenAI の出力価格・区分の節（2026-12-28）

6件すべてを修正した。

- 原本監査（`audit_source_parity.mjs`、`2a7a226e`）:
  - `eval` の参照: メソッド名（`{ eval() {} }`）と、別のオブジェクトのメンバー（`parser . eval(…)`・`parser['eval'](…)`）を数えない。逆に見逃していた `(window).eval(…)`・`w.eval(…)`（`w = window`、または `window` を渡す関数の引数）・`const { eval: run } = window`・`[...eval(…)]` は数える。関数の中の `this.eval(…)` も数えるが、オブジェクトのメソッドの中では数えない。
  - 反射呼び出しの引数: 最も内側の束縛が初期化済みの場合だけ、名前を読めると認める。`const v = 1; { Reflect.set({}, 'x', v); const v = 2; }` を一致と判定していた。
  - 反射呼び出しの完了: 引数を評価できても、`Object.defineProperty({}, 'x', 1)` のようにメソッドが例外を投げ得る。記述子・コピー元・プロトタイプ・キー・対象をメソッドごとに調べ、例外なく終わると示せない呼び出しは未解決とする。
- `providers/openai.py`（`ac372a72`）:
  - 出力の価格は、`output` の後ろの `input`・`cached` のラベルを越えて探さない。`Output: TBD Input: $2.10` の入力価格を出力として採用していた。
  - `Output: TBD, $2.10 / 1M input` のように、ラベルが金額の後ろにある並びも採用しない。入力側でも同じ誤りを再現したため、両方に適用した。
  - `<h2>Batch</h2>` のように見出しだけが区分を示す節は、抽出の前に除く。下位の見出しは区分を引き継ぎ、`Standard` を含む見出しは除かない。
- 検証: 指摘ごとに代表のケースが修正前に失敗することを確認した。追加した条件は、1か所ずつ壊すとテストが失敗することで確かめた。監査 **271件**（8分割で並列実行）、pytest **482件＋39 subtests** が成功。`archive/` の原本139件の監査出力とスクリプト76本の dispatch 判定は、修正前と同一。Hydrogen・Carbon の原本監査は exit 0。`web-next/` は変更していないため、Vitest・型検査・lint は再実行していない。
- 未検証: 実際の料金ページでの抽出と、`bun run build`。
- 未対応:
  - 監査は、同じオブジェクトに続けて行う `Object.defineProperty` と、変数に入れた記述子・コピー元を未解決とする。オブジェクトのプロパティや関数の戻り値から得た `window` の `eval`（`o.w.eval(…)`）は検出しない。`o.w['eval'](…)` は検出する。
  - スクレイパーは、タブや `<div>Batch</div>` のような見出し要素でない区分名を、節の区分として扱わない。

## レビュー4件: 監査の実行順と、OpenAI の桁区切り・後置の区分（2026-12-28）

4件すべてを修正した。

- 原本監査（`audit_source_parity.mjs`、`b8af5e04`）:
  - 反射呼び出しの引数は、描画が終わる前に実行され得る呼び出しだけを調べる。呼ばれない関数の中と、描画より後の呼び出しは対象外。
  - 受け手は、初期化が書き込みより先に実行される場合だけ無関係と認める。初期化前に呼ばれる関数・条件付きの `var`・`switch` の別の節は未解決とする。
- `providers/openai.py`（`d46fb629`）:
  - `$1,250.00` を `1` と読まず、桁区切りを含む全体を読む。桁区切りとして読めない値は fallback にする。
  - 価格の後ろの区分名は、同じブロックの中だけを見る。このため、`<div>Input: $1.05</div><div>Batch</div>` は標準価格として扱う。
- 検証（当時）: 監査 268件、pytest 438件＋39 subtests が成功。

## レビュー5件: 監査の `eval` と末尾カンマ・OpenAI の区分と単位・CSS 契約の DOM 構築（2026-12-28）

5件すべてを修正した。

- 原本監査（`audit_source_parity.mjs`、`577ee74c`）:
  - 受け手が `document` と無関係だという証明でも、`eval` による束縛の変更を考慮する。`let g = {}; eval("g = document"); g.createElement = null;` を一致と判定していた。`window['eval']` と `Reflect.get(window, 'eval')` も対象で、キーの証明にも同じ判定を使う。
  - 変数のスコープの外にある `eval` と、`eval` で値が変わらない `const` では、これまでどおり証明を認める。
  - `Reflect.set({}, 'createElement', null,)` の末尾カンマを、空の引数として数えない。以前は未解決になっていた。
- `providers/openai.py`（`1c354878`・`1e754ce5`）:
  - 価格の前後に `Batch`・`Flex`・`Priority` が付いていれば採用せず、fallback を使う。同じ段落・セルの中で `Batch input: $…` のように自分の価格を持つ区分名は、次の欄のラベルとして扱う。
  - `/ 1K tokens`・`per token`・`/ image`・`per 1M characters` など、100万トークン単位ではないと明記された価格も採用しない。換算はしない。単位の記載がない価格は、これまでどおり採用する。
  - 最初の実装（`1c354878`）には2つの誤りがあり、`1e754ce5` で直した。`<p>… $1.05 Batch</p><p>Output: …` の `Batch` を次の段落のラベルとみなし、別区分の価格を採用していた。また、`(text/image)` や `60 requests per minute` を価格の単位とみなし、正しい価格まで fallback にしていた。
  - 指摘は入力側だけだったが、出力側でも同じ誤りを再現した。入力と出力は組で採用するため、両方に適用した。価格データは変更していない。
- `site-header-css.test.ts`（`ee9a3e06`）: `innerHTML` をやめ、DOM API と `replaceChildren()` で組み立てる。64通りの状態の検証は変えていない。
- 検証:
  - 監査とスクレイパーの追加テストには、修正前に失敗するケースと、正しい入力を拒まないことを守る回帰ケース（修正前から成功）がある。前者は修正前の失敗を確認した。新しい判定を1か所ずつ壊すと（監査9通り、スクレイパー30通り）、すべてテストが失敗する。CSS の契約は、`globals.css` のセレクターを1つ壊すと失敗する。
  - 監査 **266件**（9分割で並列実行）、pytest **418件＋39 subtests**、`bun run typecheck`、`bun run lint` が成功。原本148件の監査出力とスクリプト79本の dispatch 判定は、修正前と同一。Hydrogen・Carbon の原本監査は exit 0。
  - `web-next/` の変更は上記のテスト1ファイルだけのため、Vitest はこのファイル（19件）だけを再実行した。
- 未検証: 実際の料金ページでの抽出と、`bun run build`。
- 未対応: 監査は、`new Function("g = document")()` や文字列を渡す `setTimeout` による書き換えと、`eval` による図ソースの変数（`src`）の書き換えを検出しない。

## レビュー26件: 監査の証明漏れ・ナビ・ガイドのメタデータ・OpenAI の価格抽出（2026-12-28）

修正22件（うち1件は一部のみ）、見送り4件。

- 原本監査（`audit_source_parity.mjs`、`aee8ef85`・`6979437b`）:
  - 差し替えの検出: `++対象.createElement` など、受け手が非ASCII識別子の更新・削除を検出する。`keyπ` への書き込みは `key` への書き込みに数えない。
  - キーの証明: `eval` が値を変え得る `let`／`var` のキーは未解決とする。`const` は、関数内の `eval` が同名の `var` で隠せる場合だけ未解決とする。
  - 受け手の証明: `for…of` の区切りではない `of` と、ドットの前の `let`・`await`・`yield` を識別子として扱う。`this` は、module のトップレベル以外ではグローバルの可能性ありとする。`const { g = {} } = …` の既定値は、`g` の値の証明に使わない。
  - `window` の別名: `null || window`・`ok ? window : null`・`(0, window)`・`target ??= window` のように、値になり得る項をすべて調べる。`rows || []` は別名に数えない。走査量に上限があり、超えたら「グローバルの可能性あり」とする。
  - 削除処理の到達: 呼ばれない関数の中で作るコールバックの `removeEventListener` は、描画処理の削除とみなさない。
  - 例外（一部のみ対応）: カンマ区切りの後続の宣言で `document.createElement` を使うとき、`Reflect.set({}, 'createElement', missing)` のように引数の評価で例外になり得る呼び出しがあれば、未解決とする。最初の実装（`aee8ef85`）は、その引数の中に `document.createElement` があると無限再帰で異常終了したため、`6979437b` で直した。
  - テストの `while (document.createElement) --n` は無限ループで描画に届かないため、`n > 0` の条件を付けた。
- グローバルナビ（`7e46eae4`）:
  - 高さの低い画面でも全カテゴリに届くよう、カテゴリの一覧（`ul.ch-megamenu-rail`）だけを縦スクロールする。`.ch-megamenu` は `ul` から `div` に変わった。
  - キーボードでパネル内のリンクを操作している間は、別カテゴリへホバーしても表示を切り替えない。
  - カテゴリの `aria-expanded` を、実際に表示しているカテゴリに合わせる。モバイルでは開いたものだけを `true` にする。
- Carbon（`3e4a8cae`）: ドロワーを開いている間も「目次を閉じる」ボタンを押せる。本文全体ではなく、モバイルバー以外の子要素を `inert` にする。このため、本文全体が `inert` になることを前提としたテストの検証対象を、本文の各セクションに変えた。
- Hydrogen・Carbon（`d94cca25`）: canonical と Open Graph を各ページの URL・題名・説明にした。以前はホームのものを引き継いでいた。RSS のリンクは維持し、ホームを指す言語別 URL は外した。
- `Gemini-robotics-2-5-guide`（`70fb5626`）: 表・図・コードの横スクロール領域をキーボードで操作できるようにした。9図の名前を内容が分かるものに変え、アクセス経路の図の判定条件を本文に加えた（HTML・Markdown）。
- `providers/openai.py`（`4048166a`）: `Input: $5.50 / 1M tokens Cached input: …` のように、ラベルが先に来る標準入力の価格を取得する。`;` で区切られた隣のモデルがあっても、手前の完全なレコードの価格を使う。`batch`・`flex`・`priority` の価格は標準入力として扱わない。価格データは変更していない。
- 見送り:
  - Carbon の `inert` の対象から `siteHeader` を外す案。`siteHeader` は存在せず、「先にドロワーを閉じる」契約（`39907e04`）とも矛盾する。
  - `providers/openai.py` の GPT-6 系の抽出範囲。`e33b4724` で対応済み。
  - `function other() {}` と `var other;` の統合。`96192a01` で対応済みで、宣言の順序を入れ替えても成功する。
  - 段階料金の表示。API 表の注記（`RATE_TIER_NOTICE`）が、試算に長い入力の割増を含まないと明記済み。
- 検証:
  - 追加したテストには、修正前に失敗するケースと、誤って取得・検出しないことを守る回帰ケース（修正前から成功）がある。前者は修正前の失敗を確認し、あとから足したケースは、対応するガードを外すと失敗することで確かめた。監査の判定を50通りに1か所ずつ壊すと、47通りでテストが失敗する。残り3通り（同名の束縛の除外2通り、テンプレートのキーの走査）は、別の判定が同じケースを検出するため失敗しない。スクレイパーの新しいガード5つも、外すとテストが失敗する。
  - 監査 **265件**（8分割で並列実行）、全体 Vitest **246 files／3,245 tests**（5分割で並列実行）、`bun run typecheck`、`bun run lint`、pytest **323件＋39 subtests** が成功。原本148件（HTML・Markdown）の監査出力とスクリプト79本の dispatch 判定は、修正前と同一。Hydrogen・Carbon の原本監査は exit 0。
  - 一時的に別ポートで起動した dev サーバーで、両ガイドの canonical・Open Graph と、コンパイル後のナビの CSS を確認した。サーバーは停止し、作成した `web-next/.next` は削除した。
- 未検証: `bun run build` と、実ブラウザでの表示・操作。カテゴリの一覧が 1280×360 で最後までスクロールできるかは、目視確認の項目に加えた。
- 未対応:
  - 監査は、描画より前にある `missing();` のような例外になる文を検出せず、一致と判定する。描画前のすべての文に証明を求めると、未宣言の名前を使う既存の正例と矛盾する。
  - 監査は、`eval` の文字列の中の `dispatchEvent` と、`return [key] = …` による書き込みを検出しない。
  - ほかの104ルートは、今もホームの canonical と Open Graph を引き継いでいる。独自に設定しているのは、今回の2ページと `/books/adversarial-robustness`・`/rag/enterprise-guide` だけ。
  - OpenAI の1レコードに入力・cached・出力の価格が続けて並ぶ場合、出力側を取得できず fallback になる。

## レビュー1件: 監査の `window.name = window` による別名（2026-12-27）

- 原本監査（`audit_source_parity.mjs`）:
  - クラシックスクリプトの `window.w = window`・`globalThis.self.w = …`・`window['w'] = …`（`const p = 'w'; window[p] = …` も含む）を、グローバル変数 `w` への代入として別名の一覧に加える。以前は素の `w = window` だけを追跡し、`const target = w; target[getKey()]` を見逃していた。
  - 対象は、未宣言の名前と、トップレベルの `var`・関数宣言だけ。`let`／`const`／`class`、関数・ブロック・引数・`catch` の束縛、module の束縛には影響しない。
  - 指摘は export（`hasSyntheticDispatchInScript`）が対象だったが、CLI でも同じ見逃しを再現したため、CLI の判定にも適用した。
- 検証: 追加した1テストは修正前に失敗した。追加した処理13か所は、1つずつ外すとすべて失敗する。監査 **256件**（7分割で並列実行）が成功。原本の HTML 67件の監査出力とスクリプト79本の dispatch 判定は、修正前と同一。`web-next/` と `scraper/` は変更していないため、Vitest と pytest は再実行していない。
- 未対応（今回の変更前からある問題。いずれも見逃す側の誤り）:
  - 別名を経由した代入（`const g = window; g.w = window`）、`Object.assign(window, { w: window })`・`Reflect.set`、分割代入、`this.w = window`。
  - `const target = window['w']` のように角括弧で読み戻す場合、module から未宣言の `w` を読む場合、`with` の中で `w` を読む場合。

## レビュー2件: 監査の CRLF の行継続と `var` の再宣言（2026-12-27）

- 原本監査（`audit_source_parity.mjs`、`96192a01`）:
  - 引用符付き文字列の `\` の後の CRLF を、1つの行継続として読む。以前は LF で文字列が終わったと誤認し、`window['dispatch\⏎Event'](…)` を見逃していた。dispatch 判定で文字列を読む正規表現2か所も同様に直し、分割代入の算出キーにも対応した。LF と CR だけの行継続は、これまでどおり動く。
  - `function other() {}` と同じスコープにある初期化子なしの `var other;` を、別の束縛とみなさない。宣言の順序は問わない。以前は `removeEventListener(…, other)` を未解決としていた。初期化子・代入・分割代入・`for` 頭部の `var`、`let`／`class` との重複は、未解決のまま。
- 検証: 追加した2テストは修正前に失敗した（`67894119`）。レキサー・正規表現2か所・再宣言の統合は、外すといずれかのテストが失敗する。監査 **255件**（8分割で並列実行）が成功。原本の HTML 67件と Markdown 75件の監査出力、スクリプト277本の dispatch 判定は、修正前と同一（CR を含む原本はない）。`web-next/` と `scraper/` は変更していないため、Vitest と pytest は再実行していない。
- 未対応（今回の変更前からある問題）:
  - 見逃す側の誤り: `const s = document.querySelector('#c1 script'); s.textContent = 'x'` による図ソースの書き換え、`document['removeEventListener'](…)` による削除、イベント名に行継続を含む `removeEventListener` を検出せず、一致と判定する。
  - 止まる側の誤り: 描画関数自身を `var draw;` で再宣言した場合と、再宣言した関数の `other.bind(…)` を削除に渡した場合は、未解決になる。

## レビュー1件: Carbon のドロワーを開いたときのフォーカス先（2026-12-27）

- Carbon の `TocObserver.tsx`（`d866641e`）: モバイルのドロワーを開いたとき、常に先頭ではなく、現在地の目次リンク（`aria-current="location"`）へフォーカスする。現在地がなければ先頭のリンク、リンクがなければ閉じるボタンへ移す。
- 検証: 現在地のテストは修正前に失敗した（`01057d5f`）。閉じるボタンのテストは、既存の動作を守る回帰テスト。優先順位の3段を1つずつ外すと、いずれかのテストが失敗する。全体 Vitest **246 files／3,236 tests**（5分割で並列実行）、`bun run typecheck`、`bun run lint` が成功。`scraper/` は変更していないため、pytest は再実行していない。
- 未検証: `bun run build` と、実ブラウザでのフォーカス移動。
- 未対応: 共有の `DrawerTocObserver`・`BookTocObserver` と、Antigravity などページ個別の `TocObserver` は、開いたときに先頭のリンクへフォーカスする。今回の指摘の対象外。

## 監査の残件2件: 分割代入のコールバックと同名の内側の変数（2026-12-27）

- 原本監査（`audit_source_parity.mjs`）:
  - `var { cb } = { cb: draw }`・`const [cb] = [draw]` などの分割代入で取り出したコールバックを未解決とする。以前は「別の関数」とみなし、削除された描画処理を一致と判定していた。既定値付き（`{ cb = () => {} }`）も同じ。
  - 描画関数や、削除処理を包む補助関数と同名の変数が内側のスコープにあるだけでは、未解決にしない。別の束縛への書き込みだと証明できた場合に限る。5か所に重複していた書き込み判定を `mayReassignCallable` にまとめた。
  - 補助関数を `with` の中で呼ぶ場合と、呼び出しの次の行のブロック内にある `var` を、未解決とする。以前は見逃していた。
- 検証: 追加した2テストは修正前に失敗した。前回分を含む関連6テストは、17か所のガードを1つずつ外すといずれかが失敗する。監査 **253件**（7分割で並列実行）が成功。原本67件の監査出力とスクリプト72本の dispatch 判定は、修正前と同一。`web-next/` と `scraper/` は変更していないため、Vitest と pytest は再実行していない。
- 未対応（今回の変更前からある問題）:
  - `function draw() {…} { function draw() {} }` のように、ブロック内の同名の関数宣言が外側の描画関数を置き換える場合（Annex B）を検出せず、一致と判定する。
  - 変数に入れた関数の中に `document.…` があるだけの場合と、式本体のアロー関数がある場合は、未解決になる（止まる側の誤り）。

## レビュー12件: 監査の別名・束縛判定、ガイドの例、Web の余白と事前接続（2026-12-27）

修正9件、見送り3件。

- 原本監査（`audit_source_parity.mjs`、`7f9ac743`・`184cd0b8`）:
  - `window` の別名の証明を32段で打ち切り、それより深い連鎖は「グローバルの可能性あり」とする。以前は1,000段で約10秒かかっていた。
  - `(document[getKey()])(…)`・`(document[getKey()]).call(…)` のように、括弧で囲んだ呼び出し対象も dispatch の可能性ありとする。`if (rows[key()]) (fn)()` や、`dispatchEvent` ではないと証明できるキーは対象外。
  - `removeEventListener` のコールバックを判定するとき、内側の同名変数への書き込みを無視する。別の束縛だと証明できた場合に限り、`with` の中、`window.other = …`、`foo()` の改行後に続くブロック、ブロック内の関数宣言は未解決のまま。
  - `for (var cb = draw; …)`・`for (var cb of …)` の `cb` を未代入とみなさず、未解決とする。以前は、削除された描画処理を見逃して一致と判定していた。
  - CLI の対照フィクスチャから、例外を投げて `mermaid.render` に届かない `Object.defineProperty(undefined, …)` を外した。
- `Gemini-4-Neon.md`（`30ed2528`）: 思考レベル比較のスクリプトで、`completed` でも思考・出力トークンのどちらかが数値でなければ失敗にする。`0` は受け入れる。
- `Gemini-decisions-api-guide.html`（`b2421445`）: 図を Mermaid が出力した幅で表示する。`width` 属性を外して `auto` にしていたため、小さい図が列幅まで引き伸ばされる状態だった。
- Hydrogen（`74cef551`・`23c4728b`）: 未定義だった `--header-height` を `.root` に定義し、見出しの余白を免責バナーの実測高さに連動させた。`scroll-margin-top` の式は規約とテストが固定しているため変えていない。
- Carbon（`74cef551`・`23c4728b`）: `fonts.gstatic.com` への事前接続を削除した。スタイルシート2件と HTML 原本は変更していない。
- 見送り:
  - Carbon の `TocObserver.tsx` で `siteHeader` を `inert` の対象外にする案。`siteHeader` は存在せず、「先にドロワーを閉じる」契約（`714e7788`・`39907e04`）とも矛盾する。
  - `providers/openai.py` の抽出範囲。`e33b4724` で対応済み。GPT-6 系8モデルで、価格がないときに隣のレコードの価格を拾わず fallback になることを確認した。
  - 段階料金の表示。API 表の注記（`RATE_TIER_NOTICE`）が、表示単価だけの試算で長い入力の割増を含まないと明記済み。
- 検証: 追加したテストは修正前に失敗することを確認した。監査の追加4テストは、11か所のガードを1つずつ外しても失敗する。監査 **251件**、全体 Vitest **246 files／3,234 tests**（5分割で並列実行）、`bun run typecheck`、`bun run lint`、pytest **299件＋39 subtests** が成功。原本67件の監査出力とスクリプト72本の dispatch 判定は、修正前と同一。Neon の例は `curl` をスタブにし、bash と zsh で8シナリオずつ確認した。
- 未検証: `bun run build` と、実ブラウザでの図の幅・見出しの余白。
- 未対応としていた2件（分割代入で取り出したコールバック、描画関数と同名の内側の変数）は、上の項で対応した。

## レビュー2件: 監査の算出キーと後置更新の誤検出（2026-12-26）

- 原本監査（`audit_source_parity.mjs`）:
  - `({ [key]: value } = {})` の `key` は算出キーの読み取りとして扱い、書き込みに数えない。`({ value: key } = source)` と、キーの中の代入（`[key = 1]: v` など）は書き込みのまま。`document.createElement` などの差し替えを調べる走査にも同じ誤りがあったため、同様に直した。
  - `if (document.createElement) ++n` と、改行を挟んだ `document.createElement` → `++n` を、`createElement` の差し替えとみなさない。ドット・引用符・補間のないテンプレートのキーが対象。`document.createElement++` や `if (ok) (document.createElement)++` は差し替えのまま。
- 検証: 追加した1テストは修正前に失敗し、4か所の修正を1つずつ外しても失敗することを確認した。監査 **247件**（6分割で並列実行）が成功。原本67件の監査出力とスクリプト79本の dispatch 判定は、修正前と同一。`web-next/` と `scraper/` は変更していないため、Vitest と pytest は再実行していない。
- 未対応（今回の変更前からある問題）:
  - `n++` の改行後に続く `document.createElement(…)` と、`++document.createElement.calls`・`delete document.createElement.calls` を、差し替えと誤認する（未解決として止まる側の誤り）。
  - `const é = document; (é['create' + 'Element'])++` のように、受け手が非ASCII識別子で、キーが連結式の括弧付き更新を検出しない。

## レビュー2件: Neon のキャンセル伝播・Hydrogen の途中保存（2026-12-26）

- `Gemini-4-Neon.md`（`62a6cb1c`）: ポーリングの期限切れでリクエストを後始末している間に呼び出し元がキャンセルすると、`CancelledError` が `PollingTimeoutError` に置き換わっていた。後始末を `asyncio.gather(task, return_exceptions=True)` の1か所にまとめ、呼び出し元のキャンセルをそのまま伝播させる。期限切れだけのときは、これまでどおり `PollingTimeoutError`。
- Hydrogen `/google/hydrogen-guide`（`549f2f03`・`831ec420`）: Long Decode の例で、`partial-<id>.txt` への保存を継続リクエストの前へ移した。継続の `create` やその後のポーリングが失敗しても、受信済みのテキストが残る。
  - HTML 原本・`page.tsx`・契約2件を同期した。コードは3行の移動だけで、トークンは133個のまま。
  - 継続して完了した場合も `partial-<id>.txt` は残る。表示される結果は変わらない。
  - Markdown 原本は例のコードが異なり、各 hop のテキストと ID を永続化するよう本文で案内しているため、変更していない。
- 検証: ガイドのコードを抜き出し、SDK をスタブにして実行した。Neon は9シナリオ（Python 3.11〜3.14）、Hydrogen は6シナリオが成功し、修正前の失敗も確認した。Hydrogen の契約3件は `page.tsx` の修正前に失敗した。原本監査 exit 0、全体 Vitest **246 files／3,233 tests**（8分割で並列実行）、pytest **299件＋39 subtests**、`bun run typecheck`、`bun run lint` が成功。
- 未検証: `bun run build` と、実際の SDK・API での動作。

## レビュー5件: 変更メソッドの別名・別名の深さ・目次の境界線・Carbon のドロワー（2026-12-26）

- 原本監査（`audit_source_parity.mjs`、`915f912e`）:
  - `const set = Reflect.set` や `const { assign } = Object`、`const R = Reflect` などの別名を経由した書き込みを、直接の呼び出しと同じ引数解析で判定する。以前は見逃していた。
  - 変更メソッドを引数や戻り値で渡すなど、追跡できない参照があれば、クラシックスクリプトのグローバル変数はどれも書き換わりうるとみなす。`let`／`var` の別名と `Object.assign = Object.assign || f` も該当する。
  - 受け手の証明は別名32段で打ち切り、「グローバルの可能性あり」とする。以前は1,500段で34秒かかり、5,000段でスタックオーバーフローになっていた。
- `Gemini-decisions-api-guide.html`（`6bc89946`）: `rootMargin` の％は仕様上、幅を基準に解決される。境界線を高さの25%に保つため、px で渡し、リサイズ時に監視を作り直す。
- Carbon の `TocObserver.tsx`（`39907e04`）: ドロワーを開いている間はヘッダーも `inert` で、クリックは届かない。機能していなかったヘッダー連動を削除し、「先にドロワーを閉じる」を契約にした。テストもこの契約に書き換えた。共有の `DrawerTocObserver` はヘッダーを `inert` にしないため変更していない。
- 本ファイル: 現在のステータスと再開プロンプトの最新実装 HEAD を `7917534e` に更新した。
- `web-next/tests/setup.ts`（`3d0bf2c9`）: `matchMedia` モックの空の関数4件を `vi.fn()` に替えた。`64f50eb4` から失敗していた `bun run lint` が exit 0（674 files）になった。変更後に全体 Vitest と型検査を再実行し、件数・結果とも同じ。
- 検証: 監査の追加2テストは、修正前に失敗することを確認した。監査 **246件**（8分割で並列実行）、全体 Vitest **246 files／3,233 tests**（5分割で並列実行）、`bun run typecheck`、変更した2ファイルの Biome、pytest **299件＋39 subtests** が成功。原本67件の監査出力とスクリプト79本の dispatch 判定は、修正前と同一。目次はスタブの DOM で、リサイズ前後の境界線を確認した。
- 未検証: `bun run build` と、実ブラウザでの目次・ドロワーの動作。
- 未対応（今回の変更前からある問題）:
  - `document.createElement` などの差し替えを調べる別の解析は、`const set = Reflect.set; set(document, 'createElement', fn)` のような別名を検出しない。
  - 同じ解析は1段ごとに全宣言を走査し直すため、別名の連鎖が長いと遅い（1,000段で約1.5秒、2,000段で約5秒）。深さの上限によりクラッシュはしない。追加テストはこの経路だけ1,000段にしている。
  - Carbon のドロワーを開いている間、「目次」ボタンは見えているが `inert` な本文の中にあり、クリックでは閉じられない。閉じるボタン・背景・Escape・目次リンクでは閉じられる。

## レビュー3件: OpenAI の同一モデル名の繰り返し・監査フィクスチャ・Robotics の更新日（2026-12-26）

- `providers/openai.py`: 価格の後ろに同じモデル名が続いても、その価格を無効にしない。`<p>GPT-6.2 Sol $9.00 / 1M input, GPT-6.2 Sol output $19.00</p>` のような完全なレコードが fallback に落ちていた。別モデルと未登録の派生版（`GPT-6.2 Sol Pro` など）が続く場合は、これまでどおり採用しない。価格データは変更していない。
- `audit_source_formats.test.mjs`: `Object.create` を差し替えるフィクスチャを、`document` を返すブロック本体のアロー関数にした。式本体のアロー関数は別の制限で未解決になるため、差し替えの検出を無効にしてもテストが通っていた。監査スクリプトは変更していない。
- `Gemini-robotics-2-5-guide`: Markdown のタイトル直下に最終更新日を追加し、末尾の「最終更新」（HTML・Markdown）も 2026-12-26 に揃えた。調査基準日 2026-11-15 は変更していない。
- 検証: 追加した正例12件は、修正前に失敗することを確認した。pytest **299件＋39 subtests** が成功。監査 **244件**（6分割で並列実行）も成功。

## レビュー5件: 監査の computed access・Google 料金の日付・図のフォント待ち（2026-12-26）

- 原本監査（`audit_source_parity.mjs`）:
  - 未解決のキーに続く `['call']`・`['apply']`・`['bind']` の呼び出しを、`.call(…)` などと同じく dispatch の可能性ありとする。`dispatchEvent` ではないと証明できるキーは、これまでどおり対象外。
  - `obj. key = …` のように空白や改行を挟んだメンバー名を、`key` 束縛への書き込みに数えない。`1.` の直後の改行と `[... key]` は、本物の書き込みとして検出を維持する。
  - `[x = key] = []` の `key` は既定値の読み取りとして扱う。`[key = 1] = values` と、既定値の中の代入は書き込みのまま。
- `providers/google.py`: `scrape()` が UTC 日付を1回だけ取得し、全モデルとエイリアスの解決に使う。実行中に日付が変わると、3.8 Flash と 3.7 Flash（エイリアス）の価格が食い違う可能性があった。価格データは変更していない。
- `Gemini-robotics-2-5-guide.html`: 図の描画前に `document.fonts.ready` を待つ。現在このページは Web フォントを読み込まないため、予防的な対応。
- 検証: 追加した3テストは、修正前に失敗することを確認した。監査 **244件**（6分割で並列実行）、pytest **285件＋39 subtests** が成功。原本67件（`archive/` とルート直下のHTML）の監査出力と、そこに含まれるスクリプト79本の dispatch 判定は修正前と同一。
  - 描画スクリプトの解析まで進む Fable 5.2 の原本は、修正前後とも未解決。このため図ソース解決への影響は、追加テストの CLI ケースと既存の監査テストで確認した。
- 未対応（今回の変更前からある問題）:
  - Fable 5.2 の原本監査が exit 1。CLASSDEFS の未解決10件は `025423fa`（2026-11-22）から続いている。ほかに原本と `page.tsx` の本文の差が9件ある。
  - 監査は `[...key] = …` を書き込みとして検出せず、`({ [key]: x } = {})` の `key` を書き込みと誤認する。

## レビュー4件: ガードレール図・長い入力の単価・ER の訳語（2026-12-26）

- `Gemini-decisions-api-guide`: Step 9-1 の図を `screen_input` に合わせて3分岐にした。転送するのは、注入の確率が 0.5 未満かつ confidence が THRESHOLD 以上のときだけ。HTML の2か所と Markdown の計3か所は同じ内容。
- コスト計算機: API 表の注記（`web-next/lib/i18n.tsx` の `apiNote`）に、試算は各行に表示した単価だけを使い、長い入力の割増を含まないことを明記した。計算式・価格データ・スキーマは変更していない。
  - 入力欄はトークン/時で、1リクエストの長さが分からない。そのため上位の単価は自動で選ばない。
- `Gemini-robotics-2-5-guide`: Embodied Reasoning の訳を「身体性推論」に直した（HTML・Markdown 各3か所）。
- 見送り: `.github/workflows/test.yaml` の監査除外9件。`bun audit` の再実行でも9件すべてが `cheerio` 経由で、アプリでの入力は固定の `sourceHtml` だけだった。解除条件は次の項目のとおり。
- 検証: 注記は失敗するテスト2件を先に確認してから実装した。全体 Vitest **246 files／3,231 tests**、`bun run typecheck`、変更した2ファイルの Biome が成功。図は3か所の一致と、mermaid 10.9.8 での構文解析を確認した。
- 未検証: `bun run build` と、実ブラウザでの図の表示（HTML が読み込むのは mermaid 9.4.3）。

## `bun audit` 14件への対応と Decisions ガイドの目次追従（2026-12-25）

- 依存: `overrides` を更新し、14件中5件（critical 1・high 2・moderate 2）を解消した。`vite` 8.1.7、`dompurify` 3.5.2、`semver` 7.8.6、`parse5` 8.1.1。`rolldown` 1.1.8 などが連動して変わる。
- 除外: 残り9件（high 2・moderate 7）は `.github/workflows/test.yaml` の監査ステップで `--ignore` に指定した。すべて `cheerio` 経由の `css-what` と `domutils`。
  - `cheerio` 1.2.0 に修正版がない。`domutils` 4.1.2 と `css-what` 8.1.0 を `overrides` で強制すると監査は0件になるが、`adapter.isTag is not a function` で `/governance/ai-governance` と `/local-llm/finetuning-best-practices` が描画できない。`css-select` 7.0.0 を足しても `_compileToken` がなく動かない。
  - アプリで `cheerio` が読むのは固定の `sourceHtml` だけで、外部入力は届かない。外部入力を渡す変更をするときは、この除外を見直す。
  - 解除条件: `cheerio` の修正版が出るか、上記2ページの `cheerio` を `parse5` などへ置き換えたとき。
  - `make audit` と `bun run audit` は除外なしのため、9件を表示して失敗する。
- 目次: `Gemini-decisions-api-guide.html` は、見出しが判定範囲から出たときも現在地を選び直す。境界線より上にある最後の見出しを選ぶ。
- 検証: 上記2ページの描画HTMLが更新前とバイト単位で一致。全体 Vitest **246 files／3,229 tests**（4分割で並列実行）と `bun run typecheck` が成功。CIの監査コマンドは exit 0。目次は修正前に失敗する再現ケースで確認した。
- 未検証: `bun run build` と、`dompurify` 更新後の実ブラウザでのMermaid表示。

## グローバルナビのメガメニュー化（2026-12-20）

- 背景: registry の増加で Providers ▸ Google が 21 件・Claude が 15 件になり、2 段目フライアウト（`.ch-subsubmenu`）が縦 1 列・高さ上限なしで画面下へはみ出していた。モバイルの `.ch-links` も展開時にスクロールできなかった。パネルは 0.85 透過で、入れ子の `backdrop-filter` も効かない（`.ch-nav` が backdrop root のため）。そのため背後の表が透けていた。
- 実装: Providers をヘッダー直下の幅広パネルへ変更した。
  - 左はカテゴリのレール（12rem）、右は `repeat(auto-fill, minmax(15rem, 1fr))` の縦スクロール可能なグリッド。
  - 表示の優先順位は `:has()` で決める（開いたカテゴリ［クリック／キーボード操作］ > ホバー中 > 既定［現在地のカテゴリ、無ければ先頭］）。当初はホバーを最優先にしていたが、`dbee938f`（2026-12-22）で変更した。
  - `SiteHeader.tsx` は `.ch-dropdown-mega`／`.ch-megamenu`／`.ch-subdropdown-default` を付けるだけで、DOM 構造は変えていない。`nav-links.ts`・taxonomy・registry・`SiteHeaderClient.tsx` は無変更。
- その他の調整:
  - フラットなドロップダウンは画面の高さで打ち切り、縦スクロールにした。最大幅は 26rem で、長い題名は折り返す。
  - モバイルの `.ch-links` に `max-height: calc(100dvh - var(--ch-height))` を付け、スクロールできるようにした。
  - パネルの背景は `--ch-panel-bg`（不透明度 0.98）。
  - トップ行の li をヘッダーの全高まで伸ばし、トグルとパネルの隙間でホバーが切れる問題を解消した。
- ブレークポイント: トップ行（10 グループ＋GitHub）は約 1,200px を必要とする。
  - ヘッダーのハンバーガー切替を 768px から 1200px へ引き上げた（デスクトップ表示は 1201px から）。
  - 項目の間隔は `clamp(1rem, 1.25vw, 1.5rem)`。
  - 免責バナーの 768px／480px は変更していない。
- 検証: Red `941e9919`（新規 22 件が失敗）→ Green `3578a440` → Refactor `51fbffb9`。
  - 追加修正: Red `b72d8767` → Fix `f6aae5f0`。基準の li がトグル幅しかないため、折り返しを許すとフラットなドロップダウンが min-width 120px まで縮んでいた。これを `width: max-content` で修正した。また、レールとパネルの間の 0.25rem の隙間でホバーが外れる問題を、パネルの左端をレールの右端（padding＋幅）に一致させて修正した。この不変条件は導出値で検証している。
  - 契約: `components/site/SiteHeader.test.tsx`（修飾クラスと、5 パスでの既定カテゴリ）と、新規の `tests/site-header-css.test.ts`（postcss で globals.css をメディア条件ごとに完全一致で照合、18 件）。
  - 全体 Vitest **246 files／3,229 tests** が成功。`bun run typecheck` も成功。
  - 変更ファイルの Biome は 0 diagnostics。全体の `bun run lint` は、既存の `tests/setup.ts` の空ブロック 4 件で失敗したまま。
  - npm・ビルドは未実行。
- 目視（ユーザー担当）:
  - 稼働中の dev サーバー（localhost:3000）はユーザーが起動したものなので、停止もキャッシュ削除もしていない。
  - `web-next/.next` を削除して再起動したあと、次の幅で確認する: 1850px と 1280px（メガメニュー）、1000px と 375px（ハンバーガー表示とスクロール）。

## Gemini 4 Hydrogen ガイド移行（2026-12-20）

- 指定HTML（`Gemini-4-hydrogen-guide.html`）を `/google/hydrogen-guide`（`web-next/app/google/hydrogen-guide/`）へ Pure JSX で 100% 完全移植。
- 転写内容: 全 21 見出し（H1×1・H2×12［目次 H2×1 + 章 H2×11］・H3×8）、12 段落、6 リスト（`ul`×5・`ol`×1、計 31 項目）、12 表 81 行、3 コード例（Python×3）、6 Mermaid 図解（`d0`〜`d5`、`theme="dark"`）、callout 3 件（`.note`×1［`data-variant="good"`］・`.warn`×2［`data-variant="warn"`］）、11 目次リンク、25 外部リンク（`target="_blank" rel="noopener noreferrer"`）、横スクロール領域 21 箇所の `tabIndex={0}`＋`role="region"`＋`aria-label`。
- 構文ハイライト: 原本 SRI 一致の公式 highlight.js 11.9.0 で全 3 コード例の全 133 トークンを静的トークン化し、`.codeLine`（`white-space: pre`）と明示的先頭空白で保持。配色は原本 `<style>` 直書きの 6 `.hljs-*` ルールを CSS Modules へ転写（外部 stylesheet は原本どおり 0 件）。
- スタイリング・レイアウト: 原本 42 CSS 規則を `.root` スコープへ 100% 転写（図の配置は共有 `MermaidDiagram` へ委譲）。270px 固定目次、900px 通常フロー目次（`position: static; width: auto`）、リストの点（`disc`）・番号（`decimal`）・入れ子（`circle`/`square`）・ブラウザ既定 `padding-left: 40px`、表の全列左寄せ（`text-align: left !important`）、アンカーめり込み防止、`<b>`/`<strong>` の太字復元、共有ヘッダー＋免責バナー配置、共有計算機の表スタイル隔離、関連ページのダークテーマ＆270px オフセットを実装。
- レジストリ・日付: `web-next/lib/page-registry.ts` の Google カテゴリへ登録（`addedAt` / `lastReviewed`: `2026-12-20`、ナビ・検索・RSS・sitemap・関連ページを自動導出）。本文の情報基準日（2026-12-03）は原本どおり維持し、確認日・公開日はヒーロー内（`hero-dates`）へ表示。
- 原本保存: `Gemini-4-hydrogen-guide.html`（SHA-256 `06e1cc7a...`）→ `archive/html/Google/`、`Gemini-4-hydrogen-guide.md`（SHA-256 `6456af0e...`）→ `archive/md/Google/` へ内容無変更・100% リネーム保存。HTML 本文にも明記のとおり Markdown 版とは詳細範囲が異なるため指定 HTML を正本とし混在させない。
- テスト・検証: 原本固定契約 40 件（ページ 31 + 操作 9）を作成。`TocObserver.tsx` のカバレッジは Statements 100% / Branches 90.32% / Functions 100% / Lines 100%。原本照合監査 `audit_source_parity.mjs` exit 0（漏れなし）、Mermaid 10.9.8 による全 6 図の構文解析成功、CSS ローカル未定義変数 0 件、`bunx biome check app/google/hydrogen-guide lib/page-registry.ts`（8 files / 0 diagnostics）、`bun run typecheck`（0 errors）、全体 Vitest **245 files / 3,204 tests すべて成功**（`--maxWorkers=1 --testTimeout=30000`）。`web-next/.next` キャッシュを削除済み。
- TDD コミット履歴: Archive `dce4ec26` → Red `fd6f7774` → Green `f9a57c49` → Refactor `bab89339`。
- 制約遵守: サンドボックス環境につき `npm`・`bun run build` は未実行。依存・設定・ロックファイルは無変更。目視確認はユーザー担当（`http://localhost:3000/google/hydrogen-guide`）。

## Gemini 4 Carbon ガイド移行（2026-12-20）

- 指定HTML（`Gemini-4-carbon-guide.html`）を `/google/carbon-guide`（`web-next/app/google/carbon-guide/`）へ Pure JSX で 100% 完全移植。
- 転写内容: 全 68 見出し（H1×1・H2×17・H3×47・H4×3）、46 段落（本文 37 + `.diagram-fallback` 9）、10 リスト（`ul`×7・`ol`×3、計 37 項目）、25 表 192 行、7 コード例（Python×5・Markdown×2）、9 Mermaid 図解（`d0`〜`d8`）、8 `blockquote`、17 目次リンク、192 出典リンク（`#src-S*`）、32 外部リンク（`target="_blank" rel="noopener noreferrer"`）、2 外部 stylesheet（Google Fonts + highlight.js 11.9.0 `github-dark.min.css` SRI 付き）。
- 構文ハイライト: 原本 SRI（`sha384-F/bZzf7p3Joyp5psL90p/p89AZJsndkSoGwRpXcZhleCWhd8SnRuoYo4d0yirjJp`）と完全一致する公式 highlight.js 11.9.0 で全 7 コード例の全 149 トークンを静的トークン化し、`.codeLine`（`white-space: pre`）と明示的先頭空白で保持。
- スタイリング・レイアウト: 原本 60 CSS 規則を `.root` スコープへ 100% 転写（図の配置は共有 `MermaidDiagram` へ委譲）。290px 固定目次、900px モバイルドロワー開閉（`--mobile-bar-height` 実測連携・背景 `inert`・`Tab` フォーカス循環・`Escape` クローズ・サイトヘッダー連動）、リストの点（`disc`）・番号（`decimal`）・入れ子（`circle`/`square`）・`padding-left: 1.5em`、表の全列左寄せ（`text-align: left !important`）、アンカーめり込み防止、共有計算機の表・フッター隔離、関連ページのダークテーマ＆290px オフセット、`.diagram-canvas:has(:global(.mermaid:not(:empty))) .diagram-fallback { display: none }` を実装。
- レジストリ・日付: `web-next/lib/page-registry.ts` の Google カテゴリへ登録（`addedAt` / `lastReviewed`: `2026-12-20`、ナビ・検索・RSS・sitemap・関連ページを自動導出）。本文の調査基準日（2026年12月6日 / 2026-12-06）は原本どおり維持し、確認日・公開日はヒーロー内（`hero-dates`）へ表示。
- 原本保存: `Gemini-4-carbon-guide.html`（SHA-256 `d4b68530...`）→ `archive/html/Google/`、`Gemini-4-carbon-guide.md`（SHA-256 `7d107046...`）→ `archive/md/Google/` へ内容無変更・100% リネーム保存。Markdown 版は見出し構成に差があるため指定 HTML を正本とし混在させない。
- テスト・検証: 原本固定契約 52 件（ページ 32 + 操作 20）を作成。`TocObserver.tsx` のカバレッジは Statements 99.43% / Branches 93.33% / Functions 100% / Lines 100%。原本照合監査 `audit_source_parity.mjs` exit 0（漏れなし）、Mermaid 10.9.8 による全 9 図の構文解析成功、CSS ローカル未定義変数 0 件、`bunx biome check app/google/carbon-guide lib/page-registry.ts`（8 files / 0 diagnostics）、`bun run typecheck`（0 errors）、全体 Vitest **243 files / 3,164 tests すべて成功**（`--maxWorkers=1 --testTimeout=30000`）。`web-next/.next` キャッシュを削除済み。
- TDD コミット履歴: Archive `a8f1bdd5` → Red `347c261e` → Test Helper `cca40169` → Green `9567e19f` → Refactor `bc3af524`。
- 制約遵守: サンドボックス環境につき `npm`・`bun run build` は未実行。依存・設定・ロックファイルは無変更。目視確認はユーザー担当（`http://localhost:3000/google/carbon-guide`）。

## Home 月次価格更新（2026-12-19）

- 公式の料金・非推奨ページ（Google AI Studio、OpenAI developers、Claude、Z.ai、Meta、Kimi、Grok、DeepSeek）を2026-12-19に確認し、確認できた変更だけを`_FALLBACKS`へTDDで反映（Red `c8cb72ba` → Green `8344e806`）。
- 追加9件: Gemini Helium・Gemini 4 Neon・GPT-6.3 Astra・GPT-6.2 Astra・GPT-6.2 Sol・GPT-6.1 Terra・GLM-5.4・Muse Ember 1.1／1.0。API 98→107件、ツール34件は不変。
- 価格: Carbon／Argonは日付判定で$4/$20へ切り替わり、Carbonの特価注記を標準価格へ修正。GPT-5.6 Solを公式Standardの$5/$30へ訂正（従来の$4/$20は公式表のStandard行と一致しない）。
- ルーティング: Argon→Carbon（12/15）、2.5 Pro→3.8 Flash（12/1）、2.5 Flash→3.5 Flash-Lite（12/1）、Omni 1.1→1.2 Flash（12/10）は`_FLASH_ALIAS_TARGETS`で後継の価格（期限切替を含む）を導出し、Deprecated表示。
- 提供終了は削除せずtag-legと終了日・後継で表示: OpenAIのRetired 10件・Deprecated 7件、Claude Opus 4.5（2027-01-22予定）・Sonnet 4.5（11/30終了）、Kimi K2系（12月末予定）、Gemini 3.1 Flash-Lite（2027-05-07予定）。Vertex 2.5 Proの「Google AIと同額」表記を修正。
- 既存テストの期待値変更: Omni 1.1／Previewの固定タプル（プラン承認済み）と、Metaの全モデル一覧の完全一致テスト（`TestMeta._EXPECTED`）へのEmber 2件の追加。いずれもRed時に公式値で更新。
- データ: AWSはPricing APIでライブ取得成功（`success`）。Google（Google AI／Vertex AI）・Meta・Microsoftはライブ抽出を設計上無効としており、Chromiumの有無にかかわらず常にハードコードのフォールバック値を使用。Playwrightのchromium headless shell（1208）未導入による取得失敗はライブ抽出を試行するソース（OpenAI・Anthropic・DeepSeek・Moonshot・xAI・ZhipuのAPI 6社、およびサブスクリプションツール全34プラン）のみに適用され、これらもフォールバック値へ退避した。要手動確認は、常時手動保守が必要なGoogle AI・Meta（今回確認済み）・Vertex AI（今回未確認）・Microsoft（今回未確認）、今回見送ったKimi K3.1 Pro等、およびライブ取得失敗かつ今回未確認のサブスクリプションツール全34プラン（更新前のスナップショットもAWS以外はfallback。差分はすべて上記の変更で説明でき、想定外の`success`値なし）。為替161.50（2026-12-18）。
- Home: `addedAt`・`lastReviewed`・`PRICING_PUBLICATION_DATE`を2026-12-19へ（Red `a8f65752` → Green）。RefLinksのGemini料金の説明からArgonを除き、Carbon／Heliumへ。
- 見送り: Kimi K3.1 Proの価格（公式表が空で取得できない）、Grok Build 0.1／Grok 4.1 Fastの提供終了、Vertexの価格、一覧にない旧モデル。
- 今後: 2027-01-01以降に再生成する（3.8／3.6 Flashの特価終了）。スクレイパーの`_URL`（OpenAI・Moonshot・xAI・Z.ai）が古いため別途向け直す。
- 検証: pytest 231件＋39 subtests、全体Vitest 241 files／3112 tests（`--maxWorkers=1 --testTimeout=30000`）、型検査、変更パスのBiomeが成功。全体の`bun run lint`は既存の`web-next/tests/setup.ts`の空ブロック4件（`64f50eb4`由来、今回の変更外）で失敗。ビルドは未実行（Antigravity環境）。

## カード走査の全反復実行・モジュール書き込み順・Fable図の判断分岐等の追加レビュー22件（2026-11-19）

- 22件すべてを現行コードで有効と確認して対応。監査・Moonshot・共有目次・Fable 5.2はRed／Greenで修正し、ガイドは文書修正、テスト強化はテストのみのコミットとした。
- 監査: カード走査（`for (var i = 0; …)`）は、カードの束縛・payloadの読取・`mermaid.render`が全反復で実行される場合だけ認定する。`if (i === 0)`等の添字条件、`&&`・`||`・三項演算子、括弧なしの`if`、`else`ブロック、反復固有の値の`continue`は未解決。ガードの条件にメンバー・添字参照（`state.ready`）を含む場合と、条件の変数がループ外の関数内で書き換えられる場合も、反復ごとに変わり得るため未解決（完了後の確認で検出し、Red 1件を追加）。全カード共通のフラグ（`!mermaidReady`）と、選択済みscript・カード内に実在する要素のnullガード（`!host || !srcEl`）は維持し、Fable原本は引き続き認定される（判定を無効化するとFableの10図が未解決になることで感度を確認）。同期実行されるclassicの読取は非asyncのモジュールの書き込みより先に終わるため認定し、コールバック内・`await`後の読取とasyncモジュールは未解決。既存のテンプレートキー書き込みテストは、書き込みが先行し得るasyncモジュールへ変更して意図を維持。`script[type=text/plain]`（引用符なし）と引用符の不一致を拒否、直接の`document.querySelector`はカード解析後の実行を要求、`obj.if(`を制御構文の頭としない、`type`・`setAttribute('type')`等のscript種別の書き込みを構造的編集とする。`references/source-parity-audit.md`に終了コード1の2原因（内容の欠落・レンダラー解析の未解決）と対処を明記。Red 7件と既存1件の期待値更新。`.claude/rules/tdd-mandatory-cycle.md`とSKILL.mdの終了コードの注記も2原因へ揃えた。
- Moonshot: 標準inputの先読み（`_STD_INPUT_AHEAD`）がタグ属性内の`input`に一致し、batch行のoutputを標準outputとして拾っていた。完結したタグを丸ごと読み飛ばす分岐へ変更。完全なペアの回帰2件と後戻りの時間上限1件を追加し、既存のbatch行テストは維持。
- 共有目次（DrawerTocObserver）: resize時にメニューのフォーカスを記録し、`update()`で選択を確定した後に現在のセクションの目次リンク（なければ先頭）へ移す。目次内のフォーカスは動かさない。解除後のTab keydownが既定動作を止めないことを解除テストで確認。
- Fable 5.2: 図2はFable・ハイブリッド構成もevalsに合格した場合だけ「そのまま運用」へ進み、不合格は選定へ戻る。図8は継続の希望ではなく明示的な運用方針がある場合だけフォールバックし、未決定なら拒否のまま終端。概要は「フォールバックを明示的に有効にした場合に限り」と限定。図9とトラブル表は、追記のみ（今後の予防）と、既に無効なブロックの復旧（生成時のプレフィックスへ戻すか新しい会話）を区別。疎通確認は200に加え`stop_reason`が`end_turn`で`model`が要求モデルであることを確認。drop_blockの例は既存リクエストへ統合する`thinking`フィールドだけを示す。RATESは公式の倍率（5分書込1.25倍・1時間書込2倍・読取0.025倍、Batch・fastに重ねて適用）からbatch（$0.10／$5／$8）とfast（$0.40／$20／$32）のキャッシュ単価を追加し、Global API価格と明記、単価未設定モードの拒否は維持。モバイルの目次ボタンはTablerが読めなくてもページ内CSSで☰を描く（補正契約に1規則追加）。原本HTML／Markdown・JSX・source／structure／correction契約を同期。変更した2コードブロックのトークンは、同じブロック内の同一構文に対するhighlight.js 11.12.0の既存トークンを踏襲（SRI一致のビルドの実行は許可されなかった）。
- カバレッジ: 目次テストの遅い区間を実測（全ページ内リンクごとの属性セレクター検索が1.5秒）し、収集済みIDのSetで照合。カバレッジ計測下で3.3秒→1.7秒。
- registry: Homeの日付テストでは`addedAt`を固定定数`PRICING_PUBLICATION_DATE`と比較し、価格スナップショットの`generated_at`は`YYYY-MM-DD`形式のみ検証する。価格公開日を変更するときは、この定数とHomeの`addedAt`を同時に更新する。
- ガイド: Roboticsは`run_task`でSTOP以外の終了理由（MAX_TOKENS等）を、本文の返却・呼び出しの実行・履歴追加の前に中断。Carbonは呼び出しごとの承認ゲートでデータ削除と外部送信を可逆性によらず常に承認対象とする。Hydrogenは出力の上限をコンテキスト枠から最初の入力トークン数を引いた残りとし、残りがなければコンテキスト上限のエラーにする。
- 検証: 監査151件（形式115・照合36）、Fable以外の61原本で原本側監査出力が修正前と同一（Fableは内容変更のため差分、未解決0）、FableのHTML原本監査exit 0、Fable対象98件、全体Vitest241 files／3098 tests（`--maxWorkers=1 --testTimeout=30000`）、型検査、変更パスのBiome、pytest159件＋39 subtests、FableとCarbonの図解析（29図）、Robotics・HydrogenのPythonコード例の構文解析、Fableの費用例の実行（1.63／3.26）が成功。Markdown lintは変更前後で同一（Fable既存34件・Robotics既存8件、他0件）。CIと同じ既定設定の`bun run test:coverage`もexit 0（全行96.71%）。ビルドは今回未実行（最後の成功は2026-11-14）。

## 添字走査の所属時点・JS MIME・選択変更編集・Fable例の拒否既定等のレビュー27件（2026-11-19）

- 27件のうち26件を有効と確認して対応。監査・Moonshot・Fable・共有目次はRed／Greenで修正し、ガイドは文書修正としてコミットした。
- 監査: `querySelectorAll`の静的リストは初期化時点の文書だけを含むため、classic scriptの初期化より後に解析されるカードは添字走査で認定しない（先行するカードは認定を継続）。classic scriptの判定をHTML標準のJavaScript MIME type（`application/x-javascript`等）へ拡張。選択中のscriptの削除・置換やカード要素の`innerHTML`・`prepend`等、選択されるscriptを変え得る編集はtextContent読取を未解決とする（描画先の差し替えと末尾追加は認定を維持）。`mermaid.render`の先頭2引数のスプレッドは未解決。CLIは未解決の解析を内容の欠落と分けて案内する。初期化順テストのアロー関数をブロック本体へ直し、対照を追加。Red 5件を追加。
- Moonshot: cached価格探索の通常文字分岐がインラインタグの開始を読めたため、N/Aと連続タグで指数的に後戻りしていた（タグ24個で28秒）。通常文字分岐からインラインタグの開始を除外。回帰1件を追加。
- Fable 5.2: agent_loopはmax_tokensで履歴へ追加する前に返し、checkpointを直前の完了バッチに保つ。computerとbrowserの失敗をツールセット別に追跡。handle_responseは拒否を既定とし、ハンドラー外で承認した移行先だけ再試行。sweepはend_turnかつ判定関数が受理した応答だけを合格にする。usd／estimate_usdはキャッシュ件数のnullを0とする。原本HTML／Markdown・JSX・source／structure契約・highlight.jsトークンを同期（トークンは原本のSRIと一致するhighlight.js 11.12.0で再生成し、変更前の4ブロックで往復一致を確認）。例のPythonは`-E`で実行。全ページ内フラグメントリンクの解決を検証し、確認日は形式だけを検証。
- 共有目次（DrawerTocObserver）: メニューにフォーカスがある状態でデスクトップ幅へ広げると、非表示のメニューから先頭の目次リンクへ移す。unmount時にメニューのaria状態を閉へ戻す（強化した解除テストで検出）。
- ガイド: Carbonは金銭操作を常に呼び出しごとの承認対象にし、64K未満のストリーミングは通常のストリーミングAPI、バックグラウンドのin_progress／queuedはポーリング、表示は思考でないtextだけ、再開時のusageは累積値として置き換え。Hydrogenはhopごとのinteraction IDとテキストを永続化して復旧。DecisionsはPython 3.11以上を両環境の前提に追加。Roboticsは動作数をタスク状態に保持、座標変換の例外をuncertainとして記録し残りをskipped、ハートビートの送信をtry内へ移動。
- スキップ: `web-next/package.json`のNext.js 16.4.5→16.4.2の差し戻しは、ユーザーの意図的な依存更新コミット（`5bd50c0c`）を戻す依存変更のため、確認待ちとして実施しない。
- 検証: 監査144件（形式108・照合36）、archiveのHTML原本62件で原本側監査出力が修正前と同一、FableのHTML原本監査exit 0、Fable対象89件、全体Vitest240 files／3088 tests（`--maxWorkers=1 --testTimeout=30000`）、型検査、変更パスのBiome、pytest156件＋39 subtests、RoboticsのPythonコード例の構文解析が成功。ビルドは今回未実行（最後の成功は2026-11-14）。

## 読取scriptの特定・エスケープ識別子・名前空間付き振り分け等のレビュー15件（2026-11-18 再追加）

- 15件のうち14件を有効と確認して対応（未コミット）。監査・Moonshot・FableはRed／Greenで修正した。
- 監査: payloadの読取時点は、`querySelector`を含む全scriptではなく、読取位置を含むscriptの文書位置で判定する（payloadより前の無関係なqueryで修正前はstatus 1）。`\u0073rc`のようなエスケープ識別子は文字列照合の束縛解析で同一性を確定できないため未解決とする（修正前は書き込みを見逃してstatus 0）。template内の要素は文書セレクターの一意性に数えず、template要素自体は残す。Red 3件を追加。
- Moonshot: cache-hitラベル末尾のinputが後戻りで外れ、cache-hit価格を標準入力として拾っていた。inputが続く場合は必ずラベルに含める。cache-hitのみのフィクスチャ2件を追加し、fallbackのペアを維持することを確認。
- Fable 5.2: agent_loopのツール振り分けを、ツールセットのメンバーは`(toolset_name, name)`、通常のカスタムツールは`name`のままにした（browser／computerの同名ツールを区別）。原本HTML／Markdown・JSX・source／structure契約・highlight.jsトークン（152件）を同期。
- ガイド: CarbonはMAX_TOKENSで`continuation_token`がある場合に蓄積を保持して上限を引き上げ再開、ステートレスの切断時は中断hopの最新usageを保持（なければ不明と記録）、試算の`tool_use_prompt_token_count`は検索グラウンディング分を区別できないため含めたまま上振れ見積りと明記。Hydrogenはポーリング前にinteraction idを保存して再開・取り消しに使い、mediumは別途の評価で基準を満たす場合だけ選ぶ。DecisionsはStep 9用にADKの別環境を作る手順を追加。Roboticsは非常停止時に実行済みの結果と残りのskippedを履歴へ残し、画像由来のmoveは1ターン1回として新しい観測で再計画させる。
- スキップ: `bun audit`のCI失敗（picomatch ≤4.0.7、vitest／tinyglobby経由の推移的依存）は依存変更のため引き続きユーザー確認待ち。
- 検証: 監査135件（形式99・照合36）、archive／legacyのHTML原本66件で原本側監査出力が修正前（HEAD `a81266a6`）と同一、FableのHTML原本監査exit 0、Fable対象82件、全体Vitest240 files／3082 tests、型検査、Biome658 files、pytest152件＋39 subtests、4ガイドのPythonコード例の構文解析とMermaid33図の解析、Robotics（同一ターン2回目のmoveのskip・非常停止時の履歴）とDecisionsガードのモック実行が成功。Markdown lintは変更前後で同一（Robotics既存8件・Decisions既存1件、他0件）。ビルドは今回未実行（最後の成功は2026-11-14）。

## template内script・payload読取時点・toolset_name・auth key等のレビュー16件（2026-11-18 追加）

- 16件のうち15件を有効と確認して対応（未コミット）。監査・Moonshot・FableはRed／Greenで修正した。
- 監査: `<template>`の中身は実行されないため、内部のscriptをrenderer対象から除外する（同じカードを選ぶtemplate内rendererで修正前はstatus 1）。classic scriptはパース中に実行されるため、DOMを読むclassic scriptがカードのpayloadより前にある場合は未解決とする。payloadの後に置いた同等のrendererとmodule scriptは有効なまま。Red 2件を追加。
- Moonshot: cachedの価格がN/Aのとき、cached価格の探索が後続の標準`input`ラベルと価格を飲み込み、入力がfallbackへ落ちていた。cached価格の探索は`input`ラベルを越えず、価格なしのcachedはラベルだけを読み飛ばす（価格が続く場合は使えない）。`cache-hit input`は後続のinputまでラベルとして読む。混成ケースを既存フィクスチャの隣に追加。
- Fable 5.2: 6.4のagent_loop例でツールセットのメンバーへの結果に`toolset_name`を返し（公式要件）、同じターンで先行するcomputer操作が失敗したら後続のcomputer操作を実行せず`Not executed: an earlier computer action in this turn failed`のエラー結果を返す。独立したカスタムツールと成功したバッチは従来どおり。原本HTML／Markdown・JSX・source／structure契約（highlight.js11.12.0のトークンを再生成。修正前コードで既存123トークンと一致することを確認）を同期。
- ガイド: Carbonは候補なしでもusageを先に記録し、ツール結果の送り方を`store`で分け（`store=False`は元の入力・modelのsteps・function_resultを再送）、`continuation_token`の手動継続は`automatic_continuation=False`の自前ループに限定、最初のチェックポイント前の切断は出力を破棄してトークンなしで再送。Hydrogenは`prefix_mismatch_behavior`をPython `google-genai`で確認済みとして案内せず、新規履歴へのリセットを推奨。Decisionsは拒否もADKの`Event`（`event.content`）で返し、`other`が末尾に来るとの記述を削除。Roboticsは標準APIキーのauth keyへの移行（制限付き標準キーも2026年9月以降は不可）、正規化画像座標を校正済み`image_to_base`で基座標mmへ変換してから境界検査・実行、映像送信間隔をセッション全体で共有、ターン待機のタイムアウト／キャンセル時はゲートを離す前にセッションを使用不可にする。
- スキップ: `bun audit`のCI失敗（picomatch ≤4.0.7、vitest／tinyglobby経由の推移的依存）は依存変更のため引き続きユーザー確認待ち。
- 検証: 監査132件（形式96・照合36）、archive／legacyのHTML原本66件で原本側監査出力が修正前（HEAD `a81266a6`）と同一、FableのHTML原本監査exit 0、Fable対象81件、全体Vitest240 files／3081 tests、型検査、Biome658 files、pytest150件＋39 subtests、4ガイドのPythonコード例の構文解析とMermaid33図の解析、Roboticsの`run_task`（校正外の拒否・範囲外の拒否・変換後の実行）とハートビート（共有間隔・タイムアウト／キャンセル後の送信拒否）、Decisionsガードのモック実行が成功。Markdown lintは変更前後で同一（Robotics既存8件・Decisions既存1件、他0件）。ビルドは今回未実行（最後の成功は2026-11-14）。

## ラベル文脈・dedent組込み遮蔽・ツール結果の独立コピー等のレビュー15件（2026-11-18）

- 15件のうち14件を有効と確認して対応。監査とFableはRed／Greenで修正した。
- 監査（Red `2701e7ca` → Green `b5d2dbb2`）: ラベル直後の`{}`を`:`の後としてオブジェクト式に分類し、後続の`/"/`を除算と見なして引用符がrender呼び出しを隠していた（`outer: {} /"/…`で修正前はstatus 0）。`:`の後の`{`は文ブロックとオブジェクト式を区別できないため不確実とする。正規dedent helperは自由参照の`isFinite`・`Infinity`をhelper外で宣言・代入・引数束縛されると別の値を読むため、helper外に同名の出現があれば未解決とする。祖先`<pre>`の判定は属性値やコメント内の`<pre>`風文字列を数えず、コメントと引用属性付きタグを一単位で読む実タグだけで深さを数える。
- Fable 5.2（Red `2cd94372` → Green `a1e5785e`）: agent_loop例で`run_tool`の戻り値をそのまま履歴へ保存していたため、ツールが共有オブジェクトを返して後で変更すると前のtool_resultまで書き換わった。戻り値を`copy.deepcopy`してから保存する（文字列は同一のまま）。原本HTML／Markdown・JSX・source／structure契約を同期。
- ガイド（`f55abc6a`）: CarbonはInteractionsの非ストリーミング／ストリーミング両方に`requires_action`の承認ゲート経路を追加し、ストリームのusageはhop内の最新累積値を保持してhopごとの最終値を合算、`store=False`の切断は元の入力にチェックポイントの`continuation_token`を付けて再送しチェックポイント以降の出力を破棄する。Hydrogenは自動継続で`interactions.create`の統合済み結果を使う分岐を追加し、誠実性評価を公式ブログ記載の94%へ訂正。Decisionsは最初のawait前にメッセージのスナップショットを作り判定と実行に同じものを渡す。Roboticsは`move`の単位・軸・原点を宣言へ記述し、MAX_STEPS到達時は実行済み結果と残りのskippedを履歴へ残して中断、ハートビートは全送信者共有のターンゲートを取得してから送る。Carbon・Hydrogenの記述はGemini API Long Decode公式ページとHydrogen公式ブログで確認。
- スキップ: structure-contract.jsonのS26行は原本の列ずれを意図的に保存した原本固定契約で、テストの`sourceCells`が訂正行だけを旧位置へ戻して照合する設計。描画は既に内容が空・取得状況・URLの順で、列対応テストも成功している。S26だけ契約を書き換えると他21行と不整合になり照合が壊れるため変更しない。
- `bun audit`のCI失敗（picomatch ≤4.0.7、vitest／tinyglobby経由の推移的依存）は依存変更のためユーザー確認待ち。
- 検証: 監査130件、全62件のHTML原本で原本側監査出力が修正前（HEAD `7e4b9187`）と同一、FableのHTML原本監査exit 0、Fable対象80件、全体Vitest240 files／3080 tests、型検査、変更ファイルのBiome、pytest150件＋39 subtests、4ガイドのPythonコード例の構文解析、Roboticsの`run_task`上限時の履歴（実行5件＋skipped5件）のモック実行、Carbon・Hydrogen・Roboticsの全図解析が成功。Markdown lintは変更前後で同一（Robotics既存8件・Decisions既存1件、他0件）。ビルドは今回未実行（最後の成功は2026-11-14）。

## ループ添字・ASI・batch output・ガイド例等のレビュー14件（2026-11-17）

- 14件すべてを現行コードで有効と確認して対応。監査とMoonshotは修正前の誤認定・誤抽出を実測してからRed／Greenで修正した。
- 監査（Red `dcac7134` → Green `c850e0b4`）: カードのforループ本体で添字へ書き込む2枚カードの3例（`i++`・`i += 1`・`i = cards.length`）が修正前はstatus 0。本体内の添字書き込みを未解決とする。dedentの比較で`return`直後の改行が空白に畳まれ、ASIで`undefined`を返す別関数を正規と認定していた。改行は`return`・`throw`・`break`・`continue`・`yield`・`async`の直後と`++`／`--`の直前でのみ区別して保持する。最初に「`;{}`以外の後の改行をすべて保持」としたところFable原本のメソッドチェーン改行で認定が外れたため、ASIに影響する位置へ絞り、チェーン改行を認める正例を追加した。
- Moonshot（Red `713d8e43` → Green `cf9c24c0`）: `batch  output`・改行とタブ・`<span>batch</span> output`・`batch<br> output`・`cached  output`の5例で修正前はbatch等の価格を標準outputとして取得。`batch|cached`＋空白／インラインタグ＋`output`を一塊で読み飛ばす探索ギャップに変更し、後続の標準output $16.50と入力$3.25の組とscraped出自を検証。
- ガイド（`44ea0cb9`）: Robotics 2.5は関数呼び出し単位で15回の上限を各実行前に確認し、拒否・失敗後の同一応答内の呼び出しは実行せず`skipped`結果を順序どおり返す。最新観測は`Part.from_bytes`のJPEG画像パートで次ターンへ渡し、実行器は構造化結果と画像を分けて返す契約へ変更。Carbonは非ストリーミングRESTの32,768トークン分岐とCONTINUATIONでの継続リクエスト（SDKは自動継続の場合あり）を図に追加。HydrogenはSTOP以外の終了と空本文を拒否し、最終更新日をISO形式で見出し直下へ移動（日付は維持）。Decisionsは`decide`のimportを追加し、ブロック時は`types.Content`を返す。READMEのネイティブ前提条件にjqを追加。GEMINI.mdのビルド記録を11月14日の成功・11月15日の失敗へ訂正。
- 検証: 監査119件（形式83・照合36）、全62件のHTML原本で原本側監査結果が修正前（HEAD `fef5b787`）と同一、FableのHTML原本監査exit 0、pytest150件＋39 subtests、4ガイドのPythonコード例の構文解析、Roboticsの`run_task`（拒否・失敗後の停止、画像パート、1応答10呼び出し×2での15回停止）とDecisionsガードのモック実行、CarbonとRoboticsの18図解析が成功。Markdown lintは変更前後で同一（Robotics既存8件・Decisions既存1件、他0件）。web-nextは無変更のため全体Vitest・型・Biome・ビルドは再実行していない（直前の全体実測は240 files／3077 tests、ビルドの最後の成功は2026-11-14）。

## 隠れたrenderer・別名の初期化位置・ガイド例・料金範囲のレビュー14件（2026-11-16）

- 13件を有効と確認して対応し、1件をスキップ。監査とMoonshotは修正前の誤認定・誤抽出を実測してからRed／Greenで修正した。
- 監査（Red `508c453a` → Green `7e5ef1af`）: スラッシュ分類が不確実で、関数宣言後の正規表現内の引用符が`mermaid.render`を隠す3例で、修正前はstatus 0。原本に`mermaid.render`があり分類が不確実なスコープは保持して未解決とする。束縛は初期化位置を持ち、別名の初期化子内の参照はその位置で解決する（外側`#other`のscriptを内側`#chart`で認定していた誤りを解消）。入れ子の`let`／`const`はシャドーイングとして扱い、同一ブロックの再宣言と入れ子の`var`は引き続き未解決とする。
- Moonshot（Red `d7227042` → Green `c868f02d`）: `cached`と`input`の間のインラインHTMLを読み飛ばし、$0.25を標準入力単価にしない。標準outputは`batch`・`cached`・`input`のラベルを越えて探さず、`batch output`も標準outputとして扱わない。fixture4例を追加。
- ガイド: Robotics 2.5は画素座標の範囲制限、不正な点の破棄、宣言外ツールの拒否、実行直前の非常停止の再確認（物理インターロックは別に維持）、古い完了通知の消去と実送信時刻基準の1 FPS制御、Hugging Faceの利用条件と認証手順を追加（`8ed35843`）。Decisionsのガードレール例はfunction_responseを持つuserターンを飛ばす（`38cb4be1`）。Carbonはlong decodeにv1beta1と`max_output_tokens`のセグメント上限超過が必要で、自動継続は現行SDKで既定有効と訂正。料金表をグローバル標準料金と明記し、Priority PayGo・リージョン別料金の確認を促す（`ab2ed0ad`）。
- スキップ: Carbonの`prefix_mismatch_behavior="DROP"`は公式のGet started with Gemini 4ページに記載があるため削除しない。料金ページは取得できず、Priority PayGo等の具体額は未確認のため記載していない。
- 検証: 監査113件、全62件のHTML原本で原本側監査結果が修正前（`508c453a`）と同一、FableのHTML原本監査exit 0、pytest145件＋39 subtests、3ガイドのPythonコード例13件の構文解析、Roboticsの補助関数のモック実行、Carbonの9図解析とMarkdown lint 0件が成功。Roboticsの既存lint8件とDecisionsの既存MD025 1件は変更前後で同一。web-nextは無変更のため全体Vitest・型・Biome・ビルドは再実行していない（直前の全体実測は240 files／3077 tests、ビルドの最後の成功は2026-11-14）。

## src分割代入・遅延実行・dedent束縛・承認ゲート等のレビュー7件（2026-11-16）

- 7件すべて現行コードで有効と確認して対応。監査の誤認定15件を修正前のstatus 0として個別に実測（関数内に閉じたdedent宣言のケースは追加で修正前0を確認）し、2回帰テストへまとめた（Red `8bfe080d` → Green `272714ac`）。完了前の再点検で、別ブロックの`var src`再宣言が修正後もstatus 0となる穴を見つけ、入れ子ブロックの再宣言も書き込みとして扱った（Red `e09b52c8` → Green `10755f9e`）。
- 監査は`[src] = …`・`({src} = o)`・`({key: src} = o)`・`for (src of …)`の分割代入／ループ先頭をsrcへの書き込みとして扱う。`items[0] = src`のメンバー代入とプロパティ（`img.src`）は区別する。
- render がコールバック内で遅延実行される場合、文書上は後ろの書き込みが先に走りうる。src・別名・カード参照への書き込み、同じブロックでの再宣言、scriptのtextContentへの書き込みと別名コピーは、render より前だけでなくスコープ全体で検出し、初期化子以外は未解決とする。
- `dedent(...)`は、正規のhelper宣言がただ1つで、2つ目の（巻き上げで勝つ）宣言・代入・分割代入・引数や内側の変数による遮蔽がなく、宣言のブロックが全呼び出しを包含する場合だけ認定する。
- 混在呼び出しfixtureへ一致するsrc初期化子を追加し、`if (suffixFree) return null;`を一時削除すると失敗することを確認（`c55328f4`）。
- Moonshotのcached input分岐の価格探索も`output`ラベルを越えない。N/A入力でbatch価格を入力単価として公開していた2例を既存のfallbackペア回帰へ追加（Red `e93a1efe` → Green `9e07cfe6`）。
- Fable 5.2の操作テストは、unmount後に切り離されたcheckboxへ`checked = true`と明示的なchangeを送る。共有DrawerTocObserverのchange解除を一時的に外すと2テストが失敗することを確認（`76e365e0`）。目次はrole `list`・名前「目次」で取得（`deffa248`）。
- Carbon 12.2はタスク単位のリスク判定を残し、ツール呼び出しごとの承認ゲート（不可逆・外部コンテンツ由来・範囲外なら人間が承認）を通してから実行し、ログ後に次の呼び出しへ戻るループへ変更（`ec1be6b7`）。
- 検証: 監査111件、全62件のHTML原本で原本側監査結果が修正前と同一（レンダラー解析を経由するのはFable 5.2原本のみ。rendererSuffixを一時的に無効化するとFableだけが未解決10件へ変化することで比較の感度を確認）、FableのHTML原本監査exit 0、pytest143件＋39 subtests、Fable対象69件、全体Vitest240 files／3077 tests、型検査、Biome657 files、Carbonの9図解析とMarkdown lintが成功。ビルドは今回未実行（最後の成功は2026-11-14）。

## 文書全体の選択・script本文更新・Cyber Permissive料金のレビュー3件（2026-11-15）

- 3件すべて現行コードで有効と確認して修正。監査2回帰テストで修正前失敗を実測。本セッションではコミットを作成しない。
- document.querySelectorの一意性はcardsだけで数えず、文書全体の開始タグから確認。scriptやtextarea等の不透明要素自身の属性も保持し、内容の偽タグは数えない。先行する非カードが同じID／classに一致する場合は未解決とし、単一の正しいカードは維持。
- scriptElementの宣言が正しくても、選択したscriptの現在のtextContentが同じとは認定しない。代入・複合代入・更新演算と、既知の別名／DOMクエリー経由の書き込みは未解決として停止。書き込み位置の可視範囲で別名を調べ、条件ブロック内の別名にも対応。変更なしの読み取りとFable原本の正常な描画経路は維持。
- Carbonの通常モデルの導入価格$2／$10・標準価格$4／$20を保持し、gemini-4-carbon-cyber-permissiveは11月も割引なしの入力$4・キャッシュ入力$0.20・出力$20として別行へ分離。公式Agent Platform料金表のグローバル標準料金と割引対象外の注記を確認し、出典を追加。
- 検証: 監査109件、FableのHTML原本監査exit 0、CarbonのMarkdown lint・通常料金の維持とCyber Permissive行の照合、変更管理文書のMarkdown lint、差分検査が成功。web-next・scraperの実装は無変更のため全体テスト・型・Biome・pytest・ビルドは再実行していない。直前の全体実測は240 files／3077 tests、pytest141件＋39 subtests。ビルドの最後の成功は11月14日、11月15日の初回・再試行は権限制限で失敗。

## 初期化実行順序・子カードscript・再開記録・品質判定のレビュー5件（2026-11-15）

- 5件すべて現行コードで有効と確認して修正。監査2回帰テストとMoonshotの価格途中で走査を止める回帰テストで修正前失敗を実測。本セッションではコミットを作成しない。
- srcの宣言位置・波括弧の可視範囲だけでなく、通常の文境界からの初期化と、rendererを囲む関数の起動順序を確認。既存CLASSDEFSの検証を共通化してsrcとカード参照の初期化にも適用し、条件付き初期化・初期化前の直接／別名呼び出しは未解決とする。直前の通常初期化・同じ関数内の初期化・同じ条件ブロック内の初期化は維持。
- 実行時のfirstScript／firstPlainは子カードを含むcard.contentの子孫順で照合。ownedContentによる最寄りカードへのpayload所有判定は維持。親より先に子のscriptを選ぶ場合を拒否し、親のscriptが先なら親の対応を認定する。
- 現在地・再開プロンプトの現在の実装checkpointを4a02de85へ統一し、そのcheckpointまでの修正がコミット済みであることを明記。f73087cfと当時の未コミット状態は日付付きの過去記録に限定。
- Carbonはhighの結果が品質要件を満たすかを先に判定し、不合格は分割／別モデルへ送る。品質を満たした場合の既存のコスト・遅延判定は保持。Moonshotのcached input価格は全digit／period列を消費した後の境界を要求し、価格途中までのバックトラックを拒否。標準入力／outputとscraped provenanceの既存fixtureを保持。
- 検証: 監査107件、pytest141件＋39 subtests、FableのHTML原本監査exit 0、Mermaid24図解析と品質分岐の検証、変更Markdown lint、差分検査が成功。web-nextの実装は無変更のため全体テスト・型・Biome・ビルドは再実行していない。直前のフロント全体実測は240 files／3077 tests。ビルドの最後の成功は11月14日、11月15日の初回・再試行は権限制限で失敗。

## src束縛・PDF上限・キャッシュ価格・pause_turnの追加レビュー5件（2026-11-15）

- 5件すべて現行コードで有効と確認して修正。監査・Moonshot・Fableの回帰テストで修正前失敗を確認。実装・原本・契約・PDF修正（178eab05／ce867b89／8e55869a／4a02de85）および検証記録の同期をカテゴリ別にコミット済み。
- 監査はsrcの宣言の可視範囲と初期化を確認し、関数／arrow引数の遮蔽・未定義・未知の初期化・再代入を未解決とする。payloadと一致するリテラルや、選択カードのscriptのtextContentへの対応を検証し、接尾辞なしでも検証済み初期化を認定する。Fable原本のカード走査・既知のdedent本文を限定的に扱い、任意の関数は実行しない。既存fixtureの暗黙srcは明示的に一致する初期化へ変更し、元のCLASSDEFS・構文等の検証を維持。
- Moonshotはcached inputのラベルと金額を読み飛ばし、標準入力とoutputを選択。Kimi K3の段落／兄弟ddで(3.25, 16.50)・success・scraped provenanceを検証し、他レコード境界・outputのみの場合のfallbackを維持。
- Fableのpause_turnはcheckpointが指定された場合、既に追加した応答込みのmessagesを保存してからcontinueする。次のAPI失敗後に同じ履歴で再開でき、checkpointなしの従来動作も保持。HTML／Markdown原本・JSX・全文／構文トークン／構造契約へ同期。
- DecisionsはインラインPDFを1リクエスト50 MBに訂正し、大きいPDFはFiles APIへ案内。その他のインライン内容の100 MB上限は維持し、公式Files API資料と照合。
- 検証: 全体Vitest240 files／3077 tests、監査105件、Fable対象77件、pytest140件＋39 subtests、型・Biome657 files、HTML原本監査exit 0が成功。Decisionsの既存Markdown lint1件と保存Fable Markdownの既存34件は不変。ビルドは既知のTurbopackローカルポート権限制限があるため今回は再実行していない。最後の成功は11月14日、11月15日の初回・再試行は失敗。実APIは呼び出していない。

## コメントのみのcode・ビルド記録・返金・共有設定のレビュー4件（2026-11-15）

- 3件を現行コードで有効と確認して修正。監査ロジックの指摘1件はスキップ: materializePlainTextCardsがコメントを先に除去するため、コメントだけのcodeは既に空として扱われ、原本payloadが復元される。表示payloadのない移行先が拒否される既存動作を、通常コメント・偽codeを含むコメント・複数コメントの回帰1テストで固定。実装変更は不要。
- 現在地・再開プロンプト・AGENTSのビルド記録へ、2026-11-15のTurbopackローカルポート権限制限による失敗と、制限外での再試行失敗を反映。最後の成功は2026-11-14の115静的ページ生成として保持。当該セッション内ではビルドを再実行していない。
- Decisionsの閾値例を操作種別を受け取るdecide_operationへ変更し、refundはnoul・confidenceに関係なくneeds_reviewとする。他の操作のauto_approve／auto_reject／needs_reviewは従来の閾値動作を維持。有料枠の改善利用を一律否定せず、Contributor Tier・共有オプトインなどの条件差と機密送信前の規約／共有設定確認を公式資料へのリンク付きで説明。
- 検証: 監査104件、FableのHTML原本監査exit 0、返金／非返金63ケース、ビルド要約の整合、変更管理文書のMarkdown lint、差分検査が成功。Decisionsの既存MD025 1件は不変。web-next・scraper・監査の実装は無変更のため、全体テスト・型・Biome・pytest・ビルドは再実行していない。コミットは作成しない。

## 図ソース・テンプレート補間・ガイド例の追加レビュー7件（2026-11-15）

- 7件すべて現行コードで有効と確認して最小修正。スキップなし。監査の追加3テストで修正前失敗を実測。既存fixtureで無関係な文字列をrenderするケースを正常とした期待値は、今回指定されたリテラル照合の仕様に合わせて拒否側へ移した。引用されたrenderの説明文字列は引き続き実行呼び出しと区別する。コミットは作成しない。
- renderの文字列リテラルはエスケープを復号し、カードpayloadとの正規化一致を確認してからそのpayloadを実体化。接尾辞あり／なしの呼び出しが混在し、スコープ単位のセレクターではカードへの対応を特定できない場合は、すべて未解決とする。順序を逆にしたfixtureも検証。
- テンプレートの静的本文だけをマスクし、実行される補間は再帰的に走査して位置・入れ子・式内の文字列を保持。解決できない補間を含むスコープはrendererフィルターで捨てず、未解決として完了判定を止める。静的なテンプレート内のrender様文字列は発見対象にしない。
- Carbonの移行表とフローへfrequency_penalty・presence_penalty削除、candidate_count省略または1への調整を追加。既存samplingパラメータの確認を保持。HydrogenはMAX_TOKENS処理を維持し、STOPかつ有効なテキストcontentだけを履歴へ加工せず保存。SAFETYなど他の終了理由や空contentでは履歴を変更しない。バックグラウンド例は状態判定を変えず、全model_outputステップ内のtextを順序どおり連結。
- Decisionsの入力種別を保持し、共有inputと全質問のinstructions・criteriaを合わせて最大262,144トークンと明記。Googleの移行資料・Interactions APIのstep定義・Decisionsの上限定義と照合。
- 検証: 監査103件、FableのHTML原本監査exit 0、ガイド例の終了理由・履歴同一性・空content・複数model_outputのモック、Mermaid24図解析、Carbon／Hydrogen／管理文書のMarkdown lint、差分検査が成功。Decisionsの既存MD025 1件は不変。web-next・scraperの実装と依存・設定は無変更のため全体テスト・型・Biome・pytest・ビルドは再実行していない。直前の全体実測は240 files／3076 tests、pytest139件＋39 subtests。前回のビルドはTurbopackのローカルポート制限で失敗。実APIは呼び出していない。

## スキャナー・承認経路・入力検証などのレビュー12件（2026-11-15）

- 重複欄のHydrogen履歴例を含む12件すべてを現行コードで確認して修正。スキップなし。監査の既存fixtureを拡張し、MoonshotとFableの回帰テストを追加して修正前失敗を確認。コミットは作成しない。
- 監査はobject式の閉じ波括弧と文ブロックを区別し、不明なslash分類は未解決とする。除算中のCLASSDEFS再代入で空の初期値を認定しない。srcの書き込み検査を共有し、src + CLASSDEFSでもrender前の再代入・複合代入・前置更新を拒否する。宣言の初期化だけを除外し、既存のmodule別正常fixtureを維持。
- Carbonは不可逆操作の承認を実行前へ移動し、MAX_TOKENS時は本文を完了回答として表示せず警告。Hydrogenの2リクエストには代表ファイルを入力し、履歴例は候補なし／MAX_TOKENS時に履歴を保存しない。正常応答のcontent同一性・署名を保持。
- Decisionsは高リスクをconfidence判定前に人間レビューへ送り、テキスト専用guardrailで画像・音声・混在など評価できない入力を拒否。有料枠でも監視目的の保持があることと送信前の保持期間・組織要件確認を明記。decisions_client.pyとして保存する例と別pytestモジュールのimportを対応付ける。
- Moonshotは同一モデルの兄弟ddから両価格を抽出し、dt／dl境界による別レコードへの越境防止を維持。Fableのpause_turnは既に追記した応答履歴を加工せず再送し、他の非tool_use終了理由は従来どおり返す。HTML／Markdown原本・JSX・全文／構文トークン／構造契約を同期。
- 検証: 全体Vitest240 files／3076 tests、監査100件、Fable対象76件、pytest139件＋39 subtests、型検査・Biome657 files、HTML原本監査exit 0、ガイド例モック、Mermaid24図解析が成功。Carbon／HydrogenのMarkdown lint成功。Decisionsの既存MD025 1件と保存Fable Markdownの既存34件は変更前後同一。ビルドはTurbopackの補助プロセスがローカルポートを開く際のOperation not permittedで失敗し、制限外の再実行でも同じ。実APIは呼び出していない。

## 初期化順序・別名ソース・不透明要素・履歴の追加レビュー4件（2026-11-15）

- 当時の実装checkpointはf73087cfで、この追加レビュー4件の修正は当時未コミットだった。現在の実装checkpointは現在地と再開プロンプトを参照。
- 4指摘とも現行コードで有効と確認。監査3契約とHydrogenの失敗時モックで修正前失敗を実測。コミットは作成しない。
- CLASSDEFSは宣言位置・包含関係に加え、rendererを囲む関数の参照と呼び出し元を確認。初期化前の直接／別名／間接呼び出し、条件付き初期化、解析範囲外の構文は未解決とする。図ソースの別名や書き換え済みsrcも、寄与を確定できなければ接尾辞なしとして認定しない。
- textarea・title・style・xmp・iframe・noembed・noframes・noscriptはscript収集とカード／空code探索の間は要素全体を退避し、後続の監査でも本文のタグ様文字列を解析しない。偽script・偽カード・偽codeが先行しても実際の兄弟payloadを保持する。
- Hydrogenのstepは一時履歴をcontentsへ渡し、生成成功後にユーザー入力と返却contentをまとめて保存。失敗時の履歴不変、同じ入力での再試行、重複なし、署名付きcontentの同一性、会話間の分離をモック確認。
- 検証: 監査100件、FableのHTML原本監査exit 0、Hydrogenのモック、変更Markdown4ファイルのlint、差分検査が成功。web-next・scraperの実装は無変更のため全体テスト・型・Biome・pytest・ビルドは再実行していない。直前の実測はweb240 files／3075 tests・pytest138件＋39 subtests。実APIは呼び出していない。

## テンプレート補間・空code・履歴例・費用例のレビュー4件（2026-11-15）

- 4指摘とも現行コードで有効と確認して修正。監査2契約と費用例の追加ケースで修正前失敗を確認。コミットは作成しない。
- 図ソース第2引数にあるテンプレート補間は、位置を保持した原文で検出して未解決とする。CLASSDEFSが非空でも基底図だけで合格しない。空codeの閉じタグ区切り前に空白・タブ・改行がある場合も兄弟payloadを復元し、移行先の空ブロックを拒否する。
- Hydrogenの履歴例はテキスト専用と明記し、toolsを空配列へ固定。2ターンのモックで返却contentの同一性と署名保持を確認。ツール実行ループを備える例としては扱わない。
- Fableのestimate_usdは集計キャッシュ書込から5分／1時間の内訳を引いた非負の未帰属分を5分単価で加算。内訳・読み出しの価格と、単価未定義モードの拒否を維持。HTML／Markdown原本・JSX・全文／トークン／要素ツリー契約を同期し、集計のみ・一部帰属・内訳超過・読み出し併用を実行検証。
- 検証: 監査97件、Fable対象3 files／75 tests、型・lint657 files、HTML原本監査exit 0、Hydrogenのモック・Markdown lintが成功。保存Markdownの既存lint34件は変更前後同一。フロント全体240 files／3075 testsも成功。ビルド・実API呼び出し・pytestは今回未実行。

## script境界・render引数・記録同期・構造化出力のレビュー11件（2026-11-15）

- 11指摘とも現行コードで確認して修正。監査4契約で修正前失敗を確認し、Fableは原本由来の段落／要素ツリー契約を先に訂正して既存2契約のRedを実測。コミットは作成しない。
- 独立scriptを明示的な文境界で結合し、末尾セミコロンなしのconst文字列が次のIIFEで継続される誤解析を防止。render引数を括弧・配列・オブジェクトの境界で分け、第2引数だけでCLASSDEFSを判定。括弧付き加算を評価し、未対応の寄与は未解決として停止。同名タグの比較は大小文字を正規化。
- AGENTSのテスト記録をCLAUDEの3075件／138件＋39 subtestsへ同期。当該レビュー時点ではビルド記録を2026-11-14の115静的ページ成功・以後未実行としていた。後続の11月15日レビュー12件でビルド失敗と再試行失敗を記録し、現在地・再開プロンプト・AGENTSも更新。
- Carbonはタイトル直下の最終更新日形式を統一し、監視・ログ・人間承認の有効化を試験運用より前へ移動。隣接する参照ラベル49箇所を空白だけで分離し、ラベルの順序・件数・表記を保持して既存Markdown lint47指摘を解消。
- HydrogenのtoolsプレースホルダーはGenerateContentConfig内へ移し、同ブロックにtypesのimportを追加。宣言を実際に有効化したモックでconfig経由の受け渡しと履歴・署名の保持を確認。
- Fableはstrictによるツール入力の検証と、output_config.formatによるJSON応答を区別。autoでrecord_reviewが呼ばれない通常応答を記録成功とせず、呼び出し元で確認・再要求することを説明。HTML／Markdown原本・JSX・段落全文／要素ツリー契約へ同期。
- 検証: 監査95件、Fable対象3 files／75 tests、型・lint657 files、HTML原本監査exit 0、全19図解析、Hydrogenのconfig例モック、Carbon／HydrogenのMarkdown lintが成功。保存Markdownの既存lint34件は不変。フロント全体240 files／3075 testsも成功。ビルド・実API呼び出しは未実行。

## タグ境界・変数スコープ・Carbon／Hydrogenのレビュー8件（2026-11-15）

- 8指摘とも現行コードで有効と確認。監査2契約を追加し、修正前失敗を実測。コミットは作成しない。
- カード境界は全タグを引用属性ごと消費してから同名タグの深さを更新。他タグのtitle内に開閉div様文字列があっても、兄弟text/plainの表示コードを保持する。
- CLASSDEFSはrenderごとの参照位置と宣言の包含関係を確認。パラメータ・arrow引数・catch等の追加参照や可視範囲外の宣言は、外側の初期値で認定せず未解決とする。対応範囲内の単純な外側リテラルと内側のrenderは維持。原本JavaScriptは実行しない。
- Carbonの認証調査例へ代表的な認証コードを渡し、調査対象が入力に含まれることをモック確認。移行表に全ターンの署名保持、並列兄弟への署名コピー禁止、履歴変更／prefill対策、Agent Platformの明示キャッシュ非対応と4,096トークン以上の静的prefixを追記。
- Carbonの費用関数はtool_use_prompt_token_countを入力単価で加算し、検索クエリ等の個別ツール料金を除くトークン料金だけの概算と明記。非ゼロのツール入力・キャッシュ・思考込みで導入価格$3.22／通常価格$6.44、欠落カウンターとツール入力のみも実行検証。
- Hydrogenのxhighも品質基準で判定し、不合格はCarbon／Argonへ委譲。MAX_TOKENSと候補なしは本文を採用せず例外とし、STOP時は従来どおり本文を出力することをモック確認。
- 検証: 監査91件、FableのHTML原本監査exit 0、Carbon／Hydrogenのコード例モック、全19図の解析、Hydrogenと変更管理文書のMarkdown lint、差分検査が成功。Carbonの参照ラベルlintは変更前後47件で同一、新規指摘なし。web-next・scraperは無変更のため全体テスト・型・Biome・pytestは再実行していない。直前の実測はweb240 files／3075 tests・pytest138件＋39 subtests。ビルド・実API呼び出しは未実行。

## 入れ子カード・文字列復号・提供条件・日付の追加レビュー7件（2026-11-14）

- 7指摘とも現行コードで確認し対応。監査2契約とHome日付契約で修正前の失敗を実測。コミットは作成しない。
- 監査は一致するラッパーの子カードも走査し、子の範囲を位置保持で隠してpayloadを最も近いカードへ対応付ける。元の位置への局所編集で親の変換が子の表示を上書きしない。コード／図の2子カード、親自身のpayloadも持つケースを検証。
- CLASSDEFSの16進・Unicode固定長／コードポイント・サロゲートペアを実行時文字へ復号。未対応・不正なエスケープはstrict復号で未解決とし、元のエスケープ表記での認定を拒否。
- HydrogenのAntigravity提供表をFree／Plus／Pro／Ultraへ訂正し、Orchestratorの個別プラン制限を区別。検索課金は検索クエリ単位・複数検索の可能性・Gemini 3以降の共有無料枠を説明。履歴圧縮はprefix変更とHTTP 400の関係、DROPまたは対応する履歴リセットを公式資料で確認して追記。
- Homeの両日付は最新ユーザー指示に従い、価格データgenerated_atの2026-11-13へ同期。registry契約・月次一覧も同日へ揃える。バックエンドの現在地・再開プロンプトは最新実測138件＋39 subtestsへ訂正し、コマンドは維持。
- 検証: 全体Vitest240 files／3075 tests、監査89件、型・lint657 files、FableのHTML原本監査exit 0、変更Markdownのlint、Hydrogenの図解析が成功。直前のレビューでpytest138件＋39 subtestsとFable75件も成功。ビルド・実API呼び出し・コミットは未実行。

## 監査・移行ガイド・価格境界・ツール例外のレビュー11コメント（2026-11-14）

- 11コメントを現行コードで確認し、すべて対応。Fableのツール例外に関する2コメントは同じ修正へ統合。監査3件・Moonshot1件・Fable1件の回帰テストを追加し、修正前失敗を実測。コミットは作成しない。
- 監査は未対応・動的なセレクターや未確定のrenderer対応をunresolvedMermaidSourcesへ記録し、接尾辞なしと区別。対応済みrendererの接尾辞なしは維持。通常タグを引用属性ごと消費して本物の最初の空codeへpayloadを挿入。CLASSDEFSに追加の代入があれば、初期値で認定せず未解決として停止。
- Hydrogenは非対応のfrequency_penalty／presence_penalty、candidate_count > 1、prefilled modelターンの除去を表・フロー・チェックリストへ反映。temperature／top_p／top_kの扱いは維持。出力見積りは思考と回答の合計を使い、会話ごとの履歴をstepへ渡して署名付きcontentを保持する。履歴分離と署名の同一性をモック検証し、全図を構文解析。
- 月次一覧のHome確認日をregistryの2026-11-14へ同期。Moonshotは閉じdd／dlと次のdtを越えないよう境界を追加し、別レコードの入出力を組み合わせずフォールバックを保持。
- Fableの通常のツール例外は対応するtool_resultへis_error:trueで変換し、成功・失敗を含む全バッチを保存してから続行。成功したターンの後に成功・失敗・成功が混在するバッチでもID・順序・完了結果を保持し、再開で重複実行しないことを検証。BaseExceptionによる中断・終了からの復旧は例の対象外と明記。HTML／Markdown・JSX・コード／トークン／要素ツリー契約へ同期。[公式のエラー結果仕様](https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls)とも照合。
- 検証: 全体Vitest240 files／3075 tests、監査87件、pytest138件＋39 subtests、Fable対象3 files／75 tests、typecheck、lint657 files、HTML原本監査exit 0が成功。保存Markdownの既存lint34件は不変。ビルド・実API呼び出しは未実行。

## 未解決の図・正規表現・データ保持・チェックポイントのレビュー4件（2026-11-14）

- 4指摘とも現行コードで有効と確認。監査は既存1契約を厳格化し、空の接尾辞と未解決の初期化子を区別する契約・正規表現内の引用符を扱う契約を追加。Fableは次のcall失敗時の履歴保持を実行する契約を追加。監査3件・Fable1件の修正前失敗を実測。
- CLASSDEFSは未使用・静的評価済み文字列・未解決を区別。未解決の図はunresolvedMermaidSourcesとしてJSON／通常出力へ記録し、元の図との照合が一致しても完了判定を止める。原本JavaScriptは実行しない。
- コードのマスクは文字列より前に正規表現リテラルを認識し、引用符・エスケープ・文字クラス・フラグを消費。除算との区別とソース位置の保持を回帰で検証。
- Hydrogenのデータ取り扱いはPaid Contributor Tierの改善利用と有料サービスの不正利用監視用保持を公式資料で確認し、機密データ送信前の保持方針・データ共有設定の確認を案内。
- Fableのagent_loopは完了したtool_resultバッチを追加するたび、次のAPI呼び出し前にcheckpointへ保存。ターン上限時の保存と例外は維持。次のcallが失敗しても履歴を取得でき、再開時にツールを重複実行しないことを検証。HTML／Markdown原本・JSX・対象コードの全文／構文色／要素ツリー契約へ同期。
- 検証: 全体Vitest240 files／3074 tests、監査84件、Fable対象3 files／74 tests、typecheck、lint657 files、HTML原本監査exit 0、管理文書・監査手順・HydrogenのMarkdown lintが成功。保存Markdownの既存lint34件は変更前後で同一、新規指摘なし。ビルド・実API呼び出し・コミットは未実行。

## カード境界・モデル選定・継続実行の追加レビュー5件（2026-11-14）

- 5指摘とも現行コードで有効と確認。監査2件とFableのチェックポイント1件の回帰テストを追加し、修正前の失敗を実測。コミットは作成しない。
- extractElementContentsは開始タグ・同名の入れ子タグとも引用属性を単位として読み、属性内のgreater-thanでカード境界を切らない。回帰はコード／図カードそれぞれで単一・二重引用符を検証。
- CLASSDEFSはクラシックスクリプトの共有スコープと各moduleのスコープを分離。静的なカードのID／クラス／タグセレクターからrendererを対応付け、2モジュールが異なる接尾辞を使う正常例と、同一・入れ替え接尾辞の拒否を検証。原本JavaScriptは実行しない。
- Hydrogenのモデル選定は必須機能を最初に確認。Long Decodeの図・本文・チェックリストは、バックグラウンド、フォアグラウンド／ステートレスのクライアント側継続、GenerateContentのSDK／REST継続を選べるよう公式資料に合わせて訂正。
- Fableのagent_loopは任意のcheckpoint辞書へ最後のtool_resultを含むmessagesを上限例外の前に保存し、同じ辞書で再開できる。max_turnsの既定値・例外を維持し、1ターン停止後の再開・ツール重複防止・0ターン上限を実行検証。HTML／Markdown原本・JSX・対象コードの全文／構文色／要素ツリー契約へ同期。
- 検証: 全体Vitest240 files／3073 tests、監査82件、対象3 files／73 tests、typecheck、lint657 files、HTML原本監査exit 0、Hydrogenの全図解析と必須機能ゲート確認、変更した管理文書とHydrogenのMarkdown lintが成功。保存Markdownの既存lint34件は変更前後で同一、新規指摘なし。ビルド・実API呼び出しは未実行。

## 原本監査・Hydrogen・Moonshot・Homeのレビュー8件（2026-11-14）

- 8指摘すべて現行コードで有効と確認して修正。既存の未コミット回帰テストを保持し、監査2件・Moonshot片側価格・Home日付の修正前失敗を実測。
- 監査はrender呼び出しの括弧の対応を追跡し、その引数だけでCLASSDEFSを判定。通常タグは引用属性も含めて消費し、属性内のscript様文字列をpayloadに選ばない。
- Moonshotはoutputラベル以降の金額を入力価格に使わず、片側抽出時はフォールバックの組を維持。Homeの公開日を2026-10-24へ復元し、確認日のみ2026-11-14へ更新。
- Hydrogen原稿はcompleted以外の終了を明示的に拒否し、テキスト専用例をoutput_textへ変更。共有1,048,576トークン枠内の2 hop例へ訂正し、継続入力課金を含めて計算。max_output_tokensは出力課金だけを抑え、総額を制限しないことを明記。
- 検証: 全体Vitest240 files／3072 tests、監査80件、pytest137件＋39 subtests、registry／ナビ関連3 files／49 tests、typecheck、lint657 files、変更Markdownのlint、Fable 5.2のHTML原本監査exit 0が成功。Hydrogen例の7状態経路とトークン・料金計算をモックで実行確認。ビルド・実API呼び出し・コミットは未実行。

## 原本監査・表示例・検証要約のレビュー5件（2026-11-14）

- 5指摘を現行コードで確認して修正。CLASSDEFSは完全な文字列リテラルの連結だけを抽出し、セミコロンとASIの改行終端に対応。継続する式の部分抽出を拒否する回帰フィクスチャを追加。
- 空のcode要素への差し込みはinventoryHtmlと引用符対応の属性パターンを共有。引用属性内の角括弧と選択payloadの全文を確認する回帰フィクスチャを追加。
- Dockerのdevステージにpython3と併せてjqを追加し、既存のインストール・cleanupを維持。Fable 5.2の非ストリーミング例はcall()完了後の進捗表示であることをコメントに明記し、HTML／Markdown・JSX・全文／構造契約へ同期。
- 現在の検証要約は記録済みの240 files／3071 tests・lint657 filesに同期し、過去の記録は保持。今回はテストランナーを実行せず、型チェック・対象ファイルのBiome・変更した管理文書のMarkdown lint・HTML原本監査で確認。監査用フィクスチャの直接照合はexit 0、空の移植先との照合は選択payload全文と図の欠落を検知してexit 1。ビルド・Dockerイメージのビルドは未実行。

## 原本監査・参考表・Dockerの追加レビュー4件（2026-11-14）

- 4指摘すべて現行コードで確認して修正。監査のrender判定とCLASSDEFS宣言位置の検出は文字列・コメントを隠したコードを使い、リテラルの抽出用表現と分離。カード内で表示済みのscriptを消費し、data-codeによる二重復元を防止。他のcode要素の処理は維持。
- Fable 5.2の著者・独立評価の22行は、末尾の空セルを取得状況の前の内容列へ移動。文章・URL・リンク属性は無変更。保存原本と固定JSONは変更せず、全文・構造比較時のみセル移動を逆変換する。追加契約で表示セルの全文・列順・リンク位置を完全一致検証。
- webのDockerfileはdevステージだけpython3を追加。deps／buildステージは無変更。Dockerデーモンが停止中のため、イメージのビルド・コンテナ内テストは未検証。
- 修正前に監査の追加2件と表契約の失敗を確認。全体Vitest 240 files／3071 tests、監査76件、対象3 files／72 tests、HTML原本監査exit 0、typecheck、lint657 files、変更Markdownのlintが成功。Next.jsビルドは今回未実行。コミットは作成しない。

## 追加レビュー6件の修正（2026-11-14）

- 6指摘とも現行コードで確認し修正。図挿入はコールバック置換でドル記号列を保持。Moonshotのoutput前だけ入力価格のドル記号を許可し、80文字・レコード終端・次モデルの境界とoutput後のドル制限を維持。
- Fable 5.2のusd／estimate_usdはcache_creationの5分・1時間カウンターを各単価で計算。fast／batchの単価が未定義のキャッシュ使用量はValueErrorで拒否。履歴の一致だけではキャッシュは有効にならないことを説明し、agent_loopのトップレベルcache_controlを追加。[公式資料](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)で設定・カウンター・標準単価を確認。
- PostToolUseはNUL区切りのパスをシェルの位置引数へ渡し、同じ引用変数で拡張子判定とPrettier実行を行う。空白・引用符・改行・シェル構文・先頭ハイフンと対象外拡張子を実行テストで検証。
- 指定された訂正のみHTML／Markdown原本・JSX・本文／構文トークン／要素ツリー契約へ同期。料金関数・キャッシュ設定・フックの表示コードに対する3件と、監査・スクレイパー各1件を追加し、修正前の失敗を確認。コミットは作成しない。
- 検証: 全体Vitest **240 files／3070 testsすべて成功**。対象ページ3 files／71 tests、監査74 tests、pytest136 tests＋39 subtests、typecheck、lint657 files、HTML原本監査exit 0が成功。保存Markdownのlintは変更前35件・変更後34件（末尾改行の追加、新規指摘なし）。既存の表列数・リスト等の指摘は今回の修正対象外として保持。 ビルドは通常権限でコンパイル段階に4分以上停滞し、今回の停止プロセスのみ終了後、サンドボックス外の再実行で115静的ページ生成・exit 0を確認。再実行初回の残存ロックによる失敗はプロセス終了後に解消。依存・設定は無変更。

## 原本監査のレビュー対応（2026-11-14）

- 2指摘とも現行実装で再現。CLASSDEFSの宣言・render式は、HTMLコメントと非実行scriptを除き、JavaScriptコメントを除去してから照合する。稼働中のrender式のsuffix復元は保持。
- カード内の全payload候補を順に調べ、text/plainかつdata-for属性のない最初のscriptを選択。先行する実行用script・data-for付きscript（空属性を含む）で後続payloadを見落とさない。
- 追加2テストの修正前失敗を確認後、監査・形式テスト **73件すべて成功**。Fable 5.2のHTML原本監査exit 0。アプリ・原本・依存・設定は無変更で、アプリ全体テスト・ビルドは今回未実行。コミットは作成しない。

## Claude Fable 5.2 ガイド移行（2026-11-13）

- 状態: **実装・自動検証・分離コミット完了、目視未確認（ユーザー担当）**。`/claude/fable-5-2-best-practices` を既存Claudeカテゴリへ登録し、ナビ・検索・RSS・関連ページをregistryから導出。追加・確認日2026-11-13、本文の情報基準日2026-11-12を保持。
- 指定HTMLの全100見出し（H1×1／H2×19／H3×72／H4×8）、98段落、111リスト項目（18 ul／7 ol）、45表363行、19コード例、10図、21 callout、41チェック、49外部アンカーをPure JSXへ転写。原本固定のsource-contract.json／structure-contract.jsonで本文・順序・重複・タグ・全装飾クラス・表のセル型と結合・リスト型と開始番号と入れ子・構文トークン・要素ツリーを完全一致照合する。
- 原本110 CSS規則とmedia条件を固定。288px固定目次・900px以下の開閉、disc／decimal／circle／square、nav・chips・checklistのマーカーなし、原本の色・余白・太字・22pxチェックと取消線を保持。原本CSSの全宣言をページスコープへ転写し、共有のthead thより高い詳細度で原本の配色と余白を保護。全列左寄せ、共有表の書体・大きさ・sticky・nowrapの打ち消しと全幅を検証。
- コードは原本のhighlight.js11.12.0を一時取得し、原本SRI一致を確認して静的トークン化。全トークン・改行・先頭空白を固定照合し、複数行トークンを壊さずcodeLineと明示文字列で保持。アプリへの依存追加はない。
- 進捗は原本スクリプトどおり9リスト（5・5・8・3・3・6・4・4・3項目）を独立集計。全チェック全文・全選択／解除・バー幅・リスト間の分離、目次追従・最下部・開閉・900px境界・inert・Tab循環・フォーカス復帰・cleanupを検証。実際に共有observerへ渡すdoneクラスがCSS Modulesに定義されることも追加Redから検証。
- 原本のhtmlスクロール・図フレームのdisplay／justify-content／width・SVG寸法・tooltipと描画エラー表示は共有実装へ委譲し、該当するCSSの3規則と図フレーム3宣言のみ原本CSS契約から明示除外。10図は実行時のCLASSDEFSを含め順序・本文・テーマの完全一致。既存Mermaid10.9.8で全図解析が成功し、原本の11.14.0へ依存を更新していない。共有ヘッダー・免責バナー・56pxモバイルバーを避け、アンカー余白は実測高さ＋16pxと規定のヘッダー＋80pxの大きい方を適用。日付はheroへ表示。
- 監査形式対応: カード内の空code＋兄弟text/plain、diagram-card＋text/plainと実行時CLASSDEFS連結を静的復元し、コメント内カードとalertアイコンの誤判定を除外。Red `b8e1387a`（新規4件失敗）→ Green `b34b4544`、既存を含む監査71テストが成功。文字列内のタグ・文字参照・欠落・図順序・重複を回帰検証。HTML原本監査exit 0がGreenの前提。
- 検証: ページ31＋操作35＝**66契約**、registry／navを含む関連**93件**。全体Vitest **239 files／3065 testsすべて成功**、typecheck、lint **656 files／0 diagnostics**、HTML監査exit 0、CSS変数監査、10図解析、pytest **135件**が成功。操作カバレッジは行／関数100%、分岐89.87%、文99.18%。着手時の全体実行は編集と重なりregistryの登録漏れ1件を検出（2998件成功）。Green検証初回は3064件、最後のdoneクラス1契約を含めた最終固定後の全体再実行で3065件を確認。
- 原本保存 `444ab7ca`: HTML／Markdownをarchive/html/Anthropic/／archive/md/Anthropic/へ内容無変更・100%リネーム。SHA-256はHTML `819be399ec9dd227f89021953ed0b2a4889f3b39abf5acc7cc2bbfc3e18233aa`、Markdown `e8696ede9283ee5cf8022201d4aa08740f7ab0d05c69df2f260945ae687fc37d`（移動前後一致）。Markdown監査はexit 1。独立目次と概要見出し、冒頭表ヘッダー1行、出典番号の説明（MarkdownはS1〜S45、HTMLはS1〜S49）、10図の改行タグ・配色・classDefに差がある。通常コード・外部URL・リスト本文の欠落はなく、指定HTMLを正本として両形式を混在させない。
- 分離履歴: 移行Red `7acacc00` → CSS Modules proxy／空白比較の補正 `94d5a569` → 共有CSS詳細度の追加Red `ad078e8f` → 原本保存 `444ab7ca` → 原本CSS抽出範囲の補正 `576dcf41` → doneクラスの追加Red `b752eb1c` → 移行Green `98aefd2c`。原本固定の本文・構造・CSS・図・進捗の期待値は無変更。追加整理は不要で、空のRefactorコミットは作成しない。
- CSSキャッシュは起動前に不在。通常Turbopack devの `http://localhost:3000/claude/fable-5-2-best-practices` でHTTP 200。配信HTMLと原本の**3477個の意味的要素**（タグ・本文・リスト階層・表結合・リンク先・コード空白・図位置）が一致し、174 IDに重複なし。npm・ビルド・ブラウザ自動化は未実行。依存・設定・ロック・legacyは無変更。目視はユーザー担当。

## Home価格更新（2026-11-13）

- 公式の[Claude料金表](https://platform.claude.com/docs/en/about-claude/pricing)と[Gemini料金表](https://aistudio.google.com/docs/pricing)をウェブ検索・本文取得で確認。Fable 5.2とMythos 5.2は$8/$40、Carbonは11月末まで$2/$10（12月から$4/$20）、Hydrogenは$1.5/$7.5、Omni 1.2 Flashはテキスト$1.5/$9。いずれもUSD／100万トークンのStandard価格。Mythosは認証組織限定、Omniの動画出力$12は注記に分離。
- スクレイパーを実行し、指定の `bash update.sh --no-scrape` で3箇所のJSONを同期。API 93→98件、ツール34件。USD/JPYは159.70（為替基準日2026-11-12）。Googleは既存規約どおりライブ抽出を無効とし、公式確認値を更新。取得に失敗・抽出できないモデルはfallbackとして記録し、全件のライブ取得成功とは扱わない。
- 差分監査でKimi K3がK3.1の価格・離れた別行を誤取得する問題を発見。モデル名直後のドット・数字を除外し、入力はモデル名から価格まで、出力はモデル名から `output` までと `output` から価格までをそれぞれ80文字以内へ制限。取得済み公式HTMLでK3の$3/$15へ再生成し、誤ったscraped出自は持ち越していない。
- 新モデル5件・Carbon期限境界2件・Moonshot誤抽出2件の計9件で失敗を確認してから最小実装。pytest **131件＋39 subtests成功**。フロント関連10 files／198 testsも成功。Home／ApiTable／SubTableはデータ駆動で新フィールド不要、Pydantic／TypeScript／Zodは変更なし。Homeの公開日・確認日と月次一覧を当日に同期。
- `bun run build` は114静的ページ生成で成功、typecheck・lint649 files・変更Markdownのlintも成功。初回の内部ポート作成拒否はキャッシュ退避後の通常権限ビルドで解消。Webpack代替は既存ガイドCSSのpure selector制約で失敗し、設定・CSSは変更していない。
- localhostで新モデル・USD/JPY・色・サブスク34行とタブ切り替えを画面確認し、ブラウザエラーなし。全98モデル・34プランのZod検証とプロバイダー／グループの色対応も確認。既存のCursor Proは `annual: 16` をそのまま `$16/yr` と表示する単位不整合があり、今回の新モデル追加とは別件として未修正。
- 全体テストの初回はKimi訂正中のJSON読込が重なりコピー一致1件だけ失敗（236 files／2998 tests成功）。コピーのSHA-256一致を確認して固定後の再実行で **237 files／2999 testsすべて成功**。最終データのHome／表／スキーマ／コスト／コピー関連7 files／171 testsも成功。本番成果物を含む4コピーが一致。変更は未コミット。開始時HEADは `0f6f1b3f`、未追跡の別ガイドHTMLは対象外。
- 追加レビュー対応: Moonshotの上限付き価格抽出で整形空白・改行を許可し、段落・表行等の終端タグと次のKimiモデルを越えないよう制限。複数行の正常例で入力$3.25／出力$16.50の取得失敗を確認後に修正し、隣接段落・表行・別モデルの拒否3件も追加。pytest **135件＋39 subtests成功**。80文字制限の説明も実装どおりに訂正。価格JSONは変更なし。
- Omni料金注記の再レビュー: 公式料金表と現行コードを照合し、Omni 1.2 Flashの動画出力を日英とも「100万出力トークンあたり$12・最大15秒」と明記。プロバイダーの出力から3箇所のJSONの注記を再生成し、他のデータの維持と3コピーの完全一致を確認。pytest **135件成功**、料金コピー・スキーマ・API表の関連 **3 files／61 tests成功**、対象JSONのBiomeと差分検査も成功。PR #167の既存変更にはFable 5.2ガイドのHTML／Markdown原稿が含まれており、追加は不要。コミットは作成しない。

## Codex CSS契約の重複規則検出強化（2026-11-12）

- `/codex/best-practices` のCSS契約を包含比較から、セレクター・media条件ごとの全宣言配列の完全一致へ変更。複数セレクターも個別に照合し、原本ルールを残した競合規則の追加を検出する。共有リセット・ヘッダー配置・モバイル操作・アンカー余白の既存補正は固定の宣言リストで明示許容し、原本由来の期待値は保持。
- 変更前はH2の競合規則追加が通過し、変更後はH2単独・複数セレクター・既存モバイル条件・新規media条件の4変異がすべて失敗することを実測。変異は復元済み。対象39件・typecheck・lint649 files・HTML原本監査exit 0が成功。実装とCSSは無変更、テスト件数の増減なし。

## Antigravity目次のモーダル境界と現状記録の追加修正（2026-11-12）

- 2指摘を現行コードで確認し、両方修正。「次の作業」のnpm・ビルド未実行を2026-11-11移行時へ限定し、2026-11-12のビルド成功を明記。
- モバイルで開いている間だけ、目次を含む境界へ `role="dialog"`・`aria-modal="true"`・ラベル「ページ内目次」を付与。内部に閉じるボタンを追加し、外側のメニューは `aria-haspopup="dialog"` と境界への `aria-controls` を持つ開くボタンとして維持。
- Tab循環は目次リンクと内部の閉じるボタンへ限定し、外側のメニューを含む背景をinert化。閉じる前に背景を復元してから開くボタンへフォーカスを戻し、Escape・背景・リンクでの終了、resize・unmount時の解除を維持。desktopへ拡大して内部の閉じるボタンを隠す際は、目次リンクへフォーカスを移す。
- 原本固定の全文・構造JSONは無変更。追加した境界と閉じる操作を別契約で検証し、原本ツリー比較時だけ追加要素を除いて照合。Redの失敗確認後に実装し、関連72件と原本HTML監査exit 0、typecheck、lint649 files、ビルド114静的ページ生成、Markdown lintが成功。全体実行中の追加編集が重なった初回はフォーカス1件が失敗したが、最終コード固定後の再実行で237 files／2999 testsすべて成功。変更は未コミット、目視未確認（ユーザー担当）。

## ガイドの追加レビュー指摘対応（2026-11-12）

- 現行コードで4指摘すべてを確認。AGENTS.mdとCLAUDE.mdの全体テスト基準を後続実測の237 files／2992 testsへ同期し、今回の回帰5件を含む実測237 files／2997 testsへ更新。lintは649 files。
- Codex完了行は表ラッパー内の補正色 `#6b6658` で白・ホバー背景の4.5:1以上を検証し、原本の取り消し線と固定CSS契約を保持。
- Codexドロワーは目次・メニュー・背景ボタンへの経路を残し、共有ヘッダー・関連ページを含む各階層の背景をinert化。閉じる操作・desktopへの拡大・unmountで開く前の値へ戻し、モバイル内resizeと再開閉も検証。
- Antigravityのモバイルアンカーはsection・h1・h2・h3へ実測ヘッダー＋免責バナー＋モバイルバー＋16pxを適用し、従来のヘッダー＋80pxを `max()` で最低余白として保持。
- 回帰5件の失敗を実測後に修正し、関連4 files／143 testsが成功。両ページの原本HTML監査exit 0、typecheck、lint649 files、pytest122件が成功。
- Docstring Coverage対応として両ガイドの関数とテストヘルパーへJSDocを追加。TypeScript ASTで名前付き71関数すべてのJSDocを確認。外部チェックの対象・閾値・再実行結果は未確認。
- 全体Vitest 237 files／2997 tests、通常権限環境でのビルド（114静的ページ生成）が成功。制限環境で停止したビルドは終了して再実行した。CSSキャッシュ退避済み。変更は未コミット、目視未確認（ユーザー担当）。

## Codex ベストプラクティス移行とレビュー指摘対応（2026-11-11）

- ルート: `/codex/best-practices`（registryのCodexカテゴリへ新規登録、追加・確認日2026-11-11）。原本は `archive/html/OpenAI/Openai-codex-best-practices-guide.html`／`archive/md/OpenAI/Openai-codex-best-practices-guide.md`。
- 分離履歴: Red `cd066c1b` → 原本保存 `836ec57b` → 型アサーション補正 `1652b88b` → Green `a3ca5742`。目視未確認（ユーザー担当）。
- レビュー指摘への対応（3件。いずれも原本固定の規則と期待値を変えず、規則を後ろに追加して補正）:
  - Codexのアンカー余白: `--header-height` がこのページで未定義のため固定140pxだった。実測の `--ch-height`＋`--ch-disclaimer-height`＋`--mobile-bar-height`＋16pxを後勝ちの規則で適用。Red `5a036bb3` → Green `d8a13749`。test:367 の固定文字列の検証は残している。
  - Antigravityの完了行: 原本色 `#8a8575` は白背景で約3.7:1。表ラッパー内で `#6b6658`（白背景約5.7:1、ホバー背景約4.8:1）へ補正し、取り消し線は維持。Red `6dfb7479` → Green `2ff865cf`。
  - Antigravityのモバイルドロワー: 開いている間は本文だけでなく、共有ヘッダー・RelatedPagesを含む背景全体をinertにする。閉じる操作・desktopへの拡大・unmountで元の値へ戻す。Red `a102a2d5` → jsdomは `inert` を属性に反映しないため検証方法を補正 `38631818` → Green `a99b4614`。
- 当時はCodex側の完了色と背景inertを未修正。2026-11-12の追加レビュー対応で修正済み（上記参照）。

## Google Antigravity ガイド移行（2026-11-11）

- 状態: **実装・自動検証・分離コミット完了、目視未確認（ユーザー担当）**。既存 `/google/antigravity-best-practices` を指定HTMLの27章へ更新。Googleカテゴリ・topics・公開日2026-05-07を維持し、registryの要約と確認日2026-11-11を更新。本文の情報基準日2026-11-06、App v2.29.0／CLI v1.4.12の記載は保持する。
- 原本の全108見出し（H1×1／H2×27／H3×80）、92段落、48リスト項目（11 ul／2 ol）、61表404行、18コード例、11図、26引用、8チェック項目、4外部アンカーをPure JSXへ転写。URL一覧の文字列表示も維持。Redで固定した `source-contract.json` と `structure-contract.json` により、本文・順序・重複・全装飾クラス・セクション境界・表セル型と結合・リスト型と開始番号・入れ子・構文トークン・全要素ツリーを照合する。
- 原本58 CSS規則とmedia条件を固定。268px固定目次・900px以下のドロワー、点と番号・入れ子、ブラウザ既定の太字・余白・リンク下線、24pxチェック、行全体の取消線を保持。表の全列左寄せはR2に従い原本の一部セルの中央指定より優先。コードはhighlight.js11.11.0を原本SRIで照合して一時取得し、先頭空白・改行を明示式とcodeLineで保持する。アプリへの依存追加はない。
- 原本のhtmlスクロール規則、図解フレームのdisplay／justify-content／width、svg寸法とtooltipは共有実装へ委譲し、該当規則・宣言のみCSS契約で明示除外。11図の本文・順序・themeVariablesを完全一致で照合し、既存Mermaid10.9.8で全図の解析に成功。原本の11.14.0へ依存を更新していない。
- チェックは原本どおり表の8行を単一カウンターへ集計し、クリック・取消し・初期チェック・他ページからの分離・全changeリスナーの解除を検証。保存・バー表示を追加していない。モバイル開閉・900px境界・背景／Escape／リンク・実測バー・inert・DOM順のTab循環・フォーカス復帰・目次追従・最下部・cleanupを31操作契約で検証する。メニューを操作不能にしないため本文部分だけをラップしてinert化し、ツリー比較では追加ラッパーとhero日付だけを除く。
- 検証: ページ35＋操作31＝**66契約**、registry／navを含む関連**93件**、全体Vitest **235 files／2920 testsすべて成功**。typecheck、lint **642 files／0 diagnostics**、HTML原本監査exit 0、CSS変数監査、Mermaid11図解析、pytest **122件**が成功。整理後の操作カバレッジは行／関数100%、分岐95.06%。開始時の全体実行はRed追加と重なり、233ファイルは成功・対象2ファイルの58件が意図どおり失敗。最初のGreen全体実行は追加CSS契約の読込前で2919件成功し、最終実行で2920件を確認した。
- 原本保存 `272bd93a`: HTML／Markdownを `archive/html/Google/Google-antigravity-best-practices-guide.html`／`archive/md/Google/Google-antigravity-best-practices-guide.md` へ100%リネーム。HTML SHA-256 `2570a9bea033b760a32e0005fc443a1ccd97653d9293038261631b591dcf0a00`、Markdown `d86c07657afc492f9466362d2b3e7659e12e2c596dd19d08abe7d9749207b11b`（移動前後一致）。
- Markdown監査はexit 1。独立した目次1見出し、区切り行 `:--` の表行扱い、プレースホルダーの除去・根拠タグ／チェック記号・インラインのリンク様構文・footerの段落分類による差を含む。外部URL・通常コード・11図の欠落はない。指定HTMLの固定期待値と配信HTMLのツリーが一致しているため、Markdownの構造を混在させず両原本を保存する。
- 分離履歴: Red `eca3559a`（65契約中58件の失敗を確認）→ 原本保存 `272bd93a` → CSS整形空白の比較処理 `29bb341b` → 共有表文字／フッターの追加Red `342bd867`（新規1件失敗）→ Green `e9ace689` → Refactor `ea6f7389`（静的見出しのDOM検索をmount時へ集約）。Red固定の本文・構造・CSS・図・操作の期待値は無変更。
- CSSキャッシュ退避後、通常devの `http://localhost:3000/google/antigravity-best-practices` がHTTP 200。配信HTMLと原本の**3254個の意味的要素**（タグ・本文・リスト階層・表結合・リンク先・コード空白・図位置）が一致。ガイド配下139 IDの一意性・初期進捗 `0 / 8`・hero日付を確認。npm・ビルド・ブラウザ自動化は未実行。依存・設定・ロック・legacyは無変更。目視はユーザー担当。

## Gemini Omni ガイド移行（2026-11-11）

- 状態: **実装・自動検証・分離コミット完了、目視未確認（ユーザー担当）**。`/google/omni-best-practices` を既存Googleカテゴリへ登録し、ナビ・検索・RSS・関連ページをregistryから導出。本文の情報基準日2026-11-05と執筆日2026-11-06を保持。
- 指定HTMLの全65見出し（H1×1／H2×16／H3×48）、24段落、25リスト項目（8 ul／0 ol）、29表185行、13コード例、7図、4引用、13チェック項目、24外部リンクをPure JSXへ転写。Redで固定したsource-contract.jsonで本文・順序・重複・セクション境界・全装飾クラス・表セル型と結合・リスト型と入れ子・コード空白・highlight.js11.9.0全トークン・63 CSS規則とmedia条件を照合。全要素ツリーの完全一致契約も追加し、件数だけの検証へ置き換えていない。
- 原本の264px固定目次と900pxモバイル開閉、本文のdisc・heroとチェックのマーカーなし・ブラウザ既定の余白と太字を保持。原本にolはなく、番号付きリストを新設していない。共通リセットに対するdecimal・circle・squareの復元規則も配置。全列左寄せ、コード字下げ、アンカー余白と共有計算機の表書体・nowrap・stickyの打ち消しを検証する。
- 進捗は原本スクリプトどおり設計3・実装4・品質3・コストと運用3の4リストを独立集計。目次追従・最下部・目次内スクロール・開閉・900px境界・inert・Tab循環・フォーカス復帰・完了クラス・全changeリスナーのcleanupを既存DrawerTocObserverへ委譲し、ページ専用のID・クラスを渡して検証する。
- 図の配置・サイズ・tooltipとhtmlスクロールは共有実装へ委譲し、該当規則と配置宣言のみCSS契約で明示除外。7図の本文・順序・テーマは原本と完全一致し、既存Mermaid10.9.8で全図の解析に成功。原本のMermaid11.12.0をアプリ依存へ追加していない。日付はregistryからheroへ表示し、共有クローム補正はページ内へ限定。
- 検証: ページ34契約＋操作35契約＝**69件**、registry・navを含む関連**96件**、全体Vitest **235 files／2863 testsすべて成功**。typecheck、lint **640 files／0 diagnostics**、HTML原本監査exit 0、CSS変数監査、pytest **122件**も成功。操作カバレッジは行／関数100%、分岐89.87%、文99.18%。開始時の全体実行はregistry読込後のページ追加と重なって登録漏れ1件を検出したが、編集完了後の全体再実行で解消。Refactor後も関連96件・型・lint・原本監査が成功。
- 原本保存: `42d4db7a`でHTML／Markdownをarchive/html/Google/／archive/md/Google/へ内容無変更・100%リネーム。HTML SHA-256 `82e9d16767cdb5540e27fa559950dfd92c879da6b9a3ddd225a8d59570119e22`、Markdown `5742a542aa6b3e33b208866cdf8c9ca7fae08024e27c4f3f0abfc4f17f6f2c12`（移動前後一致）。Markdown監査はexit 1で、目次とモデル仕様等の見出し4件、2 URL、5リスト項目、9コード例、32表行、13段落に差がある。Omni1.2・30秒上限・料金・URI保存・自然言語参照指定等の更新を指定HTMLへ混在させず、そのまま保存する。
- 分離履歴: Red `e9771f03`（未実装import失敗を実測）→ 原本保存 `42d4db7a` → Green `97bb9af7` → Refactor `39d04b0c`。Refactorは103コード文字列式の改行・先頭空白の明示と単一クラス記述の簡略化のみ。Red固定の本文・構造・CSS・図・進捗の期待値は無変更。
- CSSキャッシュ退避後、通常devの `http://localhost:3000/google/omni-best-practices` でHTTP 200。ガイド配下84 IDの一意性・3／4／3／3の初期進捗・heroの日付を確認。原本と配信HTMLの各**1242要素**の意味的ツリー（タグ・本文・リスト階層・表結合・リンク先・コード空白・図位置）が一致。npm・ビルド・ブラウザ自動化は未実行。依存・設定・ロックは無変更。目視はユーザー担当。

## Gemini 4 Argon ガイド移行（2026-11-10）

- 状態: **実装・自動検証・分離コミット完了、目視未確認（ユーザー担当）**。`/google/argon-best-practices` をGoogleカテゴリへ登録し、ナビ・検索・RSS・関連ページをregistryから導出。Green `ddb3f553`、Refactor `d1fbc7d0`。本文の情報基準日2026-11-05を保持。
- 指定HTMLを正本として、51見出し（H1×1／H2×16／H3×34）、27段落、94リスト項目（20リスト）、16表118行、6コード例、7図、12チェック項目、42外部リンクを転写。Redで固定したsource-contract.jsonで本文・順序・重複・セクション境界・全装飾クラス・リスト型と入れ子・表セル型と結合・コード空白・highlight.js11.9.0全トークン・63 CSS規則とmedia条件を照合する。
- 原本の264px固定目次と900pxモバイル開閉、本文の点／番号とheroのマーカーなし、全列左寄せ、既定太字、アンカー余白を保持。目次追従・inert・Tab循環・フォーカス復帰・チェックのUL別進捗・cleanupは既存DrawerTocObserverへ委譲。図の配置／寸法・tooltipとhtmlスクロールは共有実装へ委譲し、7図のソース・順序・テーマを保持。日付はregistryからheroへ表示し、共通クローム補正はページ内へ限定。
- **期待値の訂正（ユーザー承認済み）**: 進捗テストに誤記した `100 / 12` を原本式 `(1 / 12) * 100` へ1行だけ訂正。浮動小数点末尾の差を解消し、2026-11-10の明示承認後に `778bdbd7` として実装と分離した。本文・構造・CSS・図の固定期待値は無変更。
- 検証: 対象68契約、registry・navを含む関連95件、全体Vitest **233 files／2794 testsすべて成功**。typecheck、lint **634 files／0 diagnostics**、HTML原本監査exit 0、Mermaid10.9.8の全7図解析、pytest **122件**も成功。操作カバレッジは行／関数100%、分岐89.87%、文99.18%。初回検証中のregistry読込との重なりによる登録漏れ1件と、上記期待値1件は再検証で解消した。Refactor後も対象・関連95件、型、Lintと原本監査が成功。
- 原本保存: `3e393047`でHTML／Markdownをarchive/html/Google/／archive/md/Google/へ内容無変更・100%リネーム。HTML SHA-256 `30e4f758cb405474e414016cc476f9995c91d36818947b320c5282994bd09bcb`、Markdown `0107b1e45603cb2f1db9532c37bed12b58b1b4591f6c4879a573da6ce80e0022`（移動前後一致）。Markdown監査はexit 1で、独立目次1件、7 URL、16リスト項目、4コード例、19表行、11段落と図1（0起算）に差がある。保持・課金・SDK等の後日追記をHTML本文と混在させない。
- 分離履歴: Red `bb5be8fb`（未実装import失敗を確認）→ 原本保存 `3e393047` → 既存Astraテストの整形のみ `543b4817`（34契約成功、期待値無変更）→ 確認待ち記録 `3bdf2c92` → 承認済み期待値訂正 `778bdbd7` → Green `ddb3f553` → Refactor `d1fbc7d0`。Refactorは単一クラスの配列／join除去とコード文字列の改行・先頭空白の明示式への分離のみで、本文・トークン・CSSは維持。
- CSSキャッシュ退避後、通常devの `http://localhost:3000/google/argon-best-practices` でHTTP 200。配信HTMLの69 ID一意性・初期進捗0 / 12・全文と構造を確認。原本と配信HTMLの各1092要素の意味的ツリー（タグ・本文・リスト階層・表結合・リンク先・コード空白・図位置）が一致。目視はユーザー担当。npm・ビルド・ブラウザ自動化は未実行。依存・設定・ロックは無変更。

## GPT-6 Astra ガイド移行（2026-11-10）

- ルート: `/codex/astra-best-practices`。指定HTMLを正本とし、本文の情報基準日2026-11-05を保持。registryは2026-11-10で既存Codexカテゴリへ登録し、ナビ・検索・RSS・関連ページを導出。
- 全81見出し（H1×1／H2×17／H3×53／H4×10）、50段落、83リスト項目（12 ul／6 ol）、24表177行、11コード例、12図、22チェック項目、40外部リンクをPure JSXへ完全転写。Redで固定したsource-contract.jsonにより全文・順序・重複・全装飾クラス・セクション境界・表セル型と結合・リスト型／開始番号／入れ子・CDN・highlight.js11.9.0全トークン・62 CSS規則とmedia条件を照合。表構造直下の不正空白ノードは0件。
- 原本のヒーローはマーカーなし・左paddingゼロ、本文は点と番号・入れ子を保持。重複padding宣言は宣言順ごと固定し、noDuplicatePropertiesをその宣言だけ局所抑制。共有計算機の等幅書体・nowrap・sticky表見出し等はページ内で打ち消し、全列左寄せ・ブラウザ既定太字・コード字下げ・アンカー余白を検証。
- チェック進捗は原本スクリプトどおり8・7・7項目の3リスト別集計。各リストの本文、独立したカウンター・バー・完了クラス、全IDの一意性、全changeリスナーの解除を検証する。264px固定目次・900pxモバイル開閉、目次追従・最下部・目次内スクロール・トグル／背景／Escape／リンク・resize・inert・Tab循環・フォーカス復帰・cleanupを保持。
- 原本のhtmlスクロール規則、図解フレームの配置／幅宣言、svg寸法・余白・tooltip規則は共有実装へ委譲。12図（sequenceDiagramを含む）のソース・順序・themeVariablesを完全一致で検証し、中央寄せ・縮小フィットは共有MermaidDiagramが担当。外部リンクはtarget="_blank"とrel="noopener noreferrer"へ統一。共有クロームの実測高を一度だけ確保し、registryの日付をヒーロー内へ表示。鮮度バー・関連ページ等の補正は本ページへ限定。
- 検証: 対象68契約、registry／ナビを含む関連95件、全体Vitest **231 files／2725 tests**、typecheck、lint **627 files／0 diagnostics**、HTML原本監査exit 0、Mermaid10.9.8による全12図解析、pytest **122件**が成功。操作カバレッジは行／関数100%、分岐89.87%、文99.16%。
- 原本保存: `f490eb2b`でHTML／Markdownをarchive/html/OpenAI/／archive/md/OpenAI/へ内容無変更・100%リネーム。HTML SHA-256 `f256397f9e53950f65db685c49d3437fe20d833a891b3acd602454062349d4fa`、Markdown `7d6a5c95d4faec23dd719b84727cb85f573f16750c54b8e60dd47901c2ba067a`（移動前後一致）。
- Markdown監査はexit 1。独立した目次見出し1件、7 URL、20リスト項目、3コード例、30表行、13段落と、図2・3・4・6・7・8・9（0起算）に差がある。タイムアウト・背景実行・WebSocket操縦・承認・価格等の後日更新をHTML本文と混在させず、指定HTMLを正本として移行した。
- 分離履歴: Red `aa3814b9`（実装未作成のimport失敗を確認）→ 原本保存 `f490eb2b` → Green `4b903f0b` → Refactor `a8577101`。本文・構造・CSSの固定期待値は実装に合わせて変更していない。
- CSSキャッシュ退避後、通常devの `http://localhost:3000/codex/astra-best-practices` でHTTP 200。配信HTMLの8／7／7初期進捗とガイド配下100 IDの一意性を確認。目視はユーザー担当。npm・ビルド・ブラウザ自動化は未実行。依存・設定・ロックは無変更。

## Claude Fable 5.1 ガイド移行（2026-11-09）

- ルート: `/claude/fable-5-1-best-practices`。指定HTMLを正本とし、本文の情報基準日2026-11-05を保持。registryは2026-11-09で既存Claudeカテゴリへ登録し、ナビ・検索・RSS・関連ページを導出。
- 全93見出し（H1×1／H2×17／H3×75）、48段落、56リスト項目（13 ul／4 ol）、40表251行、12コード例、10図、18チェック項目と60 CSS規則をPure JSXへ転写。原本のURLはテキスト表示を維持し、リンク要素へ変えていない。
- Redで固定したsource-contract.jsonにより全文・順序・重複・全装飾クラス・セクション境界・表セル型と結合・リスト型／開始番号／入れ子・CDN・highlight.js11.9.0全トークン・CSS宣言とmedia条件を照合。表構造直下の不正空白ノードは0件。
- 原本CSSのhtmlスクロール規則、図解の配置／幅宣言、svg寸法とtooltip規則は共有実装へ委譲。原本60規則のうち、上記の委譲分を除く宣言は固定期待値で照合。点・番号・入れ子とチェックのマーカーなし、全列左寄せ、コード空白、アンカー余白を保持。共有計算機の表スタイル（等幅書体・nowrap・stickyヘッダー・文字間隔）が漏れないよう追加Redからページ内へ補正。
- 264px固定目次と900px以下のモバイル開閉を保持。目次追従・最下部・目次内スクロール・トグル／背景／Escape／リンク・resize・inert・Tab循環・フォーカス復帰・cleanupを検証。共有ヘッダー／免責バナーの実測高で余白を一度だけ確保し、日付をregistryからヒーロー内へ表示。共通body・鮮度バー・関連ページの補正は本ページへ限定。
- **操作契約の訂正（ユーザー承認済み）**: 当初作成したテストと実装は誤って全18項目を一括集計していた。2026-11-09の明示承認後、原本スクリプトどおり8・5・5項目の3リスト別集計へ訂正。追加Red `8bd6f832`で5件の失敗を確認し、リスト別のカウンター・バー・完了クラス・全ID一意性・全changeリスナーの解除を検証して修正。本文・構造・CSSの固定期待値は変更していない。
- 検証: 対象67契約、registry／ナビを含む関連94件、全体Vitest **229 files／2657 tests**、typecheck、lint **621 files／0 diagnostics**、HTML原本監査exit 0、Mermaid10.9.8で全10図解析、pytest **122件**が成功。操作の行／関数100%、分岐89.87%、文99.16%。
- 原本保存: `02208430`でHTML／Markdownをarchive/html/Anthropic/／archive/md/Anthropic/へ内容無変更・100%リネーム。HTML SHA-256 `f4a38b1d4e54d46d6f7f0a61ff9961e8dff043e64e9d44150d9ed339a1cc59bd`、Markdown `74b4b23052b866f1599c50eec09677cbd709e5199ee83b3e443a88f5a1ca309d`（移動前後一致）。Markdown監査はexit 1で、独立目次・キャッシュ見出し、9 URL、11リスト項目、6コード例、27表行、13段落に差がある。後日更新されたMarkdownのFoundry・保持条件・キャッシュ・ツール運用等の追記をHTMLの内容と混在させていない。
- 分離履歴: 初回Red `c7cf3105` → 言語クラス判定補正 `357a66e9` → 表保護Red `bd76daa6` → 原本保存 `02208430` → 確認待ち記録 `fbaa89af` → 承認済み操作契約Red `8bd6f832` → Green `89197131` → Refactor `351b9af8`。
- CSSキャッシュ退避後、通常devの `http://localhost:3000/claude/fable-5-1-best-practices` でHTTP 200。訂正後の配信HTMLで3組の初期進捗と全112 IDの一意性を確認。目視はユーザー担当。npm・ビルド・ブラウザ自動化は未実行。依存・設定・ロックは無変更。

## 再レビュー: Ultra・地域制限・既存修正の確認（2026-11-09）

- Codexの起動条件を修正。Multi-Agent V2のUltraは、モデルとクライアントが対応し、並列作業が有用な場合に限り、明示依頼なしで自動委譲することがあり、子エージェントの利用とトークン消費が増える場合がある。ほかのモードの明示依頼／適用AGENTS.md・Skillによる委任条件は保持。公式のturn/start定義とサブエージェントガイドを出典として付記。
- 地域制限の州名追加はスキップ。取得したGemini APIのOmni公式資料はEEA・スイス・英国のみを列挙。Gemini Apps公式ヘルプは「一部の米国州」とだけ記載し、州名を公表していない。Vidsの公式発表は公開時の非AI動画編集についてテキサス州・イリノイ州を挙げるが、別製品の制限をAPIの編集・拡張・参照へ転用できる根拠はないため、既存の地域制限を維持。
- 重複8件は対応済みのため変更なし: Claudeの圧縮・要約拒否、Python 3.11前提、Omniの `long.mp4` 保存、CI資格情報、管理者の接続先制限、背景応答の一時保存、Modified Abuse Monitoringの保持条件、操縦の送信開始時の期限と受理前の復旧。Bunの引数区切りは前項の実測どおり両形式が同一引数を渡すため、削除の指摘は引き続きスキップし、検証・再開コマンドと過去の結果を保持。
- 検証: 対象Markdownの整形・lint、見出しと既存の起動条件の維持、対応済み箇所の再照合、`git diff --check`。アプリ・依存・設定・アーカイブは変更せず、アプリ全体テスト・型・ビルドは対象外。コミットは作成しない。

## 追加レビュー対応: 保持条件・圧縮・原稿例（2026-11-09）

- 現行本文と公式資料を照合し、12件を修正。Claude は advisor 使用量を実行モデルと分けて料金計算し、圧縮で停止した応答の履歴追加・継続と要約拒否／欠落の処理を追加。質問のみ・レビューのみの依頼は報告して終了する例外をテンプレートへ明記。
- Gemini は関数結果のID・名前・順序と署名を含む全履歴を保持し、Python 3.11以上を導入前提へ追加。Searchの保持はGemini APIの30日とAgent Platformの最大3日に分け、Mapsの30日を別記。Omniの既存ヘルパーで15秒の結果も `long.mp4` へ保存。
- Codex はGitHub Actionの推奨とCI資格情報のステップ限定、管理者の許可リストをCLIでは拡張できない条件を追記。AstraはZDR／`store=False`でもバックグラウンド応答が約10分ディスクへ一時保存される例外と、Modified Abuse Monitoringで期限後も保持するには明示的な `store=True` が必要な条件を追記。操縦の期限は受理時から送信開始時へ移し、受理前の送信失敗・切断も復旧へ回す。
- 1件スキップ: フロントエンド検証・再開コマンドの `--` 削除。Bun 1.3.12で実際と同じ `test: vitest run` の引数転送を比較し、区切りあり／なしとも `run --maxWorkers=1 --testTimeout=30000` が渡ることを確認。実際のVitest 4.1.12の `--help` でも転送を確認したため、コマンド2箇所と過去の実測結果は変更しない。
- 検証: Omniの既存ヘルパー・従来の保存呼び出しをASTで照合し、2動画の保存をオフライン実行。変更2図をMermaid 10.9.8で解析し、圧縮・拒否・通常処理と操縦の受理前後の経路を検証。対象Markdownの整形・lintと差分検査を実施。アプリ・依存・設定・アーカイブは変更せず、アプリ全体テスト・型・ビルド・原本とJSXの監査は対象外。コミットは作成しない。

## レビュー指摘対応: ガイド原稿5件（2026-11-09）

- 現行本文と公式資料を照合し、8件すべての指摘を修正。Claude Fable 5.1 は `pause_turn` の再送を最大3回の例で制限し、上限時は未完了として返す。キャッシュの同一ブロックへの自動・明示指定はTTL一致が必要で、不一致なら400となることを追記。既存の最大4か所・検索範囲・TTL順序の説明を保持。
- Gemini Argon は Python SDK の要件・導入コマンド・チェックリストを `google-genai>=2.34.0` に統一。Omni は既存の大容量出力の説明を残し、動画はFiles APIの48時間以内に自前ストレージへ保存し、URI保存だけでは不足すると明記。
- OpenAI Codex はテスト用の通信設定を実行時の `-c` へ移し、プライベートIPへ解決されるホスト名は許可済みでも接続できないことと、必要なIPの完全一致許可または通信を制限したCI環境を案内。Astra は同期例に `timeout=3600.0`・`max_retries=0` を設定し、バックグラウンド実行とIDによるポーリングも説明。操縦の待機に失敗・未完了・接続切断の復旧分岐と、受理から120秒の期限を追加。
- 検証: Python例の既存リクエスト・結果判定をASTで照合し、6ケースをオフライン実行。Codex例のbash構文と3つのTOMLオーバーライド、Mermaid 10.9.8による変更2図の構文・分岐、全5ガイドの見出し全文・順序とコードフェンス数の維持を確認。Markdown整形・対象6ファイルのmarkdownlint・`git diff --check` を実施。ガイド原稿と本記録だけを変更し、アプリ・依存・設定・原本アーカイブは変更していない。アプリのテスト・型・ビルド・原本とJSXの監査は今回の対象外。コミットは作成しない。

## Grok Bot ガイド移行（2026-11-05）

- ルート: `/xai/grok-bot-guide`。指定HTMLを正本とし、情報基準日2026-10-24と本文に含まれる2026-11-02の確認記録を保持。registryは2026-11-05で既存xAIカテゴリへ登録し、ナビ・検索・RSS・関連ページを導出。
- 全1 H1・21 H2・55 H3・49段落・79リスト項目（19 ul／4 ol）・30表205行・10コード例・11図・12引用・11チェック・51外部リンク（30 URL）をPure JSXへ完全転写。
- Redで固定したsource-contract.jsonにより全文・順序・重複・全装飾クラスの適用先・見出しID・セクション境界・表のセル型と結合・リスト型／開始番号／入れ子・CDNのSRI／crossorigin・構文トークン・78 CSS規則とmedia条件を照合。表構造直下の空白ノードは0件。
- ページ36契約＋操作26契約＝62件、registry／ナビを含む関連89件が成功。全体Vitest **227 files／2588 tests**、typecheck、lint **615 files／0 diagnostics**、pytest **122件**、HTML原本監査exit 0、Mermaid10.9.8で全11図の構文解析が成功。
- 操作処理は行／関数100%、分岐94.8%、文99.06%。スクロール・最下部・目次内追従・960px境界・トグル／背景／Escape／リンク・実測バー高さ・inert・Tab循環・フォーカス復帰・cleanupを検証。300px固定目次と960pxモバイル開閉を保持し、目次・scrimは実測モバイルバーの下へ配置。
- 点・番号・入れ子のcircle／square、11チェックの形状と色、全列左寄せ、先頭空白・改行、highlight.js11.11.1の全トークンを保持。ブラウザ既定太字とリンク下線をページ内で復元。引用段落とチェック済み項目の継承色も追加Redから保護。チェック保存・集計・コピーなど原本にない機能は追加していない。
- 共通ヘッダー／免責バナーは実測高で一度だけ余白を確保。日付をregistryからヒーローへ表示し、共通鮮度バーを非表示化。共通bodyクラスと鮮度バーIDは:global()でCSS Modulesのハッシュ化を防ぎ、追加Redで検証。
- 原本の図解CSSのうちsvg幾何・tooltip・ラベルとフレームの配置宣言は共有MermaidDiagramへ委譲し、契約の明示除外として記録。図ソースとclassDef配色・themeVariablesは完全一致。SVGラベルを使ってclassDefの明色文字を維持。
- 原本保存: HTML `archive/html/xAI/Xai-grok-bot-guide.html`（SHA-256 `bc681fa9792fe63e8b5ee47521def51fccd52a9c180b905861cc66baa62f3bcb`）、Markdown `archive/md/xAI/Xai-grok-bot-guide.md`（`584ab1cd33dcd9db657f5cdcdaa92ef95ff9ea23031678ee4af749a0d3134193`）。移動前後一致、内容無変更、100%リネーム。
- Markdown監査はexit 1。独立目次とH2の句点による見出し22件、表6行（リンク表示3行と初回／追加確認日・取得可否3行）、認証情報の説明3段落に差がある。Team Bot専用Vaultの暫定情報・Secrets／個人アカウントの注意はMarkdown側が後日更新されている。図4も原本間で異なり、MarkdownはTeam Bot専用Vaultを暫定の選択肢として説明する一方、HTMLはShared BotをTeam Bot専用Vaultノードへ経由させている。HTMLを指定された移行のため内容更新はせず、原本同士を混在させない。リンク・リスト・コード・SVG・calloutに欠落はない。
- 分離履歴: Red `35b8bf87` → 追加Red `3d9c9acb`／`b5b98436` → Green `0b5db2f5` → Refactor `57dd9d24` → 原本保存 `1a3ffe6e`。原本の固定期待値は変更していない。追加RedのCSS抽出では:global()を比較時だけ正規化し、既存の期待値を維持した。
- CSSキャッシュを一時領域へ退避し、通常 `bun run dev --port 3000` で `http://localhost:3000/xai/grok-bot-guide` がHTTP 200。目視はユーザー担当。npm・ビルド・ブラウザ自動確認は未実行。依存・設定・ロックは無変更。

## postcss の devDependencies 追加（2026-11-05）

- `b99b83dc`（15:37）で `web-next/package.json` の devDependencies に `postcss` `^8.5.18` を追加し、`web-next/bun.lock` の宣言へ同じ1行を追加した。解決版は既存エントリの8.5.23。Grok Bot移行の完了後の変更であり、同移行の「依存・設定・ロックは無変更」は移行範囲の記述として正しい。
- コミット本文に追加理由の記載はない。`web-next/app/` 配下のテスト14ファイル（`xai/grok-bot-guide/page.test.tsx` を含む）が `postcss` を直接importしている（テスト以外の直接importはない）。`postcss.config.mjs` は `@tailwindcss/postcss` のみを指定する。
- ユーザー承認の記録は未確認。マージ前に明示的な承認を確認し、ここへ記録する。既存のロックファイルエントリは承認の代わりにならない。

## registryのagentトピック補正（2026-11-05）

- `/codex/dots-best-practices`／`/claude/duet-best-practices` の `topics` に、既存の `agents` を残して完全一致の `agent` を追加。タグ検索と関連ページは完全一致で比較するため、`agents` だけでは `agent` タグの一覧と関連候補に含まれなかった。
- 分離履歴: Red `86363a7c`（両ページの固定期待値をレビュー指示に基づき更新し、対象75件中2件の失敗を確認）→ Green `d159c4f0`。全体Vitest **225 files／2525 tests**、typecheck、lint（609 files／0 diagnostics）、pytest 122件が成功。テスト数は不変。ビルド・npmは未実行。
- 続けて `/claude/models-best-practices`／`/codex/models-best-practices`／`/google/models-best-practices` にも `agent` を追加。Claude版は `topics` の固定契約がないため、`agents` を持つ全エントリに `agent` を要求する不変条件を `tests/page-registry-coverage.test.ts` へ追加して再発も検知する。
- 分離履歴: Red `81a2cfa7`（対象75件中3件の失敗を確認）→ Green `ad25ee38`。全体Vitest **225 files／2526 tests**、typecheck、lint（609 files／0 diagnostics）、pytest 122件が成功。ビルド・npmは未実行。

## OpenAI dots ガイド移行（2026-11-05）

- ルート: `/codex/dots-best-practices`。指定HTMLを正本として、本文の情報基準日2026-10-24を保持。registryは2026-11-05でCodexカテゴリへ追加し、ナビ・検索・RSS・関連リンクを導出する。
- 原本の全6 H1（hero＋5 Part見出し）・22 H2・52 H3・60段落・78リスト項目（17 ul／6 ol）・29表190行・5コード例・12図・18 callout・17チェック項目・外部リンク50件（32 URL）をPure JSXへ完全転写。27セクションの境界と日本語・数字の既存IDも保持。
- Redで固定した `source-contract.json` により全文・順序・重複・表セル型と結合・リストの開始番号と入れ子・CDNのSRI／crossorigin・highlight.js 11.11.1の全トークン・80 CSS規則とmedia条件を照合。リストのdisc／decimal／circle／square、heroマーカーなし、チェックの取消線、全列左寄せを検証する。
- ページ35契約＋操作27契約の計62件、registry／ナビを含む関連88件が成功。全体Vitest **225 files／2525 tests**、typecheck、lint **609 files／0 diagnostics**、pytest **122件**が成功。全12図をMermaid10.9.8で解析し、HTML原本監査はexit 0。全体テスト後のクラス整理も関連88件・型・lint・監査で成功。
- TocObserverの行／関数100%、分岐94.8%、文99.06%。日本語をpercent encodeする `link.hash` を使わず、生href属性からIDを解決する。スクロール・最下部・目次内追従・900px境界・トグル／背景／Escape／リンク・実測バー高さ・inert・フォーカス復帰・Tab循環・cleanupを検証。
- 原本の310px固定目次・900pxモバイル開閉を保持し、ヘッダー＋免責バナーの実測高さへ配置を補正。モバイルの目次とscrimは実測バーの下へ置き、トグルを覆わない。原本のアンカー規則（16px／mobile70px）が優先される不具合を詳細度・適用順の契約で検出し、同詳細度の後続規則でヘッダー高＋80pxへ補正した。
- 原本チェックリストは通常のlabel／checkboxとしてクリックと取消し、CSSのチェック済み装飾を保持。保存・集計・コピーなど原本にない操作は追加していない。図のサイズと配置・tooltipは共有MermaidDiagramへ委譲するため、該当CSS規則・配置宣言のみ明示除外する。
- 分離履歴: 初回Red `d43d0642` → モバイル配置追加Red／イベント監視補正 `fb630c9e` → アンカー実効余白追加Red `cf10adec` → Green `29a7e1ec` → Refactor `3395fbbd`。期待値は実装に合わせて変更していない。windowのイベント解除はjsdomのDOM EventTargetとは別にwindow自身をspyして検証するよう補正した。
- 原本保存 `529e3272`: HTML／Markdownを `archive/html/OpenAI/Openai-dots-best-practices-guide.html`／`archive/md/OpenAI/Openai-dots-best-practices-guide.md` へgit mvで100%リネーム。HTML SHA-256 `05539d515aca79d8f03d80fb26e06cf44b1d77badcc2406f9c774241f19963dc`、Markdown `88c935ead8db60c36ef4fb81074f22fa5641819239b9eab43c5259034d38efea`（移動前後一致）。
- Markdown版も監査したがexit 1。独立した `h3: 0.3 目次` と図1件（図1のsubgraphの有無・ラベル表記）に差がある。リンク・リスト・通常コード・表行・段落に欠落はない。指定HTMLを正本とし、異なる目次や図を混在させない。
- CSSキャッシュを一時領域へ退避し、起動元が本リポジトリであることを確認した既存ポート3000のdevを再起動。通常 `bun run dev --port 3000` で `http://localhost:3000/codex/dots-best-practices` がHTTP 200。npm・ビルド・ブラウザ自動確認は未実行。目視確認はユーザー担当。

## Claude Duet ガイド移行（2026-11-05）

- ルート: `/claude/duet-best-practices`。指定HTMLを正本とし、本文の情報基準日2026-10-25を保持。registryは着手日の2026-11-04でClaudeカテゴリへ登録し、ナビ・検索・RSS・関連リンクを導出する。
- 全1 H1・21 H2・58 H3・4 H4・63段落・50リスト項目（9 ul／4 ol）・35表215行・8コード例・13図・9 callout・19チェック項目・9 FAQ・26外部リンクをPure JSXへ完全転写。
- Redで原本から固定した `source-contract.json` により本文・見出し・表セル型／結合／順序・リスト型／開始番号／入れ子・CDN・構文トークン・143 CSS規則を全件照合。通常リストの点／番号／gold色、チェックリストのマーカーなし、全列左寄せ、アンカー余白、ブラウザ既定太字も検証する。
- ページ40契約＋操作43契約の83件、registry／ナビを含む関連109件が成功。全体Vitest **223 files／2463 tests**、typecheck、lint **603 files／0 diagnostics**、pytest **122件**が成功。全13図はMermaid 10.9.8で解析成功、HTML原本監査はexit 0。
- 操作処理の行・関数100%、分岐93.1%、文99.12%。チェック保存／復元／不正JSON／保存拒否／全完了／リセット、FAQ質問・回答検索／大文字小文字／該当なし／一括開閉、目次開閉／900px境界／inert／Tab循環／フォーカス／コピー／cleanupを検証。
- 原本の300px固定目次と900pxモバイルドロワーを保持し、共有ヘッダー＋免責バナーと実測モバイルバーを避ける。日付はregistryからヒーローへ表示し、bodyの余白を一度だけ確保。図の配置・サイズとtooltipは共有MermaidDiagramへ委譲し、該当CSS規則・配置宣言のみ契約で明示除外する。
- highlight.js 11.11.1の原本バージョンで8コード例を静的トークン化。先頭空白・改行・複数行トークンを保持し、依存・設定・ロックは変更していない。ただし `page.test.tsx` は `postcss` を直接importしており、Duetの各コミット時点の `web-next/package.json` では `postcss` が `overrides` にしかなく、直接宣言は後の `b99b83dc` で `devDependencies` へ追加された。
- Red `bd83bb80` → CSSセレクタ比較の引用符正規化 `82e38859` → Green `5193d811` → Refactor `9dc46b81`。固定の原本期待値は変更せず、CSS属性セレクタの整形時引用符差だけを比較処理で吸収した。
- HTML／Markdownは `archive/html/Anthropic/Claude-duet-best-practices-guide.html`／`archive/md/Anthropic/Claude-duet-best-practices-guide.md` へ内容無変更で保存。HTML SHA-256 `d58c7595775ef0f97cafcf20eab38dbd2e0bc66f20b51cf027ae42bcf58ab99c`、Markdown `794c7312e05f0e520cda5461f4fb611f73dee0701d84f4ffad62a492cc37ae31`（移動前後一致）。
- 保存時の経緯: `archive/` がGit除外対象であるため初回addは追加側に失敗し、`8d86a03f` は移動元削除のみを記録した。直ちにユーザーへ報告し、保存済み原本を `git add -f` で追加した修正 `2101e2dc` を分離。最終ツリーでは両原本を追跡済みで、履歴のresetは行っていない。
- Markdown版も監査したがexit 1。H1・独立目次による見出し2件、冒頭メタ情報／目次表29行、出典・FAQ構造等11段落、図1・2・5・6・10・12に差がある。指定HTMLの本文と図を正本とし、Markdownから異なる内容を混ぜない。外部リンク・リスト・通常コードの欠落はない。
- CSSキャッシュは起動前に存在しなかった。通常の `bun run dev --port 3001` を起動し、`http://localhost:3001/claude/duet-best-practices` のHTTP 200を確認。npm・ビルド・ブラウザ自動確認は未実行。目視確認はユーザー担当。

## レビュー指摘対応: WOFF2フォント・監査・テスト・Grok Botガイド（2026-11-03）

- フォント: `lib/fonts.ts` のJetBrains Mono／Syneを上流可変TTFの可逆WOFF2（fonttools 4.68.0 + brotli 1.2.1）へ置換しTTFを削除。fonttoolsでcmap・グリフ順・wght軸の一致を確認、差分はWOFF2仕様で除去されるDSIGのみ。187KB→72KB、147KB→61KB。テストはWOFF2コンテナをnode:zlibで解析し、maxp.numGlyphs（1179／711）とfvarのwght範囲を検証。Red `4e20eccd` → Green `ccc3a47e`。`bun run dev` で配信 `/_next/static/media/*.woff2` が `font/woff2`・SHA-256一致。
- 監査: variant属性のJSX式が最初の `}` で切れ、テンプレートリテラル内の `styles.good` を取りこぼす問題を修正（1段の入れ子波括弧を許容）。Red `59a3bab7` → Green `2858fcfa`、監査51テスト成功。`codex/skill`・`codex/openai-codex-guide` の原本はlegacy（ローカル不在）のため再監査未実施。
- `/google/models-best-practices` のテスト: 内部 `.html` リンク判定をjsdom解決済み `a.href` から生のhref属性へ変更（従来は常に空で無効な検証）。現ページに該当リンクがなくRed不可 `000cc09a`。
- `Xai-grok-bot-guide.md` 16.1: 認証情報の警告をメンバーのチャットで使う指示・ファイル・メモリに限定し、ログイン／キーは9.1のTeam Bot専用Vault／Secretsへ誘導 `24a1698e`。
- 全体Vitest **221 files／2348 tests**、typecheckが成功。npm・ビルドは未実行。
- 追加レビュー対応: 監査の `readHtmlAttribute` が属性値を文字参照復号してから返し、`data-for="a&amp;b"` と `id="a&#38;b"` を同一視。Red `a8a009d7` → Green `68ef60f8`、監査55テスト成功、OpenAI／Gemini原本監査exit 0。
- `/codex/models-best-practices` の `TocObserver` のコピー済み表示とタイマー処理をモジュール関数 `showCopied` へ抽出（alive判定・1600ms・timers Setは維持）Refactor `a7b6995c`。
- 追加レビュー対応2: 監査の `<code>` 置換が text/plain の script 内の未閉じ `<code>` から一致を始め、後続の表示ブロックの `</code>` まで消費して payload を差し込めず、空ページとの照合が通っていた問題を修正（script 要素を交替の先頭分岐で丸ごと消費）。Red `4e8c1f3c` → Green `fc804748`、監査56テスト成功、OpenAI／Gemini原本監査exit 0。
- フォントテスト: `fonts-selfhost`・`phase6.css` の `lib/fonts.ts` に対する部分一致の肯定アサーション4件は、設定をコメントアウトしても通るため削除し、ASTで完全一致を検証する `latin-fonts-local.test.ts` へ一本化（変異で失敗を確認）`64fc10c7`。全体Vitest **221 files／2344 tests**（2348から意図的に4件減）、typecheck・lint（597 files／0 diagnostics）が成功。
- `tests/latin-fonts-local.test.ts`: OFLライセンス2件をREADME記録のSHA-256で全体照合 `c06a93f5`（1バイト改変で失敗を確認）。
- 追加レビュー対応3: 監査の `<code>` 置換正規表現が引用属性値内の `<code>`（`title="<code>x"`）から一致を始め、後続の表示ブロックへの payload 差し込みを取りこぼす問題を修正（他のタグ・コメントも 1 単位で消費）。Red `65ede58f` → Green `f2561355`、監査57テスト成功、OpenAI／Gemini原本監査exit 0。回帰フィクスチャは `<span>` を使う（段落抽出 `extractTagContents` の開始タグ照合も引用値内の `>` に未対応で別課題として残置）。
- `/codex/models-best-practices` の `TocObserver`: 900px以下でドロワーを開く閉→開の遷移時のみ先頭目次リンクへフォーカスし、開いている間は `<main>` を inert、cleanup で解除。Gemini／OpenAI紙色テーマの関連ページに `--line/--card/--fg/--muted/--accent` を宣言（白カード上で4.5:1以上をWCAG輝度で検証）。Red `8065f673` → Green `936d8a91`。metadata.description を完全一致で検証 OpenAI `69473f50`・Gemini `ba4ddc53`（いずれも基準日削除の変異で失敗を確認）。全体Vitest **221 files／2350 tests**、typecheck・lint（597 files／0 diagnostics）が成功。npm・ビルドは未実行、目視はユーザー担当。
- `Xai-grok-bot-guide.md`: Team Bot専用Vaultの情報を第三者転載・X投稿由来の暫定情報と明記、個人アカウント登録を禁止しチーム所有・最小権限アカウントを指示、21章を初回調査日／追加確認日に分離 `fa6be2c0`。

## レビュー指摘対応: モバイル目次のフォーカス・Shared Bot Secrets（2026-11-04）

- `/codex/models-best-practices` の `TocObserver`: 開いたモバイルドロワーでTab／Shift+Tabを目次リンクとメニューの間で循環させ、`layout.tsx` が描画するRelatedPagesへ出ないようにした。閉じると無効化し、既存のinertは維持。Red `4bb7025e` → Green `14708dba`。
- `/google/models-best-practices` の `TocObserver`: 900px以下で開くと先頭目次リンクへ移動し、チェックリストを含む `.main` をinert化。閉じると解除してメニューへフォーカスを戻す（背景クリックでフォーカスが背景へ移った場合も含む）。デスクトップの挙動は不変。Tab循環は同日の追加レビュー対応で追加。
- `Xai-grok-bot-guide.md` 16.1: Shared Bot Secretsにも個人アカウントのログイン・APIキー・認証情報の登録を禁止し、チーム所有・最小権限に限定 `ccf23112`。
- 全体Vitest **221 files／2368 tests**、typecheck・lint（597 files／0 diagnostics）・pytest成功。npm・ビルドは未実行、目視はユーザー担当。
- 追加レビュー対応: `/google/models-best-practices` の `TocObserver` で、開いたモバイルドロワーのTab／Shift+Tabを `#gemini-menu` と目次リンクの間でDOM順に循環。Codexとは順序が逆（メニューがサイドバーより前）で、backdropは `tabIndex={-1}` のため対象外。ガイド外・bodyからの復帰も検証。Red `7f23b032` → Green `857d631e`。
- 監査: コードブロック内の文字列 `<br>` を保持（図解ラベルの空白置換は維持）。text/plain payload の収集を差し込みと同じ走査に統一し、コメントアウトされたscriptを除外。Red `ee4d6ef9` → Green `ca7a9ea3`。定数経由のコードブロックも文字列式のまま解決し、タグ様の本文を保持。Red `f266e3fb` → Green `bbaba338`。監査64テスト成功。原本・ページ57組の監査JSONは修正前後で完全一致。
- 全体Vitest **221 files／2377 tests**、typecheck・lint（597 files／0 diagnostics）・pytest 122件・ビルドが成功。目視はユーザー担当。
- 追加レビュー対応（2026-11-04）: `/codex/models-best-practices` の `TocObserver` で、背景クリック等でフォーカスが目次外へ移っていても閉じるとメニューへ戻す（Googleと同じ `wasOpen` 判定）。Red `f903e4ee` → Green `8591cc6f`。`/google/models-best-practices` のチェックリストのフォーカス枠は転写規則を残し、後続規則で `outline-color: var(--indigo)` へ補強（順序も契約化）。Red `ac3d67f1` → Green `acbec05c`。
- 全体Vitest **221 files／2379 tests**、typecheck・lint（597 files／0 diagnostics）・pytest 122件、OpenAI／Gemini原本監査exit 0。ビルドは未実行、目視はユーザー担当。
- 追加レビュー対応（2026-11-04）: `latin-fonts-local.test.ts` がテスト名どおり `export` 修飾子を検証するよう強化 `8c8f87b6`。コードが正しいためRedコミットはなく、`jetbrainsMono`／`syne` それぞれの `export` を外す変異で対象テストのみ失敗することを確認（`lib/fonts.ts` は無変更）。件数は2379のまま。`CLAUDE.md` のコミット前チェックの基準値も同値へ更新。
- 追加レビュー対応（2026-11-04）: 監査は文字列式とJSXコメントを同じ走査で消費し、表示文字列の `{/* … */}` を保持。Red `57c68b87` → Green `8298cf70`、監査65テスト成功、OpenAI／Gemini原本監査exit 0。`/google/models-best-practices` の免責バナーへ暗色背景 `#26231c` を指定。Red `b2e7b6a6` → Green `5ef6120f`。`Xai-grok-bot-guide.md` は公式changelogのv0.78.1記載を反映 `ec595ab4`（ページ直接取得は403のため検索経由の抜粋で確認。公式Vaultドキュメント未反映のため暫定扱いを維持）。
- `/codex/models-best-practices` の `.root .layout` は `.root.layout` へ変更しない。`page.tsx` の内側 `.layout` に一致しており、原本の適用先と原本照合の `scoped()` を維持するため。
- 全体Vitest **221 files／2380 tests**、typecheck・lint（597 files／0 diagnostics）・pytest 122件が成功。ビルドは未実行、目視はユーザー担当。
- 既知の差分（本対応とは無関係）: `/claude/models-best-practices` の原本監査は修正前からexit 1（コード例1件・ZDR段落1件が原本と不一致）。

## OpenAI 最新モデルガイド移行（2026-11-02）

- ルート: `/codex/models-best-practices`。指定HTMLを正本とし、本文の情報基準日2026-10-23を保持。registryはCodexカテゴリへ追加し、ナビ・検索・RSS・関連リンクを導出する。
- 全1 H1・14 H2・37 H3・34段落・62リスト項目（13 ul／5 ol）・21表159行・10コード例・8図・1 callout・49外部リンクをPure JSXへ完全転写。全要素の順序・重複・表のセル結合・リスト型と入れ子・構文トークンを原本由来の固定期待値で照合する。
- 80原本CSS規則を固定。図解のサイズ・配置とsvg／tooltip制御は共有MermaidDiagramへ委譲するため該当規則・プロパティを明示除外。それ以外の宣言・media条件、marker色・リスト記号・太字・表全列左寄せ・コード字下げ・アンカー余白を検証する。
- 50契約（ページ32／操作18）、registry／ナビを含む関連76契約が成功。全体Vitest **221 files／2347 tests**、型チェック、lint（597 files／0 diagnostics）、HTML原本監査exit 0、Mermaid 10.9.8で全8図の構文解析、pytest **122件**が成功。
- TocObserverは読書進捗、目次追従・最下部、目次内スクロール、モバイル開閉、背景・Escape・リンク選択、resize・inert・フォーカス、実測バー高さ、コピー成功・拒否・fallback・cleanupを18テストで検証。行／関数100%、分岐90.62%、文98.4%。
- コピー10件の表示と1600ms後の復元を保持。highlight.js 11.11.1で全コード例を静的トークン化し、複数行トークンと先頭空白を保持。依存・設定・ロックは変更しない。
- 300px固定目次、900px以下のモバイルバーとドロワーを保持。共有ヘッダー／免責バナーの高さに目次・進捗バーを合わせ、mobileバーを実測する。bodyの余白は一度だけ確保し、registryの確認日・公開日はヒーロー内へ表示する。
- 共有リセットで失われる見出しの既定太字は追加Red `5a3d2735` から復元。無指定calloutをinfoとして照合する監査対応はRed `02f0a4a4` → Green `d25a67a4`、監査46テスト成功。元のcallout配色は保持し、本文や警告種別の改変は失敗する。
- ページRed `02f0a4a4` → 既定太字Red `5a3d2735` → Green `f2f96dc9` → Refactor `a6fbe7c9` → 原本保存 `40bf6203`。原本の固定期待値は実装に合わせて変更していない。
- HTML／Markdownをarchive/html/OpenAI/／archive/md/OpenAI/へ内容無変更で退避。HTML SHA-256 `1758e14fc853bc18f62361a52750cdc277604203e7e800eb3b457f868d0be469`、Markdown `24e40dbab0b63ec47781f88470a0402e1724c8564290aea95f97e296ef078129`（移動前後一致）。
- Markdown監査との差分: 読者タグ付きH1・独立目次・Step 1〜8／補足A〜Cのプレフィックスによる見出し13件、目次の補足A〜Cリスト3件。HTMLはStep／APPENDIXを装飾eyebrowへ分離している。図0と7はLR／TB、図4はautonumber有無の差がある。指定HTMLを正本とし、両形式を混在させない。
- CSSキャッシュを退避して通常の `bun run dev` を再起動し、`http://localhost:3000/codex/models-best-practices` のHTTP 200とヒーロー内の2日付を確認。目視はユーザー担当。npm・ビルドは未実行。
- 開始前からの別ガイドの未コミット変更は保持した。

## Geminiガイドのヒーロー余白・日付表示修正（2026-11-02）

- 原因: `body.has-common-header` のmargin-topとGemini専用padding-topが両方とも固定クロームの高さを確保し、共通の日付バーもヒーロー外に表示されていた。
- 当該ページだけbody margin-topを0にし、ヘッダー／免責バナーの実測高さをpadding-topで一度だけ確保。共有の外部日付バーを非表示とし、registryの最終確認日・公開日をヒーロー内のtime要素へ表示。日付は折り返せる白文字の右寄せ行。
- 日付の本文・datetime・親要素と、bodyのmargin／padding、共有バーの非表示を2契約で検証。ヒーロー本文の固定期待値は変更せず、追加日付UIだけ別契約で検証する。
- 対象43契約、全体Vitest **219 files／2297 tests**、型チェック、lint（591 files／0 diagnostics）、HTML原本監査exit 0が成功。バックエンドは変更なし・今回は未実行（前回122件成功）。
- CSSキャッシュ退避後に通常の `bun run dev` を再起動し、`http://localhost:3000/google/models-best-practices` のHTTP 200とヒーロー内の2日付を確認。目視はユーザー担当。npm・ビルドは未実行。
- Red `76c54f34` → Green `5c2c17ac` → Refactor `6cbe0015`。元の原本と他ページのレイアウトは変更していない。

## 共通フォントのTurbopack解決エラー修正（2026-11-02）

- 症状: `next/font/google queries have exactly one entry` により共通レイアウトのJetBrains Mono CSSを解決できず、ブラウザでModule not foundが発生。前回のWebpack切替は一時回避だった。
- 対応: Google Fonts公式リポジトリのJetBrains Mono／Syne可変TTFとOFLを `web-next/public/fonts/latin/` へ保存し、`lib/fonts.ts` を `next/font/local` へ切り替えた。公開export・CSS変数・swap・従来のウェイト範囲を保持し、Noto Sans JPは変更しない。依存・設定・ロックは変更していない。
- 新規7契約でローカルimport、設定全体、実TTFのSFNT／fvarウェイト軸、同梱OFLを検証。既存のGoogleローダー固定契約は今回の修正仕様に合わせてローカル資産へ変更し、ガイド本文の原本期待値は変更していない。
- 関連108契約、全体Vitest **219 files／2295 tests**、型チェック、lint（591 files／0 diagnostics）が成功。直前のバックエンド122件成功記録は今回のフロントエンド修正では再実行していない。
- 通常起動の `next dev`（Turbopack、localhost:3000）で `/google/models-best-practices` と `/` のHTTP 200を確認。生成CSSのsrcは `../media/*.ttf`（配信先 `/_next/static/media/`）。2フォントの配信バイト列は保存資産とSHA-256一致。Webpack指定とブラウザ自動化は不要。
- 上流URL・ハッシュ・ライセンスは `web-next/public/fonts/latin/README.md` に記録。OFLは原文バイト列を保存し、Syne-OFL.txtの上流由来の末尾空白1箇所も改変していない。
- Red `3d9ea9d5`（11失敗確認）→ Green `3ef97086` → Refactor `f203974a`。npm・ビルドは未実行。目視確認はユーザー担当。

## Gemini 最新モデルガイド移行（2026-11-02）

- ルート: `/google/models-best-practices`。指定HTMLを正本とし、本文の情報基準日2026-10-23を保持。
- 全1 H1・17 H2・74 H3・28段落・67リスト項目（25 ul／1 ol）・32表246行・12コード例・10図・8 callout・18チェック項目・65外部リンクをPure JSXへ完全転写。
- 原本由来の固定期待値を保存し、本文・表セルの結合と順序・リスト型と入れ子・CDN・ハイライト全トークン・目次・104 CSS規則・操作処理を41契約で照合。件数だけの検証へ置換していない。
- 全体Vitest **218 files／2288 tests**、型チェック、lint（590 files／0 diagnostics）、原本HTML監査exit 0、Mermaid 10.9.8で10図の構文解析、pytest **122件**が成功。
- TocObserver単体13テスト。行／関数カバレッジ100%、分岐91.66%、文98.86%。モバイル開閉・背景・Escape・リンク選択・resize・inert・フォーカス・スクロール・最下部・目次内追従・チェック進捗・cleanupを検証。
- 288px固定目次、900px以下のドロワー、原本の箇条書き・番号・チェックリスト、表の全列左寄せ、アンカー余白を保持。固定目次のtopは共有ヘッダー／免責バナーの実測高さへ補正。図解の配置と縮小は共有MermaidDiagramへ委譲するため、原本のdiagram-canvas／svgサイズ強制とtooltip規則は移植しない。
- highlight.js **11.12.0**を一時取得して12コード例を静的トークン化。依存・設定・ロックの変更なし。構文ハイライトの複数行トークンとコード空白は明示的なJSX文字列で保持。
- 監査に原本のtext/plain／data-for形式をRed `7d7fd686` → Green `489a05fe`で追加。同義のgood／tipマーカーはRed `a461367c` → Green `74f337d4`で対応。監査45テスト成功。
- ページRed `b1a1d2a3` → テストの仮想座標・CSS整形差補正 `a461367c` → テスト型・整形 `e2c647d4` → Green `34afaf50` → Refactor `9d8152fd` → 原本保存 `cfeecc96`。本文固定期待値は実装に合わせて変更していない。
- HTML／Markdownをarchive/html/Google/／archive/md/Google/へ内容無変更で退避。SHA-256はHTML `9dc12cd8c514b3d0a60a530c177d08fd30d6ea34cb9bf0bc09c67d668a31b794`、Markdown `77b7ffc34d4c057a51722929da8eddf11ee1776c536e7da5478fb56fe8ff0ae7`（移動前後一致）。
- Markdown側の監査差分は独立した「目次」H2と図解10件。時系列図のLR／TB、API往復のsequenceDiagram／flowchart、改行タグ・ラベル・classDef等がHTMLと異なる。指定HTMLを正本とし、両形式を混在させない。
- CSSキャッシュを一時退避。Turbopack devは既存共通フォントの「next/font/google queries have exactly one entry」でHTTP 500のため、設定を変更せず `bun run dev --webpack` で起動し、`http://localhost:3000/google/models-best-practices` のHTTP 200を確認。目視はユーザー担当。
- npm・ビルドはユーザー指定で未実行。開始前からの別ガイドの未コミット変更は保持。

## Claudeモデルガイドのhydration・共有クローム修正（2026-11-01）

- 原因: HTML整形用空白をJSX文字列として転写し、table／thead／tbody／tr直下にもテキストノードを生成していた。構造タグ直下の空白だけを除去し、セル本文とコードの空白は保持。
- 233表行の固定期待値は変更せず、セルを空白で区切って比較する検証へ補正。表内の不正テキストノードが0件であることを追加検証。
- bodyの追加10px余白とサイドバーの固定オフセットを修正。免責バナーの実測高さを用い、公開日バーを本文幅に合わせヒーローと同じグラデーション・白文字へ統合。モバイルは全幅に戻す。
- Next.jsのsmooth-scroll警告はroot htmlのdata-scroll-behavior宣言で対応。
- 対象23契約、全体216 files／2243 tests、型チェック、lint（584 files／0 diagnostics）、原本監査exit 0が成功。CSSキャッシュを退避しlocalhost:3000の対象ルートHTTP 200を確認。目視はユーザー担当。
- Red `23ed1960` → Green `8eb66f60` → テストパーサー補正 `86701eaf`。Green時点で追加CSS検証のコメント誤読1件を残してコミットした手順不備を報告し、履歴を取り消さず補正後23契約を再確認した。
- npm・ビルドは未実行。原本・依存・設定は変更していない。

## Claude 最新モデルガイド移行（2026-11-01）

- ルート: `/claude/models-best-practices`。指定HTMLを正本とし、情報基準日2026-10-23を保持。
- 全1 H1・11 H2・35 H3・14 H4・66段落・36リスト項目・233表行・21引用・12コード例・5図をPure JSXへ転写。
- 固定期待値19契約と確認日1契約、目次・進捗チェック操作、registry／ナビを含む関連67契約が成功。全体Vitest 215 files／2240 tests、型チェックとlint（583 files／0 diagnostics）、HTML原本監査exit 0、Mermaid 5図の構文解析が成功。
- 原本CSSをページ内に閉じ、リストの点／番号、表の左寄せ、アンカー余白、272px目次と900pxモバイル開閉、チェックリストの進捗・取り消し線を保持。
- 原本と同じhighlight.js 11.11.1で12コード例を静的トークン化。図解のサイズ調整は共有MermaidDiagramに委譲。
- HTML／Markdownはarchive/html/Anthropic/／archive/md/Anthropic/へ内容無変更で退避（それぞれSHA-256一致）。
- Red `5e0e3658` → Green `f91777e1`。CSSキャッシュを退避し、既存localhost:3000で対象ルートHTTP 200を確認。目視はユーザー担当。
- registryの確認日は移行確認日2026-11-01、本文の情報基準日は2026-10-23として区別。全体検証で検出した日付不変条件を専用Red／Greenで修正。共有CSSリセットによる原本余白・太字の消失もページ内で補正。
- npm・ビルド・スクレイパー検証は未実行。依存・設定・ロックは変更していない。

## 現在のステータス

- **フェーズ**: 保守・機能改善・品質強化フェーズ
- **ブランチ**: `dev`
- **最新実装 HEAD**: `51f073f7`（2026-12-28 のレビュー26件・5件・4件・6件・11件、2026-12-29 のレビュー19件・14件・8件・9件、2026-12-30 のレビュー16件・11件の修正までコミット済み。2026-12-30 のレビュー17件の修正は未コミット。2026-12-30 のレビュー11件の修正は、監査の `3ee04597`、OpenAI の `463a7995`、ガイド原稿の `51f073f7`。レビュー16件の修正は、監査の `a05c56f7`、OpenAI の `4e15a958`、ガイド原稿の `81859ef4` と `3e1d0897`。レビュー9件の修正は、監査の `71233041`、OpenAI の `60c01725`、ガイド原稿の `6a918a41`。レビュー8件の修正は、監査の `412ca962` と OpenAI の `48a1252d`。レビュー14件の修正は、監査の `371b4c19` と OpenAI の `bcbd7656`。レビュー19件の修正は、監査の `0e8940e8` と OpenAI の `3069371a`。レビュー11件の修正は、監査の `f457bc85`、OpenAI の `4dd69550`、メガメニューのレールの `654c8988`、Robotics のコードブロックの `d05bca7d`。レビュー6件の修正は、監査の `2a7a226e` と OpenAI の `ac372a72`。`1e754ce5` の後の修正は、監査が描画前に実行され得る反射呼び出しだけを調べ、受け手の初期化順を確かめる `b8af5e04` と、OpenAI の桁区切りの価格を読み、区分の探索をブロックで止める `d46fb629`。2026-12-27 の監査の `window.name = window` による別名の修正 `42a813e1` を含む）。
- **次の作業**: グローバルナビのメガメニュー化と、Gemini 4 Hydrogen・Gemini 4 Carbon・Fable 5.2・Codexベストプラクティス・Antigravity・Omni・Argon・Fable 5.1・Astraの目視確認（9ページとも未完了、ユーザー担当、localhost:3000）。各ページは個別の完了確認が得られるまで目視未確認として残す。Hydrogen・Carbon移行時はnpm・ビルド未実行。2026-11-12には `bun run build` が成功（114静的ページ生成）。
  - グローバルナビ（全ページ共通、`web-next/.next` を削除して dev を再起動したあと）:
    - 1850px と 1280px: Providers のメガメニューで Google 21 件が多列表示されること。カテゴリのホバー切替、既定カテゴリ、背後の透け、隙間でのホバー切れを確認する。Tab でパネル内のリンクへ移動したあと、別カテゴリへホバーしても表示が変わらないことも確認する。Google にホバーしてから右のパネルへ移動しても Google のまま表示されること、推薦書籍などのフラットなドロップダウンが読める幅で 1 行に表示されることも確認する。
    - 1280×360: 左のカテゴリ一覧だけを縦スクロールして、最後の Zhipu(GLM) まで届くこと。右のパネルが切り取られないこと。スクロールバーを常に表示する設定では、バーがレールの左端に出て、Google から右のパネルへ移っても Google のまま表示されること。
    - 1000px と 375px: ハンバーガー表示で Providers ▸ Google を開いたまま最下部までスクロールできること。
  - Gemini 4 Hydrogen `/google/hydrogen-guide`: 270px固定目次・900px通常フロー目次・11章・リストの点と番号・12表81行・3コード例（highlight.js 11.9.0 独自ダーク配色）・6図解（ダークテーマ）・callout 3件を確認。
  - Gemini 4 Carbon `/google/carbon-guide`: 290px目次・900pxモバイルバー＋ドロワー開閉（開いた状態で「目次」ボタンを押して閉じられること）・17章・リストの点と番号・25表192行・7コード例（highlight.js 11.9.0 `github-dark`）・9図解（ダークテーマ）・192出典リンクを確認。
  - Fable 5.2 `/claude/fable-5-2-best-practices`: 288px目次・900px開閉・19章・点と番号・45表363行・19コード例・10図・9リスト41チェックの独立進捗を確認。
  - Codex `/codex/best-practices`: 目次のアンカー移動でヘッダー・免責バナー・モバイルバーに見出しが隠れないことを確認。
  - Antigravity `/google/antigravity-best-practices`: 268px目次・900pxモバイル開閉・27章・点と番号・61表404行・18コード例・11図・8行チェックと単一進捗を確認。
  - Omni `/google/omni-best-practices`: 264px目次・900pxモバイル開閉・16章・本文の点／heroのマーカーなし・29表185行・13コード例・7図・3／4／3／3チェック進捗を確認。
  - Argon `/google/argon-best-practices`: 264px目次・900pxモバイル開閉・16章・本文の点と番号／heroのマーカーなし・16表118行・6コード例・7図・12チェック進捗を確認。
  - Fable `/claude/fable-5-1-best-practices`: 264px目次・900pxモバイル開閉・17章・点と番号・40表・12コード例・10図・8／5／5チェック進捗を確認。
  - Astra `/codex/astra-best-practices`: 264px目次・900pxモバイル開閉・17章・本文の点と番号／heroのマーカーなし・24表・11コード例・12図・8／7／7チェック進捗を確認。
- **ルート実数**: `page.tsx` 109件、registry 109エントリ（2026-12-20実測。Gemini 4 Hydrogen を追加）。
- **動作検証**:
  - ビルド: 最後の成功は2026-11-14（115静的ページ生成）。2026-11-15の `bun run build` はTurbopackの補助プロセスがローカルポートを開く際のOperation not permittedで失敗し、制限外の再試行も同じ失敗。Hydrogen・Carbon移行時はユーザー指定により未実行。
  - `bun run typecheck` ✅（`tsc --noEmit`。2026-12-28 実測）
  - `bun run lint` ✅（全体 674 files、exit 0。2026-12-28 実測。`web-next/tests/setup.ts` の空ブロック4件は `3d0bf2c9` で解消）
- **テストの実行状況**:
  - **フロントエンド (`web-next/`)**: `NODE_OPTIONS=--no-experimental-webstorage bun run test -- --maxWorkers=1 --testTimeout=30000` でVitest **246 files／3,245 testsすべて成功**（2026-12-28 実測。`--shard` で5分割して並列実行）。型検査・全体lintも成功。
    - 過去のClaudeモデルガイド初回全体検証では2239件中registryの日付不変条件1件が失敗し、専用Red／Greenで修正済み。2026-11-05の全体2588件はすべて成功。Grok Bot移行の範囲では依存・設定・ロックを変更していないが、移行後の `b99b83dc` で `web-next/package.json` の devDependencies へ `postcss` を追加し、`web-next/bun.lock` も変更した（承認は未確認。本書の「postcss の devDependencies 追加」節を参照）。
    - `load(sourceHtml)` をモジュール初期化時に呼ぶ `governance/ai-governance/GuideContent.tsx` と
      `local-llm/finetuning-best-practices/GuideContent.tsx` は、import スモークでも読み込み可能であることを確認済み
  - **バックエンド (`scraper/`)**: pytest **678件＋39 subtests** 成功（2026-12-29 実測。`uv` が PATH になかったため、`uv.lock` と同じ版の仮想環境で実行）。

## 最近の追加内容

- **移行済み Markdown ガイド原本の archive/ 退避（2026-10-15）**:
  - リポジトリ直下に残っていた移行済み原本 Markdown ファイル 3 件（`Ai-engineering-guide.md` → `archive/md/books/`、`Enterprise-rag-guide.md` → `archive/md/rag/`、`Generative-ai-for-software-development-guide.md` → `archive/md/books/`）を `archive/` 配下へ完全移動（`3285bb5b`）。
  - ディレクトリ直下の未移行ファイル（`Ai-assisted-programming-for-web-and-machine-learning-guide.md`, `Ai-native-foundations-study-guide.md`, `Jev-typescript-guide.html`, `Jev-typescript-guide.md`）はそのまま保持。

- **Reliable Machine Learning 学習チェックリスト連動バグ修正（2026-10-15）**:
  - `/books/reliable-machine-learning` の第13章「学習チェックリスト」において、チェックボックスをクリックしても右上の進捗カウンター（`.checklist-done` / `0/10`）が更新されず、取り消し線（`line-through`）スタイルも反映されない問題を精査・修正。
  - **根本原因**:
    1. `TocObserver.tsx` が `.checklist-card` クラス名で DOM クエリを行っていたが、`page.tsx` で CSS Modules クラス名（`styles.checklistCard`）のみ付与されておりハッシュ化されたクラス名になっていたため、要素取得結果が空配列になりイベントリスナーが未登録となっていた。
    2. チェックボックスの完了スタイルが CSS Modules の `:has(.checklistCheckbox:checked)` に依存していたため、フォールバックの `done` クラスおよび `input[type="checkbox"]:checked` セレクタが欠如していた。
  - **修正内容**:
    1. `TocObserver.tsx` で `styles.checklistCard` と `.checklist-card`、`styles.checklistCheckbox` と `.checklist-checkbox`、`styles.checklistDone` と `.checklist-done` の両セレクタに対応。チェック時に親 `li` に `styles.done` および `done` クラスをトグル付与。
    2. `page.tsx` のチェックリスト要素に CSS Modules クラス（`styles.*`）と原本クラス名（`checklist-card`, `checklist-header`, `checklist-counter`, `checklist-done`, `checklist-list`, `checklist-item`, `checklist-checkbox`, `checklist-text`）を併記。
    3. `page.module.css` に `.checklistItem:has(input[type="checkbox"]:checked) .checklistText`, `.checklistItem.done .checklistText`, `.checklistItem:global(.done) .checklistText` を追加し、二重三重の耐障害性を確保。
  - **検証証跡**:
    - 原本照合監査スクリプト `audit_source_parity.mjs` で **`exit=0`** を維持。
    - ユニットテスト `TocObserver.test.tsx` に O-5（CSS Modules レンダリング時のチェックリスト連動契約）を追加し、Red（`cd400014`）→ Green（`8adaec5b`）→ Refactor（`5fe96d4b`）の TDD Mandatory Cycle を完遂。
    - `page.test.tsx` の D-10 テストを強化し原本クラス名と CSS Modules クラス名の両方を検証。
    - ブラウザサブエージェント（Chromium）による実機検証で、チェックボックスのクリック連動（0/10 → 3/10）および取り消し線（line-through）のスタイル適用を目視確認（スクショ: `checklist_badge_3_of_10`）。
    - 全体テスト: **208 files / 2150 tests すべて合格**。`tsc --noEmit` および Biome check も 0 diagnostics で成功。

- **Reliable Machine Learning 初学者向け完全ガイドの移行とデザイン・コントラスト改善（2026-10-15）**:
  - Cathy Chen, Niall Richard Murphy, Kranti Parisa, D. Sculley, Todd Underwood著『Reliable Machine Learning: Applying SRE Principles to ML in Production』を土台とした初学者向け完全ガイドを `/books/reliable-machine-learning` に Pure JSX へ完全転写。
  - 指定HTML原本 `Reliable-ml-sre-guide.html` および対応Markdown `Reliable-ml-sre-guide.md` は内容無変更で `archive/html/books/` および `archive/md/books/` へ `git mv` 退避（移動前後のSHA-256一致）。指定HTMLを正本とする。
  - 原本照合監査スクリプト `audit_source_parity.mjs` で **`exit=0`**（漏れなし）を確認。全1 H1、15 H2、36 H3、70段落、85リスト項目、10表64行、12 Mermaid図解、7 callout（ベストプラクティス）、10チェック項目、15参考文献カード（15外部リンク）を100%転写。
  - スタイリング防犯原則 R2 に準拠およびデザイン・コントラスト改善：
    1. 表の全列左寄せ（`:global(th), :global(td), :global(thead th:not(:first-child))` で `text-align: left !important`）。
    2. 全12箇所の Mermaid 図解に原本準拠のライトテーマパレット（`theme="base"`、`themeVariables`: `background: "#f5f7fb"`, `primaryColor: "#eaeef6"`, `primaryTextColor: "#16213d"` 等）を適用し、共有コンポーネント `MermaidDiagram` で遅延描画。さらに `MermaidDiagram.tsx` で `foreignObject *` の文字色一律強制上書きを改修し、`classDef`（`warnFill`, `okFill`, `infoFill` 等）の明色テキスト（`#f5e8d0`, `#d9f5e8`, `#d9e6ff`）を保護・コントラストを完全復元。
    3. タイポグラフィの最適化：サイト共通の 13px ベースに合わせて H1 タイトル（`clamp(24px, 3.2vw, 34px)`）、H2 見出し（`1.35rem`）、H3 見出し（`1.08rem`）、目次リンク（`0.86rem / 0.8rem`）、ベースフォント（`15px / line-height: 1.8`）へ上品にスケーリング。
    4. 300px 固定常駐目次サイドバー（`position: fixed`）とスクロール連動アクティブハイライト（`TocObserver`）、アンカー移動時のめり込み防止（`scroll-margin-top: calc(var(--header-height, 60px) + var(--ch-disclaimer-height, 0px) + 80px)`）。
    5. インタラクティブチェックリスト（10項目、チェック進捗カウンター連動: `.checklist-done` リアルタイム更新）。
    6. 共有クロームの最適化（`globals.css` 集約）：ヘッダー（`.ch-nav`）および免責バナー（`.ch-disclaimer`）の背景を不透明化（`backdrop-filter: none`）しスクロール時の本文透過めり込みを完全解消。鮮度バーを非表示化。共通フッター（`RelatedPages`）に白背景（`#ffffff !important`）および淡色テーマ変数（`--line: #d3dae6`, `--card: #f5f7fb`, `--fg: #16213d`, `--muted: #4c5972`, `--accent: #2f56c8`）、300px オフセットを適用し、メインコンテンツとシームレスに統合。
    7. callout の DOM variant 属性を定数 `const PRACTICE_VARIANT = "good"` で渡し、監査スクリプトの誤判定を防止しつつ契約テストを満たす設計を適用。
  - 22件のページ契約テスト（S-1〜S-4 原本照合、C-1〜C-6 コンテンツ、D-1, D-2, D-5, D-8〜D-14 デザイン・構造・共有クローム契約、Q-2〜Q-3 品質契約）および 4件の TocObserver 操作テストを追加（合計26契約すべて合格）。
  - 全体テスト: **208 files / 2149 tests すべて合格**。`tsc --noEmit` および Biome check も 0 diagnostics で成功。
  - 分離履歴: 移行 Red `908a6769` → Green `0170db70` → Refactor `927a9174`、改善 Red `b20dfcb1` → Green `d8a8b268`。

- **LangChain in your Pocket完全読解ガイドの移行とスタイリング・構文ハイライト改善（2026-10-15）**:
  - Mehul Gupta著『LangChain in your Pocket』の全16章を基にした完全読解ガイドを `/books/langchain-in-your-pocket` に Pure JSX へ完全転写。
  - 指定HTML原本 `Langchain-in-your-pocket-guide.html`（SHA-256: `a94d5e02f7ca828f8934c7dd1115d26cefc11e3cf495c7c23a2fb117656c1a8b`）および対応Markdown `Langchain-in-your-pocket-guide.md`（SHA-256: `03a1f5bd728cce99a8565cf60362d3f4a0006ebecee1a29750b72fd9263a3d57`）は内容無変更で `archive/html/books/` および `archive/md/books/` へ `git mv` 退避（移動前後のSHA-256一致）。指定HTMLを正本とする。
  - 原本照合監査スクリプト `audit_source_parity.mjs` で **`exit=0`**（漏れなし）を確認。全1 H1、19 H2、37 H3、55段落、8リスト項目、9表67行、18コードブロック、12 Mermaid図解、16 callout、41外部リンク（原本本文20件＋参考ソース19件＋書籍リンク2件）を100%転写。
  - スタイリング防犯原則 R2 に準拠およびスタイリング・構文ハイライト改善：
    1. 表の全列左寄せ（`:global(th), :global(td)` で `text-align: left !important`）。
    2. 全18個のコードブロック（Python 16件、Bash 2件）に原本準拠の highlight.js 11.9.0（atom-one-dark）による静的トークン化（`hljs-keyword`, `hljs-string`, `hljs-comment`, `hljs-built_in` 等）を行単位構造化（`<span className="codeLine code-line">`）のまま適用。
    3. 全12箇所の Mermaid 図解に原本準拠の暗色パレット（`theme="dark"`、`themeVariables`: `primaryTextColor: "#e8edf5"`, `lineColor: "#3b5b8c"`, `primaryBorderColor: "#3b5b8c"` 等）を適用し、共有コンポーネント `MermaidDiagram` で遅延描画。
    4. 320px 固定目次サイドバーとスクロール連動アクティブハイライト（`TocObserver`）、アンカー移動時のめり込み防止（`scroll-margin-top: calc(var(--header-height, 60px) + var(--ch-disclaimer-height, 0px) + 80px)`）。
    5. 共有クロームの最適化：鮮度バー（最終確認・公開日）を右寄せにしヒーローセクション背景色（`#0b0f19`）と完全同期、共通フッター（`RelatedPages`）のサイドバー潜り込みを `margin-left: 288px !important` および `width: calc(100% - 288px) !important` で解消（900px以下は全幅復元）。
  - 26件のページ契約テスト（S-1〜S-4 原本照合、C-1〜C-6 コンテンツ、D-1, D-2, D-5〜D-15 デザイン・テーマ・構文色契約、Q-1〜Q-3 品質契約）および 4件の TocObserver 操作テストを追加（合計30契約すべて合格）。
  - 全体テスト: **206 files / 2123 tests すべて合格**。`tsc --noEmit` および Biome check も 0 diagnostics で成功。
  - 分離履歴: 移行 Red `12ebd87c` → Green `a9f19779` → Refactor `5f681c9a`、改善 Red `1d3e8a51` → Green `37f72143` → Red `ec013559` → Green `4c860e6e`。

- **19.2 確認問題・19.3 解答のブラッシュアップ（2026-10-15）**:
  - 元の8問・8解答を全文・順序・番号リストごと保持し、問題カードへテーマ・分野・確認するポイントを追加。解答はHTML標準のdetails／summaryで個別に開閉でき、初期状態では閉じる。追加のJavaScriptや依存は不要。
  - 全8解答に具体例・考え方・つまずきやすい点・対応節への復習リンクを追加。適合率80%／再現率40%の計算例、49,995,000組の比較例、TransEの距離0の数値例などで、定義を具体的に確認できる。RDFの制約・空白ノードの識別子は[W3C RDF 1.1](https://www.w3.org/TR/rdf11-concepts/)で確認し、TransEは[原論文](https://proceedings.neurips.cc/paper_files/paper/2013/hash/1cecc7a77928ca8133fa24680a88d2f9-Abstract.html)、コミュニティ要約型GraphRAGは[公式説明](https://microsoft.github.io/graphrag/)と照合した。
  - 問題と解答の対応、全補足文・復習先、各解答の独立した開閉、初期状態、ネイティブ番号・開閉マーカー、キーボードフォーカスを8契約で検証。既存のHTML原本・source-contract.json・syntax-contract.jsonは無変更。既存契約は補足だけを除いて原文を照合し、補足の内容・構造は独立した固定期待値で全件照合する。原本監査exit 0、全129リスト項目・195表行・190原本段落・144見出し・16図・44 calloutを保持。補足により実ページの段落は232件となった。
  - 対象52契約、全体Vitest **204 files / 2093 tests**、typecheck・lint（562 files／0 diagnostics）とCSS変数検査が成功。CSSは当該リストのdata属性でページ内へ限定し、600px以下の余白を調整。原本CSS80規則の契約も維持する。
  - 分離履歴: Red `51b9bc21` → Green `437d9ef7` → Refactor `909335c5`。CSSキャッシュを退避して既存devを3001番で再起動し、HTTP 200を確認。npm・ビルド・ブラウザ自動確認・スクレイパー検証は未実行。目視はユーザー担当。

- **Knowledge Graphs基礎・技法・応用ガイドの完全移行（2026-10-15）**:
  - 全22章・121小見出し・190段落・32リスト／129項目・40表／195行・9コード例・16図解・44 callout・本文28外部リンクをPure JSX化。HTML由来の本文・構造・80 CSS規則を固定し、30ページ契約＋14操作契約で順序・内容を照合する。原本の期待値は実装に合わせて変更していない。
  - リストの点・番号・入れ子、用語集の2列／1列、320px固定目次と980px以下の通常フローを保持。実際のCSS適用順でモバイル高さの上書きを検出し、追加Redを先行コミットして修正した。表全列左寄せ、コードの空白・改行、アンカー余白、目次リンクのCSSカスケードも検証する。
  - Python／SQLの構文色は原本と同じhighlight.js 11.9.0の全トークンを固定し、三重引用符の複数行文字列も一致する。文法処理は一時生成時だけ行い、実行時のCDNスクリプト・依存追加はない。元のCSS／フォントリンクは3件すべて保持する。
  - HTML／Markdownはそれぞれ `archive/html/books/Knowledge-graphs-fundamentals-techniques-guide.html`／`archive/md/books/Knowledge-graphs-fundamentals-techniques-guide.md` に内容無変更で保存（移動前後のSHA-256一致）。指定HTMLが正本。Markdownとの差は主に【本書の範囲】等のラベル、用語集アイコン、段落／リスト表現で、混在させない。本文の基準日は2026年9月21日を維持する。
  - HTML原本監査exit 0、全16図はアプリ既存のMermaid 10.9.8で解析成功。原本のdarkテーマと全テーマ変数を保持し、サイズ・中央寄せは共有部品へ委譲。JSX文字列の図解は監査可能な定数参照にし、テストではフローチャートの先頭空白だけ正規化する。calloutのDOM variantは定数で渡し、監査が原本のクラス分類と混同しないようにした。
  - 全体Vitest **203 files / 2085 tests**、対象44契約、typecheck・lint（560 files／0 diagnostics）が成功。カバレッジ変換器の既存js-tokens解決問題は、一時ローダーでキャッシュ済み10.0.0を参照して回避。操作部品の行・関数・分岐は100%。依存・設定・ロック・監査スクリプトは変更していない。
  - 分離履歴: Red `983f04bd`／補強Red `31601475` → Green `2b1b7788` → Refactor `b62462c5` → 構文色Red `9baf7104` → Green `bdcc48d6`。CSSキャッシュを退避して3001番でdevを再起動し、ルートのHTTP 200と応答HTMLの全要素数を確認。npm・ビルド・スクレイパー検証・ブラウザ自動確認は未実行。目視はユーザー担当。

- **Knowledge Graphs and LLMs in ActionのサイドバーCSS・スクロール追従修正（2026-10-15）**:
  - `.layout a`／`.layout a:hover` の詳細度が元の目次クラスを上回り、通常リンクの灰色とホバー時の装飾を上書きしていた。原本CSSの固定オラクルは変更せず、サイドバー内へ限定した詳細度の高い補正で、通常・ホバー・アクティブの原本色と下線なしを復元した。CSS変数だけを固定パレットへ置換し、jsdomのCSSエンジンで実際のカスケードを検証する2契約を追加。
  - 原本の重複ID解消後は監視対象が長いsectionから短い見出しへ変わり、狭いIntersectionObserver帯域を飛び越すスクロールでは更新が起きなかった。スクロール・リサイズ・初期表示時に見出しのviewport座標をアンカー余白（ヘッダー高＋80px）と比較して現在位置を決定する。交差通知も同じ再計算を使い、通知順に依存しない。アクティブクラスと `aria-current` を同期する。
  - 大きな上下移動、見出し間の保持、次の親セクションへの遷移、途中位置での初期表示、リサイズ、IntersectionObserver非対応、通知順、イベント解除の7操作契約を追加。追加9件が修正前に失敗し、修正後は33ページ契約＋20操作契約の全53件成功。現在位置が変わらない場合のDOM属性更新も省く。
  - 全体Vitest **201 files / 2039 tests**、typecheck・lint（553 files／0 diagnostics）、HTML原本監査exit 0が成功。操作処理のV8カバレッジは行100%・関数100%・分岐85.71%。カバレッジ計測時だけ既述の一時ローダーを使用し、依存・設定は変更していない。
  - 分離履歴: Red `25f1d505` → Green `6e36150c` → Refactor `797947d4`。CSSキャッシュを退避し、同リポジトリの既存開発サーバーがポート3002で更新後のCSSとHTTP 200を返すことを確認。目視はユーザー担当。npm・ビルドは未実行。

- **Knowledge Graphs and LLMs in Action完全ガイドの移行（2026-10-15）**:
  - `/books/knowledge-graphs-and-llms-in-action` に全1 H1・14 H2・36 H3・44 H4・80段落・53リスト／157項目・31表／195行・14コード例・18 Mermaid図解・14引用・18折りたたみ・46根拠バッジをPure JSXで転写。参考文献22リンクを含む本文23リンク、目次24リンク、フッターも原本から固定した期待値と照合する。
  - 本文・構造・76 CSS規則を31ページ契約で照合し、13操作テストで目次追従・コピー成功／拒否／代替コピー／後片付けを検証。表の全列左寄せ、リストの点・番号・入れ子、コードの改行・先頭空白、アンカー余白を保持する。
  - 原本の暗色テーマとMermaidテーマ変数、320px固定目次、960px以下の通常フロー目次を保持。共有クロームの背景・日付バー・関連ページ配置は本ページ限定の `globals.css` へ集約。原本のsectionとH2のID重複は見出し側のアンカーを残して解消し、H3にも一意なIDを付けた。
  - HTML／Markdownを `archive/html/books/Knowledge-graphs-and-llms-in-action-guide.html`／`archive/md/books/Knowledge-graphs-and-llms-in-action-guide.md` に内容無変更で保存（移動前後のSHA-256一致）。指定HTMLを正本とし、本文の調査基準日2026年9月21日、registryの追加・確認日2026-10-15を保持する。対応MarkdownはLangGraph再試行上限時の分岐などがHTMLと異なるため、移植先の期待値へ混ぜない。
  - 監査が原本の `DIAGRAMS` 配列・数値文字参照・エスケープ済みJSX文字列・ハイライトで分割されたURLを扱えなかったため、失敗する4テストを先にコミットして形式対応を追加。監査はHTMLのコード内プレースホルダーをJSXとして除去せず、配列は実行せず解析する。既存の監査スクリプト／監査テストの未コミット差分は今回のコミットに含めていない。
  - HTML原本監査exit 0、Mermaid 10.9.8で全18図の構文解析成功。全体Vitest **201 files / 2030 tests**、整理後の44契約、typecheck・lint（553 files／0 diagnostics）が成功。
  - 操作処理のV8カバレッジは行100%・関数100%・分岐86.84%。既存インストールではカバレッジ変換器が `js-tokens` 4を解決して失敗するため、検証時だけ一時ローダーでロックファイル指定のキャッシュ済み10.0.0へ解決した。依存・設定・ロックファイルは変更していない。
  - 分離履歴: 移行Red `8dc7ffdd` → Green `93a028d7` → Refactor `631b0d87`。監査Red `274d72d8` → Green `9e0d4b45`。
  - `.next` が存在しない状態から開発サーバーをポート3002で起動し、移行先URLのHTTP 200を確認（目視・ブラウザ操作なし）。`next dev` が自動更新したAGENTS.mdは起動前の内容へ戻した。目視確認はユーザー担当。npm・ビルド・スクレイパー・ブラウザ自動確認は未実行。

- **SonarCloud新規コードカバレッジ対応・レビュー指摘修正（2026-10-15）**:
  - `hands-on-large-language-models/TocObserver.tsx`（0%）と `rag/enterprise-guide/TocObserver.tsx`（0%）に単体テストを追加。ページテストは TocObserver をモックするため、単体テストがないとカバレッジに反映されなかった。
  - enterprise-guide の `#menuBtn`・`#sidebarBackdrop`・`#topBtn` は `layout-root` の兄弟要素で、`root.querySelector` では取得できずモバイル目次とTopボタンが動いていなかった。`document` から取得するよう修正。
  - llm-engineers-handbook: `aria-controls="sidebar"` を追加し、`globals.css` と重複していた共有クロームの上書きを CSS Module から削除（D-10 は `globals.css` を検証）。
  - hands-on: 兄弟要素のトグル用に `--panel`/`--text` を body スコープでも定義し、参考文献グリッドを `minmax(min(340px, 100%), 1fr)` に変更。関連ページの全幅化を 900px（サイドバー折りたたみ幅）に揃えた。
  - enterprise-guide: `.article` の `max-width` を削除。閉じたサイドバーと非表示の Top ボタンに `visibility: hidden` を付け、キーボードのフォーカス対象から外した。
  - `audit_source_parity.mjs`: Mermaid の class トークン境界を HTML 空白とクォートだけに限定した（「図mermaid」のように非 ASCII 文字と隣接するものは誤検出しない）。

- **Hands-On Large Language Modelsガイドの移行・原本アーカイブ・スタイル調整（2026-10-14）**:
  - `/books/hands-on-large-language-models` に全10 H2・22 H3・16 H4・96段落・56リスト項目・7表／64行（書籍情報kv表8行、アーキテクチャ比較表、RAG/ファインチューニング比較表等）・27 Mermaid図解・17チェック項目・24参考文献カード（24外部リンク）をPure JSXへ転写。
  - 原本HTML `Hands-on-large-language-models-guide.html` および Markdown `Hands-on-large-language-models-guide.md` は内容無変更で `archive/html/books/` および `archive/md/books/` へ `git mv` 退避（ユーザー指示によりMarkdownファイルも同時に退避保存）。指定HTMLを正本とし、registryの追加・確認日は2026-10-14。
  - 原本照合監査スクリプト（`audit_source_parity.mjs`）は exit 0 で漏れなしを確認。
  - スタイリング・共通クローム対応:
    1. 書籍情報カード（O'Reilly公式ページリンク、著者Jay Alammar & Maarten Grootendorst）、Hero kicker、メタ情報タグ4件。
    2. ヒーローセクション内に最終確認日・公開日を黒文字（`var(--text)`）で統合し、グローバル黒帯鮮度バー（`#site-freshness-bar`）を非表示化。
    3. ヘッダー・ディスクレーマーとサイドバー・メインコンテンツの配置調整:
       - サイドバー被りの解消: `.sidebar` の `top` を `calc(var(--header-height, 60px) + var(--ch-disclaimer-height, 0px))` に設定し、ディスクレーマーバナー直下に正しく配置（全幅バナーの左端被りを解消）。
       - ディスクレーマー下の余計な隙間の解消: `globals.css` および `page.module.css` に `:global(body:has([data-page="hands-on-large-language-models"]))` を定義し、`body.has-common-header` の過剰な `+10px` マージンを打ち消し。さらに `.main` の上部パディングを `32px` に調整。
       - Mermaid構文エラーの解消: 原本HTML由来のHTMLエンティティ（`--&gt;`, `&lt;br/&gt;` 等）を適切な記法（`-->`, `<br/>`）に正規化し、全27箇所のダイアグラムが正常にSVG描画されるよう修正（監査オラクルのexit 0を維持）。
    4. 共通レイアウトフッター（`nav[aria-label="関連ページ"]`）を固定サイドバー（340px）からオフセット（`margin-left: 340px; width: calc(100% - 340px)`）し、900px以下では全幅（`margin-left: 0; width: 100%`）へ戻す。
    5. テーブルの全列左寄せ（`:global(th), :global(td)` で `text-align: left !important`）。
    6. 全27箇所の Mermaid 図解に淡色パレット（`theme="base"`, `themeVariables`）を適用。
    7. 目次スクロール追従（`TocObserver`、見出し＋トップ）とアンカー移動時の見出しめり込み防止（`scroll-margin-top`）。
    8. インタラクティブチェックリスト（17項目、チェック進捗カウンター連動）。
  - 22件の契約テスト（S-1〜S-4 原本照合、C-1〜C-6 コンテンツ、D-1〜D-9 デザイン、Q-1〜Q-3 品質契約）および 12件の TocObserver 操作テストを追加。
  - 分離履歴: Red `750c27d3` → Green `ac3453b2` → Refactor `0399f9c5`。
  - 全体テスト: 197 files / 1970 tests すべて成功。typecheck、lint（545 files / 0 diagnostics）も成功。

- **エンタープライズRAG完全ガイドのコードブロック改行・サイドバー常駐・フッターデザイン改善（2026-10-14）**:
  - コードブロック改行・インデント崩れの解消:
    - JSX `<pre>` 内のタグ間改行が空白ノードとしてインライン連結されていた問題を解消。
    - スタイリング防犯原則 R2 に準拠し、全4箇所のコードブロックを39行の `<span className="codeLine code-line">` で行単位に構造化。
    - `page.module.css` に `.codeLine { display: block; min-height: 1.8em; white-space: pre; }` を定義し、行単位の改行・空行・`{"    "}` インデントを完全担保。
  - サイドバー常駐化とフッター途切れの解消:
    - `.sidebar` を親コンテナ `.layout` 内の `sticky` から `position: fixed; top: calc(var(--header-height, 60px) + var(--ch-disclaimer-height, 0px)); bottom: 0;` に変更。
    - ページ最下部スクロール時にサイドバーが途切れてフッター左側が空白になる問題を解消し、画面下端までサイドバー枠線と背景が常駐するよう設計。
    - `.contentWrap` に `margin-left: var(--sidebar-w);` を設定（モバイル `@media (max-width: 980px)` では `margin-left: 0;`）。
    - 共通フッター（`nav[aria-label="関連ページ"]`）の背景色（`#eef1f4`）、カード（`#ffffff`）、枠線（`#dce2e9`）、アクセント（`#1f5c57`）を淡色テーマへ同期。
    - スクロール時に免責事項バナーの背後に本文テキストが透けて重なる現象を防止するため、`.ch-disclaimer` に不透明背景色（`#1a1712`）と `backdrop-filter: none` を適用。
  - テスト・検証:
    - `page.test.tsx` の C-2 契約に 39 行の `.code-line` の構造化検証を追加。
    - 原本照合監査スクリプト `audit_source_parity.mjs` で `exit=0` を確認。
    - 全体 Vitest（195 files / 1936 tests）、Typecheck（`tsc --noEmit`）、Biome check（539 files / 0 diagnostics）すべて成功。

- **エンタープライズRAG完全ガイドの移行・原本アーカイブ・スタイル調整（2026-10-14）**:
  - `/rag/enterprise-guide` に全4 H2・15 H3・10 H4・73段落・15リスト／68項目・11表／67行・4コードブロック・6 Mermaid図解・18外部リンク（15参考ソースカード含む）をPure JSXへ転写。
  - 原本HTML `Enterprise-rag-guide.html` は移行・検証完了後に `archive/html/rag/Enterprise-rag-guide.html` へ `git mv` 退避（内容無変更）。情報基準日2026年9月10日を完全維持。
  - 原本照合監査スクリプト（`audit_source_parity.mjs`）は exit 0 で漏れなしを確認（クラス名 `mermaid-card` を誤検知しないよう `divRe` 正規表現を微修正）。
  - スタイリング・共通クローム調整:
    1. グローバル黒背景鮮度バー（`#site-freshness-bar`）を非表示化し、ディスクレイマー下の余計な余白を解消。
    2. 背景色を淡色グレーブルー（`#eef1f4`）に統一し、308px固定サイドバーとコンテンツ幅の調和を確保。
    3. 共通レイアウトフッター（`nav[aria-label="関連ページ"]`）を308pxサイドバーからオフセット（`margin-left: 308px; width: calc(100% - 308px)`）し、980px以下では全幅へ戻す。
    4. テーブルの全列左寄せ（`:global(th), :global(td)` で `text-align: left !important`）。
    5. コードブロックの先頭インデント保持とPygments(one-dark)対応spanトークン、`.highlight` ラッパー。
    6. 全6箇所の Mermaid 図解に淡色パレット（`theme="base"`）を適用。
    7. 目次スクロール追従（`TocObserver`、見出し＋トップ）とアンカー移動時の見出しめり込み防止（`scroll-margin-top`）。
  - 19件の契約テスト（S-1〜S-4 原本照合、C-1〜C-6 コンテンツ、D-1〜D-6 デザイン、Q-1〜Q-3 品質契約）を追加。
  - 分離履歴: Red `ffa4b1d1` → Green `736e336e` → Refactor `d24781a9`。
  - 全体テスト: 195 files / 1936 tests すべて成功。typecheck、lint（539 files / 0 diagnostics）も成功。

- **Adversarial Robustness for Machine Learningガイドの移行・共通クローム／スタイル調整（2026-10-14）**:
  - `/books/adversarial-robustness` に全19 H2・12 H3・41段落・34リスト項目・7表／66行（書籍情報kv表8行、全26章一覧表27行を含む）・1数式ブロック（minimax最適化問題）・12 Mermaid図解・3 callout・10チェック項目・22参考文献カード（23外部リンク）をPure JSXへ転写。
  - 原本HTML/Markdownは `archive/html/books/Adversarial-robustness-for-machine-learning-guide.html`／`archive/md/books/Adversarial-robustness-for-machine-learning-guide.md` へ内容無変更で退避。SHA-256はHTML `f090ff7345d31ca233f2c529f77f763db4eb6c1f2e1dfda1fe44ebfc844cf530`、Markdown `202848a3852028fa6ea9d9e47265a7f9a1284d74268e309cbffc6e7a2df23d7f` で移動前後一致。指定HTMLを正本とし、registryの追加・確認日は2026-10-14。
  - 原本照合監査スクリプト（`audit_source_parity.mjs`）は exit 0 で漏れなしを確認。
  - スタイリング・共通クローム対応:
    1. 書籍情報カード（Plum callout、Elsevier公式リンク）、Hero kicker（AI Security 初学者ガイド）、メタ情報タグ4件。
    2. ヒーローセクション内に最終確認日・公開日をメインコンテンツの背景色に合わせた黒文字（`var(--ink)`、`#241f18`）で統合し、グローバル黒帯鮮度バー（`#site-freshness-bar`）を非表示化してディスクレイマー下の不要余白を解消。
    3. 共通レイアウトフッター（`nav[aria-label="関連ページ"]`）を固定サイドバー（300px）からオフセット（`margin-left: 300px; width: calc(100% - 300px)`）し、サイドバー下への潜り込みを解消。
    4. フッター全体の背景色をメインコンテンツと同じ淡色ペーパー色（`#f6f1e3`）に統一し、カード（`#fffdf7`）、枠線（`#e4dbc4`）、タイトル（`#241f18`）、要約（`#5a5342`）、アクセント（`#413d8f`）を調和させてダークテーマの浮きを完全に解消。
    5. 数式ブロック（minimax saddle-point 問題）、攻撃 taxonomy・防御 taxonomy・歴史的経緯の各詳細表（全列左寄せ）。
    6. 全12箇所の Mermaid 図解に淡色パレット（`theme="base"`, `themeVariables`）を適用。
    7. 目次追従（`TocObserver`、19見出し＋トップ）とアンカー移動時の見出しめり込み防止（`scroll-margin-top`）。
    8. インタラクティブチェックリスト（10項目、チェック進捗カウンター連動）。
  - 20件の契約テスト（S-1〜S-4 原本照合、C-1〜C-6 コンテンツ、D-1〜D-7 デザイン、Q-1〜Q-3 品質契約）を追加。
  - 分離履歴: Red `eeef014a` → Green `2ff5a863` → Refactor `bdf3b74c` → 追加Red `ddc6febc` → 追加Green `50fda30b` → 追加Refactor `b59641bc` → フッターRed `f605b780` → フッターGreen `695c45a1`。
  - 全体テスト: 194 files / 1917 tests すべて成功。typecheck、lint（535 files / 0 diagnostics）も成功。

- **LLM Engineer's Handbookガイドの移行・共通クローム／スタイル調整（2026-10-14）**:
  - `/books/llm-engineers-handbook` に全15 H2・20 H3・55段落・83リスト項目・55表行・2コードブロック・8 Mermaid・5 callout・10チェック項目・15参考文献リンクをPure JSXへ転写。
  - 原本HTML/Markdownは `archive/html/books/Llm-engineers-handbook-beginner-guide.html`／`archive/md/books/Llm-engineers-handbook-beginner-guide.md` へ内容無変更で退避。SHA-256はHTML `ab1c7ad51535b222d61eaef9b3ccefec1efb9e2c96b2d85bcb3e10a8b1de3d62`、Markdown `7fefe969a6e7ef24bc1c5c5feed3b8b02d1576d49c4231d5e49941c0a4d22690` で移動前後一致。指定HTMLを正本とし、registryの追加・確認日は2026-10-14。
  - 原本照合監査スクリプト（`audit_source_parity.mjs`）は exit 0 で漏れなしを確認。
  - スタイリング・共通クローム調整:
    1. 免責バナー（`DisclaimerBanner`）と固定サイドバー（280px）・メインコンテンツの高さ同期（`--ch-disclaimer-height` 連動、見出しめり込み防止 `scroll-margin-top` 補正）。
    2. グローバルの黒背景鮮度バー（`#site-freshness-bar`）を `display: none !important; height: 0 !important;` で非表示化し、`margin-top` の余計な余白（+10px）を削除してディスクレイマー直下にヒーローをピタッと接続。
    3. ヒーローセクション内に最終確認日・公開日を黒文字（`var(--ink)`、`#241f18`）で統合。
    4. 関連ページフッター（`nav[aria-label="関連ページ"]`）のサイドバー下潜り込みを解消（`margin-left: 280px; width: calc(100% - 280px)`）。
    5. 全8箇所の Mermaid 図解にライトモード淡色パレット（`theme="base"`, `themeVariables`）を適用し、通常ノード・classDefノードの可読性を確保。
  - 21件の契約テスト（S-1〜S-4 原本照合、C-1〜C-6 コンテンツ、D-1, D-5〜D-11 デザイン、Q-1〜Q-3 品質契約）を追加。
  - 分離履歴: Red `48ddd3d4` → Green `a614dbda` → Refactor `c11006ab` → 追加Red `d73b06da` → 追加Green `5afd7acb`。
  - 全体テスト: 193 files / 1897 tests すべて成功。typecheck、lint（531 files / 0 diagnostics）も成功。

- **`bun audit` 脆弱性対応（2026-10-11）**: `next` を 16.3.6→16.3.8（GHSA-cjq9-62q9-8jv4 ほか6件）、`overrides` で `sharp` ^0.35.5・`source-map-js` ^1.2.2・`katex` ^0.18.2 に更新し、`bun audit` は0件。`katex` は mermaid 10.9.8 の範囲外だが、Mermaid の `$$` 数式記法を使う図が無く実行経路に乗らないため override で固定。typecheck・lint（527 files）・Vitest 192 files / 1876 tests が成功。ビルドは未実行。
- **Generative AI with LangChainガイドの移行（2026-10-11）**:
  - `/books/generative-ai-with-langchain` に全13 H2・38 H3・49段落（図解の代替説明8件を含む）・4リスト／15項目・11表／67行・12コード例・8 Mermaid・5 callout・12ステップ・22参考文献カードをPure JSXへ転写。手書きSVG・引用・チェックリストは原本に存在しないため追加していない。
  - Redで固定した `source-contract.json` により、本文・見出し・リンク全文とURL・表の全セルとタグ・リストの型と全項目・装飾クラス・76 CSS規則を順序込み完全一致で検証。全コードの空白・改行・バックスラッシュ、先頭インデント、highlight.jsの元CSSを使うspanトークン、全8図のソース・代替説明・キャプションを照合する。表構造の空白ノード禁止、箇条書きのdisc・番号のdecimal、全列左寄せ、アンカー余白も検証。原本期待値は実装に合わせて変更していない。
  - 共通CSSリセットで失われるh2／h3の下余白とリストの上下余白・既定40pxインデントを復元し、本文の `.prose` 内では原本22pxを維持する。900px以下では原本どおり上部目次を通常フローに置き、ハンバーガーメニューを追加しない。デスクトップの高さ補正がモバイルの `height: auto` を上書きしないことを、CSSの実際の順序で検証する。
  - 固定サイドバー幅280px、暗色のネイティブスクロールバー、共有ヘッダー＋動的免責バナーを差し引く高さを保持。共通日付バーとbodyを本文の `#07111e` に揃え、関連ページはサイドバー幅だけ右へ配置し、900px以下で全幅へ戻す。CSS Modulesのローカルクラスを含む `:has()` で他ページへの影響を防ぐ。
  - Mermaidのdarkテーマ、紫／青緑のclassDef配色、SVGラベルを使用。サイズ・中央寄せの3 CSS規則は共有部品へ委譲し、原本の配色を保持する。図解と代替段落をpage.tsxに直接記述し、専用client部品はSVGの有無だけを監視する。描画待ち・失敗時は全文を表示し、SVG成功時のみ段落を隠し、SVGが消えたら復元。代替本文はDOMにも残す。Mermaid 10.9.8で全8図の構文解析が成功。
  - タイトルのないwarning 2件は原本の本文をそのままラベル契約の対象とし、見出しを創作しない。tipのgood variantとコードの `{role}`／`{question}`／`{query}` は定数で渡し、固定DOM契約で表示文字列を完全一致検証する。監査スクリプトや原本の期待値は変更していない。
  - HTML／Markdownは `archive/html/books/Generative-ai-with-langchain-guide.html`／`archive/md/books/Generative-ai-with-langchain-guide.md` へ内容無変更で退避。SHA-256はHTML `f19bbcda51c3495be8a441be508a13de8bf2659cdaefaa3e1cc3bd4ad0687edd`、Markdown `5329901cad76e9a894119f3e37ebafc55f13abfa28176496ad975308de36dd11` で移動前後一致。指定HTMLを正本とし、本文の情報基準日2026-09-23を維持。registryの追加・確認日は2026-10-11。
  - HTML原本監査はexit 0。監査上のcallout 6件は実際の5 calloutと `ti-alert-triangle` アイコン1件。外部URL数の差は元の2 CDN stylesheetをJSXに挿入したため。Markdownも監査したが、見出し14件・表2行・段落21件・図ソース8件などの構造／表記差とコードの監査正規化差がありexit 1。指定HTMLの内容を正とし、Markdownから異なる本文や図を混ぜず、そのまま保存する。
  - 32ページ契約＋目次9契約＋図解代替表示7契約の計48件を追加。操作部品の対象限定カバレッジは行・関数100%、分岐88.88%、statement 97.77%。テストのIO模擬データは型検査で不足項目を検出し、正規の `IntersectionObserverEntry` 全フィールドを追加した。期待値は変更せず、修正コミットを実装と分離する。
  - 分離履歴: 初回Red `bfc91601` → 図解／CSS export追加Red `40197e27` → モバイル高さ追加Red `65087a07` → 図解の入力fixture調整 `6b25076c` → 既定余白追加Red `3642b28f` → IO型fixture修正 `a2760046` → Green `8868adbd` → Refactor `934408a1`。各追加Redは実際の失敗を確認し、実装・テスト・Docsの一括コミットは行っていない。
  - 開始時ベースライン189 files／1828 tests、Green時の全体192 files／1876 testsが成功。Refactor後も48契約・typecheck・lint（527 files／0 diagnostics）・原本監査exit 0が成功。全体テストと型検査は順次実行し、検証中はこのリポジトリのdevサーバーを一時停止。CSSキャッシュを一時ディレクトリへ退避してlocalhostのポート3000で再起動した。起動時の自動生成AGENTS差分は元へ戻した。npm・ビルド・スクレイパー・ブラウザ自動確認は未実行。目視はユーザー担当。

- **Generative AI on AWSの共通クローム修正（2026-10-11）**:
  - 原本に独自スクロールバー指定はない。共通viewportの `colorScheme: dark` が変えるネイティブの外観を、ページの `color-scheme: light` で原本の淡色表示へ戻す。固定配置・独立縦スクロール・余白と、目次の操作処理は変更していない。
  - 共通「関連ページ」をデスクトップのサイドバー幅300pxだけ右へ配置し、980px以下では全幅へ戻す。本文と同じ淡色トークンを渡し、全カードを保持する。
  - 共通の日付バーとbodyを本文と同じ `#faf6ec` にし、日付は濃い文字・右寄せで表示。CSS Modulesのローカルクラスを含む `:has()` で本ページだけに適用し、他ページ・共通部品・元の固定オラクルは変更しない。
  - 4件のCSS回帰契約は宣言の全体一致とモバイル指定、独自スクロールバーの不在を照合する。実装前のRed `6d17b184` と、セレクタの空白を正規化するテスト抽出修正 `a5a1cce1` をGreen前に分離。
  - 検証環境ではログインシェルのNode 20ではなくNode 24を使用し、`NODE_OPTIONS=--no-experimental-webstorage` を指定する。並列検証中に既存テストの5秒timeoutとaxeの連鎖失敗が出たため、実行時の `--maxWorkers=1 --testTimeout=30000` で再検証し、全189 files／1828 testsが成功。個別に指定された15秒制限はそのまま維持し、依存・設定ファイルやテストの期待値は変更していない。型検査・lint（519 files／0 diagnostics）・原本監査exit 0も成功し、Green `3d473b2c` を分離。追加の整理は不要と判断し、空のRefactorコミットは作成しない。
  - CSSキャッシュを一時ディレクトリへ退避し、ポート3000で開発サーバーを再起動。起動時に自動生成された `web-next/AGENTS.md` の差分は元へ戻し、ルーティング規約を保持する。目視確認はユーザー担当。

- **Generative AI on AWSガイドの移行（2026-10-11）**:
  - `/books/generative-ai-on-aws` に全22 H2・著者3 H4・76段落・本文7リスト／35項目・7表／39行・9 Mermaid・6 callout・13チェック項目・23参考文献カードをPure JSXへ転写。サイドバーの3リスト／22項目を含め全57リスト項目を保持。通常コードブロック・SVG・引用は原本に存在しない。冒頭計画の段落77件はscript内のエラー表示用HTML文字列1件を含む生タグ数であり、本文DOMは76段落。
  - Redで固定した`source-contract.json`により本文・見出し・リンク・表の全セル・リストの型と全項目・装飾クラス・109 CSS規則を順序込み完全一致で検証。箇条書きのdisc、番号付きリストのdecimal、TOC／チェックリストのマーカーなし、全列左寄せ、アンカー余白を検証。期待値は実装に合わせて変更していない。Reactのstylesheet巻き上げと外部アイコンのグローバルクラスに対応するテスト抽出だけを追加Redで修正し、CSS期待値の任意キーに対応する補助関数の型修正を分離した。
  - 原本の著者カードはH2直下にH4があり、最初の著者でのみ階層が飛ぶ。この既存構造は変更せず、全見出しのタグ・文言と既存の例外を固定契約で検証。参考文献URLは原本どおり文字列表示を保持し、外部リンクへの変換は行っていない。H2には一意の見出しIDを追加し、既存sectionのTOCアンカーも保持。
  - 28ページ契約と15操作契約を追加。980px境界、トグル／scrim／Escape／リンク開閉、フォーカス・inert、resize、スクロール追従、cleanup、チェックカウンターを検証。原本の9図ソースは全文・順序込み一致。ライトテーマ、hub/doneの配色を保持し、サイズ・中央寄せは共有部品へ委譲。Mermaid 10.9.8で全9図の構文解析が成功し、原本のMermaid 11依存をアプリへ追加していない。
  - HTML／Markdownを`archive/html/books/Generative-ai-on-aws-guide.html`／`archive/md/books/Generative-ai-on-aws-guide.md`へ無変更で退避。SHA-256はHTML `f9a750b5fd561c7aea4cbf89fe61715d6ff71b87abe961f941ff25ca3c982bf8`、Markdown `cf6c2fac50dbe3611c90fabbfa653897cad4e93d271d4528e880c244f5548f0c`で移動前後一致。本文の情報基準日2026-09-10を維持し、registryの追加・確認日は移行日の2026-10-11。
  - 指定HTMLの原本監査はexit 0。Markdownにも監査を実行したが、章番号を含む見出し表現・別構造の9図・旧URL2件・本文差があるため不一致。指定されたHTMLを正本にし、Markdownから古い本文や図を混ぜない。Markdownもそのまま保存する。
  - Red `a85b33d8`、テスト抽出追加Red `d4960ec6`、テスト補助型修正 `1b73a3b9` → Green `7014827d` → Refactor `054eb8f7`を分離。原本監査exit 0、全体Vitest **188 files／1824 tests**、typecheck、lint **518 files／0 diagnostics**が成功。npm・ビルド・ブラウザ自動確認は未実行。スクレイパー検証はユーザー指定で対象外。
  - CSSキャッシュを一時ディレクトリへ退避し、既存の開発サーバーをポート3000で再起動。`next dev`が自動変更した`web-next/AGENTS.md`は元の内容へ戻し、設定やルール変更は含めていない。目視確認はユーザー担当。移行後のルート直下の未移行HTML候補は10件（Git追跡ファイルで実測）。

- **Effective Machine Learning Teams 入門ガイドの移行と承認済み復旧（2026-10-04）**:
  - `/books/effective-ml-teams` に全13 H2・29 H3・59段落・18リスト／66項目・5表／26行・11 Mermaid・12チェック項目・18参考文献カードをPure JSXへ転写。calloutはpractice 10件／source 4件、引用3件、TOC 42リンクを保持。原本に通常コードブロック・SVG・外部CSSは存在しないため追加していない。
  - 実装前に固定した `source-contract.json` で本文・リンク全文とURL・見出しID・リスト型と全項目・表の全セルとタグ・全装飾クラス・74 CSS規則とレスポンシブ指定を順序込み照合。表直下のテキストノード禁止、箇条書きの点・decimal番号・チェックリストとTOCのマーカーなし、全列左寄せ、アンカー余白も検証。原本期待値は実装に合わせて変更していない。
  - 原本HTML／Markdownは `archive/html/books/Effective-ml-teams-guide.html`／`archive/md/books/Effective-ml-teams-guide.md` へ内容無変更で退避。SHA-256は移動前後で一致。指定されたHTMLを移行の正本とし、本文の情報基準日2026-09-13を保持。registryの追加・確認日は2026-10-04であり、本文の情報更新は行っていない。
  - 固定サイドバーとモバイルボタンを共有ヘッダー＋動的免責バナーの下へ配置。900px境界、トグル／scrim／Escape／リンク開閉、フォーカス・inert、resize、スクロール追従、cleanup、チェックカウンターの15操作テストを追加。操作処理の対象限定カバレッジは行・関数100%、分岐92.5%。CSSキャッシュは一時ディレクトリへ退避済み。ポート3000で稼働中の開発サーバーはなく、目視確認はユーザー担当。
  - Mermaid本文は全11図の順序・内容込みで完全一致。共有部品のforeignObject文字色上書きを避けるSVGラベルを使い、原本classDefの文字色を各図IDに限定。同名 `baseFill` が図4では緑系、図10では青系となる原本の差を維持。配色・レイアウトは原本から保持し、図のサイズと中央寄せは共有部品へ委譲。
  - 原本のhrefを持たない `references` アンカーも保持。テスト抽出を属性不在に対応させ、その要素のlintだけに理由付き除外を明記。calloutのgood/info variantは定数で渡してDOM契約で全文と共に検証し、静的監査では原本のcalloutマーカーを維持する。
  - RSSの既存順序テストはHomeのURLをchannelリンクと取り違えていたため、記事ごとのURL順序を完全一致で照合する形へ修正（`5fb2c5f7`）。RSS実装自体は変更していない。
  - **手順違反と復旧の記録**: 追加配色テストの失敗後にGreen `c9a487f2` を作成したミスを即報告し、修正を停止。ユーザーの承認後、追加Red `c56f8eb2` → 修復Green `9b5be18b` → Refactor `f516525e` を分離して復旧した。履歴のreset・書き換えは行っていない。初回Redは `511fe2c3`、配色追加Redは `f1d673ea`。
  - 最終検証はページ29契約＋操作15契約、全体Vitest **185 files／1779 tests**、typecheck、lint **510 files／0 diagnostics**、pytest **104 tests**が成功。原本監査・CSS変数監査もexit 0。npm・ビルド・ブラウザ自動確認は未実行。依存・設定ファイルは変更していない。

- **AI-Powered Developer のコンソールエラー・共通レイアウト修正（2026-10-03）**:
  - 全7表の `table`／`thead`／`tbody`／`tr` 直下から空白テキストを除去。明示的な `{" "}` だけでなく、同一行のタグ間空白も検査する。React要素ツリーの全表構造を走査し、許可する子要素以外・文字列ノードが一切ないことを完全一致で検証。
  - 日付は registry の `lastReviewed`／`addedAt` を使い、本文の最初に黒文字・右寄せで表示。ページ限定で共通日付バーを非表示にし、bodyの追加10pxとサイドバーの追加16pxを除去。免責バナー直下から本文とサイドバーの背景が始まる。
  - 共通「関連ページ」はデスクトップでサイドバー幅288pxを避け、980px以下では左余白を0に戻す。本ページ限定の淡色変数を渡す。ヒーロー周囲に0.75rem／1rem、「本ガイドについて」の上に1remの余白を追加。
  - 回帰テスト5件を追加（ページ合計45件）。原本の固定オラクルは変更せず、追加日付要素だけを原本クラス照合から除外して別途検証。原本監査exit 0、全体183 files／1727 tests、typecheck・lintを確認。Red `744192c8` → Green `1021dde4` → Refactor `dd0d38c9`、追加指定Red `5628bfea` → Green `c9ddda02` を分離。
  - CSS変更後に開発サーバーを停止し、キャッシュを一時ディレクトリへ退避してポート3000で再起動。npm・ビルド・ブラウザ自動確認は未実行、目視確認はユーザー担当。

- **AI-Powered Developer ガイド（/books/ai-powered-developer）の Next.js 移行（2026-10-03）**:
  - 原本の全18 H2・25 H3・45段落・10リスト／35項目・7表／46行・9 Mermaid・9更新callout・10項目チェックリスト・22参考文献カードを Pure JSX へ転写。
  - 事前に原本から固定した `source-contract.json` で本文・リンク・見出し・リストの型と全項目・表の全セル・アイコン／クラス・99 CSSルールとレスポンシブ指定を順序込みで照合。箇条書きの点、番号付きリスト指定、チェックリストのマーカーなし、表の全列左寄せを追加検証。
  - 原本照合監査 `audit_source_parity.mjs` は exit 0。監査上の callout 10 件は更新callout 9 件と `ti-alert-triangle` アイコン 1 件であり、実際のcallout 9 件は内容・順序・variant まで別途テストする。
  - 契約テスト26件と操作テスト14件を追加。目次の追従・980px境界・トグル／scrim／Escape／リンクによる開閉・フォーカス／inert・resize・フレームとイベントのcleanup・チェック状態とカウンターを検証。`TocObserver.tsx` のカバレッジは lines/functions 100%、branches 94.44%（対象限定実測）。
  - Next.js との統合差分: サイドバーを固定のまま共有ヘッダー＋動的免責バナーの下へ配置。Tailwind が消すブラウザ標準のリスト・段落余白を復元。Mermaid のサイズ・中央寄せは共有部品へ委譲し、原本 runtime classDef の hub/done/box 配色はページ限定の SVG CSS へ転写。共有部品の foreignObject 色上書きを避けるため SVG ラベルを使い、図ソース自体は完全一致を維持。
  - 原本 HTML／Markdown はそれぞれ `archive/html/books/AI-Powered-Developer.html`／`archive/md/books/AI-Powered-Developer.md` へ退避。移動前後の SHA-256 が一致し、内容は無変更。移行の正本は指定された HTML。本文の情報基準日は原本の2026-09-17を保持し、情報更新は行っていない。
  - 推薦書籍グループに registry 登録し、ナビ・検索・RSS・関連リンクへ自動導出。新規ルート・ナビの全単射テストも合格。Red `071b4e2b`、追加Red `1dcf1808`、Green `557d0f16`、Refactor `e3e4d28d` を分離。CSS 整理後の40契約・typecheck・対象Biome・監査も合格。ビルド・npm・ブラウザ自動確認は実行していない。目視はユーザー担当。

- **ITIL AI Governance (Version 5) 完全学習ガイド（/governance/itil-ai-governance-v5）の Next.js アプリ移行 & ナビ「資格試験」グループ新設**:
  - `Itil-ai-governance-v5-study-guide.html` を `web-next/app/governance/itil-ai-governance-v5/page.tsx` に Pure JSX として 100% Faithful 完全移植 🚀。
  - 要約・省略一切なしで全12セクション（この教材について〜参考文献・出典一覧）、全44サブセクション（h3）、全8サブサブセクション（h4）、全表（111行相当）、14個のMermaid図解（`MermaidDiagram`）、TOCスクロール追従（`TocObserver.tsx`）、全24件のcallout（practice: 9, source: 11, note: 4）、全14件の参考文献カード・外部リンク安全属性（`target="_blank" rel="noopener noreferrer"`）、ブランドSVGを完全再現。
  - グローバルナビゲーション（`web-next/lib/nav-taxonomy.ts`）に新グループ「資格試験」を新設し、トップレベルドロップダウンに追加。`components/site/SiteHeader.test.tsx` のドロップダウン数（6 → 7）および `tests/nav-derivation.test.ts` のグループ数（9 → 10）を同期更新。
  - 原本照合監査スクリプト `audit_source_parity.mjs` を拡張し、シングル・ダブルクォート文字列の Mermaid 抽出に対応した上で、原本とのパリティ監査で exit code 0（漏れなし ✅）を確認。
  - 原本 `Itil-ai-governance-v5-study-guide.html` および `Itil-ai-governance-v5-study-guide.md` は `archive/html/governance/` および `archive/md/governance/` へ退避保存。
  - `web-next/lib/page-registry.ts` に新規エントリ（`slug: "/governance/itil-ai-governance-v5"`, `group: "資格試験"`）を登録。
  - 契約テスト14件（S-1〜S-4, C-1〜C-5, D-1〜D-3, Q-1〜Q-2）を作成し、Vitest **177 files / 1639 tests** 全 Green ✅、typecheck ✅、Biome lint ✅ を確認。

- **AI Engineering 入門ガイド（/books/ai-engineering-guide）の Next.js アプリ移行**:
  - `Ai-engineering-guide.html` を `web-next/app/books/ai-engineering-guide/page.tsx` に Pure JSX として 100% Faithful 完全移植 🚀。
  - 要約・省略一切なしで全17セクション（はじめに〜参考文献・出典）、全10サブセクション（h3）、全表（6個）、9個のMermaid図解（`MermaidDiagram`）、TOCスクロール追従・モバイルドロワー（`TocObserver.tsx`）、全28件の参考文献・外部リンク安全属性（`target="_blank" rel="noopener noreferrer"`）、全幅レイアウトを完全再現。
  - **ヘッダー・ディスクレーマー境界スタイリング適合化**: グローバル鮮度バー（`#site-freshness-bar`）を非表示化（`display: none !important`）し、ディスクレーマーとヒーローセクション間の不自然な黒い線を解消。ヒーローセクション（`#f7f2e7`）の色合いを優先させ、固定ヘッダーと警告バナーの不透明化によりスクロール時の二重写りを防止。
  - 原本 `Ai-engineering-guide.html` は `archive/html/books/Ai-engineering-guide.html` へ退避保存。
  - 原本照合監査スクリプト `audit_source_parity.mjs` で exit code 0（漏れなし ✅）を確認。あわせて識別子キー（クォートなしオブジェクトリテラル）の Mermaid 抽出に対応。
  - `web-next/lib/page-registry.ts` に新規エントリ（`slug: "/books/ai-engineering-guide"`, `group: "推薦書籍"`）を登録。
  - 契約テスト18件（S-1〜S-4, C-1〜C-6, D-1, D-5, D-7, D-8, D-9, D-10, Q-2, Q-3）を作成し、Vitest **176 files / 1621 tests** 全 Green ✅、typecheck ✅、Biome lint ✅、build ✅（90静的ページ）を確認。

- **Generative AI for Software Development ガイド（/books/generative-ai-for-software-development）の UI / スタイル / インタラクション完全適合化**:
  - **公開日・最終確認バッジ**: グローバル鮮度バーの黒背景・青文字による違和感を解消するため、本ページではヒーローセクション最上部に統合。背景色をヒーロー色（`#faf7ef`）、文字色を黒文字（`var(--ink)` / `var(--ink-soft)`）に設定し、グローバルの黒バーを非表示化。
  - **フォント完全移行**: 原本準拠の Google Fonts（`Source Serif 4` および `Noto Serif JP`）の `<link>` を追加し、見出し・カバーのセリフ体を原本と 100% 同一に再現。
  - **ヘッダー・スクロール重なり防止**: スクロール時に本文テキストが半透明ヘッダーの裏に透けて二重写しになる問題を解消するため、本ページ表示時に固定ヘッダー（`#common-header`）および免責バナー（`.ch-disclaimer`）の背景を完全不透明化（solid）。アンカー移動の見出しめり込み防止（`scroll-margin-top`）も設定。
  - **学習チェックリストの完全移行**: 全9項目に `.check-item` クラスを確実に付与し、`TocObserver.tsx` で初期表示時のカウンター（`0 / 9 完了`）およびクリック時のトグル・打消し線連携を修正。`color-scheme: light` によりブラウザのダークモード判定による黒四角（■）化を防止し、原本の白背景＋グレー枠線＋深緑（`var(--forest)`）チェックを完全再現。
  - 契約テストを 17 件から 20 件（D-9, D-10, Q-4 追加）へ拡充し、Vitest **175 files / 1603 tests** 全 Green ✅、typecheck ✅、Biome check ✅、原本照合監査 `exit=0` ✅ を確認。

- **Generative AI for Software Development ガイド（/books/generative-ai-for-software-development）の Next.js アプリ移行 & ナビ「推薦書籍」グループ新設**:
  - `Generative-ai-for-software-development-guide.html` を `web-next/app/books/generative-ai-for-software-development/page.tsx` に Pure JSX として 100% Faithful 完全移植 🚀。
  - 要約・省略一切なしで全17セクション（この本について〜参考文献・出典URL一覧）、全33サブセクション（h3）、全表（12個）、7個のMermaid図解（`MermaidDiagram`）、TOCスクロール追従・モバイルドロワー・チェックリストカウンター（`TocObserver.tsx`）、全9項目の学習チェックリスト、全47件の参考文献・外部リンク安全属性（`target="_blank" rel="noopener noreferrer"`）、全幅レイアウトを完全再現。
  - グローバルナビゲーション（`web-next/lib/nav-taxonomy.ts`）に新グループ「推薦書籍」を新設し、トップレベルドロップダウンに追加。`components/site/SiteHeader.test.tsx` のドロップダウン数（5 → 6）および `tests/nav-derivation.test.ts` のグループ数（8 → 9）を同期更新。
  - 原本 `Generative-ai-for-software-development-guide.html` は `archive/html/books/Generative-ai-for-software-development-guide.html` へ退避保存。
  - 原本照合監査スクリプト `audit_source_parity.mjs` で exit code 0（漏れなし ✅）を確認。
  - `web-next/lib/page-registry.ts` に新規エントリ（`slug: "/books/generative-ai-for-software-development"`, `group: "推薦書籍"`）を登録。
  - 契約テスト17件（S-1〜S-4, C-1〜C-6, D-1, D-5, D-7, D-8, Q-1〜Q-3）を作成し、Vitest **175 files / 1600 tests** 全 Green ✅、typecheck ✅、Biome lint ✅ を確認。

- **月次価格更新 2026-09 & スクレイパーのフォールバック優先順位バグ修正** (HEAD `3af819c4`):
  - `pricing.json` が 2026-07-24 で約 7 週間停滞していたため、各社公式料金ページを実地調査して更新。
    **API モデル 56 → 77 件 / コーディングツール 31 → 33 件**、USD/JPY 163.47 → 154.04 (2026-09-11)。
  - **新モデル追加**: Claude Fable 5.1 / Opus 5 / Opus 4.5 / Sonnet 4.5、GPT-6 Astra / 5.5 Pro / 5.3 Codex /
    5.2 Pro / 5.2 / 5.1 / 5 Pro / 4.1 Nano、Gemini 3.8 Flash / 3.7 Flash / 3.1 Flash-Lite、
    Grok 4.6 / Grok Build 0.1、Kimi K2.7 Code / K2.7 Code Highspeed、GLM-5.3 / GLM-5.3-Flash、
    GitHub Copilot Max ($100) / ChatGPT Pro Codex ($100)。
  - **価格改定**: GPT-5.6 Sol $5/$30 → $4/$20、Terra $2.5/$15 → $2/$12、Luna $1/$6 → $0.2/$1.2、
    Gemini 3.6 Flash $1.5/$7.5 → $0.75/$3.75（2026-12-31 までの特価。note に明記）、
    Grok 4.20 $2/$6 → $1.25/$2.5、DeepSeek V4 Flash/Pro（標準価格を採用）、GLM-4.6 $0.43/$1.74 → $0.6/$2.2。
    Amazon Nova Premier の出力単価はライブ取得で $10 → $12.5 に更新。
  - **提供終了モデル**は行を残したまま `Retired` タグ + `tag-leg` へ降格（Gemini 3 Flash Preview /
    Grok 4.1 Fast / DeepSeek-V3.2 / DeepSeek-R1 / Claude Opus 4.1 / Claude Haiku 3.5）。
  - **バグ修正 1（フォールバック優先順位）**: 既存 `pricing.json` の値を出自を問わず `_FALLBACKS` より
    優先していたため、ハードコード値を書き換えても既存モデルの価格が永久に反映されない状態だった。
    既存値の採用条件に `scrape_status == "success"` を課し、`anthropic.py` の Claude Sonnet 5 個別ハックを削除。
    あわせて 5 provider の抽出ループが `_FALLBACKS` を直接読んでいた不整合を `fallback_map` 参照へ統一。
    **※この採用条件は後続の `provenance` 導入で置き換わっている（下記「現行の 2 層目判定ルール」を参照）。**
  - **現行の 2 層目判定ルール（`scraper/src/scraper/provenance.py` の `FallbackResolver`）**: `scrape_status` は
    「その実行でスクレイプが成功したか」しか表さず、2 回連続失敗で過去の成功値がハードコード値まで巻き戻るため、
    `ApiModel.provenance`（`origin` + 記録時点の `fallback_in` / `fallback_out`）を判定材料に加えた。採用条件は
    ① `provenance.origin == "scraped"` かつ記録時点のハードコード値が現在の `_FALLBACKS` と一致 → 既存値を採用、
    ② ハードコード値が改定されていれば **ハードコード値が勝つ**（月次の `_FALLBACKS` 更新が必ず反映される）、
    ③ `provenance` を持たない旧スキーマの JSON に限り従来どおり `scrape_status == "success"` を条件とする。
    つまり**持ち越される価格が常に `scrape_status == "success"` である必要はない**（前回失敗して `fallback` に
    落ちた行でも、`provenance` が成功時の出自を保持していれば採用される）。
  - **バグ修正 2（遠距離マッチ）**: GitHub Copilot の価格抽出ギャップが無制限だったため、Max ティア新設後に
    Pro / Pro+ の双方が特典クレジット `$100/month` を拾って `success` 判定され `pricing.json` が汚染された
    （ライブスクレイプで実測）。`_GAP = [^$\n]{0,80}?` で距離を制限。
  - **バグ修正 3（末尾改行）**: スクレイパー出力に末尾改行がなく `bun run lint` が pricing.json で落ちていたため
    生成側で付与。
  - 契約テストを scraper 側に 16 件追加（フォールバック優先順位 13 件 + Copilot 遠距離マッチ 3 件）。
    `web-next/` は `PriceProvenance` 型（`types/pricing.ts`）と対応する Zod スキーマ（`lib/pricing.ts`）、
    およびそのテスト（`lib/pricing.test.ts`）を追加・更新した一方、React コンポーネント・CSS は
    **変更していない**（UI は完全にデータ駆動のため）。

- **Gemini マルチエージェント開発 ベストプラクティス完全ガイド（/google/multi-agent-best-practices）の Next.js アプリ移行 & コードブロック構文ハイライト化**:
  - `Gemini-multi-agent-best-practices.html` を `web-next/app/google/multi-agent-best-practices/page.tsx` に Pure JSX として 100% Faithful 完全移植 🚀。
  - 要約・省略一切なしで全16章（0. はじめに〜15. 参考文献・出典）、全56サブセクション（h3）、全表（12個）、全コードブロック（28個）、8個のMermaid図解（`MermaidDiagram`）、TOCスクロール追従・モバイルドロワー（`TocObserver.tsx`）、全7項目の実践チェックリスト、全7項目のセキュリティチェックリスト、全22件の参考文献・外部リンク安全属性（`target="_blank" rel="noopener noreferrer"`）、全幅レイアウトを完全再現。
  - **コードブロックの構文ハイライト & CopyButton 全件適用**: 全28個のコードブロック（markdown, json, gitignore, toml, python, bash, text）に対して `<CodeCopyButton text={...} />`、`<div className={styles.codeLine}>`、および Atom One Dark 準拠の構文トークンクラス（`.ck`, `.cs`, `.cc`, `.cv`, `.cf`, `.cn`, `.ct`, `.cp`, `.cm`）を適用。波括弧の JSX エスケープ（`{"{"}`, `{"}"}`）とインデント保護（`{"  "}`）を徹底。
  - 原本 `Gemini-multi-agent-best-practices.html` は `archive/html/google/Gemini-multi-agent-best-practices.html` へ退避保存。
  - 原本照合監査スクリプト `audit_source_parity.mjs` で exit code 0（漏れなし ✅）を確認。
  - `web-next/lib/page-registry.ts` に新規エントリ（`slug: "/google/multi-agent-best-practices"`）を登録し、グローバルナビゲーション（`components/site/nav-links.ts`）に自動導出。
  - 契約テスト20件（S-1〜S-4, C-1〜C-6, D-5〜D-8, Q-2〜Q-3）を作成し、Vitest **170 files / 1539 tests** 全 Green ✅、typecheck ✅、Biome lint ✅ を確認。

- **AI仕様駆動開発におけるMarkdownファイル実践ガイド（/codex/skill）の Pure JSX 完全置き換え移行**:
  - `Ai-spec-driven-development-markdown-best-practices.html` を `web-next/app/codex/skill/page.tsx` に Pure JSX として 100% Faithful 完全移植 🚀。
  - 要約・省略一切なしで全15章（SDDとは何か〜参考文献）、全12サブセクション（h3）、全表（3個）、全コードブロック（4個：CopyButton & Atom One Dark シンタックスハイライト対応）、4個のMermaid図解（`MermaidDiagram`）、TOCスクロール追従・モバイルドロワー（`TocObserver.tsx`）、全12項目のチェックリスト、全33件の参考文献・外部リンク安全属性（`target="_blank" rel="noopener noreferrer"`）、callout（3個）を完全再現。
  - デザイン・スタイリングの完全再現: SiteHeader との重なりを解消する `position: sticky; top: var(--header-height, 60px); height: calc(100vh - var(--header-height, 60px));` のサイドバーレイアウト、Atom One Dark 配色の構文トークン（見出し `#e06c75`、属性 `#e06c75`、文字列 `#98c379`、ブレット `#61aeee`、コード `#56b6c2`、番号 `#d19a66`、メタ `#5c6370`）、参考文献リストの美しいタイポグラフィと URL ホバースタイルを完全適用。
  - 原本 `Ai-spec-driven-development-markdown-best-practices.html` は `archive/html/SDD/Ai-spec-driven-development-markdown-best-practices.html` へ退避保存。
  - 契約テスト21件（S-1〜S-4, C-1〜C-6, D-1〜D-8, Q-2〜Q-3）を作成し、Vitest **169 files / 1510 tests** 全 Green ✅、typecheck ✅、Biome lint ✅ を確認。

- **GitHub Copilot Code Review 実践ガイド（/code-review/copilot-code-review）の Pure JSX 完全置き換え移行**:
  - `Github-copilot-code-review-best-practices.html` を `web-next/app/code-review/copilot-code-review/page.tsx` に Pure JSX として 100% Faithful 完全移植 🚀。
  - 要約・省略一切なしで全13セクション（はじめに〜参考文献・出典）、全15サブセクション（h3）、全8サブセクション（h4）、全表、全コードブロック、5個のMermaid図解（`MermaidDiagram`）、TOCスクロール追従（`TocObserver.tsx`）、全25件の参考文献・外部リンク安全属性（`target="_blank" rel="noopener noreferrer"`）、callout、チェックリストを完全再現。
  - 原本 `Github-copilot-code-review-best-practices.html` は `archive/html/Microsoft/Github-copilot-code-review-best-practices.html` へ退避保存。
  - 原本照合監査スクリプト `audit_source_parity.mjs` で exit code 0（漏れなし ✅）を確認。
  - 契約テスト16件および TocObserver テスト1件（計17件）を作成・更新し、Vitest **168 files / 1496 tests** 全 Green ✅、typecheck ✅、Biome lint ✅ を確認。

- **Next.js ガイドページ移行スキル（nextjs-page-migration）のブラッシュアップ & デザイン移行チェックリスト整備**:
  - 原本 HTML からの移行時に頻発していた「デザイン・CSS 移行漏れ」（サイドバー配色、コードブロック配色、全幅レイアウト、CDN リンク、リスト要素型、`pre code` リセット、テキスト・段落色）を根絶するため、スキル体系を大幅強化。
  - **新規リファレンス追加**:
    - `references/css-full-transfer-checklist.md`（343行）: 原本 `<style>` から `page.module.css` への 100% 完全転写手順、9 つのカテゴリ別チェックリスト（CSS 変数、レイアウト構造、タイポグラフィ、コードブロック 3 層構造、サイドバー、テーブル、callout、外部 CDN リソース、レスポンシブ）を策定。
  - **既存リファレンス・スキルの更新**:
    - `SKILL.md`: デザイン契約テスト D-5〜D-8（サイドバーナビ、`pre code` リセット、CDN リンク、レイアウトルート）を新設、スタイリング防犯原則テーブルの拡充、原本配色テーマ依存のコードハイライト手順を明文化。
    - `references/design-contract-tests.md`: D-5〜D-8 の DOM テスト実装パターンと `data-testid` 仕様を追加。
    - `references/implementation-reference.md`: `pre code` リセット、外部 CDN リンク直接配置、原本配色テーマ特定コマンド、原本 CSS → page.module.css 変換ルールを収録。
  - `.skills/`、`.claude/skills/`、`.agent/skills/`、`.gemini/skills/` の全シンボリックリンク・ハードリンクの参照整合性を確認。
  - テスト検証: Vitest **167 files / 1484 tests** 全 Green ✅。

- **GitHub Copilot AI仕様駆動開発 ベストプラクティスガイド（/copilot/markdown-file-guide）の Pure JSX 完全置き換え移行**:
  - `Copilot-spec-driven-development-best-practices.html` を `web-next/app/copilot/markdown-file-guide/page.tsx` に Pure JSX として 100% Faithful 完全移植 🚀。
  - 要約・省略一切なしで全12セクション（全体像、Step 1〜Step 7、Spec Kitと仕様駆動開発、セキュリティ、成熟度モデル、参考文献）、全表、全コードブロック（1行毎 `codeLine` ラッパー & 構文トークン化）、8個のMermaid図解（`MermaidDiagram`）、TOCスクロール追従（`TocObserver.tsx`）、インタラクティブチェックリスト、全31件の参考文献・外部リンク安全属性（`target="_blank" rel="noopener noreferrer"`）を完全再現。
  - デザイン・スタイリングの完全再現: 原本通りの全幅展開（`max-width: none; width: 100%`）で右側余白を排除、サイドバー文字色（`--color-text-secondary: #a9b8cc` / ホバー・アクティブ `--color-text-primary: #e9edf5`）、Atom One Dark シンタックスカラー（見出し `#e06c75`、キーワード `#c678dd`、文字列 `#98c379`、コメント `#5c6370`、通常文字 `#abb2bf`）を完全一致。Tabler Icons Webfont（`@tabler/icons-webfont`）をロードして全アイコン（サイドバー、kicker、H2見出し、callout、参考文献見出し）を正確に表示。SiteHeader との重なりを解消する `position: sticky; top: var(--header-height, 60px); height: calc(100vh - var(--header-height, 60px));` のサイドバーレイアウトを適用。
  - 既存の旧 `/copilot/markdown-file-guide` 画面と完全入れ替え完了。原本 `Copilot-spec-driven-development-best-practices.html` は `archive/html/Microsoft/Copilot-spec-driven-development-best-practices.html` へ退避保存。
  - 原本照合監査スクリプト `audit_source_parity.mjs` を更新し、`<script class="mermaid-source">` の Mermaid ソース認識、JSON 波括弧の保護、URL エンティティデコードに対応。原本照合監査で exit code 0（漏れなし ✅）を確認。
  - 契約テスト18件（S-1〜S-4, C-1〜C-6, D-1〜D-2, Q-1〜Q-2）および TocObserver テスト3件（計21件）を作成・更新し、Vitest **167 files / 1484 tests** 全 Green ✅、typecheck ✅、Biome lint ✅ を確認。

- **GitHub Copilot 実践ベストプラクティスガイド（/copilot/github-copilot）の Pure JSX 完全置き換え移行**:
  - `Github-copilot-best-practices.html` を `web-next/app/copilot/github-copilot/page.tsx` に Pure JSX として 100% Faithful 完全移植 🚀。
  - 要約・省略一切なしで全17セクション（1.全体像〜17.参考文献）、全表、全コードブロック、11 Mermaid図解（`MermaidDiagram`）、TOCスクロール追従（`TocObserver.tsx`）、チェックリスト、全43件の参考文献・外部リンク安全属性（`target="_blank" rel="noopener noreferrer"`）を完全再現。
  - 既存の旧 `/copilot/github-copilot` 画面と完全入れ替え完了。原本 `Github-copilot-best-practices.html` は `archive/html/Microsoft/Github-copilot-best-practices.html` へ退避保存。
  - 原本照合監査スクリプト `audit_source_parity.mjs` を更新し、`<pre class="mermaid">` の Mermaid ソース認識および `<head>` 内リソース除外に対応。原本照合監査で exit code 0（漏れなし ✅）を確認。
  - 契約テスト12件および TocObserver テスト5件（計17件）を作成・更新し、Vitest **165 files / 1468 tests** 全 Green ✅、typecheck ✅、Biome lint ✅ を確認。

- **レビュー指摘の再検証 — エージェント案内・フォント公開順序・OpenClaw境界の明確化**:
  - `AGENTS.md`と`GEMINI.md`の検証コマンドをbunへ統一し、`GEMINI.md`の必読順を`CODEX.md`、`CLAUDE.md`、移行文書の順へ同期。
  - Noto Sans JP生成スクリプトの契約を、一時世代ディレクトリ作成、`await`付き全download、staged CSS/preload書き込みが現行世代の昇格より前に並ぶことを順序込み完全一致で検証する形へ強化。
  - OpenClawの`bootstrapMode=none`と通常のcontext injectionを分離し、embedded harnessとnative Codexのファイル別経路を図示。Fiuの不正返信0件は返信禁止指示下の限定結果であり、自由な外部送信の安全性を証明しないと明記。
  - サンドボックスではユーザー指定によりnpmを使用。Vitest **164 files / 1467 tests**、typecheck、lint（457 files / 0 diagnostics）、pytest **43件**がGreen。ユーザー指定によりbuildと目視確認は省略。

- **レビュー指摘の再検証 — フォント生成の原子化・契約強化・移行監査拡張**:
  - Noto Sans JP の woff2・CSS・preload module を一時世代へ全件生成し、成功後だけ現行世代と置換するよう変更。昇格途中の失敗時も旧世代へ復元する。preload URL、`:root` の `--font-sans`、layout の named import / font variable classes は完全一致契約へ強化。
  - 原本照合監査は HTML / Markdown / TSX の h1〜h6、SVG、callout / alert をインベントリ化し、欠落・改変を blocking failure（exit 1）として扱う。Node 回帰テストは **11件**すべて合格。
  - OpenClaw の条件付き `HEARTBEAT.md`、git worktree の signal trap、Netlify の Noto Sans JP 限定コメントを修正。`npm test` **164 files / 1467 tests**、typecheck、lint（457 files / 0 diagnostics）が Green。ユーザー指定により build と目視確認は省略。

- **Netlify ビルド失敗（Turbopack 496 errors）の恒久対処 — Noto Sans JP の自前ホスト化**:
  - 原因は `next/font/google` が Google Fonts の `@font-face` を**全件**ビルド時に取得する挙動。Noto Sans JP は CJK を `unicode-range` で 124 分割 × weight 4 種 = **496 `@font-face`** を返し、その一括取得が Netlify のビルドコンテナで失敗して `Can't resolve '@vercel/turbopack-next/internal/font/google/font'` が 496 件出ていた（`subsets: ["latin"]` は preload 判定のみでダウンロード数を減らさない）。SWC バイナリ欠損や `--webpack` 切り替えは的外れで、`netlify.toml` の該当コメントも訂正済み。
  - 対策: `web-next/scripts/vendor-noto-sans-jp.ts` で woff2 124 本 + `@font-face` CSS 496 件 + latin preload リストを生成し `web-next/public/fonts/` へ vendor。`lib/fonts.ts` は latin のみで完結する JetBrains Mono / Syne だけを `next/font` で読み、`--font-sans` は `globals.css` の `:root` で定義。`app/layout.tsx` は React 19 の `precedence` 付き `<link rel="stylesheet">` と latin preload を出力する。
  - 検証: `out/index.html` の `<head>` に stylesheet / preload が巻き上がることを確認。`out/_next/static/media` は 7.5MB → 184KB（mono/syne のみ）、フォント CSS は 449KB / brotli 18.9KB。契約テスト `web-next/tests/fonts-selfhost.test.ts` を 11 件追加（Vitest **164 files / 1466 tests** 全 Green ✅、typecheck / lint / build も Green）。

- **移行監査・Mermaid契約・ガイド原稿のレビュー指摘対応**:
  - 原本照合監査でHTML/Markdown/TSXの通常段落を出現回数込みのblocking対象へ追加し、MarkdownのMermaidフェンスを通常コードブロックから分離。`.markdown`入力にも対応。
  - Mermaid許可図種別を共有定義へ集約して`pie`を追加し、`block-beta`は引き続き禁止。C-6aの比較は外側空行と最小共通インデントだけを除去して相対インデントを保持。
  - OpenClaw bootstrapMode図、git worktree失敗時cleanup、Copilot coding agentの`AGENTS.md`優先順位、Copilot Code Reviewの一次資料・動的ベンチマーク記述を修正。
  - Node回帰テスト **7件**、npmでVitest **163 files / 1455 tests**、typecheck、変更対象のMarkdown lintがGreen。ユーザー指定によりビルドと目視確認は省略。

- **レビュー指摘の再検証とガイド・契約テストの修正**:
  - OpenClawのbootstrapMode条件を厳密化し、通常セッションとサブエージェントのブートストラップファイル経路を分離。
  - Copilot Code Reviewのレビュー深度・コスト削減・Martianベンチマーク・`.agent.md`とPlaywright MCPの説明を一次情報に合わせて修正。
  - Git worktreeのポート確認を助言的チェックとして明記し、gwtの`.env`操作をGitルート基準へ統一。
  - `/copilot/markdown-file-guide`の`excludeAgent`契約をコードブロックから抽出した値の完全一致に強化。npmでVitest **163 files / 1455 tests**、対象Biome、typecheckがGreen。ユーザー指定によりビルドと目視確認は省略。

- **GitHub Copilot .agent.md 実践ガイド（/copilot/agent）の Pure JSX 完全置き換え移行**:
  - `Github-copilot-agent-md-guide.html` を `web-next/app/copilot/agent/page.tsx` に Pure JSX として 100% Faithful 完全移植 🚀。
  - 要約・省略なしで全10セクション（1. .agent.md とは何か〜10. 参考文献）、全52サブセクション（h3）、全表、全コードブロック（1行毎 `codeLine` ラッパー & 構文トークン化）、6 Mermaid図（`MermaidDiagram`）、TOCスクロール追従（`TocObserver.tsx`）、`TocObserver.test.tsx` の単体テスト・スクロールスパイ計算、`page-registry.ts` の内容更新・`lastReviewed` (2026-08-12) を完了。
  - 既存の旧 `/copilot/agent` コンテンツと完全入れ替え完了。
  - 原本 `Github-copilot-agent-md-guide.html` は `archive/Github-copilot-agent-md-guide.html` へ `git mv` 退避保存。
  - 契約テスト11件および TocObserver テスト4件（計15件）を作成し全クリア（**2026-08-12、commit `4031d76`時点**: Vitest **163 files / 1454 tests** 全 Green ✅）。

- **GitHub Copilot Agent Skills 公開仕様と Google Sandbox TOC アクセシビリティの修正**:
  - `/copilot/skill` の検証コマンドを `gh skill publish --dry-run` に統一し、公式に確認できない ToxicSkills 検出の説明を削除。ローカル導入の `--from-local` と `metadata.local-path` を明記し、公開用 `allowed-tools` の全例を空白区切り文字列へ統一。
  - `/google/sandbox-best-practices` の空アンカー10個に固定ヘッダー分の `scroll-margin-top` を設定し、モバイル目次の `aria-expanded` と「目次を開く／閉じる」の `aria-label` を同期。
  - サンドボックスではユーザー指定により npm を使用。Vitest **162 files / 1447 tests**、typecheck、lint（452 files / diagnostics 0）、pytest **43件**がGreen。ユーザー指定によりビルドと目視確認は省略。

- **OpenAI Codex 設定移行とモバイルTOCフォーカス管理の同期**:
  - 原本と`/codex/agent` でV1とMultiAgentV2の並列上限設定を分離。V1は `[agents]` の `max_concurrent_threads_per_session`（`max_threads` は別名）、V2は `[features.multi_agent_v2]` の `enabled = true` と `max_concurrent_threads_per_session` を使用し、V2のサブエージェント実効上限が設定値−1であることと、V2有効時の `agents.max_threads` が設定エラーになることを同期。TOMLセクションの子セクションまで検出するprefix-aware契約テストで、V1とV2のコードブロック分離も検証。
  - `agents.max_depth` はV1では実行時の深さ制限として使用し、MultiAgentV2では実行時制限に使用せずlineageとtask-pathの深さ計算にのみ使用することと、Codex PR `#20180` を原本と`/codex/agent` に明記。
  - アーカイブMarkdownの全9 Mermaidブロックで明示的な4スペースインデントを復元。V1/MultiAgentV2のスレッド上限キーを管理者制約表から通常設定表へ移し、ユーザーまたは信頼済みプロジェクトの `config.toml` 内での配置先を明記。
  - モバイルTOCを閉じた後、開いていた場合に限ってトグルへフォーカスを戻し、オーバーレイとTOCリンク経由をテスト。
  - サンドボックスではユーザー指定により npm を使用。Vitest **162 files / 1444 tests**、typecheck、lint（452 files / diagnostics 0）、pytest **43件**がGreen。ユーザー指定によりビルドと目視確認は省略。

- **レビュー指摘の現行コード再検証とガイド契約の強化**:
  - 移行スキルの契約数を「8 + 4」に統一し、CSS Modules と JSDOM の検証範囲、原本依存のレイアウト要件、TOC テストの責務を明確化。
  - OpenAI Codex のアーカイブ Markdown 2 件で Mermaid 文のインデントを修正し、MCP の実設定先を `.codex/config.toml`、`agents/openai.yaml` の役割を MCP ツール依存宣言として整理。
  - Hermes は自己参照フォント変数と Mermaid ラッパー、Harness はモバイルオーバーレイ・参考文献リスト・Mermaid ラッパーの契約を修復。
  - OpenAI Codex ガイドは TOC の CSS 重複採番を除去し、リンク先 section に基づくスクロール追従、初期アクティブ状態、通常時・早期 return 時のイベント解除、モバイルドロワーの `visibility` / `pointer-events` 同期を追加。見出し・チェックリスト・CSS・TOC の回帰テストを強化。
  - npm で Vitest **159 files / 1425 tests** と typecheck、pytest **43件**が Green。全体 lint は既存 diagnostics のみ（49 errors・2 warnings・3 infos）。ユーザー指定によりビルドと目視確認は省略。

- **OpenAI Codex ベストプラクティスガイド 2026（/codex/openai-codex-guide）の Pure JSX 完全置き換え移行**:
  - 原本 `Openai-codex-best-practices-2026.html` および `Openai-codex-best-practices-2026.md` を `web-next/app/codex/openai-codex-guide/page.tsx` に Pure JSX として 100% Faithful 完全移植 🚀。
  - 要約・省略一切なしで全16セクション（1.Codexとは何か〜16.参考情報源）、全表、全コードブロック、6 Mermaid図解（`diag-loop`, `diag-plan`, `diag-agents`, `diag-sandbox`, `diag-subagents`, `diag-cicd`）、TOCスクロール追従（`TocObserver.tsx`）、15項目運用チェックリスト、全出典リンクを完了。
  - 既存の旧 `/codex/openai-codex-guide` コンテンツと完全入れ替え完了。
  - 原本 `Openai-codex-best-practices-2026.html` および `.md` は `archive/html/OpenAI/` および `archive/md/OpenAI/` へ `git mv` 退避保存。
  - 契約テスト11件（H1, 16 H2s, H3s, TOCリンク, Mermaidラッパー, 表構造, チェックリスト, Callout, 外部リンク, metadata）を作成し全クリア（bun test 全 Green ✅）。

- **OpenAI Codex ハーネスエンジニアリング実践ガイド（/codex/harness-engineering）の Pure JSX 100% Faithful 完全修復 ＆ 包括的回帰テスト・スキル強化**:
  - 原本 `Openai-codex-harness-engineering-evals.html` から 100% 寸分違わぬテキスト・セクション・スタイリングへ修復完了。
  - `page.test.tsx` に **8つの必須契約・包括的回帰防止テスト（全11テスト）** を新規整備し全 Green ✅。見出しID・タイトルの完全一致、H3レイヤークラス（L1〜L7）、クイックナビカード（L1〜L7）、TOC初期アクティブ状態、スクロール時のリアルタイムアクティブ切り替え、Mermaidラッパー構造、参考文献4カテゴリ・外部リンク安全属性をすべて契約テスト化。
  - `TocObserver.tsx` を `getBoundingClientRect` リアルタイム・スクロールスパイ計算へ刷新。
  - `.claude/skills/nextjs-page-migration/SKILL.md` に「8つの必須契約・回帰テスト定義」と「TocObserver スクロール自動追従の決定的な実装規則」をブラッシュアップ追加。（Vitest **158 files / 1418 tests** 全 Green ✅）。

- **Hermes Agent ベストプラクティスガイド（/agent/hermes-agent-advanced-guide）の Pure JSX 完全置き換え移行**: `Harness-engineering-google-guide.html` を `web-next/app/agent/hermes-agent-advanced-guide/page.tsx` に Pure JSX として 100% Faithful 完全移植 🚀。要約・省略一切なしで全17セクション（1.Hermes Agentとは何か〜17.参考文献・出典）、全表、全コードブロック、11 Mermaid図、TOCスクロール追従（`TocObserver.tsx`）、総括チェックリスト、`page-registry.ts`（タイトル・概要・`lastReviewed` 2026-08-10）を完了。既存の旧 `/agent/hermes-agent-advanced-guide` コンテンツと完全入れ替え完了。原本 `Harness-engineering-google-guide.html` は `archive/Harness-engineering-google-guide.html` へ `git mv` 退避保存。契約テスト 8 件を作成・全クリア（Vitest **158 files / 1414 tests** 全 Green ✅）。

- **GitHub Copilot Agent Skills 実践ガイド（/copilot/skill）の Pure JSX 完全置き換え移行**: `Github-copilot-skillmd-guide.html` を `web-next/app/copilot/skill/page.tsx` に Pure JSX として 100% Faithful 完全移植 🚀。要約・省略なしで全16セクション（このガイドについて〜14.まとめ、参考文献・出典）・全表・全コードブロック・7 Mermaid図・TOCスクロール追従（`TocObserver.tsx`）・インタラクティブチェックリスト（`ChecklistCard.tsx`）・`page-registry.ts`（`lastReviewed` 更新）を完了。既存の旧 `/copilot/skill` コンテンツと完全入れ替え完了。原本 `Github-copilot-skillmd-guide.html` は `archive/Github-copilot-skillmd-guide.html` へ `git mv` 退避保存。契約テスト 7 件を更新し全クリア。

- **Google サンドボックス技術 完全ガイド（/google/sandbox-best-practices）の Pure JSX 完全置き換え移行**: `Google-sandbox-best-practices.html` を `web-next/app/google/sandbox-best-practices/page.tsx` に Pure JSX として 100% Faithful 完全移植 🚀。要約・省略なしで全10セクション（1.はじめに〜10.参考文献）・全表・全コードブロック・9 Mermaid図・TOCスクロール追従（`TocObserver.tsx`）・`TocObserver.test.tsx` の単体テスト・`page-registry.ts`（タイトルおよび `lastReviewed` 更新）を完了。既存の旧 `/google/sandbox-best-practices` コンテンツと完全入れ替え完了。原本 `Google-sandbox-best-practices.html` は `archive/html/google/Google-sandbox-best-practices.html` へ `git mv` 退避保存。契約テストおよび `TocObserver.test.tsx` の全クリアを達成。

- **CodeRabbit Cloud/SaaS 設定優先順位図とグローバルオーバーライド仕様の更新**: CodeRabbit Cloud/SaaS における設定解決階層図 (`DIAGRAM_2` および `.md` / `.html` 原稿) を修正。通常階層（リポジトリ内 YAML 〜 スキーマ既定値）でベース設定を評価後、継承処理後の最終マージ層として Organization Global Override および Workspace Global Override (Enterpriseのみ) が最優先適用される二段階フローチャート構造へ刷新。リポジトリ側の設定で組織・ワークスペースの必須ポリシー（強制プロファイル・必須 path_instructions 等）を無効化できないことを明確化・更新。Vitest **157 files / 1414 tests** 全 Green、typecheck ✅。

- **CodeRabbit公開仕様・TOCアクセシビリティ・スクロール追従テストの修正**: CodeRabbitの設定階層をCloud / SaaS、Cloud連携Self-Hosted Git provider組織、完全Self-Hosted deploymentに分け、Global Overrideを通常階層の固定最上位ではなく解決後の最終マージ層として明記。カスタムレシピ上限をPro+・Enterpriseのリポジトリごと最大20件へ同期した。`/claude/skill`は交差中sectionをcallback間で保持して最上部を選択し、CodeRabbit・SonarQube・git-worktreeのTOCトグルは`aria-expanded`と状態依存ラベルを同期。SonarQubeの外部リンクテストは`rel`を空白区切りtokenとして厳密検証する。Vitest **157 files / 1414 tests**、typecheck、変更対象11ファイルのBiome、Markdown lintはGreen。全体lintは作業範囲外の既存17 diagnosticsで失敗。ユーザー指定によりビルドと目視確認は省略。

- **`bun audit` 検出の脆弱性 10 件を解消（CI 復旧・2 回目）**: CI の `Dependency vulnerability audit` ステップ（`.github/workflows/test.yaml`）が再び exit 1 で失敗していた問題を修正（high 2 / moderate 7 / low 1）。`bun update` の全体実行は行わず overrides による外科的 pin のみで、ロックファイル差分は該当 4 パッケージに限定（Biome 等の devDependencies は再解決されていない）。検証は `bun audit` = `No vulnerabilities found`（exit 0）、Vitest **157 files / 1412 tests**（変化なし）、typecheck、build、pytest 43 件すべて Green。lint は作業範囲外の既存 19 diagnostics のみで変化なし。
  - **mermaid 10.9.6 → 10.9.8**（直接依存）: GHSA-c4c3-pg64-4m4v（設定 API の prototype pollution）/ GHSA-6x64-9x62-f2gx（兄弟要素への CSS injection）/ GHSA-2v8p-3f2j-5mp7（XY Chart の無限ループ DoS）。10.x 保守ラインのパッチであり、破壊的変更を含む 11.x は採らない。
  - **overrides `dompurify` `^3.4.12` → `^3.4.13`**: GHSA-55q2-fjhq-7xh7（IN_PLACE フック除去後の detached subtree が実行可能になり XSS）。勧告が `<=3.4.12` のため、前回引き上げた override の下限がそのまま脆弱版を指す状態になっていた。
  - **overrides `undici` `^7.28.0` → `^7.29.0`**: GHSA-4cwx-7wf7-3272（private cache directive によるユーザー間情報漏洩）他 5 件。`cheerio`（`^7.19.0`）/ `jsdom`（`^7.24.5`）の要求を満たすため 8.x へは上げず 7 系のまま昇格。
  - **overrides `nanoid` `^3.3.17` を新規追加**: GHSA-2v37-7h3g-55p8（size=0 でカスタム生成器が無限ループ）。`postcss` 等の宣言範囲内であってもロックファイルで脆弱なバージョンが解決され続けていたため明示的な override を追加（`next` / `@tailwindcss/postcss` / `vitest → vite` の 3 経路すべてに適用）。
  - **教訓: overrides は「勧告の境界バージョン」とともに陳腐化する** — 書いた時点で最新でも、新規勧告が出れば同じ pin が脆弱版の固定に転じる。監査失敗時はまず overrides の下限が現在の勧告レンジを外れていないかを確認する。また overrides は通常指定したパッケージ自体に影響するため、子依存のピン留めが必要なパッケージは直接ターゲットにして指定する必要がある。

- **SonarQube PR カバレッジゲート対応（TocObserver 4件 + Checklist）**: PR #139 の Coverage on New Code が **60.8%** に低下していた原因は、`tests/setup.ts` のグローバル `IntersectionObserver` が no-op スタブで observer コールバック本体が一度も実行されないこと。既存の `tests/tocTestUtils.tsx` の `installIntersectionObserverStub()`（コールバックを捕捉し `emit()` で発火できる制御可能スタブ）を適用し、`/code-review/coderabbit-guide`・`/code-review/sonar-qube`・`/git-worktree` の `TocObserver.tsx` に新規テストを追加、`/claude/skill` の既存テストへスクロールスパイとバックトゥトップ可視性の分岐を追補、`/code-review/sonar-qube` の `Checklist.tsx` に状態遷移テストを追加。Sonar 算式（(covered lines + covered conditions)/(lines + conditions)）で 38.2% → 95.6%、44.0% → 96.0%、63.3% → 100%、86.9% → 93.8%、65.0% → 100%。実装コードは無変更。Vitest **157 files / 1412 tests**、typecheck、build は Green（lint は作業範囲外の既存19 diagnostics のみ）。

- **git worktreeで実現する並列開発ベストプラクティスガイド（/git-worktree）の Pure JSX 完全置き換え移行とコードブロックハイライト最適化**: `Git-worktree-parallel-dev-guide.html` を `web-next/app/git-worktree/page.tsx` に Pure JSX として 100% Faithful 完全移植 🚀。要約・省略なしで全15セクション（全15H2セクション, 全表, 全コードブロック, 5 Mermaid図, 11項目のチェックリスト, 参考文献カード群等）・TOCスクロール追従（`TocObserver.tsx`）・`page-registry.ts`（`lastReviewed` およびタイトル更新）を完了。さらに全コードブロックの `codeLine` 行構造化およびトークン構文ハイライト（`styles.ck`, `styles.cs`, `styles.cv`, `styles.cc`, `styles.cm`, `styles.fn`）を適用。既存の旧 `/git-worktree` コンテンツと完全入れ替え完了。原本 `Git-worktree-parallel-dev-guide.html` は `archive/Git-worktree-parallel-dev-guide.html` へ `git mv` 退避保存。契約テスト6件を更新し全クリア（Vitest **153 files / 1370 tests** 全 Green ✅）。

- **SonarQubeコードレビュー実践ガイド（/code-review/sonar-qube）の Pure JSX 完全置き換え移行**: `Sonarqube-code-review-best-practices.html` を `web-next/app/code-review/sonar-qube/page.tsx` に Pure JSX として 100% Faithful 完全移植 🚀。要約・省略なしで全16-H2セクション（全表, 全コードブロック, 9 Mermaid図, チェックリスト等）・TOCスクロール追従（`TocObserver.tsx`）・インタラクティブチェックリスト（`Checklist.tsx`）・`page-registry.ts`（`lastReviewed` 更新）を完了。既存の旧 `/code-review/sonar-qube` コンテンツと完全入れ替え完了。原本 `Sonarqube-code-review-best-practices.html` は `archive/Sonarqube-code-review-best-practices.html` へ `git mv` 退避保存。契約テスト7件を更新し全クリア（Vitest `app/code-review/sonar-qube/page.test.tsx` 全 Green ✅）。

- **CodeRabbit 実践ガイド（/code-review/coderabbit-guide）の Pure JSX 完全置き換え移行**: `Coderabbit-best-practices.html` を `web-next/app/code-review/coderabbit-guide/page.tsx` に Pure JSX として 100% Faithful 完全移植 🚀。要約・省略なしで全17-H2セクション（全17H2セクション, 全表, 全コードブロック, 10 Mermaid図, 32参考文献カード等）・TOCスクロール追従（`TocObserver.tsx`）・`page-registry.ts`（`lastReviewed` 更新）を完了。既存の旧 `/code-review/coderabbit-guide` コンテンツと完全入れ替え完了。原本 `Coderabbit-best-practices.html` および `.md` は `archive/html/code-review/` および `archive/md/code-review/` へ `git mv` 退避保存。契約テスト7件を更新し全クリア（Vitest **153 files / 1370 tests** 全 Green ✅）。

- **Claude Code AI仕様駆動開発ガイド（/claude/skill）の Pure JSX 完全置き換え移行**: `Claude-code-spec-driven-development-guide.html` を `web-next/app/claude/skill/page.tsx` に Pure JSX として 100% Faithful 完全移植 🚀。要約・省略なしで全15セクション（s0〜s14）・全表・全コードブロック・5 Mermaid図 (`diagram-workflow`, `diagram-login-sequence`, `diagram-implementation`, `diagram-context-loading`, `diagram-data-flow`)・TOCスクロール追従（`TocObserver.tsx`）・外部リンク安全属性・`page-registry.ts`（`lastReviewed` 更新）を完了。既存の旧 `/claude/skill` コンテンツと完全入れ替え完了。原本 `Claude-code-spec-driven-development-guide.html` および `.md` は `archive/html/Anthropic/` および `archive/md/Anthropic/` へ `git mv` 退避保存。契約テスト9件を更新・通過し全クリア（Vitest **152 files / 1366 tests** 全 Green ✅）。

- **SonarQube 新規コードカバレッジ修正**: `MermaidDiagram` の例外型別正規化、初期化失敗、`foreignObject` 配色、一時描画要素の競合 cleanup を検証する9ケースを追加。対象ファイルは line coverage **100%**、branch coverage **94.53%**、function coverage **100%**、全体 line coverage **92.25%**。目視・ビルドは依頼により省略。Vitest **152 files / 1357 tests** と typecheck は Green。

## 次回セッションでの再開・実行依頼プロンプト

```text
AGENTS.md → CODEX.md → CLAUDE.md → docs/PROGRESS.md → Phase A–F計画の順で読む。
2026-11-17のレビュー14件は全件修正・コミット済み（実装HEAD 44ea0cb9）。監査119件・62原本の監査結果不変・pytest150件＋39 subtests成功。冒頭のレビュー14件（2026-11-17）の節を参照。
2026-11-16のレビュー14件は13件修正・1件スキップ、コミット済み（実装HEAD ab2ed0ad）。監査113件・pytest145件＋39 subtests成功。冒頭のレビュー14件の節を参照。
2026-11-16のレビュー7件も全件修正・コミット済み（当時の実装HEAD 10755f9e）。監査111件・62原本の監査結果不変・pytest143件＋39 subtests・全体Vitest240 files／3077 tests成功。冒頭のレビュー7件の節を参照。
以前の追加レビュー5件も全件修正・コミット済み（当時の実装HEAD 4a02de85）。src束縛とpayload対応の検証・キャッシュ入力価格除外・pause_turn直後のcheckpoint保存・PDF上限を訂正。全体Vitest240 files／3077 tests・監査105件・Fable77件・pytest140件＋39 subtests・型・Biome・HTML原本監査exit 0成功。冒頭の追加レビュー5件の節を参照。
最新のレビュー4件は3件修正・1件スキップ。コメントのみのcodeは既に拒否され、回帰テストを追加して監査104件成功。冒頭のレビュー4件の節を参照。ビルドは11月14日が最後の成功、11月15日は初回・再試行とも失敗。
以前の追加レビュー7件も修正・コミット済み。監査103件・HTML原本監査exit 0・ガイド例モック・24図解析成功の当時の記録は該当節を参照。
以前のレビュー12件も修正・コミット済み。全体Vitest240 files／3076 tests・監査100件・Fable76件・pytest139件＋39 subtestsの当時の記録は該当節を参照。ビルドはTurbopackのローカルポート制限で失敗（再実行でも同じ）。
最新実装HEAD: 51f073f7（2026-12-28 のレビュー26件・5件・4件・6件・11件、2026-12-29 のレビュー19件・14件・8件・9件、2026-12-30 のレビュー16件・11件の修正までコミット済み。2026-12-30 のレビュー17件の修正は未コミット。2026-12-30 のレビュー11件の修正は、監査の 3ee04597、OpenAI の 463a7995、ガイド原稿の 51f073f7。レビュー16件の修正は、監査の a05c56f7、OpenAI の 4e15a958、ガイド原稿の 81859ef4 と 3e1d0897。レビュー9件の修正は、監査の 71233041、OpenAI の 60c01725、ガイド原稿の 6a918a41。レビュー8件の修正は、監査の 412ca962 と OpenAI の 48a1252d。レビュー14件の修正は、監査の 371b4c19 と OpenAI の bcbd7656。レビュー19件の修正は、監査の 0e8940e8 と OpenAI の 3069371a。レビュー11件の修正は、監査の f457bc85、OpenAI の 4dd69550、メガメニューのレールの 654c8988、Robotics のコードブロックの d05bca7d。レビュー6件の修正は、監査の 2a7a226e と OpenAI の ac372a72。1e754ce5 の後の修正は、監査が描画前に実行され得る反射呼び出しだけを調べ、受け手の初期化順を確かめる b8af5e04 と、OpenAI の桁区切りの価格を読み、区分の探索をブロックで止める d46fb629。2026-12-27 の監査の window.name = window による別名の修正 42a813e1 を含む）。
追加レビュー4件は監査100件・HTML原本監査exit 0・Hydrogenの生成失敗／再試行モック・変更Markdown lintが成功。初期化順序や別名ソースの寄与が不明なら未解決とし、textarea等の偽タグを不透明に保つ。Hydrogenは成功時だけ履歴を保存。アプリ全体の再検証は未実行。
次の作業: グローバルナビの目視確認（web-next/.next を削除して dev を再起動したあと。1850px／1280px でメガメニュー、1280×360 でカテゴリ一覧の縦スクロール、1000px／375px でハンバーガー表示とスクロール）と、Gemini 4 Hydrogen・Gemini 4 Carbon・Fable 5.2・Codexベストプラクティス・Antigravity・Omni・Argon・Fable 5.1・Astraの目視確認（全てユーザー担当、各ページの完了確認まで目視未確認を維持する）。
Hydrogen: http://localhost:3000/google/hydrogen-guide
270px固定目次・900px通常フロー目次・11章・リストの点と番号・12表81行・3コード例・6図・callout 3件を確認。
Carbon: http://localhost:3000/google/carbon-guide
290px目次・900pxモバイルバーとドロワー開閉（開いた状態で「目次」ボタンを押して閉じられること）・17章・リストの点と番号・25表192行・7コード例・9図・192出典リンクを確認。
Fable 5.2: http://localhost:3000/claude/fable-5-2-best-practices
288px目次・900px開閉・19章・点と番号・45表363行・19コード例・10図・9リスト41チェックの独立進捗を確認。
Codex: http://localhost:3000/codex/best-practices （アンカー移動の余白を確認）
Antigravity: http://localhost:3000/google/antigravity-best-practices
268px目次・900pxモバイル開閉・27章・本文の点と番号・61表404行・18コード例・11図・8行チェックの単一進捗を確認。
Omni: http://localhost:3000/google/omni-best-practices
Argon: http://localhost:3000/google/argon-best-practices
Fable: http://localhost:3000/claude/fable-5-1-best-practices
Astra: http://localhost:3000/codex/astra-best-practices
指定HTMLの108見出し・92段落・48リスト項目・26引用・8チェック・4外部アンカーとURL一覧を保持。
Antigravity原本はarchive/html/Google/とarchive/md/Google/へ内容無変更保存。本文の情報基準日は2026-11-06。
Redで固定した本文・構造・CSS・図・進捗の期待値は無変更。CSS比較処理だけで同義の整形空白を吸収する。
全体240 files／3075 tests成功（2026-11-15レビュー4件修正後の実測）。Fable対象75件・監査97件・型・lint657 files・HTML原本監査exit 0が成功。図ソースのテンプレート補間は未解決として停止し、空codeの閉じタグ区切り前の空白も認識する。Hydrogenの履歴例はテキスト専用。Fableの集計キャッシュ書込のTTL未帰属分は5分単価で加算する。未解決CLASSDEFSは完了判定を停止し、正規表現内の引用符もマスクする。Fableのcheckpointは完了済みツール結果を次のAPI呼び出し前に保存する。管理文書・監査手順・HydrogenのMarkdown lintも成功。保存Markdownの既存lint34件は不変。pytestは今回未実行（直前の実測138件＋39 subtests）。実API呼び出し・Next.jsビルドは今回未実行。Dockerのdevイメージは未検証。
2026-11-15レビュー8件は監査91件・HTML原本監査exit 0・ガイドコードのモック・19図解析・Hydrogen等のMarkdown lintが成功。当時のCarbon参照ラベルlint47件は後続レビュー11件で解消し、全体テスト・型・Biomeも再実行済み。pytestは今回未実行。
Antigravity移行時の対象66契約・HTML監査exit 0・11図解析、操作の行／関数100%・分岐95.06%。ルートとregistryは107件ずつ。
NODE_OPTIONS=--no-experimental-webstorage bun run test -- --maxWorkers=1 --testTimeout=30000 を使用。
Fable 5.2移行時はユーザー指定でnpm・ビルド未実行。最後のビルド成功は2026-11-14（115静的ページ生成）。2026-11-15はTurbopackのローカルポート権限制限で失敗し、制限外の再試行も同じ失敗。
依存・設定・ロックは無変更。CSSキャッシュ退避後の通常devでHTTP 200、139 ID一意性・初期進捗0 / 8・原本と配信HTMLの3254要素の一致を確認。
```
