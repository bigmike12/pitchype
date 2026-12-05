// "View on your phone" on a hub page seen on a desktop (design
// docs/superpowers/specs/2026-12-05-hub-bold-restyle-design.md): a QR code
// of the page's plain address in a white card at the left of the window.
// Drawn on the server, so the cached page carries it and the visitor
// downloads no QR code library. Dark on white whatever the theme, so every
// phone camera can read it. Only on wide screens; never printed.

import { qrPath } from "./qr-path";

export function HubQr({ url }: { url: string }) {
  const { size, d } = qrPath(url);
  return (
    <aside
      aria-label="View on your phone"
      className="fixed top-1/2 left-6 z-10 hidden w-48 -translate-y-1/2 rounded-card bg-white p-4 text-center text-ink shadow-pop lg:block xl:left-10 xl:w-52 print:hidden"
    >
      <svg
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={`QR code for ${url}`}
        shapeRendering="crispEdges"
        className="aspect-square w-full"
      >
        <rect width={size} height={size} className="fill-white" />
        <path d={d} className="fill-ink" />
      </svg>
      <p className="mt-3 text-sm font-semibold">View on your phone</p>
      <p className="mt-1 text-xs text-muted">
        Scan with your camera to open this page.
      </p>
    </aside>
  );
}
