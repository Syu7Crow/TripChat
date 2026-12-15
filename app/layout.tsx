import type { Metadata, Viewport } from "next";
import "./globals.css";
import "leaflet/dist/leaflet.css";
import ThemeProvider from "@/components/theme/ThemeProvider";
import { THEME_BOOT_SCRIPT } from "@/lib/themeBootScript";

export const metadata: Metadata = {
  title: "Tripchat",
  description: "旅行の計画をこれひとつで完結する旅のしおり",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#17222c",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // suppressHydrationWarning: <head> のスクリプトが、描画前に <html> へ data-theme などを付けるため
    <html lang="ja" suppressHydrationWarning>
      <head>
        {/* 初回表示のちらつき防止: ページが描かれる前に、保存済みのテーマを <html> に付ける(lib/themeBootScript.ts) */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        {/* next/font/googleはこのバージョンだと日本語サブセットに対応していないため、
            Google FontsのCSSを直接読み込む(ブラウザが必要な文字だけ自動で取得する) */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        {/* eslint-disable-next-line @next/next/no-page-custom-font -- App RouterのRoot Layoutでの意図的な使用 */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Shippori+Mincho:wght@600;700&family=Zen+Kaku+Gothic+New:wght@400;500;700&display=swap"
        />
      </head>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
