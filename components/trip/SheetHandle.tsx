/** ボトムシート上部に固定するドラッグハンドル(スマホのみ)。シート側はスマホで pt-0 にする */
export default function SheetHandle() {
  return (
    <div data-sheet-handle aria-hidden="true" className="sticky top-0 z-20 flex h-8 shrink-0 touch-none select-none items-center justify-center bg-paper sm:hidden">
      <div className="h-1.5 w-12 rounded-full bg-ink/30" />
    </div>
  );
}
