import type { Sign } from "./kit";

/**
 * Letters every sign into one picture. The browser shapes whole Arabic strings,
 * so letters join correctly and nothing is ever mirrored.
 */

const WIDTH = 2048;
const HEIGHT = 1024;
const FONT = '"Segoe UI", "Geeza Pro", "Noto Naskh Arabic", "Noto Sans Arabic", Tahoma, Arial, sans-serif';

export interface SignSheet {
  canvas: HTMLCanvasElement;
  /** Left, bottom, right, top of each sign, 0..1 with the origin at the bottom left. */
  areas: [number, number, number, number][];
}

export function drawSigns(signs: readonly Sign[]): SignSheet | null {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const pen = canvas.getContext("2d");
  if (!pen) return null;
  const areas: SignSheet["areas"] = [];
  let [x, y, row] = [0, 0, 0];
  for (const sign of signs) {
    const [a, b, , d] = sign.corners;
    const wide = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const tall = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const h = tall > 0.5 ? 150 : 96;
    const w = Math.min(1000, Math.round((h * wide) / tall));
    if (x + w > WIDTH) [x, y, row] = [0, y + row + 4, 0];
    row = Math.max(row, h);
    pen.save();
    pen.beginPath();
    pen.rect(x, y, w, h);
    pen.clip();
    pen.fillStyle = sign.paper;
    pen.fillRect(x, y, w, h);
    pen.strokeStyle = sign.ink;
    pen.globalAlpha = 0.55;
    pen.lineWidth = h * 0.03;
    pen.strokeRect(x + h * 0.06, y + h * 0.06, w - h * 0.12, h * 0.88);
    pen.globalAlpha = 1;
    pen.direction = "rtl";
    pen.textAlign = "center";
    pen.textBaseline = "alphabetic";
    let size = h * 0.66;
    pen.font = `700 ${size}px ${FONT}`;
    const space = w - h * 0.4;
    const measured = pen.measureText(sign.text).width;
    if (measured > space) {
      size *= space / measured;
      pen.font = `700 ${size}px ${FONT}`;
    }
    const box = pen.measureText(sign.text);
    const middle = (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2;
    pen.fillStyle = sign.ink;
    pen.fillText(sign.text, x + w / 2, y + h / 2 + middle);
    pen.restore();
    areas.push([(x + 1) / WIDTH, 1 - (y + h - 1) / HEIGHT, (x + w - 1) / WIDTH, 1 - (y + 1) / HEIGHT]);
    x += w + 4;
  }
  return { canvas, areas };
}
