"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type ChecklistItem = {
  id: string;
  trip_id: string;
  kind: "packing" | "todo";
  title: string;
  assignee_id: string | null;
  is_done: boolean;
};

type Member = { user_id: string; display_name: string };

export default function ChecklistTab({
  tripId,
  members,
}: {
  tripId: string;
  members: Member[];
}) {
  const supabase = createClient();
  const [items, setItems] = useState<ChecklistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [kind, setKind] = useState<"packing" | "todo">("packing");
  const [title, setTitle] = useState("");
  const [assigneeId, setAssigneeId] = useState<string>("");
  // 編集状態
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editAssigneeId, setEditAssigneeId] = useState("");
  const [filterStatus, setFilterStatus] = useState<"all" | "open" | "done">("all");
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("checklist_items")
      .select("id, trip_id, kind, title, assignee_id, is_done")
      .eq("trip_id", tripId)
      .order("created_at", { ascending: true });
    setItems((data ?? []) as ChecklistItem[]);
    setLoading(false);
  }, [supabase, tripId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 初回データ取得のため意図的
    load();
  }, [load]);

  useEffect(() => {
    const channel = supabase
      .channel(`checklist-${tripId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "checklist_items", filter: `trip_id=eq.${tripId}` },
        (payload) => {
          setItems((prev) => {
            if (payload.eventType === "DELETE") {
              const oldId = (payload.old as { id: string }).id;
              return prev.filter((i) => i.id !== oldId);
            }
            const row = payload.new as ChecklistItem;
            const exists = prev.some((i) => i.id === row.id);
            return exists ? prev.map((i) => (i.id === row.id ? row : i)) : [...prev, row];
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripId]);

  function memberName(id: string | null) {
    if (!id) return "未定";
    return members.find((m) => m.user_id === id)?.display_name ?? "不明";
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setAdding(true);
    const { data } = await supabase
      .from("checklist_items")
      .insert({
        trip_id: tripId,
        kind,
        title: title.trim(),
        assignee_id: assigneeId || null,
      })
      .select("id, trip_id, kind, title, assignee_id, is_done")
      .single();
    setAdding(false);
    if (data) {
      setItems((prev) => [...prev, data as ChecklistItem]);
      setTitle("");
      setAssigneeId("");
    }
  }

  async function toggleDone(item: ChecklistItem) {
    setItems((prev) =>
      prev.map((i) => (i.id === item.id ? { ...i, is_done: !i.is_done } : i))
    );
    await supabase.from("checklist_items").update({ is_done: !item.is_done }).eq("id", item.id);
  }

  async function remove(id: string) {
    setItems((prev) => prev.filter((i) => i.id !== id));
    await supabase.from("checklist_items").delete().eq("id", id);
  }

  function startEdit(item: ChecklistItem) {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditAssigneeId(item.assignee_id ?? "");
  }

  async function saveEdit(id: string) {
    const trimmed = editTitle.trim();
    if (!trimmed) return;
    const nextAssignee = editAssigneeId || null;
    setItems((prev) =>
      prev.map((i) => (i.id === id ? { ...i, title: trimmed, assignee_id: nextAssignee } : i))
    );
    setEditingId(null);
    await supabase
      .from("checklist_items")
      .update({ title: trimmed, assignee_id: nextAssignee })
      .eq("id", id);
  }

  if (loading) {
    return <p className="text-sm text-ink-text/60">読み込み中…</p>;
  }

  const sections: Array<{ key: "packing" | "todo"; label: string }> = [
    { key: "packing", label: "持ち物" },
    { key: "todo", label: "ToDo" },
  ];

  const totalDone = items.filter((i) => i.is_done).length;

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* 進捗サマリーと絞り込み */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-paper-line bg-white/70 px-4 py-3 shadow-2xs">
        <div className="text-sm font-semibold text-ink">
          進捗: <span className="text-teal">{totalDone}</span> / {items.length} 完了
        </div>
        <div className="flex items-center gap-1.5" role="group" aria-label="表示の絞り込み">
          {(
            [
              ["all", "すべて"],
              ["open", "未完了"],
              ["done", "完了"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilterStatus(key)}
              className={`min-h-[36px] rounded-full px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                filterStatus === key
                  ? "bg-bar text-on-bar shadow-2xs"
                  : "border border-paper-line bg-white text-ink-text/75 hover:border-ink/30"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {sections.map((section) => {
        const allSectionItems = items.filter((i) => i.kind === section.key);
        const sectionItems = allSectionItems.filter((i) =>
          filterStatus === "all" ? true : filterStatus === "open" ? !i.is_done : i.is_done
        );
        return (
          <div key={section.key}>
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg text-ink font-semibold">{section.label}</h3>
              <span className="text-xs text-ink-text/60">
                {allSectionItems.filter((i) => i.is_done).length} / {allSectionItems.length} 完了
              </span>
            </div>
            <ul className="mt-3 space-y-2">
              {sectionItems.map((item) => {
                const isEditing = editingId === item.id;
                return (
                  <li
                    key={item.id}
                    className="rounded-xl border border-paper-line bg-white/75 px-3.5 py-2.5 sm:py-3 shadow-2xs transition hover:border-paper-line/80"
                  >
                    {isEditing ? (
                      <div className="space-y-2.5">
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="min-h-[46px] w-full rounded-xl border border-paper-line bg-white px-3.5 py-2 text-base sm:text-sm text-ink focus:border-teal focus:outline-none"
                          autoFocus
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={editAssigneeId}
                            onChange={(e) => setEditAssigneeId(e.target.value)}
                            className="min-h-[44px] flex-1 min-w-[140px] rounded-xl border border-paper-line bg-white px-3 py-2 text-sm text-ink focus:border-teal focus:outline-none"
                          >
                            <option value="">担当者: 未定</option>
                            {members.map((m) => (
                              <option key={m.user_id} value={m.user_id}>
                                {m.display_name}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="min-h-[44px] rounded-xl border border-paper-line px-3.5 text-xs font-medium text-ink-text/75 hover:bg-paper-line/30 cursor-pointer"
                          >
                            キャンセル
                          </button>
                          <button
                            type="button"
                            onClick={() => saveEdit(item.id)}
                            disabled={!editTitle.trim()}
                            className="min-h-[44px] rounded-xl bg-teal px-4 text-xs font-bold text-on-teal hover:opacity-90 disabled:opacity-50 cursor-pointer"
                          >
                            保存
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2.5 sm:gap-3">
                        <label className="flex min-h-[44px] min-w-[36px] items-center justify-center cursor-pointer">
                          <input
                            type="checkbox"
                            checked={item.is_done}
                            onChange={() => toggleDone(item)}
                            className="h-5 w-5 rounded border-paper-line accent-teal cursor-pointer"
                          />
                        </label>
                        <span
                          onClick={() => toggleDone(item)}
                          className={`min-w-0 flex-1 text-sm break-words cursor-pointer select-none ${
                            item.is_done ? "text-ink-text/45 line-through" : "text-ink-text"
                          }`}
                        >
                          {item.title}
                        </span>
                        <span className="shrink-0 rounded-full bg-teal-soft/80 px-2.5 py-1 text-xs text-ink-text/80">
                          {memberName(item.assignee_id)}
                        </span>
                        <button
                          type="button"
                          onClick={() => startEdit(item)}
                          className="flex min-h-[44px] min-w-[36px] items-center justify-center rounded-lg text-xs font-medium text-ink-text/60 transition hover:bg-paper-line/40 hover:text-ink cursor-pointer"
                          aria-label="編集"
                        >
                          編集
                        </button>
                        <button
                          type="button"
                          onClick={() => remove(item.id)}
                          className="flex min-h-[44px] min-w-[36px] items-center justify-center rounded-lg text-base text-ink-text/50 transition hover:bg-red-50 hover:text-red-700 cursor-pointer"
                          aria-label="削除"
                        >
                          ×
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
              {sectionItems.length === 0 && (
                <li className="rounded-xl border border-dashed border-paper-line p-4 text-center text-xs sm:text-sm text-ink-text/60">
                  {allSectionItems.length === 0
                    ? "まだ何も登録されていません。"
                    : "該当する項目はありません。"}
                </li>
              )}
            </ul>
          </div>
        );
      })}

      <form
        onSubmit={handleAdd}
        className="rounded-2xl border border-dashed border-paper-line bg-white/40 p-4 sm:p-5"
      >
        <p className="text-xs font-semibold text-ink-text/70 mb-2.5">アイテムを追加</p>
        <div className="flex gap-2">
          {sections.map((s) => (
            <button
              type="button"
              key={s.key}
              onClick={() => setKind(s.key)}
              className={`rounded-full px-4 py-1.5 text-xs sm:text-sm font-medium transition cursor-pointer ${
                kind === s.key
                  ? "bg-bar text-on-bar shadow-xs"
                  : "border border-paper-line bg-white text-ink-text/70 hover:border-ink/30"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={kind === "packing" ? "持ち物 (例: パスポート)" : "ToDo (例: レンタカーの予約)"}
          className="mt-3 w-full rounded-lg border border-paper-line bg-white px-3 py-2 text-base sm:text-sm text-ink placeholder:text-ink-text/40 focus:border-teal focus:outline-none"
        />
        <select
          value={assigneeId}
          onChange={(e) => setAssigneeId(e.target.value)}
          className="mt-2 w-full rounded-lg border border-paper-line bg-white px-3 py-2 text-base sm:text-sm text-ink focus:border-teal focus:outline-none"
        >
          <option value="">担当者: 未定</option>
          {members.map((m) => (
            <option key={m.user_id} value={m.user_id}>
              {m.display_name}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={adding || !title.trim()}
          className="mt-3.5 w-full sm:w-auto rounded-lg bg-amber px-5 py-2.5 text-sm font-medium text-on-amber transition hover:opacity-90 disabled:opacity-50 cursor-pointer shadow-xs active:scale-95"
        >
          {adding ? "追加中…" : `${kind === "packing" ? "持ち物" : "ToDo"}を追加`}
        </button>
      </form>
    </div>
  );
}
