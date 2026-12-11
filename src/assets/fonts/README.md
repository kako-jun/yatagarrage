# 同梱フォント: M PLUS Rounded 1c Bold (#49)

字幕 (#45) の丸ゴシックを端末非依存にするため、M PLUS Rounded 1c の
Bold (700) を Web フォントとして同梱する。字幕は太字のみを使うため
Regular (400) は同梱しない。

## ファイル

| ファイル                       | 内容                                                                                | サイズ        |
| ------------------------------ | ----------------------------------------------------------------------------------- | ------------- |
| `m-plus-rounded-1c-bold.woff2` | M PLUS Rounded 1c Bold のサブセット (WOFF2)                                         | 988,860 bytes |
| `m-plus-rounded-1c.css`        | `@font-face` 定義 (`font-display: swap`)                                            | —             |
| `OFL.txt`                      | SIL Open Font License 1.1 全文 (著作権表示はフォント本体の name テーブル記載のまま) | 4,349 bytes   |
| `cmap-codepoints.txt`          | 同梱 WOFF2 の cmap から生成した実収録コードポイント一覧 (後述)。ヘッダに WOFF2 本体の SHA-256 も固定 | —             |

## ライセンスの配布同梱

OFL 1.1 の条件 2 は、再配布するコピーごとに著作権表示とライセンス
全文の同梱を求める。利用者が受け取るコピーはビルド成果物 `dist/`
なので、リポジトリ直下の `public/fonts/OFL.txt` にも同じライセンスを
置く (Vite は `public/` 配下を `dist/` へそのままコピーするため、
ビルド成果物には `dist/fonts/OFL.txt` として含まれる)。
**正本はこのディレクトリの `OFL.txt`** で、`public/fonts/OFL.txt` は
配布用の写し。両者がバイト単位で一致することは `fonts.test.ts` が
固定しているので、ライセンス文を更新するときは正本を直して写しへ
コピーすること。

## 出典

- フォント: M PLUS Rounded 1c Bold (Rounded Mplus 1c Bold)
  - 取得元: Google Fonts が配信する正式版 TTF
    (`https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGBAYIAV6gnpUpoWwNkYvrugw9RuM064ZsK.ttf`、
    3.4 MB、8,201 コードポイント)。M PLUS Fonts プロジェクトの
    フォントで、ライセンスは SIL OFL 1.1 (`OFL.txt` 参照)。
  - 著作権表示: `Copyright 2016 The Rounded M+ Project Authors.`

## サブセット化

フルセットのままでは 3.4 MB あるため、fontTools (`pyftsubset`) で
WOFF2 化とサブセット化を行った。再生成コマンド:

```sh
python3 -m fontTools.subset MPLUSRounded1c-Bold.ttf \
  --output-file=m-plus-rounded-1c-bold.woff2 \
  --flavor=woff2 \
  --layout-features='*' \
  --unicodes="U+0020-007E,U+00A0-00FF,U+2000-206F,U+2190-21FF,U+3000-30FF,U+3400-4DBF,U+4E00-9FFF,U+F900-FAFF,U+FF00-FFEF"
```

収録範囲 (サブセット後 5,649 コードポイント):

- 基本ラテン文字・数字・記号 (U+0020-007E)、ラテン補足 (U+00A0-00FF)
- 一般句読点 (U+2000-206F)、矢印 (U+2190-21FF)
- CJK 記号・句読点、ひらがな、カタカナ (U+3000-30FF)
- CJK 漢字: 拡張 A (U+3400-4DBF)、統一漢字 (U+4E00-9FFF)、互換漢字 (U+F900-FAFF)
- 全角形 (U+FF00-FFEF)

注意: 上記は `--unicodes` で**要求した**範囲であり、実際の収録は
要求範囲と元フォントの字形との積集合である。範囲を丸ごと収録して
いるわけではなく、疎な範囲もある (fontTools で同梱バイナリを実測:
拡張 A U+3400-4DBF は 6,592 コードポイント中 1 コードポイント
(U+471F) のみ、互換漢字 U+F900-FAFF は 512 中 2 コードポイント
(U+FA11・U+FA66) のみ)。実際の収録総数は 5,649 コードポイントで、
一覧は `cmap-codepoints.txt` にある。範囲内だからといって字形が
実在するとは限らないため、字幕文の文字は範囲ではなく cmap 一覧と
照合する (`fonts.test.ts` が固定)。

### cmap 一覧の再生成

フォントを再生成したら、`cmap-codepoints.txt` と、そのヘッダに固定した
WOFF2 バイナリの SHA-256 ダイジェスト (`# sha256:` 行) の**両方**を
必ず更新すること。`fonts.test.ts` は実バイナリをハッシュしてヘッダの
固定ダイジェストと照合するため、どちらか片方だけ更新するとテストが
落ちる (逆に、両方を更新し忘れたバイナリ差し替えもこの照合で検出する)。

```sh
uv run --with fonttools --with brotli python3 - <<'EOF'
import hashlib
from fontTools.ttLib import TTFont
font_bytes = open('m-plus-rounded-1c-bold.woff2', 'rb').read()
print('sha256:', hashlib.sha256(font_bytes).hexdigest())
cps = sorted(TTFont('m-plus-rounded-1c-bold.woff2').getBestCmap())
ranges = []
start = prev = cps[0]
for c in cps[1:]:
    if c == prev + 1:
        prev = c
        continue
    ranges.append((start, prev))
    start = prev = c
ranges.append((start, prev))
print(', '.join(
    f'{lo:04X}' if lo == hi else f'{lo:04X}-{hi:04X}' for lo, hi in ranges
))
print('total:', len(cps))
EOF
```

出力の範囲一覧を `cmap-codepoints.txt` のコメントヘッダ以下へ貼り、
ヘッダの総数も実測値に合わせ、さらに先頭に出力される `sha256:` の値を
ヘッダの `# sha256:` 行へ転記する (単独で確認する場合は
`sha256sum m-plus-rounded-1c-bold.woff2` でもよい)。

検証済み: 現在の字幕文 (`CAPTION_LINES` の全文字)、ひらがな・
カタカナ・ASCII の全字形がサブセットに含まれることを fontTools で
確認した。範囲外の字形 (キリル文字・ギリシャ文字の一部記号等、
元フォントの 8,201 中 2,552 コードポイント) が字幕文に現れた場合は、
ブラウザが字形単位で `CAPTION_FONT_FAMILY` の後続フォントへ
フォールバックする (表示が欠けることはない)。字幕文へ範囲外の
文字を足すときは、この範囲の見直しが必要。
