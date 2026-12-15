import { NextResponse } from "next/server";
import { JMA_OFFICES, type DailyForecast, type WeatherForecastResponse } from "@/lib/weather";

const USER_AGENT = "TripChat-TravelApp/1.0 (graduation project)";
const CACHE_TTL_MS = 30 * 60 * 1000; // 30分キャッシュ

type CachedEntry = {
  timestamp: number;
  data: WeatherForecastResponse;
};

const forecastCache = new Map<string, CachedEntry>();

const VALID_OFFICE_CODES = new Set(JMA_OFFICES.map((o) => o.code));

/** JIS都道府県コード(先頭2桁)から気象庁officeCodeへの標準マッピング */
function mapPrefCodeToOfficeCode(pref2: string): string | null {
  if (pref2 === "01") return "016000"; // 北海道は札幌地方を標準とし、必要時手動切替可
  if (pref2 === "46") return "460100"; // 鹿児島県
  if (pref2 === "47") return "471000"; // 沖縄本島
  const candidate = `${pref2}0000`;
  return VALID_OFFICE_CODES.has(candidate) ? candidate : null;
}

/** 座標から国土地理院逆ジオコーディングで気象庁officeCodeを特定する */
async function resolveOfficeFromCoords(lat: number, lng: number): Promise<string | null> {
  try {
    const res = await fetch(
      `https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress?lat=${lat}&lon=${lng}`,
      {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(4000),
      }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { results?: { muniCd?: string } };
    const muniCd = json?.results?.muniCd;
    if (!muniCd || muniCd.length < 2) return null;
    return mapPrefCodeToOfficeCode(muniCd.slice(0, 2));
  } catch {
    return null;
  }
}

type JmaTimeSeries = {
  timeDefines?: string[];
  areas?: Array<{
    area?: { name?: string; code?: string };
    weatherCodes?: string[];
    weathers?: string[];
    pops?: string[];
    temps?: string[];
    tempsMin?: string[];
    tempsMax?: string[];
  }>;
};

type JmaSection = {
  reportDatetime?: string;
  timeSeries?: JmaTimeSeries[];
};

function toNum(v: string | undefined): number | null {
  if (!v || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseJmaForecast(
  officeCode: string,
  officeName: string,
  raw: JmaSection[]
): WeatherForecastResponse {
  const shortTerm = raw[0];
  const weekly = raw[1];
  const reportDatetime = shortTerm?.reportDatetime || weekly?.reportDatetime || new Date().toISOString();

  const byDate = new Map<string, DailyForecast>();

  const upsert = (date: string): DailyForecast => {
    const existing = byDate.get(date);
    if (existing) return existing;
    const created: DailyForecast = {
      date,
      weatherCode: "",
      weatherText: null,
      tempMin: null,
      tempMax: null,
      popMax: null,
    };
    byDate.set(date, created);
    return created;
  };

  let areaName = officeName;

  // 1. 短期予報 (天気・6時間ごとの降水確率・気温)
  if (shortTerm?.timeSeries) {
    const tsWeather = shortTerm.timeSeries[0];
    if (tsWeather?.timeDefines && tsWeather.areas?.[0]) {
      const area = tsWeather.areas[0];
      if (area.area?.name) areaName = area.area.name;
      tsWeather.timeDefines.forEach((iso, i) => {
        const d = iso.slice(0, 10);
        const entry = upsert(d);
        if (area.weatherCodes?.[i]) entry.weatherCode = area.weatherCodes[i];
        if (area.weathers?.[i]) entry.weatherText = area.weathers[i].replace(/\u3000+/g, " ");
      });
    }

    const tsPop = shortTerm.timeSeries[1];
    if (tsPop?.timeDefines && tsPop.areas?.[0]?.pops) {
      const pops = tsPop.areas[0].pops;
      tsPop.timeDefines.forEach((iso, i) => {
        const d = iso.slice(0, 10);
        const entry = upsert(d);
        const val = toNum(pops[i]);
        if (val !== null) {
          entry.popMax = entry.popMax === null ? val : Math.max(entry.popMax, val);
        }
      });
    }

    const tsTemp = shortTerm.timeSeries[2];
    if (tsTemp?.timeDefines && tsTemp.areas?.[0]?.temps) {
      const temps = tsTemp.areas[0].temps;
      tsTemp.timeDefines.forEach((iso, i) => {
        const d = iso.slice(0, 10);
        const entry = upsert(d);
        const val = toNum(temps[i]);
        if (val === null) return;
        // 気象庁の短期気温配列は、朝の最低と日中の最高が交互・日付別に入るためmin/maxで集約
        const hour = iso.slice(11, 13);
        if (hour === "00") {
          entry.tempMin = entry.tempMin === null ? val : Math.min(entry.tempMin, val);
        } else {
          entry.tempMax = entry.tempMax === null ? val : Math.max(entry.tempMax, val);
        }
      });
    }
  }

  // 2. 週間予報 (7日先までの天気コード・降水確率・最低/最高気温で補完)
  if (weekly?.timeSeries) {
    const tsWeekWeather = weekly.timeSeries[0];
    if (tsWeekWeather?.timeDefines && tsWeekWeather.areas?.[0]) {
      const area = tsWeekWeather.areas[0];
      tsWeekWeather.timeDefines.forEach((iso, i) => {
        const d = iso.slice(0, 10);
        const entry = upsert(d);
        if (!entry.weatherCode && area.weatherCodes?.[i]) {
          entry.weatherCode = area.weatherCodes[i];
        }
        const popVal = toNum(area.pops?.[i]);
        if (entry.popMax === null && popVal !== null) {
          entry.popMax = popVal;
        }
      });
    }

    const tsWeekTemp = weekly.timeSeries[1];
    if (tsWeekTemp?.timeDefines && tsWeekTemp.areas?.[0]) {
      const area = tsWeekTemp.areas[0];
      tsWeekTemp.timeDefines.forEach((iso, i) => {
        const d = iso.slice(0, 10);
        const entry = upsert(d);
        const minV = toNum(area.tempsMin?.[i]);
        const maxV = toNum(area.tempsMax?.[i]);
        if (entry.tempMin === null && minV !== null) entry.tempMin = minV;
        if (entry.tempMax === null && maxV !== null) entry.tempMax = maxV;
      });
    }
  }

  const forecasts = Array.from(byDate.values())
    .filter((f) => f.weatherCode !== "")
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    officeCode,
    officeName,
    areaName,
    reportDatetime,
    forecasts,
  };
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const paramOffice = searchParams.get("office")?.trim() ?? "";
    const latStr = searchParams.get("lat");
    const lngStr = searchParams.get("lng");
    const forceRefresh = searchParams.get("refresh") === "1";

    let officeCode: string | null = VALID_OFFICE_CODES.has(paramOffice) ? paramOffice : null;

    if (!officeCode && latStr && lngStr) {
      const lat = Number(latStr);
      const lng = Number(lngStr);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        officeCode = await resolveOfficeFromCoords(lat, lng);
      }
    }

    if (!officeCode) {
      return NextResponse.json(
        { error: "AREA_UNKNOWN", message: "地域を特定できませんでした。都道府県を選択してください。" },
        { status: 400 }
      );
    }

    const cached = forecastCache.get(officeCode);
    if (!forceRefresh && cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return NextResponse.json(cached.data);
    }

    const res = await fetch(
      `https://www.jma.go.jp/bosai/forecast/data/forecast/${officeCode}.json`,
      {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(6000),
        cache: "no-store",
      }
    );

    if (!res.ok) {
      return NextResponse.json(
        { error: "JMA_UNAVAILABLE", message: "気象庁の天気データを取得できませんでした。" },
        { status: 502 }
      );
    }

    const raw = (await res.json()) as JmaSection[];
    const officeInfo = JMA_OFFICES.find((o) => o.code === officeCode);
    const parsed = parseJmaForecast(officeCode, officeInfo?.name ?? officeCode, raw);

    forecastCache.set(officeCode, { timestamp: Date.now(), data: parsed });
    return NextResponse.json(parsed);
  } catch (err) {
    console.error("Weather API error:", err);
    return NextResponse.json(
      { error: "WEATHER_FETCH_ERROR", message: "天気予報の読み込み中にエラーが発生しました。" },
      { status: 500 }
    );
  }
}
