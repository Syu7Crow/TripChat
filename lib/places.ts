/**
 * 施設検索の本体(サーバー専用)。地図検索(/api/places)とAIチャットの両方から使う。
 */
import type { DiscoveredPlace, SearchBounds } from "./overpass";
import { TOPICS, topicOfKeyword, type Topic } from "./place-topics";
import { reserveNominatimSlot, waitUntil } from "./nominatim";
import { describePlace } from "./place-describe";

type OverpassElement = {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

type NominatimPlace = {
  osm_type: string;
  osm_id: number;
  lat: string;
  lon: string;
  display_name: string;
  name?: string;
  type?: string;
  extratags?: Record<string, string>;
};

/** error がある場合は「検索できなかった」。places が空で error が無ければ「0件」 */
export type PlaceSearchResult = { places: DiscoveredPlace[]; error?: string };

// 稼働が確認されているOverpassエンドポイントのみを厳選
const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

// OSM利用規約に準拠した識別用User-Agent
const APP_USER_AGENT =
  "TripChat/1.0 (https://github.com/travel-app; contact: support@tripchat.local)";

// 簡易サーバーサイドキャッシュ (TTL: 2分)
type CacheEntry = {
  timestamp: number;
  places: DiscoveredPlace[];
};
const memoryCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 2 * 60 * 1000;

// Overpass API サーキットブレーカー（障害検知時は無駄な待機をスキップして即Nominatimへ）
let overpassBlockedUntil = 0;
const OVERPASS_COOLDOWN_MS = 60 * 1000; // 60秒間遮断

async function throttleNominatim(): Promise<void> {
  await waitUntil(reserveNominatimSlot()!);
}

function getCacheKey(action: string, key: string, bounds: SearchBounds): string {
  // 座標を小数点以下3桁（約100m精度）に丸めてキー化
  const s = bounds.south.toFixed(3);
  const w = bounds.west.toFixed(3);
  const n = bounds.north.toFixed(3);
  const e = bounds.east.toFixed(3);
  return `${action}:${key}:${s},${w},${n},${e}`;
}

function getFromCache(cacheKey: string): DiscoveredPlace[] | null {
  const entry = memoryCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
    memoryCache.delete(cacheKey);
    return null;
  }
  return entry.places;
}

function setToCache(cacheKey: string, places: DiscoveredPlace[]): void {
  // キャッシュサイズの上限（100件）
  if (memoryCache.size > 100) {
    const firstKey = memoryCache.keys().next().value;
    if (firstKey) memoryCache.delete(firstKey);
  }
  memoryCache.set(cacheKey, { timestamp: Date.now(), places });
}

/**
 * OSMのタグから公式サイトのURLを取り出す。
 * 外部データをhrefに使うため、http/https以外(javascript:等)は捨てる。
 */
function pickWebsite(tags?: Record<string, string>): string | undefined {
  const raw = (tags?.website || tags?.["contact:website"] || tags?.url || "").trim();
  if (!raw) return undefined;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Overpass API への問い合わせ処理（短縮タイムアウト・サーキットブレーカー付き）
 */
async function queryOverpass(query: string, timeoutMs: number): Promise<OverpassElement[]> {
  // サーキットブレーカーが発動中の場合は、無駄な待機をせず即座にNominatimへ
  if (Date.now() < overpassBlockedUntil) {
    const remainingSec = Math.ceil((overpassBlockedUntil - Date.now()) / 1000);
    console.log(
      `[Overpass] Circuit breaker active (skipping for ${remainingSec}s), fast-tracking to Nominatim...`
    );
    throw new Error("Overpass API temporarily circuit-broken");
  }

  const headers = {
    "User-Agent": APP_USER_AGENT,
    "Content-Type": "application/x-www-form-urlencoded",
    Accept: "application/json",
  };

  const errors: string[] = [];

  for (const endpoint of OVERPASS_ENDPOINTS) {
    const t0 = Date.now();
    try {
      console.log(`[Overpass] Requesting ${endpoint}...`);
      const res = await fetch(endpoint, {
        method: "POST",
        headers,
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });

      const elapsed = Date.now() - t0;
      console.log(`[Overpass] ${endpoint} returned HTTP ${res.status} (${elapsed}ms)`);

      if (res.ok) {
        const data = (await res.json()) as { elements?: OverpassElement[]; remark?: string };
        // HTTP 200でも、サーバー側の時間切れ・容量超過は remark で返る(0件とは区別する)
        if (/runtime error/i.test(data.remark ?? "")) {
          errors.push(`${endpoint}: ${data.remark}`);
          continue;
        }
        // 成功した場合はサーキットブレーカーを完全にリセット
        overpassBlockedUntil = 0;
        return data.elements ?? [];
      }

      errors.push(`${endpoint}: HTTP ${res.status} (${elapsed}ms)`);
    } catch (error) {
      const elapsed = Date.now() - t0;
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[Overpass] ${endpoint} failed after ${elapsed}ms: ${message}`);
      errors.push(`${endpoint}: ${message}`);
    }
  }

  // 全エンドポイントが失敗した場合、サーキットブレーカーを作動（次回から60秒間Overpass待機をスキップ）
  overpassBlockedUntil = Date.now() + OVERPASS_COOLDOWN_MS;
  console.warn(
    `[Overpass] All endpoints failed. Circuit breaker tripped for ${
      OVERPASS_COOLDOWN_MS / 1000
    }s. Errors:`,
    errors
  );
  throw new Error("Overpass API servers are currently unreachable");
}

/**
 * 重複スポット（同一ID、または名前が同一で座標が約50m以内）を除外するユーティリティ
 */
function deduplicatePlaces(places: DiscoveredPlace[]): DiscoveredPlace[] {
  const seenIds = new Set<string>();
  const result: DiscoveredPlace[] = [];

  for (const place of places) {
    if (seenIds.has(place.id)) continue;

    // 同名で座標が極めて近いスポットの除外
    const isNearbyDuplicate = result.some(
      (existing) =>
        existing.name === place.name &&
        Math.abs(existing.lat - place.lat) < 0.0005 &&
        Math.abs(existing.lng - place.lng) < 0.0005
    );

    if (!isNearbyDuplicate) {
      seenIds.add(place.id);
      result.push(place);
    }
  }

  return result;
}

/**
 * 指定したboundsの内側に存在するか判定
 */
function isInsideBounds(lat: number, lng: number, bounds: SearchBounds): boolean {
  return (
    lat >= bounds.south &&
    lat <= bounds.north &&
    lng >= bounds.west &&
    lng <= bounds.east
  );
}

/**
 * Overpass APIが使えないときの Nominatim 検索。
 * 1回も応答が得られなければ例外にする(障害を「0件」と扱わない)。
 */
async function fallbackNominatim(bounds: SearchBounds, topic: Topic): Promise<DiscoveredPlace[]> {
  const def = TOPICS[topic];
  const viewbox = `${bounds.west},${bounds.north},${bounds.east},${bounds.south}`;
  const accumulated: DiscoveredPlace[] = [];
  let succeeded = 0;

  // Nominatimのレート制限を考慮し最大2リクエスト
  for (const kw of def.keywords.slice(0, 2)) {
    try {
      await throttleNominatim();
      const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=jp&q=${encodeURIComponent(
        kw
      )}&viewbox=${viewbox}&bounded=1&limit=25&addressdetails=1&extratags=1`;
      const res = await fetch(url, {
        headers: { "Accept-Language": "ja", "User-Agent": APP_USER_AGENT },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) continue;
      const items = (await res.json()) as NominatimPlace[];
      succeeded++;
      for (const item of items) {
        // 道路・バス停などを除き、カテゴリに合う種類だけを採用する
        if (!item.type || !def.types.includes(item.type)) continue;
        const place = fromNominatim(item, def.category, def.label);
        if (isInsideBounds(place.lat, place.lng, bounds)) accumulated.push(place);
      }
      if (accumulated.length >= 10) break;
    } catch (err) {
      console.warn(`[Nominatim Fallback] Keyword "${kw}" error:`, err);
    }
  }

  if (!succeeded) throw new Error("Nominatim is unreachable");
  return deduplicatePlaces(accumulated);
}

/** OSMに住所タグがある場合だけ組み立てる(推測で補わない) */
function pickAddress(tags: Record<string, string>): string | undefined {
  if (tags["addr:full"]) return tags["addr:full"];
  const area = ["addr:province", "addr:city", "addr:suburb", "addr:quarter", "addr:neighbourhood"]
    .map((k) => tags[k] ?? "")
    .join("");
  const number = [tags["addr:block_number"], tags["addr:housenumber"]].filter(Boolean).join("-");
  return area ? area + number : undefined;
}

function fromNominatim(item: NominatimPlace, category: string, categoryLabel: string): DiscoveredPlace {
  const parts = item.display_name.split(",").map((s) => s.trim());
  const name = item.name || parts[0];
  const address = parts
    .filter((p) => p !== name && p !== "日本" && !/^\d{3}-\d{4}$/.test(p))
    .reverse()
    .join("");
  return {
    id: `${item.osm_type}/${item.osm_id}`,
    name,
    lat: parseFloat(item.lat),
    lng: parseFloat(item.lon),
    category,
    categoryLabel,
    address: address || undefined,
    website: pickWebsite(item.extratags),
    openingHours: item.extratags?.opening_hours,
    cuisine: item.extratags?.cuisine,
    // Nominatimは type に店の種類が入る
    description: describePlace({ ...item.extratags, amenity: item.type ?? "" }),
  };
}

/**
 * 周辺スポット検索（Overpass API -> 失敗時はNominatimへ自動フォールバック）
 */
export async function searchByTopic(
  bounds: SearchBounds,
  topic: Topic,
  timeoutMs = 6000
): Promise<PlaceSearchResult> {
  const cacheKey = getCacheKey("topic", topic, bounds);
  const cached = getFromCache(cacheKey);
  if (cached) return { places: cached };

  const def = TOPICS[topic];
  const b = `${bounds.south},${bounds.west},${bounds.north},${bounds.east}`;
  // nwr = node・way・relation。way/relation は center で位置を得る
  const filters = def.filters.map((f) => `nwr${f}(${b});`).join("");
  const query = `[out:json][timeout:${Math.ceil(timeoutMs / 1000)}];(${filters});out center 200;`;

  try {
    const elements = await queryOverpass(query, timeoutMs);
    const places = deduplicatePlaces(
      elements.flatMap((el): DiscoveredPlace[] => {
        const lat = el.lat ?? el.center?.lat;
        const lng = el.lon ?? el.center?.lon;
        const tags = el.tags;
        if (!tags?.name || lat == null || lng == null) return [];
        return [{
          id: `${el.type}/${el.id}`,
          name: tags["name:ja"] || tags.name,
          lat,
          lng,
          category: def.category,
          categoryLabel: def.label,
          address: pickAddress(tags),
          website: pickWebsite(tags),
          openingHours: tags.opening_hours,
          cuisine: tags.cuisine,
          description: describePlace(tags),
        }];
      }).filter((p) => isInsideBounds(p.lat, p.lng, bounds))
    );
    setToCache(cacheKey, places);
    return { places };
  } catch (overpassErr) {
    console.warn("[searchByTopic] Overpass failed, triggering Nominatim fallback...", overpassErr);
    try {
      const places = await fallbackNominatim(bounds, topic);
      // 代替検索は網羅性が低いので、0件はキャッシュせず「確認できなかった」扱いにする
      if (!places.length) return { places: [], error: "OVERPASS_UNAVAILABLE" };
      setToCache(cacheKey, places);
      return { places };
    } catch (fallbackErr) {
      console.error("[searchByTopic] Both Overpass and Nominatim fallback failed:", fallbackErr);
      return { places: [], error: "NETWORK_ERROR" };
    }
  }
}

/**
 * キーワード検索処理。分類できる語はタグ検索、それ以外は Nominatim の範囲内検索
 */
export async function searchByKeyword(
  bounds: SearchBounds,
  keyword: string
): Promise<PlaceSearchResult> {
  const clean = keyword.trim();
  if (!clean) return { places: [] };

  const topic = topicOfKeyword(clean);
  if (topic) return searchByTopic(bounds, topic);

  const cacheKey = getCacheKey("keyword", clean, bounds);
  const cached = getFromCache(cacheKey);
  if (cached) return { places: cached };

  // Nominatimの範囲内検索（viewbox）
  try {
    await throttleNominatim(); // 1秒1リクエストの利用規約を遵守

    const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=jp&q=${encodeURIComponent(
      clean
    )}&viewbox=${bounds.west},${bounds.north},${bounds.east},${bounds.south}&bounded=1&limit=30&addressdetails=1&extratags=1`;

    const res = await fetch(url, {
      headers: {
        "Accept-Language": "ja",
        "User-Agent": APP_USER_AGENT,
      },
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      return { places: [], error: `NOMINATIM_HTTP_${res.status}` };
    }

    const items = (await res.json()) as NominatimPlace[];
    const rawPlaces = items
      .map((item) => fromNominatim(item, "spot", clean))
      .filter((p) => isInsideBounds(p.lat, p.lng, bounds));

    const places = deduplicatePlaces(rawPlaces);
    setToCache(cacheKey, places);
    return { places };
  } catch (err) {
    console.error("Server-side Nominatim keyword search error:", err);
    return { places: [], error: "NOMINATIM_ERROR" };
  }
}

