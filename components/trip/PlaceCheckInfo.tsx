import { canRegister, webSearchUrl, type PlaceCheck } from "@/lib/ai-chat";

const HOURS = { open: "予定時間は営業時間内(OSM情報)", unregistered: "未登録", maybe_closed: "⚠️ 営業時間外・定休日の可能性", unknown: "未確認" };
const mark = (v: string) => (v === "confirmed" ? "確認済み" : "未確認");

export default function PlaceCheckInfo({ check, name }: { check?: PlaceCheck; name?: string }) {
  if (!check) return <p className="mt-1 text-[11px] font-bold">❓ 未検証(候補に追加できません)</p>;
  return (
    <div className="mt-1 text-[11px] text-ink-text/80">
      <p className="font-bold">{canRegister(check) ? "✅ 候補に追加できます" : "❓ 候補に追加できません"}</p>
      {check.source === "osm" ? (
        <>
          <p className="text-xs font-bold text-ink">{check.categoryLabel}</p>
          <p>地図データの検索結果（{check.areaLabel}周辺）</p>
        </>
      ) : (
        <p>実在: {mark(check.place)} / 旅行先との一致: {mark(check.area)}</p>
      )}
      {check.place === "confirmed" && <p>営業時間: {HOURS[check.hours]}{check.hoursText ? ` (${check.hoursText})` : ""}</p>}
      {check.reasons.map((r) => <p key={r}>{r}</p>)}
      {check.address && <p className="break-words">{check.address}</p>}
      {check.lat != null && (
        <a className="underline" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${check.lat}&mlon=${check.lng}#map=17/${check.lat}/${check.lng}`}>地図で確認 © OpenStreetMap</a>
      )}
      {check.website && /^https?:\/\//i.test(check.website) && (
        <a className="ml-3 underline" target="_blank" rel="noreferrer" href={check.website}>公式サイト</a>
      )}
      {check.source === "osm" && name && (
        <a className="ml-3 underline" target="_blank" rel="noreferrer" href={webSearchUrl(name, check.address ?? check.areaLabel)}>Webで調べる</a>
      )}
    </div>
  );
}

/** 検索できなかった施設をまとめて知らせる */
export function SkippedNotice({ items }: { items: { title: string; check?: PlaceCheck }[] }) {
  const names = items.filter((i) => i.check?.skipped).map((i) => i.title);
  if (!names.length) return null;
  return <p role="status" className="mt-2 text-[11px] font-bold text-ink">⚠️ 一部の候補を確認できませんでした(検索の上限またはエラー): {names.join("、")}</p>;
}
