/** OSMのタグから「何の店か」を日本語にする。登録されていない内容は足さない */
const KINDS: Record<string, string> = {
  cafe: "カフェ", tea_room: "喫茶・茶房", coffee_shop: "コーヒー店", restaurant: "飲食店", fast_food: "ファストフード",
  food_court: "フードコート", bar: "バー", pub: "居酒屋・パブ", public_bath: "銭湯・入浴施設", hot_spring: "温泉",
  sauna: "サウナ", hotel: "ホテル", guest_house: "ゲストハウス・民宿", japanese_inn: "旅館", hostel: "ホステル",
  motel: "モーテル", attraction: "観光名所", museum: "博物館・資料館", gallery: "ギャラリー", viewpoint: "展望地",
  aquarium: "水族館", zoo: "動物園", theme_park: "テーマパーク", castle: "城・城跡", monument: "記念碑",
  memorial: "記念碑", ruins: "遺跡", park: "公園", convenience: "コンビニ",
};
const CUISINES: Record<string, string> = {
  japanese: "和食", ramen: "ラーメン", udon: "うどん", soba: "そば", noodle: "麺類", sushi: "寿司", curry: "カレー",
  italian: "イタリアン", french: "フレンチ", chinese: "中華", korean: "韓国料理", indian: "インド料理", thai: "タイ料理",
  pizza: "ピザ", burger: "ハンバーガー", yakiniku: "焼肉", barbecue: "焼肉・BBQ", izakaya: "居酒屋", seafood: "海鮮",
  tempura: "天ぷら", tonkatsu: "とんかつ", okonomiyaki: "お好み焼き", steak_house: "ステーキ", coffee_shop: "コーヒー",
  cake: "ケーキ", dessert: "デザート", bakery: "パン", donut: "ドーナツ", ice_cream: "アイス", sandwich: "サンドイッチ",
  chicken: "鶏料理", regional: "郷土料理",
};

export function describePlace(tags: Record<string, string>): string | undefined {
  const religion = tags.religion === "shinto" ? "神社" : tags.religion === "buddhist" ? "寺院" : undefined;
  const kind = religion ?? [tags.amenity, tags.tourism, tags.historic, tags.natural, tags.leisure, tags.shop]
    .map((v) => KINDS[v ?? ""])
    .find(Boolean);
  const cuisine = (tags.cuisine ?? "").split(";").map((v) => CUISINES[v.trim()]).filter(Boolean).slice(0, 3).join("・");
  if (!kind) return cuisine || undefined;
  return cuisine ? `${kind}（${cuisine}）` : kind;
}
