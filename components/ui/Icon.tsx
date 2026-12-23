import type { ReactElement } from "react";

/**
 * 画面で使う線画アイコン(絵文字の代わり)。外部ライブラリは使わず、必要な分だけをここに持つ。
 * 色は親の文字色(currentColor)に従う。装飾なので読み上げ対象にはしない。
 */
export type IconName =
  | "pin"
  | "calendar"
  | "pencil"
  | "trash"
  | "close"
  | "search"
  | "map"
  | "target"
  | "star"
  | "camera"
  | "alert"
  | "cloud"
  | "users"
  | "user"
  | "palette"
  | "shield"
  | "walk"
  | "train"
  | "bus"
  | "taxi"
  | "car"
  | "plane"
  | "ferry"
  | "chevronUp"
  | "chevronDown"
  | "loader";

const PATHS: Record<IconName, ReactElement> = {
  pin: (
    <>
      <path d="M12 21s-7-6.2-7-11a7 7 0 1114 0c0 4.8-7 11-7 11z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </>
  ),
  pencil: <path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="M20 20l-4.2-4.2" />
    </>
  ),
  map: <path d="M9 4L3 6.5v13L9 17l6 3 6-2.5v-13L15 7 9 4zM9 4v13M15 7v13" />,
  target: (
    <>
      <circle cx="12" cy="12" r="7" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </>
  ),
  star: <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 17l-5.2 2.7 1-5.9L3.5 9.7l5.9-.8L12 3.5z" />,
  camera: (
    <>
      <path d="M4 8h3l1.5-2h7L17 8h3v11H4z" />
      <circle cx="12" cy="13" r="3.5" />
    </>
  ),
  alert: <path d="M12 4l9 16H3L12 4zM12 10v4M12 17.5v.01" />,
  cloud: <path d="M7 18a4 4 0 010-8 5 5 0 019.6-1A4.5 4.5 0 0117 18H7z" />,
  users: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 19c0-3.3 2.7-5 6-5s6 1.7 6 5M16 5.5a3 3 0 010 5.5M18 14.5c1.8.6 3 2 3 4.5" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20c0-3.9 3.1-6 7-6s7 2.1 7 6" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3a9 9 0 100 18c1.4 0 2-1 2-2 0-1.3-1-1.7-1-3 0-1 .8-2 2-2h2.5A3.5 3.5 0 0021 10.5C21 6.4 17 3 12 3z" />
      <circle cx="7.5" cy="11" r="0.8" />
      <circle cx="10" cy="7" r="0.8" />
      <circle cx="15" cy="7.5" r="0.8" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z" />
      <path d="M9 12l2.2 2.2L15 10" />
    </>
  ),
  walk: (
    <>
      <circle cx="13" cy="4.5" r="1.8" />
      <path d="M12 8.5l-3 2.5-1 3M12 8.5l3 3.5 2.5.5M12 8.5l-.5 5 3 2.5 1 4.5M11.5 13.5l-2.5 3-1.5 4" />
    </>
  ),
  train: (
    <path d="M8 3h8a2 2 0 012 2v11a2 2 0 01-2 2H8a2 2 0 01-2-2V5a2 2 0 012-2zM8 7h8M8 11h8M9 18l-2 3M15 18l2 3" />
  ),
  bus: (
    <>
      <rect x="4" y="4" width="16" height="13" rx="2" />
      <path d="M4 11h16M7 17v2.5M17 17v2.5" />
      <circle cx="8" cy="14" r="0.8" />
      <circle cx="16" cy="14" r="0.8" />
    </>
  ),
  car: (
    <>
      <path d="M5 16l1.5-5a2 2 0 011.9-1.4h7.2a2 2 0 011.9 1.4L19 16" />
      <rect x="3.5" y="16" width="17" height="3.5" rx="1" />
      <circle cx="7.5" cy="17.75" r="0.7" />
      <circle cx="16.5" cy="17.75" r="0.7" />
    </>
  ),
  taxi: (
    <>
      <path d="M5 16l1.5-5a2 2 0 011.9-1.4h7.2a2 2 0 011.9 1.4L19 16" />
      <rect x="3.5" y="16" width="17" height="3.5" rx="1" />
      <circle cx="7.5" cy="17.75" r="0.7" />
      <circle cx="16.5" cy="17.75" r="0.7" />
      <path d="M10 9.6V7.5h4v2.1" />
    </>
  ),
  plane: (
    <path d="M12 3c1 0 1.5 1 1.5 2v5l7 4v2l-7-2v4l2 1.5V21l-3.5-1-3.5 1v-1.5l2-1.5v-4l-7 2v-2l7-4V5c0-1 .5-2 1.5-2z" />
  ),
  ferry: (
    <>
      <path d="M3 16l1.5 3.5h15L21 16H3z" />
      <path d="M6 16v-4h12v4M9 12V8h6v4M12 5v3" />
    </>
  ),
  chevronUp: <path d="M6 15l6-6 6 6" />,
  chevronDown: <path d="M6 9l6 6 6-6" />,
  loader: <path d="M12 3a9 9 0 019 9" />,
};

export default function Icon({ name, className = "h-4 w-4" }: { name: IconName; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {PATHS[name]}
    </svg>
  );
}
