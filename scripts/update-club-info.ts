/**
 * クラブの国と所属リーグを Wikidata から集め、data/club-info.json に保存する。
 * 対象: 動画に登場するクラブ（teams.json）と、日本人選手の所属クラブ（players.json）。
 * 8 リーグのクラブは順位表の情報を優先するため、ここで集めた情報はそれ以外のクラブの表示に使う。
 * 新しいクラブはすぐ、それ以外は 30 日ごとに取り直す（昇格・降格の反映）。
 */
import type { ClubInfoFile, PlayersFile, TeamsFile } from '../src/lib/types';
import { fetchJson, readJson, sleep, writeJson } from './util';

const REFRESH_DAYS = 30;
const BATCH = 60;

type B = {
  club: { value: string };
  lgJa?: { value: string }; lgEn?: { value: string };
  rank?: { value: string }; start?: { value: string }; end?: { value: string };
  lgCountry?: { value: string }; clubCountry?: { value: string };
};

const qidOf = (uri: string) => uri.split('/').pop()!;

async function query(qids: string[]): Promise<B[]> {
  const q = `SELECT ?club ?lgJa ?lgEn ?rank ?start ?end ?lgCountry ?clubCountry WHERE {
    VALUES ?club { ${qids.map((x) => 'wd:' + x).join(' ')} }
    OPTIONAL { ?club p:P118 ?st . ?st ps:P118 ?lg ; wikibase:rank ?rank .
      OPTIONAL { ?st pq:P580 ?start } OPTIONAL { ?st pq:P582 ?end }
      OPTIONAL { ?lg rdfs:label ?lgJa FILTER(lang(?lgJa)="ja") }
      OPTIONAL { ?lg rdfs:label ?lgEn FILTER(lang(?lgEn)="en") }
      OPTIONAL { ?lg wdt:P17 ?lc . ?lc rdfs:label ?lgCountry FILTER(lang(?lgCountry)="ja") } }
    OPTIONAL { ?club wdt:P17 ?cc . ?cc rdfs:label ?clubCountry FILTER(lang(?clubCountry)="ja") }
  }`;
  const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`;
  const res = await fetchJson<{ results: { bindings: B[] } }>(url, { headers: { Accept: 'application/sparql-results+json' } });
  return res.results.bindings;
}

/**
 * 今のリーグ: 推奨ランク → 終了日なし → 開始日が新しいもの。
 * 同点の候補が複数ある（日付のない昇格・降格前後のリーグが並んでいる）ときは、
 * Wikipedia の日本人選手一覧の「n部」と合う候補を選ぶ。決められなければリーグなし（Wikipedia の表記を使う）。
 */
function pickLeague(rows: B[], tierHint?: number): B | undefined {
  const score = (b: B) =>
    (b.rank?.value.endsWith('PreferredRank') ? 4 : b.rank?.value.endsWith('DeprecatedRank') ? -4 : 0) + (b.end ? 0 : 2);
  const label = (b: B) => b.lgJa?.value ?? b.lgEn?.value ?? '';
  const sorted = rows
    .filter((b) => b.lgJa || b.lgEn)
    .sort((a, b) => score(b) - score(a) || (b.start?.value ?? '').localeCompare(a.start?.value ?? ''));
  const top = sorted[0];
  if (!top) return undefined;
  const tied = sorted.filter((b) => score(b) === score(top) && (b.start?.value ?? '') === (top.start?.value ?? ''));
  const names = new Set(tied.map(label));
  if (names.size <= 1) return top;
  if (tierHint) {
    const re = new RegExp(`^${tierHint}\\.|${tierHint}部|${['', 'ファースト', 'セカンド', 'サード'][tierHint] ?? '(?!)'}`);
    const hit = tied.filter((b) => re.test(label(b)));
    if (new Set(hit.map(label)).size === 1) return hit[0];
  }
  return undefined;
}

export async function updateClubInfo(): Promise<{ changed: boolean; updated: number }> {
  const file = readJson<ClubInfoFile>('club-info.json', { clubs: {} });
  const teams = readJson<TeamsFile>('teams.json', { names: {} });
  const players = readJson<PlayersFile>('players.json', { updatedAt: '', trackingStart: '', memberships: [] });
  const all = new Set<string>();
  for (const [k, t] of Object.entries(teams.names)) if (t.qid && !k.startsWith('N:')) all.add(t.qid);
  for (const m of players.memberships) if (m.clubQid && m.until === null) all.add(m.clubQid);
  // Wikipedia の日本人選手一覧にある「男子2部」などの部（同点のリーグ候補を選ぶのに使う）
  const tierFromPlayers = new Map(
    players.memberships
      .filter((m) => m.clubQid && m.until === null && /^(男子|女子)?\d部/.test(m.league))
      .map((m) => [m.clubQid!, Number(m.league.match(/\d/)![0])]),
  );
  const countryFromPlayers = new Map(players.memberships.filter((m) => m.clubQid).map((m) => [m.clubQid!, m.country]));

  const now = new Date();
  const stale = [...all].filter((q) => {
    const c = file.clubs[q];
    return !c || now.getTime() - Date.parse(c.checkedAt) > REFRESH_DAYS * 86400e3;
  });
  // 一度に取り直す数を抑える（初回以外は古いものから少しずつ）
  const todo = stale.slice(0, 600);
  for (let i = 0; i < todo.length; i += BATCH) {
    const chunk = todo.slice(i, i + BATCH);
    const rows = await query(chunk);
    for (const q of chunk) {
      const mine = rows.filter((b) => qidOf(b.club.value) === q);
      const lg = pickLeague(mine, tierFromPlayers.get(q));
      const clubCountry = mine.find((b) => b.clubCountry)?.clubCountry?.value;
      let country = lg?.lgCountry?.value ?? clubCountry;
      // イギリスのクラブはサッカーでは国（協会）ごとに分かれる。日本人選手一覧の国、なければリーグ名で決める
      if (country === 'イギリス') {
        const league = lg?.lgJa?.value ?? lg?.lgEn?.value ?? '';
        country =
          countryFromPlayers.get(q) ??
          (/スコティッシュ|スコットランド|Scottish/.test(league) ? 'スコットランド'
            : /ウェールズ|カムリ|Cymru|Welsh/.test(league) ? 'ウェールズ'
            : /北アイルランド|NIFL|Irish/.test(league) ? '北アイルランド'
            : 'イングランド');
      }
      file.clubs[q] = {
        ...(country ? { country } : {}),
        ...(lg ? { league: lg.lgJa?.value ?? lg.lgEn!.value } : {}),
        checkedAt: now.toISOString(),
      };
    }
    if (i + BATCH < todo.length) await sleep(1500);
  }
  const sorted = Object.fromEntries(Object.entries(file.clubs).sort(([a], [b]) => a.localeCompare(b)));
  const changed = todo.length > 0 && writeJson('club-info.json', { clubs: sorted });
  return { changed, updated: todo.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  updateClubInfo().then((r) => console.log(`[club-info] ${r.updated} クラブを確認`));
}
