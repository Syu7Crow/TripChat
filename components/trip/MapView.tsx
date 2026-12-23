"use client";

import Icon from "@/components/ui/Icon";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Polyline,
  Popup,
  useMap,
  useMapEvents,
} from "react-leaflet";
import L from "leaflet";
import {
  searchNearbyPlaces,
  searchPlacesByKeyword,
  PRESET_CATEGORIES,
  getCategoryLabel,
  type DiscoveredPlace,
  type PlaceCategory,
} from "@/lib/overpass";

type Spot = {
  id: string;
  title: string;
  lat: number;
  lng: number;
};

export type CandidateMapSpot = {
  id: string;
  title: string;
  lat: number;
  lng: number;
  memo?: string | null;
};

// 背景地図: MapTiler Streets(キーがあるとき) / OpenStreetMap標準(キーが無いとき)
const MAPTILER_KEY = process.env.NEXT_PUBLIC_MAPTILER_KEY;

const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const MAPTILER_ATTRIBUTION =
  '<a href="https://www.maptiler.com/copyright/" target="_blank" rel="noreferrer">&copy; MapTiler</a> ' +
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">&copy; OpenStreetMap contributors</a>';

function numberedIcon(index: number, isSelected?: boolean) {
  const size = isSelected ? 36 : 28;
  const bg = isSelected ? "#e69a35" : "#4c9a90";
  const shadow = isSelected
    ? "0 0 0 4px rgba(230,154,53,0.35), 0 3px 8px rgba(0,0,0,.4)"
    : "0 1px 4px rgba(0,0,0,.35)";

  return L.divIcon({
    className: "",
    html: `<div style="background:${bg};color:#fff;width:${size}px;height:${size}px;border-radius:9999px;display:flex;align-items:center;justify-content:center;font-size:${isSelected ? "14px" : "12px"};font-weight:700;border:2.5px solid white;box-shadow:${shadow};transition:all 0.2s ease">${
      index + 1
    }</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

const CATEGORY_COLORS: Record<string, string> = {
  cafe: "#9c6038", // ブラウン
  hotel: "#3b5998", // 紺・ブルー
  restaurant: "#d9534f", // レッド・オレンジ
  sightseeing: "#2e7d32", // グリーン
  onsen: "#0288d1", // 水色
  convenience: "#00897b", // ティール
  all: "#e69a35", // アンバー
};

function candidateMarkerIcon() {
  return L.divIcon({
    className: "",
    html: `<div style="background:#e69a35;color:#17222c;width:28px;height:28px;border-radius:9999px;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;border:2.5px solid white;box-shadow:0 2px 6px rgba(0,0,0,.35)">★</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function categoryIcon(category: string, iconChar: string) {
  const bg = CATEGORY_COLORS[category] ?? "#e69a35";
  return L.divIcon({
    className: "",
    html: `<div style="background:${bg};color:#fff;width:26px;height:26px;border-radius:9999px;display:flex;align-items:center;justify-content:center;font-size:12px;border:2px solid white;box-shadow:0 2px 6px rgba(0,0,0,.35)">${iconChar}</div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

/**
 * 地図コンテナのサイズ変化に合わせてLeafletの表示サイズを再計算する。
 * Leaflet標準のresize追従は「ウィンドウ」のresizeのみなので、
 * 親要素だけが変わる場合(正方形ラッパーの幅変化、キーボード表示によるビューポート変化、
 * タブ・フォームの切り替えによるレイアウト変化など)はResizeObserverで拾う。
 */
function InvalidateSizeOnResize() {
  const map = useMap();
  useEffect(() => {
    const container = map.getContainer();
    let frame = 0;
    const invalidate = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => map.invalidateSize());
    };

    // 初回表示直後(動的import・レイアウト確定待ち)の保険
    const timer = setTimeout(invalidate, 150);

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(invalidate);
      observer.observe(container);
    }

    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [map]);
  return null;
}

/**
 * 地図の表示範囲（中心・ズーム）を制御するコンポーネント。
 * ユーザーが手動でズームやパン操作をした後は、親の再レンダリングで勝手に元の大きさに戻らないように制御する。
 */
function MapController({
  spots,
  dayNumber,
  selectedSpotId,
}: {
  spots: Spot[];
  dayNumber?: number;
  selectedSpotId?: string | null;
}) {
  const map = useMap();
  // ユーザーが手動で地図を操作したかどうか
  const userInteractedRef = useRef(false);
  const prevDayRef = useRef<number | undefined>(dayNumber);
  const initialFitDoneRef = useRef(false);
  const prevSpotsCountRef = useRef(spots.length);

  // タイムライン等でスポットが選ばれたときにフォーカス
  useEffect(() => {
    if (!selectedSpotId) return;
    const target = spots.find((s) => s.id === selectedSpotId);
    if (target) {
      userInteractedRef.current = true;
      map.flyTo([target.lat, target.lng], 16, { duration: 0.8 });
    }
  }, [selectedSpotId, spots, map]);

  // ユーザーがドラッグまたはズームした時を検知
  useMapEvents({
    dragstart: () => {
      userInteractedRef.current = true;
    },
    zoomstart: (e) => {
      if ("originalEvent" in e && Boolean((e as { originalEvent?: unknown }).originalEvent)) {
        userInteractedRef.current = true;
      }
    },
  });

  const fitSpots = useCallback(() => {
    if (spots.length === 0) return;
    if (spots.length === 1) {
      map.setView([spots[0].lat, spots[0].lng], 15);
      return;
    }
    const bounds = L.latLngBounds(spots.map((s) => [s.lat, s.lng] as [number, number]));
    map.fitBounds(bounds, { padding: [40, 40], maxZoom: 16 });
  }, [spots, map]);

  useEffect(() => {
    const dayChanged = prevDayRef.current !== dayNumber;
    if (dayChanged) {
      prevDayRef.current = dayNumber;
      // 日付が切り替わった時は新しい日のスポットに合わせて表示をリセット
      userInteractedRef.current = false;
    }

    // 初回表示、または日程の切り替え時のみ自動フィットを実行する
    // （ユーザーが地図を見てるときに親コンポーネントが再レンダリングされても勝手に元の大きさに戻らない）
    if (!initialFitDoneRef.current || dayChanged) {
      if (spots.length > 0) {
        fitSpots();
        initialFitDoneRef.current = true;
      }
    } else if (prevSpotsCountRef.current === 0 && spots.length > 0 && !userInteractedRef.current) {
      // 0件から最初のスポットが追加された時
      fitSpots();
    }
    prevSpotsCountRef.current = spots.length;
  }, [dayNumber, spots, fitSpots]);

  return (
    <>
      {/* ユーザーが手動で動かした後でも、ワンタップで登録スポット全体に戻せるボタン */}
      {spots.length > 0 && (
        <button
          type="button"
          onClick={() => {
            userInteractedRef.current = false;
            fitSpots();
          }}
          title="登録スポット全体を表示"
          className="absolute bottom-4 right-3 z-[1000] flex items-center gap-1.5 rounded-lg border border-paper-line bg-white/95 backdrop-blur-md px-3 py-1.5 text-xs font-medium text-ink shadow-md transition hover:bg-white active:scale-95 cursor-pointer"
        >
          <Icon name="target" className="h-4 w-4" />
          <span>全体を表示</span>
        </button>
      )}
    </>
  );
}

/**
- 地図上部に配置する周辺検索コントロール（キーワード検索 ＋ カフェ・ホテル・旅館等のカテゴリボタン）
 */
function SearchControlPanel({
  onResults,
  onClear,
  resultCount,
  searching,
  setSearching,
}: {
  onResults: (places: DiscoveredPlace[]) => void;
  onClear: () => void;
  resultCount: number;
  searching: boolean;
  setSearching: (v: boolean) => void;
}) {
  const map = useMap();
  const panelRef = useRef<HTMLDivElement>(null);
  const [keyword, setKeyword] = useState("");
  const [activeCategory, setActiveCategory] = useState<PlaceCategory | null>(null);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);

  // パネル上のスワイプ・ドラッグ・ホイール操作を地図(Leaflet)に伝えない。
  // Leafletは地図コンテナ全体でtouchstart/mousedownを受けてドラッグを始めるため、
  // これが無いとカテゴリボタン行を横スクロールしたときに地図が動いてしまう。
  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
  }, []);

  // 検索結果が見やすいよう、結果の範囲まで地図を寄せる(他のピンに埋もれない)。
  // 上部の検索バー・カテゴリボタンに隠れないよう、上側に余白を多めに取る。
  function focusPlaces(places: DiscoveredPlace[]) {
    if (places.length === 0) return;
    if (places.length === 1) {
      map.flyTo([places[0].lat, places[0].lng], 17, { duration: 0.6 });
      return;
    }
    const bounds = L.latLngBounds(places.map((p) => [p.lat, p.lng] as [number, number]));
    map.fitBounds(bounds, {
      paddingTopLeft: [24, 140],
      paddingBottomRight: [24, 56],
      maxZoom: 17,
    });
  }

  // カテゴリーボタンをクリックした時
  async function handleCategorySelect(cat: PlaceCategory) {
    setActiveCategory(cat);
    setSearching(true);
    setSearchNotice(null);

    try {
      const b = map.getBounds();
      const bounds = {
        south: b.getSouth(),
        west: b.getWest(),
        north: b.getNorth(),
        east: b.getEast(),
      };
      const res = await searchNearbyPlaces(bounds, cat);
      if (res.error) {
        onResults([]);
        setSearchNotice(res.error === "AREA_TOO_WIDE" ? "範囲が広すぎます。地図を拡大してから検索してください" : "スポット情報の取得に失敗しました。時間をおいて再試行してください");
        return;
      }
      onResults(res.places);
      focusPlaces(res.places);
      if (res.places.length === 0) {
        setSearchNotice("この範囲に該当するスポットは見つかりませんでした");
      }
    } catch {
      onResults([]);
      setSearchNotice("スポット情報の取得に失敗しました。時間をおいて再試行してください");
    } finally {
      setSearching(false);
    }
  }

  // キーワード入力で検索した時
  async function handleKeywordSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!keyword.trim()) return;

    setActiveCategory(null);
    setSearching(true);
    setSearchNotice(null);

    try {
      const b = map.getBounds();
      const bounds = {
        south: b.getSouth(),
        west: b.getWest(),
        north: b.getNorth(),
        east: b.getEast(),
      };
      const res = await searchPlacesByKeyword(bounds, keyword.trim());
      if (res.error) {
        onResults([]);
        setSearchNotice(res.error === "AREA_TOO_WIDE" ? "範囲が広すぎます。地図を拡大してから検索してください" : "スポット情報の取得に失敗しました。時間をおいて再試行してください");
        return;
      }
      onResults(res.places);
      focusPlaces(res.places);
      if (res.places.length === 0) {
        setSearchNotice(`「${keyword}」は見つかりませんでした`);
      }
    } catch {
      onResults([]);
      setSearchNotice("スポット情報の取得に失敗しました。時間をおいて再試行してください");
    } finally {
      setSearching(false);
    }
  }

  function handleClearResults() {
    onClear();
    setKeyword("");
    setActiveCategory(null);
    setSearchNotice(null);
  }

  return (
    <div
      ref={panelRef}
      style={{ position: "absolute", top: 10, left: 10, right: 10, zIndex: 1000 }}
      className="pointer-events-none flex flex-col gap-1.5"
    >
      {/* 1. 検索入力バー（中央寄せ・幅制限あり） */}
      <div className="pointer-events-auto flex w-full justify-center">
        <form
          onSubmit={handleKeywordSubmit}
          className="flex w-full max-w-md items-center gap-1.5 rounded-full border border-black/5 bg-white/95 backdrop-blur-md px-3 py-1 shadow-sm"
        >
          <Icon name="search" className="h-3.5 w-3.5 shrink-0 text-ink-text/50" />
          <input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="周辺を検索 (カフェ、ホテル等)…"
            className="min-w-0 flex-1 bg-transparent px-1 py-0.5 text-sm sm:text-xs text-ink placeholder:text-ink-text/40 focus:outline-none"
          />
          {keyword && (
            <button
              type="button"
              onClick={() => setKeyword("")}
              className="px-1 text-ink-text/40 hover:text-ink text-xs cursor-pointer"
            >
              ×
            </button>
          )}
          <button
            type="submit"
            disabled={searching || !keyword.trim()}
            className="shrink-0 rounded-full bg-teal px-3 py-1 text-xs font-medium text-on-teal shadow-2xs transition hover:opacity-90 disabled:opacity-50 cursor-pointer active:scale-95"
          >
            {searching ? "…" : "検索"}
          </button>
        </form>
      </div>

      {/* 2. クイックボタン行（検索欄とは別枠で、地図の横幅いっぱいに一列表示） */}
      <div className="pointer-events-auto relative w-full">
        <div
          style={{ touchAction: "pan-x" }}
          className="flex w-full items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5"
        >
          {PRESET_CATEGORIES.map((cat) => {
            const isSelected = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleCategorySelect(cat.id)}
                disabled={searching}
                className={`min-h-[28px] shrink-0 flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition cursor-pointer active:scale-95 whitespace-nowrap shadow-2xs ${
                  isSelected
                    ? "bg-bar text-on-bar"
                    : "bg-white/95 backdrop-blur-md text-ink-text/85 hover:bg-white border border-paper-line/70"
                } disabled:opacity-50`}
              >
                <span>{cat.icon}</span>
                <span>{cat.label}</span>
              </button>
            );
          })}
          {/* 一番右のボタンまでしっかりスクロールできる余白 */}
          <span className="w-3 shrink-0" aria-hidden="true" />
        </div>
      </div>

      {/* 3. 検索結果・クリアバー */}
      {(resultCount > 0 || searchNotice) && (
        <div className="pointer-events-auto mx-auto flex w-full max-w-md items-center justify-between rounded-lg bg-bar/85 backdrop-blur-md px-3 py-1.5 text-[11px] text-on-bar shadow-sm">
          <span className="truncate">
            {searching
              ? "探しています…"
              : searchNotice || `周辺に ${resultCount} 件発見`}
          </span>
          {resultCount > 0 && (
            <button
              type="button"
              onClick={handleClearResults}
              className="underline opacity-80 hover:opacity-100 cursor-pointer ml-2 shrink-0"
            >
              消す
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default function MapView({
  spots,
  candidateSpots = [],
  dayNumber,
  onAddSpot,
  onAddCandidateSpot,
  selectedSpotId,
}: {
  spots: Spot[];
  candidateSpots?: CandidateMapSpot[];
  dayNumber?: number;
  onAddSpot?: (name: string, lat: number, lng: number) => void;
  onAddCandidateSpot?: (name: string, lat: number, lng: number) => Promise<void> | void;
  selectedSpotId?: string | null;
}) {
  const [discovered, setDiscovered] = useState<DiscoveredPlace[]>([]);
  const [searching, setSearching] = useState(false);
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());
  const [addedCandidateIds, setAddedCandidateIds] = useState<Set<string>>(new Set());
  const [layerFilter, setLayerFilter] = useState<"all" | "scheduled" | "candidates">("all");

  const center: [number, number] =
    spots.length > 0
      ? [spots[0].lat, spots[0].lng]
      : candidateSpots.length > 0
        ? [candidateSpots[0].lat, candidateSpots[0].lng]
        : [35.681236, 139.767125]; // 東京駅

  function handleAdd(place: DiscoveredPlace) {
    onAddSpot?.(place.name, place.lat, place.lng);
    setAddedIds((prev) => new Set(prev).add(place.id));
  }

  async function handleAddCandidate(place: DiscoveredPlace) {
    if (!onAddCandidateSpot) return;
    await onAddCandidateSpot(place.name, place.lat, place.lng);
    setAddedCandidateIds((prev) => new Set(prev).add(place.id));
  }

  const showScheduled = layerFilter === "all" || layerFilter === "scheduled";
  const showCandidates = layerFilter === "all" || layerFilter === "candidates";

  return (
    <div className="relative isolate h-full w-full">
      <MapContainer
        center={center}
        zoom={13}
        zoomControl={false}
        scrollWheelZoom
        className="h-full w-full rounded-none md:rounded-2xl"
        style={{ height: "100%", width: "100%" }}
      >
        <InvalidateSizeOnResize />

        {MAPTILER_KEY ? (
          // 512pxタイル + zoomOffset=-1 は、MapTiler公式のLeaflet用の指定(ズーム段階は従来と同じ)
          <TileLayer
            attribution={MAPTILER_ATTRIBUTION}
            url={`https://api.maptiler.com/maps/streets-v4/{z}/{x}/{y}.png?key=${MAPTILER_KEY}`}
            tileSize={512}
            zoomOffset={-1}
            minZoom={1}
            crossOrigin={true}
          />
        ) : (
          <TileLayer
            attribution={OSM_ATTRIBUTION}
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
        )}

        {/* タイムラインに登録済みのスポット（緑の番号ピン・選択時はハイライト） */}
        {showScheduled && spots.map((spot, index) => {
          const isSelected = spot.id === selectedSpotId;
          return (
            <Marker
              key={spot.id}
              position={[spot.lat, spot.lng]}
              icon={numberedIcon(index, isSelected)}
              zIndexOffset={isSelected ? 1000 : 0}
            >
              <Popup>
                <p className="font-semibold text-sm text-ink">{spot.title}</p>
                <p className="text-xs text-teal font-medium mt-0.5">
                  日程の予定 ({index + 1}番目)
                </p>
              </Popup>
            </Marker>
          );
        })}

        {/* スポット同士を結ぶルート線 */}
        {showScheduled && spots.length > 1 && (
          <Polyline
            positions={spots.map((s) => [s.lat, s.lng] as [number, number])}
            pathOptions={{ color: "#4c9a90", dashArray: "6 6" }}
          />
        )}

        {/* 候補スポット（アンバーの★ピン） */}
        {showCandidates &&
          candidateSpots.map((c) => (
            <Marker
              key={`cand-${c.id}`}
              position={[c.lat, c.lng]}
              icon={candidateMarkerIcon()}
            >
              <Popup>
                <p className="font-semibold text-sm text-ink">{c.title}</p>
                <p className="mt-0.5 text-xs font-medium text-amber-dark"><Icon name="star" className="mr-0.5 inline h-3 w-3 align-[-1px]" />候補スポット</p>
                {c.memo && <p className="mt-1 text-xs text-ink-text/75">{c.memo}</p>}
              </Popup>
            </Marker>
          ))}

        {/* 周辺検索で見つかったスポット（カテゴリー色と絵文字のピン） */}
        {discovered.map((place) => {
          const { icon, label } = getCategoryLabel(place.category);
          return (
            <Marker
              key={place.id}
              position={[place.lat, place.lng]}
              icon={categoryIcon(place.category, icon)}
            >
              <Popup>
                <div className="p-0.5 min-w-[160px]">
                  <div className="flex items-center gap-1 text-xs font-semibold text-ink-text/65 mb-0.5">
                    <span>{icon}</span>
                    <span>{place.categoryLabel || label}</span>
                  </div>
                  <p className="font-bold text-sm text-ink">{place.name}</p>
                  {/* 公式サイト(OSMに登録があるときのみ)。無いときは店名でのWeb検索に回す */}
                  <a
                    href={
                      place.website ??
                      `https://www.google.com/search?q=${encodeURIComponent(place.name)}`
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-block text-xs font-medium text-teal! underline"
                  >
                    {place.website ? "公式サイトを開く ↗" : "Webで調べる ↗"}
                  </a>
                  {onAddCandidateSpot && (
                    <button
                      type="button"
                      onClick={() => void handleAddCandidate(place)}
                      disabled={addedCandidateIds.has(place.id)}
                      className={`mt-2 w-full min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer active:scale-95 shadow-2xs ${
                        addedCandidateIds.has(place.id)
                          ? "bg-teal/20 text-teal cursor-default"
                          : "bg-amber text-on-amber hover:opacity-90"
                      }`}
                    >
                      {addedCandidateIds.has(place.id) ? "候補に追加済み" : "＋ 候補に追加"}
                    </button>
                  )}
                  {onAddSpot && (
                    <button
                      type="button"
                      onClick={() => handleAdd(place)}
                      disabled={addedIds.has(place.id)}
                      className={`mt-1.5 w-full min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer active:scale-95 border ${
                        addedIds.has(place.id)
                          ? "border-teal/30 bg-teal/10 text-teal cursor-default"
                          : "border-paper-line bg-white text-ink hover:bg-paper"
                      }`}
                    >
                      {addedIds.has(place.id) ? "予定に追加済み" : "＋ この日の予定に追加"}
                    </button>
                  )}
                </div>
              </Popup>
            </Marker>
          );
        })}

        {/* スポット全体表示コントローラー（手動操作後は勝手にリセットされない） */}
        <MapController
          spots={spots}
          dayNumber={dayNumber}
          selectedSpotId={selectedSpotId}
        />

        {/* 検索パネル（入力欄 ＋ カフェ・ホテル・旅館などのカテゴリボタン） */}
        {onAddSpot && (
          <SearchControlPanel
            onResults={setDiscovered}
            onClear={() => setDiscovered([])}
            resultCount={discovered.length}
            searching={searching}
            setSearching={setSearching}
          />
        )}
      </MapContainer>

      {/* 表示レイヤー切替（候補と日程を区別して表示） */}
      {candidateSpots.length > 0 && (
        <div
          style={{ position: "absolute", left: 10, bottom: 34, zIndex: 1000 }}
          className="flex items-center gap-1 rounded-xl border border-paper-line bg-white/95 p-1 shadow-md"
        >
          {(
            [
              ["all", "すべて"],
              ["scheduled", `日程(${spots.length})`],
              ["candidates", `候補(${candidateSpots.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setLayerFilter(key)}
              className={`min-h-[32px] rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                layerFilter === key
                  ? "bg-bar text-on-bar"
                  : "text-ink-text/75 hover:bg-paper"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* MapTiler利用規約に基づくロゴ表示 */}
      {MAPTILER_KEY && (
        <a
          href="https://www.maptiler.com"
          target="_blank"
          rel="noreferrer"
          aria-label="MapTiler"
          style={{ position: "absolute", left: 10, bottom: 8, zIndex: 1000 }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- 外部ロゴ(表示必須)のため素のimgで表示 */}
          <img
            src="https://api.maptiler.com/resources/logo.svg"
            alt="MapTiler logo"
            style={{ height: 20, width: "auto" }}
          />
        </a>
      )}
    </div>
  );
}
