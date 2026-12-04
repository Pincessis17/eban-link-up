import { useEffect, useRef, useState } from "react";

interface SignaturePadProps {
  onCapture: (blob: Blob) => void;
  onCancel?: () => void;
}

export const SignaturePad = ({ onCapture, onCancel }: SignaturePadProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [hasDrawn, setHasDrawn] = useState(false);

  // The canvas's internal drawing buffer must match its actual rendered size,
  // or mouse/touch coordinates (measured in CSS pixels) fall out of sync with
  // canvas coordinates (measured in buffer pixels), so strokes land in the
  // wrong place or get clipped. Sync them on mount and on resize.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Phones fire "resize" when the address bar shows or hides while scrolling. Resizing the buffer
    // wipes the drawing, so only resync when the width really changes, and reset the signature if it does.
    let lastWidth = -1;
    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      if (Math.round(rect.width) === lastWidth) return;
      const hadSize = lastWidth !== -1;
      lastWidth = Math.round(rect.width);
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(rect.width * ratio);
      canvas.height = Math.round(rect.height * ratio);
      const ctx = canvas.getContext("2d");
      ctx?.scale(ratio, ratio);
      if (hadSize) setHasDrawn(false);
    };
    syncSize();
    window.addEventListener("resize", syncSize);
    return () => window.removeEventListener("resize", syncSize);
  }, []);

  const getPos = (e: React.MouseEvent | React.TouchEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const point = "touches" in e ? e.touches[0] : e;
    return { x: point.clientX - rect.left, y: point.clientY - rect.top };
  };

  const start = (e: React.MouseEvent | React.TouchEvent) => {
    drawing.current = true;
    const ctx = canvasRef.current?.getContext("2d");
    const { x, y } = getPos(e);
    ctx?.beginPath();
    ctx?.moveTo(x, y);
  };

  const move = (e: React.MouseEvent | React.TouchEvent) => {
    if (!drawing.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    const { x, y } = getPos(e);
    if (ctx) {
      ctx.lineTo(x, y);
      ctx.strokeStyle = "#2D2926";
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      ctx.stroke();
    }
    setHasDrawn(true);
  };

  const end = () => {
    drawing.current = false;
  };

  const clear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const save = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (blob) onCapture(blob);
    }, "image/png");
  };

  return (
    <div>
      <p id="sig-help" className="font-body text-xs text-muted-foreground mb-2">Sign below with your finger to confirm you have the parcel.</p>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="Signature area"
        aria-describedby="sig-help"
        className="w-full h-40 border border-border rounded-lg bg-background touch-none"
        style={{ touchAction: "none" }}
        onMouseDown={start}
        onMouseMove={move}
        onMouseUp={end}
        onMouseLeave={end}
        onTouchStart={start}
        onTouchMove={move}
        onTouchEnd={end}
      />
      <div className="flex gap-2 mt-3">
        <button
          type="button"
          onClick={clear}
          className="flex-1 border border-border text-foreground font-display text-sm font-semibold min-h-[44px] py-2 rounded-lg hover:bg-secondary transition-colors"
        >
          Clear
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 border border-border text-foreground font-display text-sm font-semibold min-h-[44px] py-2 rounded-lg hover:bg-secondary transition-colors"
          >
            Cancel
          </button>
        )}
        <button
          type="button"
          onClick={save}
          disabled={!hasDrawn}
          className="flex-1 bg-gradient-gold text-accent-foreground font-display text-sm font-semibold min-h-[44px] py-2 rounded-lg hover:opacity-90 transition-opacity disabled:opacity-50"
        >
          Confirm signature
        </button>
      </div>
    </div>
  );
};
