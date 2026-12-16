/**
 * 移動手段。"driving" は以前の「車」(タクシー/自家用車を距離で自動切替)で、
 * 既存データとの互換のために残している。新規では taxi / rental / car を使う。
 */
export type TravelMode =
  | "walking"
  | "bus"
  | "transit"
  | "taxi"
  | "rental"
  | "car"
  | "driving"
  | "airplane"
  | "ferry";

export type TimelineItem = {
  id: string;
  trip_id: string;
  day_number: number;
  position: number;
  start_time: string | null;
  end_time: string | null;
  title: string;
  note: string | null;
  spot_id: string | null;
  lat: number | null;
  lng: number | null;
  travel_mode: TravelMode | null;
  /** 利用者が入力した場所の文字(住所・スポット名)。位置(lat/lng)とは別に、表示用として保存する */
  location_text: string | null;
};

/** timeline_items を読むときの列(列を足したらここだけ直せばよい) */
export const TIMELINE_ITEM_COLUMNS =
  "id, trip_id, day_number, position, start_time, end_time, title, note, spot_id, lat, lng, travel_mode, location_text";

export type SpotStatus = "candidate" | "adopted" | "rejected";

export type SpotCategory =
  | "sightseeing"
  | "food"
  | "lodging"
  | "other";

export type SpotPreference = "must" | "want" | "either";

export type Spot = {
  id: string;
  trip_id: string;
  title: string;
  url: string | null;
  memo: string | null;
  category: SpotCategory | null;
  lat: number | null;
  lng: number | null;
  status: SpotStatus;
  added_by: string;
  created_at: string;
  updated_at: string;
};

export type SpotPreferenceRecord = {
  spot_id: string;
  user_id: string;
  preference: SpotPreference;
  updated_at: string;
};

export type SpotPoll = {
  id: string;
  trip_id: string;
  status: "active" | "closed";
  started_by: string;
  started_at: string;
  ended_at: string | null;
};

export type SpotPollMember = {
  poll_id: string;
  user_id: string;
};

export type SpotPollVote = {
  poll_id: string;
  spot_id: string;
  user_id: string;
  created_at: string;
};

export type SpotPollSubmission = {
  poll_id: string;
  user_id: string;
  submitted_at: string;
};

export type TripInfo = {
  id: string;
  title: string;
  /** 主な地域(自由入力)。未登録の既存旅行は null */
  region?: string | null;
  start_date: string | null;
  end_date: string | null;
  invite_code: string;
  /** ヘッダーの色(#rrggbb)。null は初期色 */
  header_color?: string | null;
  /** ヘッダーの文字の色(#rrggbb)。null は初期色 */
  header_text_color?: string | null;
};

/** "YYYY-MM-DD" をローカル時刻の日付として読む(new Date(文字列) はUTC扱いで、地域によって1日ずれるため) */
export function parseLocalDate(value: string): Date {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/** Date を "YYYY-MM-DD" にする(ローカル時刻) */
export function toDateString(date: Date): string {
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${mm}-${dd}`;
}

/** 旅行の日程から日数を出す。日付が無ければ、既存の項目や手動追加分から推定する。 */
export function computeDayNumbers(
  trip: TripInfo | null,
  items: TimelineItem[],
  extraDays: number
): number[] {
  if (trip?.start_date && trip?.end_date) {
    const start = parseLocalDate(trip.start_date);
    const end = parseLocalDate(trip.end_date);
    const diffDays =
      Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
    return Array.from({ length: Math.max(diffDays, 1) }, (_, i) => i + 1);
  }

  const maxFromItems = items.reduce((max, item) => Math.max(max, item.day_number), 1);
  const total = Math.max(maxFromItems, extraDays);
  return Array.from({ length: total }, (_, i) => i + 1);
}

const WEEKDAYS_JA = ["日", "月", "火", "水", "木", "金", "土"];

/**
 * 日程ピル・見出し用に、日目と日付を分けて返す。
 * 旅行の開始日が未設定のときは日付(short/long)が null。
 */
export function formatDayParts(
  trip: TripInfo | null,
  dayNumber: number
): { dayLabel: string; short: string | null; long: string | null } {
  const dayLabel = `${dayNumber}日目`;
  if (!trip?.start_date) return { dayLabel, short: null, long: null };
  const date = parseLocalDate(trip.start_date);
  date.setDate(date.getDate() + (dayNumber - 1));
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const w = WEEKDAYS_JA[date.getDay()];
  return { dayLabel, short: `${m}/${d}(${w})`, long: `${m}月${d}日(${w})` };
}

export function formatDayLabel(trip: TripInfo | null, dayNumber: number): string {
  if (trip?.start_date) {
    const date = parseLocalDate(trip.start_date);
    date.setDate(date.getDate() + (dayNumber - 1));
    return `${dayNumber}日目 (${date.getMonth() + 1}/${date.getDate()})`;
  }
  return `${dayNumber}日目`;
}


/** 今日の日付を "YYYY-MM-DD"(端末のローカル時刻)で返す。日付の比較は文字列のまま行い、UTC変換によるずれを避ける */
export function todayString(now: Date = new Date()): string {
  return toDateString(now);
}

/**
 * 過去の旅行か。終了日が「今日より前」のときだけ true。
 * 開始日だけでは判定しない。終了日が無い旅行は日程未定として通常の旅行に含める。
 */
export function isPastTrip(trip: { end_date: string | null }, today: string = todayString()): boolean {
  if (!trip.end_date) return false;
  return trip.end_date.slice(0, 10) < today;
}

/** 日程の表示用(例: 8/10 〜 8/14)。開始日が無ければ「日程未定」 */
export function formatDateRange(start: string | null, end: string | null): string {
  if (!start) return "日程未定";
  const fmt = (d: string) => {
    const date = parseLocalDate(d);
    return `${date.getMonth() + 1}/${date.getDate()}`;
  };
  if (!end || end === start) return fmt(start);
  return `${fmt(start)} 〜 ${fmt(end)}`;
}

/** 過去の旅行用。年をまたいで見分けられるよう年も付ける(例: 2026/8/10 〜 8/14) */
export function formatPastDateRange(start: string | null, end: string | null): string {
  if (!end) return formatDateRange(start, end);
  const e = parseLocalDate(end);
  const endText = `${e.getFullYear()}/${e.getMonth() + 1}/${e.getDate()}`;
  if (!start || start === end) return endText;
  const s = parseLocalDate(start);
  const startText =
    s.getFullYear() === e.getFullYear()
      ? `${s.getMonth() + 1}/${s.getDate()}`
      : `${s.getFullYear()}/${s.getMonth() + 1}/${s.getDate()}`;
  return `${startText} 〜 ${endText}`;
}

/** 主な地域の入力を整える(前後の空白と、全角スペースだけの入力を除く)。空なら null */
export function normalizeRegion(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").replace(/^[\s\u3000]+|[\s\u3000]+$/g, "");
  return trimmed ? trimmed : null;
}
