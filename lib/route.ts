import { NextResponse } from "next/server";

export type PlaceCategory =
  | "all"
  | "cafe"
  | "hotel"
  | "restaurant"
  | "sightseeing"
  | "onsen"
  | "convenience";

export type SearchBounds = {
  south: number;
  west: number;
  north: number;
  east: number;
};

export type DiscoveredPlace = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  category: PlaceCategory | string;
  categoryLabel?: string;
  /** 公式サイトのURL(OSMに登録がある場合のみ。http/httpsのみ) */
  website?: string;
};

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

// Nominatim利用規約遵守用レートリミッター（アプリ全体で1秒1リクエストを保証）
let lastNominatimRequestTime = 0;

async function throttleNominatim(): Promise<void> {
  const now = Date.now();
  const elapsed = now - lastNominatimRequestTime;
  if (elapsed < 1050) {
    const waitMs = 1050 - elapsed;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  lastNominatimRequestTime = Date.now();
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

function getCategoryLabel(cat: string): { label: string; icon: string } {
  switch (cat) {
    case "cafe":
      return { label: "カフェ", icon: "☕" };
    case "hotel":
      return { label: "ホテル・旅館", icon: "🏨" };
    case "restaurant":
      return { label: "グルメ", icon: "🍽️" };
    case "sightseeing":
      return { label: "観光名所", icon: "⛩️" };
    case "onsen":
      return { label: "温泉・銭湯", icon: "♨️" };
    case "convenience":
      return { label: "コンビニ", icon: "🛒" };
    default:
      return { label: "スポット", icon: "📍" };
  }
}

function buildOverpassFilters(category: PlaceCategory, bounds: SearchBounds): string {
  const b = `${bounds.south},${bounds.west},${bounds.north},${bounds.east}`;

  switch (category) {
    case "cafe":
      return `node["amenity"="cafe"](${b});node["amenity"="tea_room"](${b});`;
    case "hotel":
      return `node["tourism"~"hotel|guest_house|japanese_inn|hostel|motel"](${b});way["tourism"~"hotel|guest_house|japanese_inn|hostel|motel"](${b});`;
    case "restaurant":
      return `node["amenity"~"restaurant|fast_food|food_court"](${b});`;
    case "sightseeing":
      return `node["tourism"~"attraction|museum|viewpoint|gallery"](${b});node["historic"](${b});`;
    case "onsen":
      return `node["amenity"="public_bath"](${b});node["natural"="hot_spring"](${b});node["bath:type"="onsen"](${b});`;
    case "convenience":
      return `node["shop"="convenience"](${b});`;
    case "all":
    default:
      return `
        node["tourism"~"attraction|museum|viewpoint"](${b});
        node["amenity"~"cafe|restaurant"](${b});
        node["leisure"="park"](${b});
      `;
  }
}

/**
 * Overpass API への問い合わせ処理（短縮タイムアウト・サーキットブレーカー付き）
 */
async function queryOverpass(query: string): Promise<Response> {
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
        signal: AbortSignal.timeout(2200), // 1エンドポイントあたり2.2秒
        cache: "no-store",
      });

      const elapsed = Date.now() - t0;
      console.log(`[Overpass] ${endpoint} returned HTTP ${res.status} (${elapsed}ms)`);

      if (res.ok) {
        // 成功した場合はサーキットブレーカーを完全にリセット
        overpassBlockedUntil = 0;
        return res;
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
 * Nominatim APIによるカテゴリ別フォールバック検索
 * Overpass APIが障害・過負荷時に指定範囲内のスポットを高精度に取得する
 */
async function fallbackNominatimCategory(
  bounds: SearchBounds,
  category: PlaceCategory
): Promise<DiscoveredPlace[]> {
  // カテゴリごとのNominatim検索キーワードと対象クラス・タイプ
  const categoryConfig: Record<
    PlaceCategory,
    {
      keywords: string[];
      validClasses?: string[];
      invalidClasses?: string[];
      validTypes?: string[];
      invalidTypes?: string[];
    }
  > = {
    cafe: {
      keywords: ["カフェ", "喫茶店"],
      validClasses: ["amenity", "shop"],
      validTypes: ["cafe", "coffee_shop", "tea_room"],
      invalidTypes: ["bus_stop", "highway", "footway"],
    },
    hotel: {
      keywords: ["ホテル", "旅館"],
      validClasses: ["tourism"],
      validTypes: ["hotel", "guest_house", "japanese_inn", "hostel", "motel"],
      invalidTypes: ["bus_stop", "highway"],
    },
    restaurant: {
      keywords: ["レストラン", "グルメ"],
      validClasses: ["amenity"],
      validTypes: ["restaurant", "fast_food", "food_court", "cafe"],
      invalidClasses: ["highway", "place"],
      invalidTypes: ["footway", "steps", "pedestrian"],
    },
    sightseeing: {
      keywords: ["神社", "公園", "観光", "美術館", "博物館", "名所"],
      validClasses: ["tourism", "historic", "leisure", "amenity"],
      validTypes: [
        "attraction",
        "museum",
        "gallery",
        "viewpoint",
        "theme_park",
        "park",
        "place_of_worship",
        "monument",
        "memorial",
        "castle",
      ],
      invalidClasses: ["office", "building", "highway"],
    },
    onsen: {
      keywords: ["温泉", "銭湯", "サウナ"],
      validClasses: ["amenity", "natural", "leisure"],
      validTypes: ["public_bath", "hot_spring", "sauna", "spa"],
      invalidClasses: ["shop", "office", "highway"],
    },
    convenience: {
      keywords: ["コンビニ"],
      validClasses: ["shop"],
      validTypes: ["convenience"],
      invalidTypes: ["highway", "bus_stop"],
    },
    all: {
      keywords: ["観光", "カフェ", "ホテル"],
      validClasses: ["tourism", "amenity", "leisure"],
      invalidClasses: ["highway", "office"],
    },
  };

  const config = categoryConfig[category];
  if (!config) return [];

  const viewbox = `${bounds.west},${bounds.north},${bounds.east},${bounds.south}`;
  const accumulated: DiscoveredPlace[] = [];
  const { label } = getCategoryLabel(category);

  // 1つまたは2つの代表キーワードで検索（Nominatimのレート制限を考慮し最大2リクエスト）
  const searchKeywords = config.keywords.slice(0, 2);

  for (const kw of searchKeywords) {
    try {
      await throttleNominatim(); // 1秒1リクエストの利用規約を遵守

      const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=jp&q=${encodeURIComponent(
        kw
      )}&viewbox=${viewbox}&bounded=1&limit=25&addressdetails=1&extratags=1`;

      console.log(`[Nominatim Fallback] Searching for category "${category}" with keyword "${kw}"...`);
      const res = await fetch(url, {
        headers: {
          "Accept-Language": "ja",
          "User-Agent": APP_USER_AGENT,
        },
        signal: AbortSignal.timeout(4000),
      });

      console.log(`[Nominatim Fallback] HTTP ${res.status} for "${kw}"`);
      if (!res.ok) continue;

      const items = (await res.json()) as Array<{
        osm_type: string;
        osm_id: number;
        lat: string;
        lon: string;
        display_name: string;
        name?: string;
        class?: string;
        type?: string;
        extratags?: Record<string, string>;
      }>;

      for (const item of items) {
        const lat = parseFloat(item.lat);
        const lng = parseFloat(item.lon);

        // 1. 指定範囲の内側にあることを厳格に確認
        if (!isInsideBounds(lat, lng, bounds)) continue;

        // 2. クラス・タイプの精度検証（道路や階段、無関係なオフィス等を除外）
        if (config.invalidClasses && item.class && config.invalidClasses.includes(item.class)) {
          continue;
        }
        if (config.invalidTypes && item.type && config.invalidTypes.includes(item.type)) {
          continue;
        }
        if (config.validClasses && item.class && !config.validClasses.includes(item.class)) {
          // validTypesに該当していなければスキップ
          if (!config.validTypes || !item.type || !config.validTypes.includes(item.type)) {
            continue;
          }
        }

        const shortName = item.name || item.display_name.split(",")[0].trim();
        accumulated.push({
          id: `${item.osm_type}/${item.osm_id}`,
          name: shortName,
          lat,
          lng,
          category,
          categoryLabel: label,
          website: pickWebsite(item.extratags),
        });
      }

      // 十分な結果が得られたら次のキーワードへの不要な問い合わせを省略
      if (accumulated.length >= 10) break;
    } catch (err) {
      console.warn(`[Nominatim Fallback] Keyword "${kw}" error:`, err);
    }
  }

  return deduplicatePlaces(accumulated);
}

/**
 * 周辺スポット検索（Overpass API -> 失敗時はNominatimへ自動フォールバック）
 */
async function handleNearby(
  bounds: SearchBounds,
  category: PlaceCategory = "all"
): Promise<{ places: DiscoveredPlace[]; error?: string }> {
  const cacheKey = getCacheKey("nearby", category, bounds);
  const cached = getFromCache(cacheKey);
  if (cached) {
    console.log(`[handleNearby] Cache hit for ${category}`);
    return { places: cached };
  }

  const filters = buildOverpassFilters(category, bounds);
  const query = `[out:json][timeout:10];(${filters});out center 60;`;

  // 1. まず Overpass API を試行
  try {
    const res = await queryOverpass(query);
    const data = (await res.json()) as {
      elements: Array<{
        type: string;
        id: number;
        lat?: number;
        lon?: number;
        center?: { lat: number; lon: number };
        tags?: Record<string, string>;
      }>;
    };

    const { label } = getCategoryLabel(category);
    const rawPlaces = (data.elements ?? [])
      .filter((el) => {
        const lat = el.lat ?? el.center?.lat;
        const lon = el.lon ?? el.center?.lon;
        return el.tags?.name && lat != null && lon != null;
      })
      .map((el) => {
        const lat = (el.lat ?? el.center?.lat) as number;
        const lng = (el.lon ?? el.center?.lon) as number;
        return {
          id: `${el.type}/${el.id}`,
          name: el.tags!.name,
          lat,
          lng,
          category,
          categoryLabel: label,
          website: pickWebsite(el.tags),
        };
      })
      .filter((p) => isInsideBounds(p.lat, p.lng, bounds));

    const places = deduplicatePlaces(rawPlaces);
    setToCache(cacheKey, places);
    return { places };
  } catch (overpassErr) {
    console.warn("[handleNearby] Overpass failed, triggering Nominatim fallback...", overpassErr);

    // 2. Overpassが過負荷・障害の場合はNominatimによるフォールバックを試行
    try {
      const fallbackPlaces = await fallbackNominatimCategory(bounds, category);
      if (fallbackPlaces.length > 0) {
        console.log(`[handleNearby] Nominatim fallback succeeded: ${fallbackPlaces.length} spots found.`);
        setToCache(cacheKey, fallbackPlaces);
        return { places: fallbackPlaces };
      }

      // Nominatimでも0件だった場合、実際に0件か精度不足かを判定
      // 温泉などで無関係な結果を除外した結果0件になった場合は正常な0件として扱う
      setToCache(cacheKey, []);
      return { places: [] };
    } catch (fallbackErr) {
      console.error("[handleNearby] Both Overpass and Nominatim fallback failed:", fallbackErr);
      return { places: [], error: "NETWORK_ERROR" };
    }
  }
}

/**
 * キーワード検索処理（Nominatim + 簡易キャッシュ）
 */
async function handleKeyword(
  bounds: SearchBounds,
  keyword: string
): Promise<{ places: DiscoveredPlace[]; error?: string }> {
  const clean = keyword.trim();
  if (!clean) return { places: [] };

  const cacheKey = getCacheKey("keyword", clean, bounds);
  const cached = getFromCache(cacheKey);
  if (cached) {
    console.log(`[handleKeyword] Cache hit for "${clean}"`);
    return { places: cached };
  }

  if (/カフェ|喫茶|お茶|コーヒー|cafe/i.test(clean)) {
    return handleNearby(bounds, "cafe");
  }
  if (/ホテル|旅館|宿|民宿|泊|ペンション|hotel|ryokan/i.test(clean)) {
    return handleNearby(bounds, "hotel");
  }
  if (/温泉|銭湯|サウナ|風呂|湯|spa|onsen/i.test(clean)) {
    return handleNearby(bounds, "onsen");
  }
  if (/コンビニ|ローソン|セブン|ファミマ/i.test(clean)) {
    return handleNearby(bounds, "convenience");
  }
  if (/レストラン|グルメ|ご飯|食事|ランチ|ディナー|ラーメン|焼肉|居酒屋|そば|うどん/i.test(clean)) {
    return handleNearby(bounds, "restaurant");
  }
  if (/観光|名所|スポット|神社|寺|城|公園|美術館|博物館/i.test(clean)) {
    return handleNearby(bounds, "sightseeing");
  }

  // Nominatimの範囲内検索（viewbox）
  try {
    await throttleNominatim(); // 1秒1リクエストの利用規約を遵守

    const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=jp&q=${encodeURIComponent(
      clean
    )}&viewbox=${bounds.west},${bounds.north},${bounds.east},${bounds.south}&bounded=1&limit=30&extratags=1`;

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

    const items = (await res.json()) as Array<{
      osm_type: string;
      osm_id: number;
      lat: string;
      lon: string;
      display_name: string;
      name?: string;
      extratags?: Record<string, string>;
    }>;

    const rawPlaces: DiscoveredPlace[] = items
      .map((item) => {
        const shortName = item.name || item.display_name.split(",")[0].trim();
        return {
          id: `${item.osm_type}/${item.osm_id}`,
          name: shortName,
          lat: parseFloat(item.lat),
          lng: parseFloat(item.lon),
          category: "spot",
          categoryLabel: clean,
          website: pickWebsite(item.extratags),
        };
      })
      .filter((p) => isInsideBounds(p.lat, p.lng, bounds));

    const places = deduplicatePlaces(rawPlaces);
    setToCache(cacheKey, places);
    return { places };
  } catch (err) {
    console.error("Server-side Nominatim keyword search error:", err);
    return { places: [], error: "NOMINATIM_ERROR" };
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { action, bounds, category, keyword } = body;

    if (!bounds || typeof bounds.south !== "number") {
      return NextResponse.json({ error: "Invalid bounds parameter" }, { status: 400 });
    }

    if (action === "keyword" && typeof keyword === "string") {
      const result = await handleKeyword(bounds, keyword);
      return NextResponse.json(result);
    }

    const result = await handleNearby(bounds, category || "all");
    return NextResponse.json(result);
  } catch (error) {
    console.error("API /api/places error:", error);
    return NextResponse.json({ places: [], error: "Search failed" }, { status: 500 });
  }
}
