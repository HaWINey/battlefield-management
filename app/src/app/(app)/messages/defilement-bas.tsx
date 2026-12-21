"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Fil de messages : le plus récent en bas, défilé jusqu'en bas à l'ouverture et à chaque nouveau message. */
export function DefilementBas({ children, cle, className }: { children: ReactNode; cle: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [cle]);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
