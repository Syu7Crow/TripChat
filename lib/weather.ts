/**
 * 気象庁(JMA)公開天気予報データの型定義と表示用ユーティリティ。
 */

export type JmaOfficeOption = {
  code: string;
  name: string;
};

export type DailyForecast = {
  /** YYYY-MM-DD */
  date: string;
  weatherCode: string;
  weatherText: string | null;
  tempMin: number | null;
  tempMax: number | null;
  /** 最大降水確率(%) */
  popMax: number | null;
};

export type WeatherForecastResponse = {
  officeCode: string;
  officeName: string;
  areaName: string;
  reportDatetime: string;
  forecasts: DailyForecast[];
};

/**
 * 気象庁 area.json (offices) に実在する58地域のコード・名称一覧
 */
export const JMA_OFFICES: JmaOfficeOption[] = [
  { code: "016000", name: "北海道（札幌・石狩）" },
  { code: "017000", name: "北海道（函館・渡島）" },
  { code: "012000", name: "北海道（旭川・上川）" },
  { code: "015000", name: "北海道（室蘭・胆振）" },
  { code: "014030", name: "北海道（帯広・十勝）" },
  { code: "014100", name: "北海道（釧路・根室）" },
  { code: "013000", name: "北海道（網走・北見）" },
  { code: "011000", name: "北海道（稚内・宗谷）" },
  { code: "020000", name: "青森県" },
  { code: "030000", name: "岩手県" },
  { code: "040000", name: "宮城県" },
  { code: "050000", name: "秋田県" },
  { code: "060000", name: "山形県" },
  { code: "070000", name: "福島県" },
  { code: "080000", name: "茨城県" },
  { code: "090000", name: "栃木県" },
  { code: "100000", name: "群馬県" },
  { code: "110000", name: "埼玉県" },
  { code: "120000", name: "千葉県" },
  { code: "130000", name: "東京都" },
  { code: "140000", name: "神奈川県" },
  { code: "150000", name: "新潟県" },
  { code: "160000", name: "富山県" },
  { code: "170000", name: "石川県" },
  { code: "180000", name: "福井県" },
  { code: "190000", name: "山梨県" },
  { code: "200000", name: "長野県" },
  { code: "210000", name: "岐阜県" },
  { code: "220000", name: "静岡県" },
  { code: "230000", name: "愛知県" },
  { code: "240000", name: "三重県" },
  { code: "250000", name: "滋賀県" },
  { code: "260000", name: "京都府" },
  { code: "270000", name: "大阪府" },
  { code: "280000", name: "兵庫県" },
  { code: "290000", name: "奈良県" },
  { code: "300000", name: "和歌山県" },
  { code: "310000", name: "鳥取県" },
  { code: "320000", name: "島根県" },
  { code: "330000", name: "岡山県" },
  { code: "340000", name: "広島県" },
  { code: "350000", name: "山口県" },
  { code: "360000", name: "徳島県" },
  { code: "370000", name: "香川県" },
  { code: "380000", name: "愛媛県" },
  { code: "390000", name: "高知県" },
  { code: "400000", name: "福岡県" },
  { code: "410000", name: "佐賀県" },
  { code: "420000", name: "長崎県" },
  { code: "430000", name: "熊本県" },
  { code: "440000", name: "大分県" },
  { code: "450000", name: "宮崎県" },
  { code: "460100", name: "鹿児島県" },
  { code: "460040", name: "鹿児島県（奄美）" },
  { code: "471000", name: "沖縄本島地方" },
  { code: "472000", name: "沖縄（大東島）" },
  { code: "473000", name: "沖縄（宮古島）" },
  { code: "474000", name: "沖縄（八重山）" },
];

/** 気象庁の天気コード(100/200/300/400番台)から絵文字と簡易ラベルを返す */
export function describeWeatherCode(code: string): { icon: string; label: string } {
  const num = Number.parseInt(code, 10);
  if (Number.isNaN(num)) return { icon: "🌤️", label: "予報" };
  if (num >= 100 && num < 200) {
    if (num === 100 || num === 130 || num === 131) return { icon: "☀️", label: "晴れ" };
    if (num >= 110 && num < 120) return { icon: "🌤️", label: "晴れのち曇" };
    return { icon: "🌤️", label: "晴れ" };
  }
  if (num >= 200 && num < 300) {
    if (num === 200) return { icon: "☁️", label: "くもり" };
    if (num >= 201 && num <= 209) return { icon: "⛅", label: "くもり時々晴" };
    if (num >= 210 && num < 220) return { icon: "🌦️", label: "くもり時々雨" };
    return { icon: "☁️", label: "くもり" };
  }
  if (num >= 300 && num < 400) {
    if (num >= 340 || num === 303 || num === 304) return { icon: "🌨️", label: "雨か雪" };
    return { icon: "🌧️", label: "雨" };
  }
  if (num >= 400 && num < 500) {
    return { icon: "❄️", label: "雪" };
  }
  return { icon: "🌤️", label: "天気" };
}
