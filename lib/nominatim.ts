/** Nominatim利用規約(1秒1リクエスト)をサーバープロセス全体で共有して守る */
let nextSlot = 0;

/** 送信してよい時刻を予約する。deadline に間に合わなければ予約せず null */
export function reserveNominatimSlot(deadline = Infinity): number | null {
  const slot = Math.max(Date.now(), nextSlot);
  if (slot + 1000 > deadline) return null;
  nextSlot = slot + 1100;
  return slot;
}

export const waitUntil = (at: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, at - Date.now())));
