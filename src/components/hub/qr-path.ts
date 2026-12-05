// The QR code behind hub-qr.tsx, as one SVG path (kept apart from the
// component so it can be tested without JSX).

import qrcode from "qrcode-generator";

/** One SVG path of the code's dark modules, with a quiet zone of `margin`. */
export function qrPath(text: string, margin = 2): { size: number; d: string } {
  // "M" recovers from about 15% damage: enough for a screen, small enough
  // that a long handle still makes a code a phone reads from across a desk.
  const code = qrcode(0, "M");
  code.addData(text);
  code.make();
  const count = code.getModuleCount();
  let d = "";
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (code.isDark(row, col)) {
        d += `M${col + margin} ${row + margin}h1v1h-1z`;
      }
    }
  }
  return { size: count + margin * 2, d };
}
