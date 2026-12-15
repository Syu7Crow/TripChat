"use client";

/**
 * アプリ全体のテーマ(外観設定)を、画面に反映・保存・復元する。
 *
 * - 保存先は、この端末のブラウザ(localStorage)だけ。ユーザーごと・旅行ごとにキーを分ける。
 *   DB・Supabase には何も書かない(ここでは、ログイン中のユーザーIDを読むだけ)。
 * - 旅行画面(/trips/<id>)では、その旅行のテーマがあればそれを、なければアプリ全体のテーマを使う。
 * - 画面への反映は <html> の属性とCSS変数。初回表示のちらつきは、<head> のスクリプト
 *   (lib/themeBootScript.ts)が先に防いでいるので、ここでは「ずれていたら合わせる」役。
 * - localStorage の値は useSyncExternalStore で読む(サーバーとクライアントの描画を食い違わせず、
 *   effect の中で setState をしないため)。別のタブでの変更(storage イベント)も反映する。
 * - 保存に失敗しても(容量・プライベートモードなど)、今回の表示には適用する。
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { useSupabaseUser } from "@/lib/supabase/useUser";
import {
  appThemeStorageKey,
  parseStoredThemeSettings,
  removeAppThemeSettings,
  removeTripThemeSettings,
  resolveEffectiveTheme,
  saveAppThemeSettings,
  saveLastUserId,
  saveTripThemeSettings,
  serializeThemeSettings,
  toTripId,
  toUserId,
  tripThemeStorageKey,
  type EffectiveTheme,
  type ThemeSaveResult,
  type ThemeSettings,
  type TripId,
  type UserId,
} from "@/lib/appTheme";
import { applyResolvedTheme } from "@/lib/themeDom";

/* ---------------- localStorage を読む小さなストア ---------------- */

const listeners = new Set<() => void>();
/** 保存に失敗した値(今回の表示にだけ使う)。保存に成功したら捨てる。null は「削除した」 */
const unsavedValues = new Map<string, string | null>();

function emitChange(): void {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // 別のタブで保存が変わったとき。保存に失敗して持っている値は古くなるので捨てる
  const onStorage = (event: StorageEvent) => {
    if (event.key === null) unsavedValues.clear();
    else unsavedValues.delete(event.key);
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function readRaw(key: string | null): string | null {
  if (!key) return null;
  if (unsavedValues.has(key)) return unsavedValues.get(key) ?? null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

const getServerNull = (): null => null;
const noopSubscribe = (): (() => void) => () => {};
const getTrue = (): boolean => true;
const getFalse = (): boolean => false;

/** 描画の前(ちらつかない)に適用したいが、サーバー側では useLayoutEffect を使わない */
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/* ---------------- コンテキスト ---------------- */

export type ThemeContextValue = {
  /** 読み込みが終わった(ログイン状態の確認も済んだ)。終わるまで、選択状態を出さない */
  ready: boolean;
  /** ログイン中(ゲスト含む)のユーザー。null のあいだは保存できない */
  userId: UserId | null;
  /** 表示中の旅行(旅行画面以外は null) */
  activeTripId: TripId | null;
  /** この端末に保存されたアプリ全体のテーマ(未保存は null) */
  savedApp: ThemeSettings | null;
  /** この端末に保存された、表示中の旅行のテーマ(未保存は null =アプリ全体に合わせる) */
  savedTrip: ThemeSettings | null;
  /** 実際に使っているテーマ */
  effective: EffectiveTheme;
  saveApp: (settings: ThemeSettings) => ThemeSaveResult;
  /** アプリ全体のテーマを初期値(Natural)に戻す */
  resetApp: () => ThemeSaveResult;
  saveTrip: (tripId: string, settings: ThemeSettings) => ThemeSaveResult;
  /** 旅行のテーマを消して、アプリ全体のテーマに合わせる */
  clearTrip: (tripId: string) => ThemeSaveResult;
};

const UNAVAILABLE: ThemeSaveResult = { ok: false, reason: "unavailable" };

const DEFAULT_CONTEXT: ThemeContextValue = {
  ready: false,
  userId: null,
  activeTripId: null,
  savedApp: null,
  savedTrip: null,
  effective: resolveEffectiveTheme(null, null),
  saveApp: () => UNAVAILABLE,
  resetApp: () => UNAVAILABLE,
  saveTrip: () => UNAVAILABLE,
  clearTrip: () => UNAVAILABLE,
};

const ThemeContext = createContext<ThemeContextValue>(DEFAULT_CONTEXT);

export function useAppTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

/* ---------------- プロバイダ ---------------- */

export default function ThemeProvider({ children }: { children: ReactNode }) {
  // セッションが無いときに匿名ログインを作らない(ログイン画面などで勝手にユーザーを増やさない)
  const { userId: rawUserId, ready: authReady } = useSupabaseUser({ autoAnonymous: false });
  const pathname = usePathname();
  const mounted = useSyncExternalStore(noopSubscribe, getTrue, getFalse);

  const userId = useMemo(() => toUserId(rawUserId), [rawUserId]);
  const activeTripId = useMemo(
    () => toTripId(/^\/trips\/([^/]+)\/?$/.exec(pathname ?? "")?.[1]),
    [pathname]
  );

  const appKey = userId ? appThemeStorageKey(userId) : null;
  const tripKey = userId && activeTripId ? tripThemeStorageKey(userId, activeTripId) : null;
  const getAppSnapshot = useCallback(() => readRaw(appKey), [appKey]);
  const getTripSnapshot = useCallback(() => readRaw(tripKey), [tripKey]);
  const appRaw = useSyncExternalStore(subscribe, getAppSnapshot, getServerNull);
  const tripRaw = useSyncExternalStore(subscribe, getTripSnapshot, getServerNull);

  const savedApp = useMemo(() => parseStoredThemeSettings(appRaw), [appRaw]);
  const savedTrip = useMemo(() => parseStoredThemeSettings(tripRaw), [tripRaw]);
  const effective = useMemo(() => resolveEffectiveTheme(savedApp, savedTrip), [savedApp, savedTrip]);

  // ユーザーが分かってから反映する。分かる前(ログイン画面など)は、<head> のスクリプトが
  // 適用したテーマ(この端末で最後に使ったユーザーのもの)をそのままにする
  const shouldApply = mounted && userId !== null;
  useIsomorphicLayoutEffect(() => {
    if (shouldApply) applyResolvedTheme(effective.resolved);
  }, [shouldApply, effective]);

  // 初回表示のスクリプトが使えるよう、この端末で最後にテーマを読んだユーザーを覚えておく
  useEffect(() => {
    if (userId) saveLastUserId(userId);
  }, [userId]);

  const commit = useCallback((key: string, result: ThemeSaveResult, unsaved: string | null) => {
    if (result.ok) unsavedValues.delete(key);
    else if (result.reason !== "invalid") unsavedValues.set(key, unsaved); // 保存できなくても今回は反映する
    emitChange();
    return result;
  }, []);

  const saveApp = useCallback(
    (settings: ThemeSettings): ThemeSaveResult => {
      if (!userId) return UNAVAILABLE;
      return commit(
        appThemeStorageKey(userId),
        saveAppThemeSettings(userId, settings),
        serializeThemeSettings(settings)
      );
    },
    [userId, commit]
  );

  const resetApp = useCallback((): ThemeSaveResult => {
    if (!userId) return UNAVAILABLE;
    return commit(appThemeStorageKey(userId), removeAppThemeSettings(userId), null);
  }, [userId, commit]);

  const saveTrip = useCallback(
    (tripId: string, settings: ThemeSettings): ThemeSaveResult => {
      const trip = toTripId(tripId);
      if (!userId || !trip) return UNAVAILABLE;
      return commit(
        tripThemeStorageKey(userId, trip),
        saveTripThemeSettings(userId, trip, settings),
        serializeThemeSettings(settings)
      );
    },
    [userId, commit]
  );

  const clearTrip = useCallback(
    (tripId: string): ThemeSaveResult => {
      const trip = toTripId(tripId);
      if (!userId || !trip) return UNAVAILABLE;
      return commit(tripThemeStorageKey(userId, trip), removeTripThemeSettings(userId, trip), null);
    },
    [userId, commit]
  );

  const value = useMemo<ThemeContextValue>(
    () => ({
      ready: mounted && authReady,
      userId,
      activeTripId,
      savedApp,
      savedTrip,
      effective,
      saveApp,
      resetApp,
      saveTrip,
      clearTrip,
    }),
    [mounted, authReady, userId, activeTripId, savedApp, savedTrip, effective, saveApp, resetApp, saveTrip, clearTrip]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
