# サッカーハイライト一覧

U-NEXT フットボール / DAZN Japan / WOWOW サッカーの公式 YouTube ハイライトを、大会・週ごとに一覧できるサイトです。
要件は [docs/requirements.md](docs/requirements.md) を参照してください。

## 仕組み

```
GitHub Actions（cron-job.org から 1 日 9 回起動）
  ├ 動画収集      scripts/collect-videos.ts   → data/videos/<シーズン>.json
  ├ 日本人選手    scripts/update-players.ts   → data/players.json（Wikipedia、更新のたび。移籍を日時つきで記録）
  ├ チーム・ロゴ  scripts/resolve-teams.ts    → data/teams.json（Wikidata + TheSportsDB、代表は国旗）
  ├ 順位表        scripts/update-standings.ts → data/standings.json
  │                 6 リーグ: football-data.org（キー未設定・失敗時は Wikipedia）／ベルギー・J1: 英語版 Wikipedia
  ├ CL ロゴ       scripts/football-data.ts    → data/fd-teams.json（週 1 回）
  └ 変更があればコミット → Vercel が自動でビルド・公開
```

- タイトルの解析（大会・節・対戦カード・日本人の出場情報）はサイトのビルド時に毎回行います（`src/lib/parse.ts`）。解析ルールを直すと過去の動画にも反映されます。
- 同じ試合が複数あるときは U-NEXT → DAZN → WOWOW、同じ配信元ではロング → 通常 → ショートの順に優先します。
- 週は火曜〜月曜（日本時間）。月曜夜の欧州の試合が火曜朝に公開されるため、境界は火曜 12:00 です。

## 手元で動かす

```bash
npm install
npm run update   # データ取得（API キーがなければ RSS で直近 15 本ずつ）
npm run dev      # http://localhost:4321
npm test         # タイトル解析のテスト
```

## 公開手順（初回のみ）

1. **YouTube Data API キーを発行**: Google Cloud Console でプロジェクトを作成 → 「YouTube Data API v3」を有効化 → 「認証情報」から API キーを作成（「API の制限」で YouTube Data API v3 のみに絞る）
2. **GitHub にパブリックリポジトリを作成して push**
3. **football-data.org の API キーを発行**: https://www.football-data.org/client/register で無料登録（メールでキーが届く）
4. リポジトリの Settings → Secrets and variables → Actions に `YOUTUBE_API_KEY` と `FOOTBALL_DATA_API_KEY` を登録
5. Actions タブ →「ハイライト自動更新」→ Run workflow で `backfill` にチェックして実行（過去分の取り込み）
6. **Vercel** で「Add New → Project」→ このリポジトリを選択 → そのまま Deploy

以降は cron-job.org（外部の時計サービス）が日本時間 0・6〜10・14・19・23 時の 17 分に GitHub Actions を起動して自動で更新されます。失敗した場合は GitHub からメールが届きます。

## よくある調整

- チーム名が別チームに結び付いた / ロゴが出ない: `data/team-aliases.json` に「動画上の表記 → 正式名」を追加し、`data/teams.json` の該当行を削除
- 大会の判定を増やす: `src/lib/config.ts` の `COMPETITIONS`
- 除外する動画の種類: `src/lib/config.ts` の `EXCLUDED_VIDEO` / `EXCLUDED_COMPETITIONS`
