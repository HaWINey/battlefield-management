"use client";

import { useEffect, useRef, useState } from "react";

/** Pad de signature partagé (partenaires, rapports d'accident, registre SST) : canvas net sur écrans haute densité, doigt / souris / stylet. */
export function usePadSignature() {
  const ref = useRef<HTMLCanvasElement>(null);
  const trace = useRef(false);
  const [encre, setEncre] = useState(false);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let largeur = -1;
    const redimensionner = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      // Sur mobile, « resize » part aussi quand le clavier ou la barre d'adresse bouge :
      // on ne réinitialise (et n'efface) le canvas que si sa largeur change vraiment.
      if (rect.width === largeur || rect.width === 0) return;
      largeur = rect.width;
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      const ctx = canvas.getContext("2d")!;
      ctx.scale(dpr, dpr);
      ctx.lineWidth = 2.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#1a1718";
      setEncre(false); // redimensionner efface le canvas
    };
    redimensionner();
    // ResizeObserver : aussi quand le cadre apparaît après coup (caché au départ → largeur 0).
    const obs = typeof ResizeObserver !== "undefined" ? new ResizeObserver(redimensionner) : null;
    obs?.observe(canvas);
    window.addEventListener("resize", redimensionner);
    return () => {
      obs?.disconnect();
      window.removeEventListener("resize", redimensionner);
    };
  }, []);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = ref.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const fin = () => {
    trace.current = false;
  };

  return {
    ref,
    encre,
    png: () => ref.current!.toDataURL("image/png"),
    effacer: () => {
      const c = ref.current!;
      c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
      setEncre(false);
    },
    evenements: {
      onPointerDown: (e: React.PointerEvent<HTMLCanvasElement>) => {
        e.preventDefault();
        ref.current!.setPointerCapture(e.pointerId);
        trace.current = true;
        const ctx = ref.current!.getContext("2d")!;
        const p = pos(e);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
      },
      onPointerMove: (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!trace.current) return;
        e.preventDefault();
        const ctx = ref.current!.getContext("2d")!;
        const p = pos(e);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        setEncre(true);
      },
      onPointerUp: fin,
      onPointerLeave: fin,
    },
  };
}

/** Cadre de signature + bouton Effacer (formulaires de référence et de consentement). */
export function CadreSignature({ pad, invite = "✍️ Signez ici" }: { pad: ReturnType<typeof usePadSignature>; invite?: string }) {
  return (
    <div>
      <div className="relative mb-2 rounded-md border-2 border-dashed bg-white">
        <canvas ref={pad.ref} className="h-40 w-full touch-none rounded-md" {...pad.evenements} />
        {!pad.encre && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-gray-400">{invite}</span>
        )}
      </div>
      <button type="button" onClick={pad.effacer} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
        Effacer
      </button>
    </div>
  );
}
