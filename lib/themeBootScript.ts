/**
 * 初回表示のちらつきを防ぐスクリプト。
 *
 * app/layout.tsx の <head> に、文字列のまま埋め込む。ページが描かれる前に同期で動き、
 * 保存されたテーマを <html> に付ける。React の読み込みを待たないので、
 * 「ナチュラルが一瞬見えてから切り替わる」ことがない。
 *
 * - ログイン状態はまだ分からないので、この端末で最後にテーマを読み込んだユーザー
 *   (LAST_USER_STORAGE_KEY)の保存値を使う。実際のユーザーが分かったあとは ThemeProvider が合わせ直す。
 * - 旅行画面(/trips/<id>)なら、その旅行のテーマを優先する。
 * - Custom は、保存してある計算済みの色(tokens)をそのまま使う。ただし、すべての値が
 *   `#rrggbb` の形のときだけ適用する(形が違うものは無視して、何もしない)。
 * - 何があっても例外を外に出さない(localStorage が使えない・壊れた値でも、ページは普通に開く)。
 * - ES5 の書き方にしている(古いブラウザでも動かすため)。
 */
import {
  LAST_USER_STORAGE_KEY,
  PRESET_THEMES,
  THEME_SETTINGS_VERSION,
  THEME_STORAGE_PREFIX,
  TOKEN_NAMES,
} from "@/lib/appTheme";

export function buildThemeBootScript(): string {
  const presets: Record<string, { scheme: string; bar: string }> = {};
  for (const preset of Object.values(PRESET_THEMES)) {
    presets[preset.id] = { scheme: preset.scheme, bar: preset.tokens.bar };
  }
  const config = {
    prefix: THEME_STORAGE_PREFIX,
    lastUser: LAST_USER_STORAGE_KEY,
    version: THEME_SETTINGS_VERSION,
    tokens: TOKEN_NAMES,
    presets,
    maxLength: 8192,
  };

  return `(function(){try{
var C=${JSON.stringify(config)};
var d=document.documentElement,ls=window.localStorage;
var ID=/^[A-Za-z0-9_-]{1,64}$/,HEX=/^#[0-9a-f]{6}$/;
var uid=ls.getItem(C.lastUser);
if(!uid||!ID.test(uid))return;
function read(key){
var raw=ls.getItem(key);
if(!raw||raw.length>C.maxLength)return null;
var o=JSON.parse(raw);
return o&&typeof o==="object"&&o.v===C.version?o:null;
}
var s=null;
try{s=read(C.prefix+":u:"+uid);}catch(e){}
var m=/^\\/trips\\/([A-Za-z0-9_-]{1,64})\\/?$/.exec(location.pathname);
if(m){try{var t=read(C.prefix+":u:"+uid+":t:"+m[1]);if(t)s=t;}catch(e){}}
if(!s)return;
var id=s.theme,scheme,bar,i;
if(id==="custom"){
var tk=s.tokens;
if(!tk||typeof tk!=="object"||(s.scheme!=="light"&&s.scheme!=="dark"))return;
for(i=0;i<C.tokens.length;i++){var v=tk[C.tokens[i]];if(typeof v!=="string"||!HEX.test(v))return;}
for(i=0;i<C.tokens.length;i++)d.style.setProperty("--color-"+C.tokens[i],tk[C.tokens[i]]);
scheme=s.scheme;bar=tk.bar;
}else if(typeof id==="string"&&Object.prototype.hasOwnProperty.call(C.presets,id)){
scheme=C.presets[id].scheme;bar=C.presets[id].bar;
}else return;
d.setAttribute("data-theme",id);d.setAttribute("data-scheme",scheme);
var meta=document.querySelector('meta[name="theme-color"]');
if(meta)meta.setAttribute("content",bar);
}catch(e){}})();`;
}

export const THEME_BOOT_SCRIPT = buildThemeBootScript();
