/** Signatures are saved as small SVG drawings. Sign-offs carried over from the old pages are an SVG wrapping the saved picture. */
export type Stroke = { x: number; y: number }[];

export function strokesToSvg(strokes: Stroke[], width: number, height: number): string {
  const d = strokes
    .filter(s => s.length > 0)
    .map(s => s.map((p, i) => `${i === 0 ? "M" : "L"}${Math.round(p.x * 10) / 10} ${Math.round(p.y * 10) / 10}`).join(" ") + (s.length === 1 ? " l0.1 0" : ""))
    .join(" ");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.round(width)} ${Math.round(height)}"><path d="${d}" fill="none" stroke="#15171A" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

/** A signature needs real pen travel, not a single tap. */
export function strokesLongEnough(strokes: Stroke[]): boolean {
  let length = 0;
  for (const s of strokes) for (let i = 1; i < s.length; i++) length += Math.hypot(s[i].x - s[i - 1].x, s[i].y - s[i - 1].y);
  return length >= 40;
}

export function imageToSvg(dataUrl: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100"><image href="${dataUrl}" width="300" height="100" preserveAspectRatio="xMidYMid meet"/></svg>`;
}

export type ParsedSignature =
  | { kind: "paths"; width: number; height: number; strokes: Stroke[] }
  | { kind: "image"; dataUrl: string }
  | { kind: "none" };

export function parseSignature(svg: string | null | undefined): ParsedSignature {
  if (!svg) return { kind: "none" };
  const image = /<image[^>]+href="(data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+)"/.exec(svg);
  if (image) return { kind: "image", dataUrl: image[1] };
  const box = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  const path = /<path d="([^"]*)"/.exec(svg);
  if (!box || !path) return { kind: "none" };
  const strokes: Stroke[] = [];
  for (const part of path[1].split("M").map(s => s.trim()).filter(Boolean)) {
    const points = part.split("L").map(p => p.trim().split(/\s+/).map(Number)).filter(p => p.length >= 2 && p.every(Number.isFinite)).map(([x, y]) => ({ x, y }));
    if (points.length) strokes.push(points);
  }
  return strokes.length ? { kind: "paths", width: Number(box[1]), height: Number(box[2]), strokes } : { kind: "none" };
}

/** Safe to show as an image: only our own two shapes are accepted, never arbitrary markup. */
export function signatureSrc(svg: string | null | undefined): string | null {
  const parsed = parseSignature(svg);
  if (parsed.kind === "image") return parsed.dataUrl;
  if (parsed.kind === "paths") return `data:image/svg+xml;utf8,${encodeURIComponent(strokesToSvg(parsed.strokes, parsed.width, parsed.height))}`;
  return null;
}
