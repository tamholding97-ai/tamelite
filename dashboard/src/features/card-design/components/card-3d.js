"use client";

import { useEffect, useRef, useState } from "react";
import { Repeat2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CARD_ROUNDED } from "./card-preview";

// The card as a 3D object: the front and the back are the two faces of one card. Drag it to spin it
// (it settles on the nearest side), it leans towards the pointer, and "Flip" turns it over. With
// reduced motion: no leaning, and the flip is instant.

const TURN = "transform 0.7s cubic-bezier(0.2, 0.8, 0.2, 1)";
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(query.matches);
    const onChange = (e) => setReduced(e.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

/** `front` / `back`: the faces (e.g. <CardFace />, filling the card's width); `label`: what the card is. */
export function Card3D({ front, back, label, flipLabel, hint }) {
  const reduced = usePrefersReducedMotion();
  // The side it rests on (0 = front, 180 = back, and on round as it's spun), the lean and the drag
  const [base, setBase] = useState(0);
  const [lean, setLean] = useState({ x: 0, y: 0 });
  const [drag, setDrag] = useState(null); // { startX, startY, dx, dy }
  const [glare, setGlare] = useState(null); // { x, y } in % while the pointer is over it
  const box = useRef(null);

  const rotateY = base + (drag ? drag.dx * 0.6 : lean.y);
  const rotateX = drag ? clamp(-drag.dy * 0.25, -20, 20) : lean.x;
  const showingBack = Math.round(((((rotateY % 360) + 360) % 360) / 180)) % 2 === 1;

  const flip = () => setBase((b) => b + 180);

  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ startX: e.clientX, startY: e.clientY, dx: 0, dy: 0 });
  };
  const onPointerMove = (e) => {
    const rect = box.current?.getBoundingClientRect();
    if (drag) {
      setDrag((d) => ({ ...d, dx: e.clientX - d.startX, dy: e.clientY - d.startY }));
      return;
    }
    if (!rect || reduced || e.pointerType !== "mouse") return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setLean({ x: clamp((0.5 - py) * 16, -8, 8), y: clamp((px - 0.5) * 20, -10, 10) });
    setGlare({ x: px * 100, y: py * 100 });
  };
  const onPointerUp = () => {
    if (!drag) return;
    // Settles on the nearest side; a click without a real drag flips it
    const moved = Math.abs(drag.dx) > 4 || Math.abs(drag.dy) > 4;
    setBase((b) => (moved ? Math.round((b + drag.dx * 0.6) / 180) * 180 : b + 180));
    setDrag(null);
    setLean({ x: 0, y: 0 });
  };
  const onLeave = () => {
    if (drag) return;
    setLean({ x: 0, y: 0 });
    setGlare(null);
  };
  const onKeyDown = (e) => {
    if (e.key === "ArrowLeft") setBase((b) => b - 180);
    else if (e.key === "ArrowRight" || e.key === "Enter" || e.key === " ") setBase((b) => b + 180);
    else return;
    e.preventDefault();
  };

  const face = `absolute inset-0 overflow-hidden ${CARD_ROUNDED} [backface-visibility:hidden] [-webkit-backface-visibility:hidden]`;
  const shine = glare && (
    <span
      aria-hidden
      className={`pointer-events-none absolute inset-0 mix-blend-soft-light ${CARD_ROUNDED}`}
      style={{ background: `radial-gradient(circle at ${glare.x}% ${glare.y}%, rgba(255,255,255,0.55), rgba(255,255,255,0) 55%)` }}
    />
  );

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="w-full [perspective:1100px]">
        <div
          ref={box}
          role="button"
          aria-label={label}
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={onLeave}
          onKeyDown={onKeyDown}
          className={`relative aspect-[816/514] w-full cursor-grab touch-pan-y outline-none select-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand)] focus-visible:ring-offset-4 active:cursor-grabbing ${CARD_ROUNDED}`}
          style={{
            transformStyle: "preserve-3d",
            transform: `rotateX(${rotateX}deg) rotateY(${rotateY}deg)`,
            transition: drag || (!reduced && glare) ? "transform 0.08s linear" : reduced ? "none" : TURN,
          }}
        >
          <div className={face} style={{ boxShadow: "0 18px 40px -18px rgba(15, 23, 42, 0.55)" }}>
            {front}
            {!showingBack && shine}
          </div>
          <div className={face} style={{ transform: "rotateY(180deg)", boxShadow: "0 18px 40px -18px rgba(15, 23, 42, 0.55)" }}>
            {back}
            {showingBack && shine}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button variant="secondary" size="sm" onClick={flip}>
          <Repeat2 className="size-4" aria-hidden />
          {flipLabel}
        </Button>
        {hint && <span className="text-muted text-xs">{hint}</span>}
      </div>
    </div>
  );
}
