"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { normalizeRegion } from "@/lib/trip-utils";

const inputClass =
  "w-full min-h-[48px] rounded-xl border bg-white px-3.5 py-2.5 text-base sm:text-sm text-ink placeholder:text-ink-text/40 focus:outline-none";

type FieldErrors = { title?: string; region?: string; dates?: string };

/**
 * 旅行の作成フォーム。タイトル・主な地域は必須、開始日・終了日は任意。
 * 作成に成功したら、そのまま旅行画面へ移動する。
 */
export default function CreateTripForm({ onCancel }: { onCancel: () => void }) {
  const supabase = createClient();
  const router = useRouter();

  const [title, setTitle] = useState("");
  const [region, setRegion] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // state の更新を待たずに二重送信を止めるための目印
  const submittingRef = useRef(false);

  function validate(): FieldErrors {
    const next: FieldErrors = {};
    if (!title.trim()) next.title = "旅行タイトルを入力してください。";
    if (!normalizeRegion(region)) next.region = "主な地域を入力してください。";
    if (end && !start) next.dates = "終了日を入れる場合は、開始日も入力してください。";
    else if (start && end && end < start) next.dates = "終了日は開始日以降にしてください。";
    return next;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;

    const found = validate();
    setErrors(found);
    setSubmitError(null);
    if (Object.keys(found).length > 0) return;

    submittingRef.current = true;
    setCreating(true);

    const { data, error } = await supabase
      .from("trips")
      .insert({
        title: title.trim(),
        region: normalizeRegion(region),
        start_date: start || null,
        end_date: end || null,
      })
      .select("id")
      .single();

    if (error || !data) {
      submittingRef.current = false;
      setCreating(false);
      // 42703 / PGRST204: trips に region 列がまだ無い(migration_region.sql が未適用)
      const missingColumn = error?.code === "42703" || error?.code === "PGRST204";
      setSubmitError(
        missingColumn
          ? "主な地域の列がデータベースにまだありません。migration_region.sql を適用してから、もう一度お試しください。"
          : "旅行を作成できませんでした。時間をおいてもう一度お試しください。"
      );
      return;
    }

    // 成功したら旅行画面へ。移動が終わるまでボタンは押せないままにしておく
    router.push(`/trips/${data.id}`);
  }

  const borderFor = (hasError: boolean) =>
    hasError ? "border-red-400 focus:border-red-500" : "border-paper-line focus:border-teal";

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="rounded-2xl border border-paper-line bg-white/80 p-4 sm:p-5 shadow-xs"
    >
      <p className="mb-3 text-sm font-semibold text-ink-text/80">新しい旅行を作成</p>

      <div className="space-y-3.5">
        <div>
          <label htmlFor="new-trip-title" className="mb-1 block text-xs font-semibold text-ink-text/80">
            旅行タイトル <span className="text-red-600">必須</span>
          </label>
          <input
            id="new-trip-title"
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例: 夏の北海道旅行"
            maxLength={60}
            aria-invalid={!!errors.title}
            className={`${inputClass} ${borderFor(!!errors.title)}`}
          />
          {errors.title && <p role="alert" className="mt-1 text-xs text-red-700">{errors.title}</p>}
        </div>

        <div>
          <label htmlFor="new-trip-region" className="mb-1 block text-xs font-semibold text-ink-text/80">
            主な地域 <span className="text-red-600">必須</span>
          </label>
          <input
            id="new-trip-region"
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            placeholder="例: 北海道、札幌・小樽"
            maxLength={60}
            aria-invalid={!!errors.region}
            className={`${inputClass} ${borderFor(!!errors.region)}`}
          />
          {errors.region && <p role="alert" className="mt-1 text-xs text-red-700">{errors.region}</p>}
        </div>

        <div>
          <p className="mb-1 text-xs font-semibold text-ink-text/80">
            日程 <span className="text-[11px] font-normal text-ink-text/50">任意・あとから変更できます</span>
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label htmlFor="new-trip-start" className="text-[11px] font-medium text-ink-text/60">開始日</label>
              <input
                id="new-trip-start"
                type="date"
                value={start}
                onChange={(e) => setStart(e.target.value)}
                className={`mt-0.5 ${inputClass} ${borderFor(!!errors.dates)}`}
              />
            </div>
            <div>
              <label htmlFor="new-trip-end" className="text-[11px] font-medium text-ink-text/60">終了日</label>
              <input
                id="new-trip-end"
                type="date"
                value={end}
                min={start || undefined}
                onChange={(e) => setEnd(e.target.value)}
                className={`mt-0.5 ${inputClass} ${borderFor(!!errors.dates)}`}
              />
            </div>
          </div>
          {errors.dates && <p role="alert" className="mt-1 text-xs text-red-700">{errors.dates}</p>}
        </div>
      </div>

      {submitError && (
        <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs sm:text-sm leading-relaxed text-red-700">
          {submitError}
        </p>
      )}

      <div className="mt-4 flex gap-2">
        <button
          type="submit"
          disabled={creating}
          className="min-h-[48px] flex-1 rounded-xl bg-amber px-5 text-sm font-bold text-on-amber shadow-xs transition hover:opacity-90 disabled:opacity-50 cursor-pointer active:scale-95 sm:flex-none"
        >
          {creating ? "作成中…" : "旅をはじめる"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={creating}
          className="min-h-[48px] px-4 text-sm text-ink-text/60 hover:text-ink disabled:opacity-50 cursor-pointer"
        >
          やめる
        </button>
      </div>
    </form>
  );
}
