"use client";

import { useCallback, useEffect, useState } from "react";
import {
  JMA_OFFICES,
  describeWeatherCode,
  type WeatherForecastResponse,
} from "@/lib/weather";
import { parseLocalDate, toDateString, type TripInfo } from "@/lib/trip-utils";

const OFFICE_STORAGE_PREFIX = "tripchat:weather_office:";

export default function WeatherBar({
  trip,
  activeDay,
  nearPoint,
}: {
  trip: TripInfo;
  activeDay: number;
  nearPoint: { lat: number; lng: number } | null;
}) {
  const [savedOffice, setSavedOffice] = useState<string>("");
  const [data, setData] = useState<WeatherForecastResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [needsAreaSelection, setNeedsAreaSelection] = useState(false);
  const [pickingArea, setPickingArea] = useState(false);

  // 端末保存済みの手動選択地域を復元
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      try {
        const stored = localStorage.getItem(`${OFFICE_STORAGE_PREFIX}${trip.id}`);
        if (stored) setSavedOffice(stored);
      } catch {}
    });
    return () => {
      active = false;
    };
  }, [trip.id]);

  const fetchWeather = useCallback(
    async (officeOverride?: string, refresh = false) => {
      const targetOffice = officeOverride ?? savedOffice;
      if (!targetOffice && !nearPoint) {
        setNeedsAreaSelection(true);
        setData(null);
        setErrorMsg(null);
        return;
      }

      setLoading(true);
      setErrorMsg(null);
      setNeedsAreaSelection(false);

      try {
        const params = new URLSearchParams();
        if (targetOffice) {
          params.set("office", targetOffice);
        } else if (nearPoint) {
          params.set("lat", String(nearPoint.lat));
          params.set("lng", String(nearPoint.lng));
        }
        if (refresh) params.set("refresh", "1");

        const res = await fetch(`/api/weather?${params.toString()}`);
        const json = await res.json().catch(() => null);

        if (!res.ok || !json || json.error) {
          if (json?.error === "AREA_UNKNOWN") {
            setNeedsAreaSelection(true);
            setData(null);
          } else {
            setErrorMsg(json?.message || "天気予報を取得できませんでした。");
          }
          return;
        }

        setData(json as WeatherForecastResponse);
      } catch {
        setErrorMsg("天気予報の通信に失敗しました。");
      } finally {
        setLoading(false);
      }
    },
    [savedOffice, nearPoint]
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void fetchWeather();
    });
    return () => {
      active = false;
    };
  }, [fetchWeather]);

  function handleSelectOffice(code: string) {
    setSavedOffice(code);
    setPickingArea(false);
    try {
      if (code) localStorage.setItem(`${OFFICE_STORAGE_PREFIX}${trip.id}`, code);
      else localStorage.removeItem(`${OFFICE_STORAGE_PREFIX}${trip.id}`);
    } catch {}
    void fetchWeather(code, false);
  }

  // 選択中の日程に対応する日付(YYYY-MM-DD)を算出
  const targetDateStr = (() => {
    if (!trip.start_date) return null;
    const d = parseLocalDate(trip.start_date);
    d.setDate(d.getDate() + (activeDay - 1));
    return toDateString(d);
  })();

  const forecastForDay =
    targetDateStr && data
      ? data.forecasts.find((f) => f.date === targetDateStr) ?? null
      : null;

  const updatedLabel = data?.reportDatetime
    ? (() => {
        const dt = new Date(data.reportDatetime);
        if (Number.isNaN(dt.getTime())) return null;
        return `${dt.getMonth() + 1}/${dt.getDate()} ${String(dt.getHours()).padStart(2, "0")}:${String(
          dt.getMinutes()
        ).padStart(2, "0")} 発表`;
      })()
    : null;

  // 地域が未特定（座標も手動選択もなし）の場合
  if (needsAreaSelection && !pickingArea) {
    return (
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-paper-line bg-white/60 px-3.5 py-2.5 text-xs sm:text-sm">
        <span className="text-ink-text/75">
          旅行先の地域を設定すると、気象庁の天気予報を表示できます
        </span>
        <button
          type="button"
          onClick={() => setPickingArea(true)}
          className="min-h-[36px] shrink-0 rounded-lg border border-paper-line bg-white px-3 py-1 text-xs font-bold text-teal hover:border-teal cursor-pointer"
        >
          地域を選ぶ
        </button>
      </div>
    );
  }

  return (
    <div className="mb-3 rounded-2xl border border-paper-line bg-white/75 px-3.5 py-2.5 shadow-2xs">
      {/* 地域セレクタ（必要な時だけ開く） */}
      {pickingArea ? (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="weather-office-select" className="text-xs font-semibold text-ink-text/75">
            天気の地域:
          </label>
          <select
            id="weather-office-select"
            value={savedOffice || data?.officeCode || ""}
            onChange={(e) => handleSelectOffice(e.target.value)}
            className="min-h-[40px] flex-1 min-w-[180px] rounded-xl border border-paper-line bg-white px-3 py-1.5 text-sm text-ink focus:border-teal focus:outline-none"
          >
            <option value="">自動判定（予定の位置から）</option>
            {JMA_OFFICES.map((o) => (
              <option key={o.code} value={o.code}>
                {o.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setPickingArea(false)}
            className="min-h-[40px] rounded-xl px-3 text-xs font-medium text-ink-text/70 hover:bg-paper-line/40 cursor-pointer"
          >
            閉じる
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {/* 左側：天気情報 */}
          <div className="min-w-0 flex-1">
            {loading && !data ? (
              <p className="text-xs sm:text-sm text-ink-text/60">天気予報を読み込み中…</p>
            ) : errorMsg ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs sm:text-sm text-danger">{errorMsg}</p>
                <button
                  type="button"
                  onClick={() => void fetchWeather(undefined, true)}
                  className="text-xs font-bold text-teal underline cursor-pointer"
                >
                  再試行
                </button>
              </div>
            ) : !trip.start_date ? (
              <p className="text-xs sm:text-sm text-ink-text/70">
                {data?.officeName ?? "旅行先"}：旅行の日程を設定すると日別の天気が表示されます
              </p>
            ) : forecastForDay ? (
              (() => {
                const desc = describeWeatherCode(forecastForDay.weatherCode);
                return (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="inline-flex items-center gap-1.5 text-sm font-bold text-ink">
                      <span className="text-base leading-none">{desc.icon}</span>
                      <span>{forecastForDay.weatherText ?? desc.label}</span>
                    </span>
                    <div className="flex flex-wrap items-center gap-2.5 text-xs font-medium text-ink-text/80">
                      {(forecastForDay.tempMax !== null || forecastForDay.tempMin !== null) && (
                        <span>
                          気温{" "}
                          {forecastForDay.tempMax !== null ? (
                            <strong className="text-danger">{forecastForDay.tempMax}°</strong>
                          ) : (
                            "--"
                          )}
                          {" / "}
                          {forecastForDay.tempMin !== null ? (
                            <strong className="text-teal">{forecastForDay.tempMin}°</strong>
                          ) : (
                            "--"
                          )}
                        </span>
                      )}
                      {forecastForDay.popMax !== null && (
                        <span>降水確率 {forecastForDay.popMax}%</span>
                      )}
                    </div>
                  </div>
                );
              })()
            ) : (
              <p className="text-xs sm:text-sm text-ink-text/70">
                {data?.officeName ?? "旅行先"}：この日は気象庁の予報対象外です（7日先まで対応）
              </p>
            )}

            {/* サブ情報：地域名と更新日時 */}
            {data && !errorMsg && (
              <p className="mt-0.5 text-xs text-ink-text/60">
                {data.areaName}
                {updatedLabel ? ` ・ ${updatedLabel}（気象庁）` : "（気象庁）"}
              </p>
            )}
          </div>

          {/* 右側：地域変更 & 手動更新 */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPickingArea(true)}
              className="min-h-[36px] rounded-lg border border-paper-line bg-white px-2.5 py-1 text-xs font-medium text-ink-text/80 hover:border-teal cursor-pointer"
              title="天気の地域を変更"
            >
              地域変更
            </button>
            <button
              type="button"
              onClick={() => void fetchWeather(undefined, true)}
              disabled={loading}
              className="min-h-[36px] rounded-lg border border-paper-line bg-white px-2.5 py-1 text-xs font-medium text-ink-text/80 hover:border-teal disabled:opacity-50 cursor-pointer"
              title="最新の天気を取得"
              aria-label="天気を更新"
            >
              {loading ? "更新中…" : "更新"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
