# unj-town-test

これはスマホ用ゲームなので。iPhone または Androidで遊んでね！

歩いて巡れる箱庭SNS「うんJタウン」の試作です（[構想](https://github.com/onjmin/unj-town-test/issues/1)）。

## できること

- 箱庭を左右に歩く・ジャンプする（壁、上にだけ乗れる床、落下死なし、「はじめの場所へ」で復帰）
- 箱庭の端まで歩くと、読み込み画面なしで隣の箱庭へ。URL も `/t/<id>` に切り替わる
- 同じ箱庭にいる人の位置・向き・ひとこと（吹き出しとログ）が見える。ひとことは保存されない
- 自作アバター（横3コマの PNG）を設定できる
- 「編集」でタップ中心の箱庭エディタ。結果は端末内の下書きになり、DDL として書き出せる
- 暗い箱庭と光源（街灯など）で夜の雰囲気を作れる

## 動かす

```bash
npm install
```

```bash
npm --prefix server install
```

```bash
npm run server
```

```bash
npm run dev
```

`npm run server` は同期サーバー（ポート 3001）、`npm run dev` は画面です。サーバーなしでも、ひとりで歩くことはできます。

## 置き場所

| 場所 | 中身 |
| --- | --- |
| `towns/*.json` | 箱庭の定義（DDL）。書き方は [docs/DDL.md](docs/DDL.md) |
| `static/assets/` | 同梱のドット絵。`npm run assets` で作り直せる |
| `src/lib/game/` | 物理・描画・エディタ・通信 |
| `src/routes/` | 画面（SvelteKit、全ページ SSG） |
| `server/` | Socket.io サーバー |

## 公開

- 画面（Netlify）：`netlify.toml` のとおり `npm run build` → `build/`。環境変数 `VITE_SOCKET_URL` に同期サーバーの URL を入れる。未設定ならひとり用になる。`VITE_PAINT_URL` を入れると、設定画面にお絵かきツール（HGペイント）へのリンクが出る。
- 同期サーバー（Koyeb）：作業ディレクトリを `server/` にして `npm start`。`CORS_ORIGIN` に画面の URL を入れる（カンマ区切りで複数可）。

## ライセンス

AGPL-3.0-or-later（[LICENSE](LICENSE)）

Copyright (C) 2025 おんJ民

このプログラムはフリーソフトウェアです。Free Software Foundation が公開する GNU Affero General Public License のバージョン3、または（あなたの選択で）それ以降のバージョンに従って、再配布・改変できます。無保証です。
