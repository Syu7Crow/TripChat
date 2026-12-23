"use client";

import { useSwipeToClose } from "@/lib/useSwipeToClose";
import SheetHandle from "./SheetHandle";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useMounted } from "@/lib/useMounted";
import type { TimelineItem, TravelMode } from "@/lib/trip-utils";
import {
  estimateTravel,
  formatDuration,
  haversineDistanceKm,
  planTransit,
  type TravelEstimate,
} from "@/lib/travel-estimate";
import { stationKey, type StationLookup } from "@/lib/stations";

type TravelModeModalProps = {
  isOpen: boolean;
  onClose: () => void;
  fromItem: TimelineItem;
  toItem: TimelineItem;
  currentMode: TravelMode;
  initialMinutes?: number | null;
  initialFareYen?: number | null;
  stations: Record<string, StationLookup>;
  onSelectMode: (mode: TravelMode, customMinutes?: number | null, customFareYen?: number | null) => void;
};

// 2枚目の画像の選択肢（2列グリッド）
const MODE_OPTIONS: Array<{
  key: TravelMode;
  label: string;
  icon: string;
}> = [
  { key: "walking", label: "徒歩", icon: "👣" },
  { key: "transit", label: "電車", icon: "🚆" },
  { key: "bus", label: "バス", icon: "🚌" },
  { key: "taxi", label: "タクシー", icon: "🚕" },
  { key: "car", label: "自動車", icon: "🚗" },
  { key: "airplane", label: "飛行機", icon: "✈️" },
  { key: "ferry", label: "フェリー", icon: "⛴️" },
];

function TravelModeModalInner({
  isOpen,
  onClose,
  fromItem,
  toItem,
  currentMode,
  initialMinutes,
  initialFareYen,
  stations,
  onSelectMode,
}: TravelModeModalProps) {
  const [selectedMode, setSelectedMode] = useState<TravelMode>(currentMode);
  const [customMinutes, setCustomMinutes] = useState<string>(
    initialMinutes != null ? String(initialMinutes) : ""
  );
  const [customFare, setCustomFare] = useState<string>(
    initialFareYen != null ? String(initialFareYen) : ""
  );
  const [isCustomMode, setIsCustomMode] = useState<boolean>(
    initialMinutes != null || initialFareYen != null
  );

  // モーダル表示中の背景スクロール固定
  useEffect(() => {
    if (isOpen) {
      const original = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = original;
      };
    }
  }, [isOpen]);

  const sheetRef = useSwipeToClose(onClose);

  // ESCキーで閉じる
  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // 距離・所要時間・運賃の計算
  const hasRoute =
    fromItem.lat !== null &&
    fromItem.lng !== null &&
    toItem.lat !== null &&
    toItem.lng !== null;

  const distanceKm = hasRoute
    ? haversineDistanceKm(
        { lat: fromItem.lat as number, lng: fromItem.lng as number },
        { lat: toItem.lat as number, lng: toItem.lng as number }
      )
    : null;

  const transitPlan =
    hasRoute && distanceKm !== null
      ? planTransit(
          stations[stationKey(fromItem.lat as number, fromItem.lng as number)],
          stations[stationKey(toItem.lat as number, toItem.lng as number)],
          distanceKm
        )
      : null;

  let estimate: TravelEstimate | null = null;
  let detailNote = "";

  if (distanceKm !== null) {
    if (selectedMode === "transit") {
      if (transitPlan?.status === "ok") {
        estimate = transitPlan.estimate;
        detailNote = transitPlan.detail;
      } else {
        estimate = estimateTravel(distanceKm, "transit");
        detailNote = "最寄り駅情報を参照した目安";
      }
    } else {
      estimate = estimateTravel(distanceKm, selectedMode);
      detailNote = estimate.basis;
    }
  }

  function handleConfirm() {
    const mins = customMinutes.trim() ? parseInt(customMinutes, 10) : null;
    const fare = customFare.trim() ? parseInt(customFare, 10) : null;
    const resolvedMins = mins !== null && !isNaN(mins) && mins >= 0 ? mins : null;
    const resolvedFare = fare !== null && !isNaN(fare) && fare >= 0 ? fare : null;
    onSelectMode(selectedMode, resolvedMins, resolvedFare);
    onClose();
  }

  // 表示用の分・料金（手動設定値があればそれを優先）
  const displayMinutes =
    customMinutes.trim() && !isNaN(Number(customMinutes))
      ? parseInt(customMinutes, 10)
      : estimate?.minutes ?? null;
  const displayFare =
    customFare.trim() && !isNaN(Number(customFare))
      ? parseInt(customFare, 10)
      : estimate?.fareYen ?? null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="移動方法を選択"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-bar/60 backdrop-blur-xs transition-opacity duration-200"
    >
      {/* 背景タップで閉じる */}
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />

      {/* ボトムシート / モーダル本体: スマホ(高さ600px前後)でもスクロールせずに全体が見える密度にしている */}
      <div ref={sheetRef}
        className="relative w-full max-w-lg rounded-t-3xl sm:rounded-2xl border-t sm:border border-paper-line bg-paper px-4 pt-0 pb-[calc(env(safe-area-inset-bottom,0px)+16px)] sm:p-5 shadow-2xl max-h-[96dvh] overflow-y-auto z-10 animate-in slide-in-from-bottom duration-200 text-ink"
        onClick={(e) => e.stopPropagation()}
      >
        {/* スマホ用ドラッグバー */}
        <SheetHandle />

        {/* ヘッダー */}
        <div>
          <h2 className="font-display text-base font-bold text-ink">移動方法を選択</h2>
          <p className="mt-0.5 text-xs text-ink-text/65 break-words">
            {fromItem.title} → {toItem.title}
          </p>
        </div>

        {/* 移動手段グリッド（4列。7種類が2段に収まる） */}
        <div role="radiogroup" aria-label="移動手段" className="mt-3 grid grid-cols-4 gap-2">
          {MODE_OPTIONS.map((opt) => {
            const isSelected = selectedMode === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => setSelectedMode(opt.key)}
                className={`min-h-[52px] rounded-xl border px-1 py-1.5 font-medium transition cursor-pointer active:scale-98 flex flex-col items-center justify-center gap-0.5 ${
                  isSelected
                    ? "border-teal bg-teal-soft text-ink ring-2 ring-teal/30 shadow-xs"
                    : "border-paper-line bg-white text-ink-text hover:bg-paper"
                }`}
              >
                <span className="text-lg leading-none" aria-hidden="true">{opt.icon}</span>
                <span className="text-xs font-semibold leading-tight">{opt.label}</span>
              </button>
            );
          })}
        </div>

        {/* 目安と手動設定 */}
        <div className="mt-3 rounded-2xl border border-paper-line bg-white/80 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-ink-text/80">所要時間と費用の目安</span>
            <span className="rounded-full bg-teal-soft px-2.5 py-0.5 text-xs font-bold text-teal">
              {isCustomMode ? "手動設定" : "自動計算"}
            </span>
          </div>

          {/* 所要時間(大)と、料金・距離 */}
          <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <span className="text-2xl font-extrabold text-ink tracking-tight">
              {displayMinutes !== null ? formatDuration(displayMinutes) : "--分"}
            </span>
            <p className="text-xs font-semibold text-ink-text/80">
              {selectedMode === "transit" ? "乗換目安・" : ""}約
              {displayFare !== null ? displayFare.toLocaleString() : "0"}円
              {distanceKm !== null && (
                <span className="text-ink-text/60 font-normal ml-1.5">
                  (約{distanceKm < 10 ? distanceKm.toFixed(1) : Math.round(distanceKm)}km)
                </span>
              )}
            </p>
          </div>

          {/* 案内メッセージ */}
          <p className="mt-1 text-xs text-ink-text/65 leading-snug">
            {detailNote || "路線・乗換駅・出発時刻を確認できます。"}
          </p>

          {/* 時間・運賃の手動編集エリア */}
          <div className="mt-2.5 pt-2 border-t border-paper-line/70">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-ink">時間・運賃を直接入力</span>
              {(customMinutes || customFare || isCustomMode) && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomMinutes("");
                    setCustomFare("");
                    setIsCustomMode(false);
                  }}
                  className="min-h-[36px] text-xs text-teal font-medium hover:underline cursor-pointer"
                >
                  自動計算に戻す
                </button>
              )}
            </div>
            <div className="mt-1 grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs text-ink-text/70 mb-0.5 font-medium">所要時間</label>
                <div className="relative flex items-center">
                  <input
                    type="number"
                    min={0}
                    inputMode="numeric"
                    placeholder={estimate ? String(estimate.minutes) : "例: 45"}
                    value={customMinutes}
                    onChange={(e) => {
                      setCustomMinutes(e.target.value);
                      setIsCustomMode(true);
                    }}
                    className="min-h-[46px] w-full rounded-xl border border-paper-line bg-white px-3 py-2 text-base sm:text-sm font-bold text-ink focus:border-teal focus:outline-none"
                  />
                  <span className="absolute right-3 text-xs text-ink-text/50 pointer-events-none">分</span>
                </div>
              </div>
              <div>
                <label className="block text-xs text-ink-text/70 mb-0.5 font-medium">運賃・交通費</label>
                <div className="relative flex items-center">
                  <input
                    type="number"
                    min={0}
                    inputMode="numeric"
                    placeholder={estimate ? String(estimate.fareYen) : "例: 700"}
                    value={customFare}
                    onChange={(e) => {
                      setCustomFare(e.target.value);
                      setIsCustomMode(true);
                    }}
                    className="min-h-[46px] w-full rounded-xl border border-paper-line bg-white px-3 py-2 text-base sm:text-sm font-bold text-ink focus:border-teal focus:outline-none"
                  />
                  <span className="absolute right-3 text-xs text-ink-text/50 pointer-events-none">円</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 決定ボタン */}
        <button
          type="button"
          onClick={handleConfirm}
          className="mt-3 w-full min-h-[50px] rounded-xl bg-teal hover:opacity-90 py-3 text-base font-bold text-on-teal shadow-md transition active:scale-98 cursor-pointer flex items-center justify-center"
        >
          この経路に決定
        </button>
      </div>
    </div>,
    document.body
  );
}

/** 開くたび・初期値が変わるたびに選択状態を初期化するため、開いている間だけ描画して作り直す。 */
export default function TravelModeModal(props: TravelModeModalProps) {
  const mounted = useMounted();
  if (!mounted || !props.isOpen) return null;
  const key = `${props.currentMode}:${props.initialMinutes ?? ""}:${props.initialFareYen ?? ""}`;
  return <TravelModeModalInner key={key} {...props} />;
}
