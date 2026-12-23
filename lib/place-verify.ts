import type { AiSuggestedItem, PlaceCheck } from "./ai-chat";
import { reserveNominatimSlot, waitUntil } from "./nominatim";

export const norm = (s: string) => s.normalize("NFKC").toLowerCase()
  .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
  .replace(/[\s・･\-‐()「」『』.,、。'’]/g, "");
type Hit = { osm_type?: string; osm_id?: number; lat: string; lon: string; name?: string; display_name: string; class?: string; type?: string; boundingbox?: string[]; namedetails?: Record<string, string>; extratags?: Record<string, string> | null };
export type Search = (q: string) => Promise<Hit[]>;

const BASE = process.env.NOMINATIM_BASE_URL || "https://nominatim.openstreetmap.org";
const cache = new Map<string, { at: number; hits: Hit[] }>();
let blockedUntil = 0;

/** deadline までに終わらない検索は送らない。再試行はしない。制限はこのプロセス内だけ */
export class LimitError extends Error {}

export function createSearch(deadline: number): Search {
  return async (q) => {
    const cached = cache.get(q);
    if (cached && Date.now() - cached.at < 864e5) return cached.hits;
    if (Date.now() < blockedUntil) throw new Error("blocked");
    const slot = reserveNominatimSlot(deadline);
    if (slot === null) throw new LimitError();
    await waitUntil(slot);
    const res = await fetch(`${BASE}/search?format=json&limit=10&countrycodes=jp&accept-language=ja&namedetails=1&extratags=1&q=${encodeURIComponent(q)}`, {
      headers: { "User-Agent": "TripChat/1.0 (graduation project)" },
      signal: AbortSignal.timeout(Math.max(1, Math.min(4000, deadline - Date.now()))),
      next: { revalidate: 86400 },
    } as RequestInit);
    if (!res.ok) {
      if (res.status === 429 || res.status === 403 || res.status >= 500) blockedUntil = Date.now() + 60_000;
      throw new Error(`HTTP ${res.status}`);
    }
    const hits = (await res.json()) as Hit[];
    if (cache.size >= 200) cache.delete(cache.keys().next().value!);
    cache.set(q, { at: Date.now(), hits });
    return hits;
  };
}

export function meters(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180;
  const x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r);
  return Math.hypot(x, (b.lat - a.lat) * r) * 6371000;
}

/** 予定時間全体が営業時間内か。解釈できない書式・深夜営業は null */
export function isOpen(spec: string, date: string, start: string, end: string): boolean | null {
  if (end <= start) return null;
  if (spec === "24/7") return true;
  const days = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  let ranges: string[][] = [];
  for (const rule of spec.split(";").map((s) => s.trim()).filter(Boolean)) {
    const m = rule.match(/^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su)[-,]?)+)?\s*(off|closed|\d\d:\d\d-\d\d:\d\d(?:,\s*\d\d:\d\d-\d\d:\d\d)*)$/);
    if (!m) return null;
    const next = m[2].includes(":") ? m[2].split(/,\s*/).map((r) => r.split("-")) : [];
    if (next.some(([a, b]) => b <= a)) return null;
    const hit = !m[1] || m[1].split(",").some((p) => {
      const [a, b = a] = p.split("-").map((x) => days.indexOf(x));
      return (d - a + 7) % 7 <= (b - a + 7) % 7;
    });
    if (hit) ranges = next;
  }
  return ranges.some(([a, b]) => start >= a && end <= b);
}

const namesOf = (h: Hit) => [h.name, ...["name", "name:ja", "official_name", "alt_name", "short_name"].flatMap((k) => h.namedetails?.[k]?.split(";") ?? [])]
  .filter((n): n is string => !!n).map(norm);

function fits(h: Hit, category?: string) {
  if (h.class === "highway" || h.class === "boundary") return false;
  if (category === "food") return h.class === "shop" || /restaurant|cafe|fast_food|bar|pub|food_court/.test(h.type ?? "");
  if (category === "lodging") return h.class === "tourism" || /hotel|hostel|guest_house|motel/.test(h.type ?? "");
  return true;
}

/** OSM ID、または名称・種類・住所・座標がすべて揃う場合だけ同じ施設とみなす */
function sameFacility(a: Hit, b: Hit) {
  if (a.osm_id != null && a.osm_id === b.osm_id && a.osm_type === b.osm_type) return true;
  const address = (h: Hit) => norm(h.display_name.split(",").slice(1).join(","));
  const d = meters({ lat: +a.lat, lng: +a.lon }, { lat: +b.lat, lng: +b.lon });
  if (!a.name || !b.name || norm(a.name) !== norm(b.name) || a.class !== b.class || a.type !== b.type) return false;
  const wiki = a.extratags?.wikidata;
  return (!!wiki && wiki === b.extratags?.wikidata && d < 200) || (d < 30 && address(a) === address(b));
}

/** 「京都・大阪」などを分割(最大3地域) */
export const splitRegions = (region: string) => region.split(/[・･、,，/／&＆+＋→〜～~\s]+/).filter(Boolean).slice(0, 3);
const FULL: Record<string, string> = { 東京: "東京都", 京都: "京都府", 大阪: "大阪府" };

export async function verifyItems(items: AiSuggestedItem[], region: string, startDate: string | null, search: Search = createSearch(Date.now() + 22000), maxCalls = 18): Promise<AiSuggestedItem[]> {
  let calls = 0;
  const limited: Search = (q) => (++calls > maxCalls ? Promise.reject(new LimitError()) : search(q));
  const parts = splitRegions(region);
  const areas: { name: string; box?: number[] }[] = [];
  for (const part of parts) {
    const core = norm(part.replace(/(?<=..)[都府県市]$/, ""));
    const hit = (await limited(FULL[part] ?? part).catch(() => [])).find((h) => (h.class === "boundary" || h.class === "place") && !!h.name && norm(h.name).startsWith(core));
    if (hit?.name) areas.push({ name: norm(hit.name), box: hit.boundingbox?.map(Number) });
  }
  // 住所は区切りごとの完全一致(「東京都」を「京都」と誤認しない)。矩形は小さい場合だけ使う
  const inArea = (h: Hit) => areas.some(({ name, box }) => h.display_name.split(",").map(norm).includes(name) ||
    (!!box && box[1] - box[0] < 1.5 && box[3] - box[2] < 1.5 && +h.lat >= box[0] && +h.lat <= box[1] && +h.lon >= box[2] && +h.lon <= box[3]));
  const single = parts.length === 1 ? parts[0] : "";

  const pos = (h: Hit) => ({ lat: +h.lat, lng: +h.lon });
  const out: AiSuggestedItem[] = [];
  for (const item of items) {
    const check: PlaceCheck = { place: "unconfirmed", area: "unconfirmed", hours: "unknown", reasons: [] };
    out.push({ ...item, check });
    // 「四国村（四国民家博物館）」のような別称の併記は、両方の名前で照合する(支店・別館の指定は残す)
    const paren = item.title.match(/^(.+?)[（(]([^）)]{4,})[）)]$/);
    const alias = paren && !/(店|別館|分館|新館|本館)$/.test(paren[2]) ? paren : null;
    const title = alias ? alias[1].trim() : item.title;
    const want = norm(title);
    const wants = [want, norm(item.title), ...(alias ? [norm(alias[2])] : [])];
    // 完全一致が無ければ、地域名を除いた名前で一致を見る(例:「京都 〇〇」と「〇〇」)
    const loose = (n: string) => parts.reduce((v, p) => v.replace(norm(p).replace(/(?<=..)[都府県市]$/, ""), ""), n);
    const match = (hits: Hit[]) => {
      const usable = hits.filter((h) => fits(h, item.category));
      const exact = usable.filter((h) => namesOf(h).some((n) => wants.includes(n)));
      return exact.length ? exact : usable.filter((h) => namesOf(h).some((n) => loose(want).length >= 3 && loose(n) === loose(want)));
    };
    try {
      let named = match(await limited(single ? `${title} ${single}` : title));
      if (!named.length && single) named = match(await limited(title));
      let found = areas.length ? named.filter(inArea) : named;
      if (found.length > 1 && item.area_hint) {
        const narrowed = found.filter((h) => norm(h.display_name).includes(norm(item.area_hint!)));
        if (narrowed.length) found = narrowed;
      }
      found = found.filter((h, i) => !found.slice(0, i).some((o) => sameFacility(o, h)));
      if (found.length !== 1) {
        check.reasons.push(!named.length ? "一致する施設が検索で見つかりません" : !found.length ? (areas.length < parts.length ? "旅行先の地域の一部を特定できないため、確認できません" : "旅行先の地域外の施設しか見つかりません") : "同名の施設が複数あり特定できません");
        continue;
      }
      const hit = found[0];
      Object.assign(check, { place: "confirmed", ...pos(hit), address: hit.display_name });
      if (areas.length) check.area = "confirmed";
      else check.reasons.push("旅行の「主な地域」が未設定か、特定できません");
      const spec = hit.extratags?.opening_hours;
      if (!spec) { check.hours = "unregistered"; continue; }
      check.hoursText = spec;
      if (!startDate || !item.start_time || !item.end_time) continue;
      const date = new Date(Date.parse(startDate) + (item.day_number - 1) * 864e5).toISOString().slice(0, 10);
      const open = isOpen(spec, date, item.start_time, item.end_time);
      if (open !== null) check.hours = open ? "open" : "maybe_closed";
    } catch (error) {
      check.skipped = error instanceof LimitError ? "limit" : "error";
      check.reasons.push(check.skipped === "limit" ? "検索の回数・時間の上限に達したため未確認です" : "検索でエラーが起きたため未確認です");
    }
  }
  return out;
}

/** 名称が同じで位置も近い(位置不明を含む)場合だけ登録済みとみなす */
export function isDuplicate(known: { title: string; lat: number | null; lng: number | null }[], title: string, here: { lat: number; lng: number }) {
  return known.some((s) => norm(s.title) === norm(title) && (s.lat == null || s.lng == null || meters({ lat: s.lat, lng: s.lng }, here) < 100));
}
