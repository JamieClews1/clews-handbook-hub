import { useEffect, useRef, useState } from "react";
import { TbtButton } from "@/components/tbt/TbtButton";
import { strokesLongEnough, strokesToSvg, type Stroke } from "@/lib/tbt/signature";

interface Props {
  onConfirm: (svg: string) => void;
  onCancel?: () => void;
  busy?: boolean;
  confirmLabel?: string;
}

/** Signature box for finger, pen or mouse. Only a button press confirms it. */
export function TbtSignaturePad({ onConfirm, onCancel, busy, confirmLabel = "Confirm signature" }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const drawing = useRef(false);
  const [ready, setReady] = useState(false);

  const paint = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const ratio = window.devicePixelRatio || 1;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineWidth = 2.5; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#15171A";
    for (const s of strokes.current) {
      ctx.beginPath();
      s.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
    }
  };
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const size = () => {
      const rect = canvas.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      canvas.width = rect.width * ratio; canvas.height = rect.height * ratio;
      paint();
    };
    size();
    window.addEventListener("resize", size);
    return () => window.removeEventListener("resize", size);
  }, []);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  return (
    <div className="space-y-3">
      <div className="relative rounded-lg border-2 border-dashed border-tbt-line bg-tbt-panel">
        <canvas
          ref={canvasRef}
          aria-label="Signature box"
          className="block h-40 w-full touch-none"
          onPointerDown={e => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drawing.current = true;
            strokes.current.push([point(e)]);
            paint();
          }}
          onPointerMove={e => {
            if (!drawing.current) return;
            strokes.current[strokes.current.length - 1].push(point(e));
            paint();
          }}
          onPointerUp={() => { drawing.current = false; setReady(strokesLongEnough(strokes.current)); }}
          onPointerCancel={() => { drawing.current = false; }}
        />
        <span className="pointer-events-none absolute bottom-2 left-3 text-[14px] text-tbt-mute">Sign here</span>
      </div>
      <div className="flex flex-wrap justify-between gap-2">
        <div className="flex gap-2">
          <TbtButton variant="secondary" onClick={() => { strokes.current = []; setReady(false); paint(); }}>Clear</TbtButton>
          {onCancel && <TbtButton variant="ghost" onClick={onCancel}>Cancel</TbtButton>}
        </div>
        <TbtButton
          disabled={!ready || busy}
          onClick={() => {
            const rect = canvasRef.current?.getBoundingClientRect();
            if (rect) onConfirm(strokesToSvg(strokes.current, rect.width, rect.height));
          }}
        >
          {confirmLabel}
        </TbtButton>
      </div>
    </div>
  );
}
