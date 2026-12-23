/** 地域名(自由入力)から Overpass の検索範囲を作る(サーバー専用) */
import type { SearchBounds } from "./overpass";
import { norm, splitRegions, type Search } from "./place-verify";

/** 検索範囲の半幅(度)。下限 約1km / 上限 約15km */
const MIN_HALF = 0.01;
const MAX_HALF = 0.15;
const FULL: Record<string, string> = { 東京: "東京都", 京都: "京都府", 大阪: "大阪府" };

export type Area = { label: string; bounds: SearchBounds; clipped: boolean };
export type AreaResult =
  | { status: "ok"; area: Area }
  | { status: "ambiguous"; candidates: string[] }
  | { status: "not_found" }
  | { status: "missing"; regions: string[] };

type Hit = Awaited<ReturnType<Search>>[number];

const core = (s: string) => norm(s).replace(/(?<=..)[都府県市区町村]$/, "");
const labelOf = (h: Hit) => h.display_name.split(",").map((s) => s.trim())
  .filter((s) => s !== "日本" && !/^\d{3}-\d{4}$/.test(s)).reverse().join("");

function toArea(h: Hit): Area {
  const lat = +h.lat;
  const lng = +h.lon;
  const [s, n, w, e] = h.boundingbox?.map(Number) ?? [lat, lat, lng, lng];
  const clipped = n - s > MAX_HALF * 2 || e - w > MAX_HALF * 2;
  // 広すぎる地域は代表点の周辺に絞り、狭すぎる地域は少し広げる
  const side = (lo: number, hi: number, center: number): [number, number] => {
    if (hi - lo > MAX_HALF * 2) return [center - MAX_HALF, center + MAX_HALF];
    const mid = (lo + hi) / 2;
    const half = Math.max((hi - lo) / 2, MIN_HALF);
    return [mid - half, mid + half];
  };
  const [south, north] = side(s, n, lat);
  const [west, east] = side(w, e, lng);
  return { label: labelOf(h), bounds: { south, west, north, east }, clipped };
}

/** 地名そのものに一致する行政区域・地名だけを残し、同じ場所はまとめる */
async function lookup(query: string, search: Search): Promise<Hit[]> {
  const wanted = core(FULL[query] ?? query);
  const hits = (await search(FULL[query] ?? query)).filter(
    (h) => (h.class === "boundary" || h.class === "place") && !!h.name && wanted.endsWith(core(h.name))
  );
  const near = (a: Hit, b: Hit) => Math.abs(+a.lat - +b.lat) < 0.05 && Math.abs(+a.lon - +b.lon) < 0.05;
  return hits.filter((h, i) => !hits.slice(0, i).some((o) => near(o, h)));
}

/**
 * @param requested ユーザーが今回指定した地域(無ければ空文字)
 * @param tripRegion trips.region
 * 通信の失敗は例外のまま呼び出し元へ伝える(「地域が存在しない」と区別する)
 */
export async function resolveArea(requested: string, tripRegion: string, search: Search): Promise<AreaResult> {
  const regions = splitRegions(tripRegion);
  const name = requested.trim().slice(0, 50);
  if (!name && regions.length !== 1) return { status: "missing", regions };

  let hits: Hit[] = [];
  if (name) {
    // 町名だけの指定は、まず旅行の地域内で探す
    if (regions.length === 1 && !name.includes(regions[0]) && !/[都道府県]/.test(name.slice(1))) {
      hits = await lookup(`${regions[0]} ${name}`, search);
    }
    if (!hits.length) hits = await lookup(name, search);
  } else {
    hits = await lookup(regions[0], search);
  }

  if (!hits.length) return { status: "not_found" };
  if (hits.length > 1) {
    return { status: "ambiguous", candidates: [...new Set(hits.map(labelOf))].slice(0, 5) };
  }
  return { status: "ok", area: toArea(hits[0]) };
}
