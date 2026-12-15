import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * クライアントでマウント済みかどうかを返す。
 * サーバー描画時は false、ブラウザではハイドレーション後に true。
 * createPortal など document が必要な描画の前に使う(useEffect + setState の代わり)。
 */
export function useMounted(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  );
}
