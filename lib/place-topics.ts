/** 検索の種類ごとの OpenStreetMap タグ定義 */
import type { PlaceCategory } from "./overpass";

type TopicDef = {
  label: string;
  category: PlaceCategory;
  /** キーワードからの判定(定義順に評価する) */
  match?: RegExp;
  /** Overpass のタグ条件(いずれかに一致) */
  filters: string[];
  /** Overpass が使えないときの Nominatim の検索語と、採用する type */
  keywords: string[];
  types: string[];
};

const eat = `["amenity"~"^(restaurant|fast_food|food_court)$"]`;
const food = (label: string, cuisine: string, name: string, match: RegExp): TopicDef => ({
  label,
  category: "restaurant",
  match,
  filters: [`${eat}["cuisine"~"${cuisine}"]`, `${eat}["name"~"${name}"]`],
  keywords: [label],
  types: ["restaurant", "fast_food"],
});
const stay = `["tourism"~"^(hotel|guest_house|japanese_inn|hostel|motel)$"]`;
const STAY_TYPES = ["hotel", "guest_house", "japanese_inn", "hostel", "motel"];

export const TOPICS = {
  cafe: { label: "カフェ", category: "cafe", match: /カフェ|喫茶|コーヒー|珈琲|お茶|cafe/i,
    filters: [`["amenity"~"^(cafe|tea_room)$"]`], keywords: ["カフェ", "喫茶店"], types: ["cafe", "tea_room", "coffee_shop"] },
  onsen: { label: "温泉・銭湯", category: "onsen", match: /温泉|銭湯|サウナ|風呂|日帰り湯|\bspa\b|onsen/i,
    filters: [`["amenity"="public_bath"]`, `["natural"="hot_spring"]`, `["bath:type"="onsen"]`, `["leisure"="sauna"]`],
    keywords: ["温泉", "銭湯"], types: ["public_bath", "hot_spring", "sauna", "spa"] },
  hotel: { label: "ホテル・旅館", category: "hotel", match: /ホテル|旅館|民宿|ペンション|宿|泊まる|宿泊|hotel|ryokan/i,
    filters: [stay], keywords: ["ホテル", "旅館"], types: STAY_TYPES },
  convenience: { label: "コンビニ", category: "convenience", match: /コンビニ|ローソン|セブン|ファミマ|ファミリーマート/,
    filters: [`["shop"="convenience"]`], keywords: ["コンビニ"], types: ["convenience"] },
  ramen: food("ラーメン", "ramen", "ラーメン|らーめん|拉麺", /ラーメン|らーめん|拉麺/),
  udon: food("うどん", "udon", "うどん", /うどん/),
  soba: food("そば", "soba", "そば|蕎麦", /そば屋|蕎麦|^そば$/),
  sushi: food("寿司", "sushi", "寿司|鮨|すし", /寿司|鮨|すし/),
  yakiniku: food("焼肉", "yakiniku|barbecue", "焼肉|焼き肉", /焼肉|焼き肉/),
  izakaya: { label: "居酒屋", category: "restaurant", match: /居酒屋/,
    filters: [`["amenity"~"^(bar|pub|restaurant)$"]["cuisine"~"izakaya"]`, `["amenity"~"^(bar|pub|restaurant)$"]["name"~"居酒屋|酒場"]`, `["amenity"="pub"]`],
    keywords: ["居酒屋"], types: ["pub", "bar", "restaurant"] },
  restaurant: { label: "グルメ", category: "restaurant", match: /レストラン|グルメ|ご飯|ごはん|食事|ランチ|ディナー|飲食|定食/,
    filters: [eat], keywords: ["レストラン", "食堂"], types: ["restaurant", "fast_food", "food_court"] },
  shrine: { label: "神社", category: "sightseeing", match: /神社/,
    filters: [`["amenity"="place_of_worship"]["religion"="shinto"]`], keywords: ["神社"], types: ["place_of_worship"] },
  temple: { label: "寺院", category: "sightseeing", match: /寺/,
    filters: [`["amenity"="place_of_worship"]["religion"="buddhist"]`], keywords: ["寺"], types: ["place_of_worship"] },
  aquarium: { label: "水族館", category: "sightseeing", match: /水族館/,
    filters: [`["tourism"="aquarium"]`], keywords: ["水族館"], types: ["aquarium"] },
  zoo: { label: "動物園", category: "sightseeing", match: /動物園/,
    filters: [`["tourism"="zoo"]`], keywords: ["動物園"], types: ["zoo"] },
  art_museum: { label: "美術館", category: "sightseeing", match: /美術館|ギャラリー/,
    filters: [`["tourism"="gallery"]`, `["tourism"="museum"]["museum"="art"]`, `["tourism"="museum"]["name"~"美術館"]`],
    keywords: ["美術館"], types: ["gallery", "museum", "arts_centre"] },
  museum: { label: "博物館", category: "sightseeing", match: /博物館|資料館/,
    filters: [`["tourism"="museum"]`], keywords: ["博物館"], types: ["museum"] },
  castle: { label: "城", category: "sightseeing", match: /城跡|お城|城$/,
    filters: [`["historic"="castle"]`], keywords: ["城"], types: ["castle"] },
  park: { label: "公園", category: "sightseeing", match: /公園/,
    filters: [`["leisure"="park"]`], keywords: ["公園"], types: ["park"] },
  sightseeing: { label: "観光名所", category: "sightseeing", match: /観光|名所|スポット/,
    filters: [`["tourism"~"^(attraction|museum|viewpoint|gallery|aquarium|zoo|theme_park)$"]`, `["historic"~"^(castle|monument|memorial|ruins)$"]`],
    keywords: ["観光", "名所"], types: ["attraction", "museum", "gallery", "viewpoint", "aquarium", "zoo", "theme_park", "castle", "monument", "memorial"] },
  all: { label: "おすすめ", category: "all",
    filters: [`["tourism"~"^(attraction|museum|viewpoint)$"]`, `["amenity"~"^(cafe|restaurant)$"]`, `["leisure"="park"]`],
    keywords: ["観光", "カフェ"], types: ["attraction", "museum", "viewpoint", "cafe", "restaurant", "park"] },
} satisfies Record<string, TopicDef>;

export type Topic = keyof typeof TOPICS;

export const isTopic = (v: unknown): v is Topic => typeof v === "string" && Object.hasOwn(TOPICS, v);

export function topicOfKeyword(keyword: string): Topic | null {
  const found = (Object.entries(TOPICS) as [Topic, TopicDef][]).find(([, d]) => d.match?.test(keyword));
  return found?.[0] ?? null;
}
