import { useEffect, useRef } from "react";
import { Code2, GraduationCap, Settings, ShieldCheck, Sparkles } from "lucide-react";

const chips = [
  { label: "Web Development", Icon: Code2, className: "yr-hero-chip--web" },
  { label: "Software Development", Icon: Settings, className: "yr-hero-chip--software" },
  { label: "Digital Solutions", Icon: Sparkles, className: "yr-hero-chip--digital" },
  { label: "Internship Program", Icon: GraduationCap, className: "yr-hero-chip--internship" },
  { label: "MSME Registered", Icon: ShieldCheck, className: "yr-hero-chip--msme" },
] as const;

/**
 * Decorative 3D-inspired hero object. Pointer parallax is rAF-throttled and
 * disabled on touch devices and when the user prefers reduced motion.
 */
export function HeroScene() {
  const sceneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = sceneRef.current;
    if (!node) return;

    const finePointer = window.matchMedia("(pointer: fine)").matches;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!finePointer || reducedMotion) return;

    let frame = 0;
    let nextX = 0;
    let nextY = 0;

    const apply = () => {
      frame = 0;
      node.style.setProperty("--yr-px", nextX.toFixed(3));
      node.style.setProperty("--yr-py", nextY.toFixed(3));
    };

    const onPointerMove = (event: PointerEvent) => {
      const rect = node.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      const y = ((event.clientY - rect.top) / rect.height) * 2 - 1;
      nextX = Math.max(-1, Math.min(1, x));
      nextY = Math.max(-1, Math.min(1, y));
      if (!frame) frame = window.requestAnimationFrame(apply);
    };

    const onPointerLeave = () => {
      nextX = 0;
      nextY = 0;
      if (!frame) frame = window.requestAnimationFrame(apply);
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerleave", onPointerLeave);
    };
  }, []);

  return (
    <div ref={sceneRef} className="yr-hero-scene" aria-hidden="true">
      <div className="yr-hero-scene__halo" />
      <div className="yr-hero-scene__stage">
        <div className="yr-hero-scene__ring yr-hero-scene__ring--outer" />
        <div className="yr-hero-scene__ring yr-hero-scene__ring--mid" />
        <div className="yr-hero-scene__ring yr-hero-scene__ring--inner" />
        <div className="yr-hero-scene__orb">
          <div className="yr-hero-scene__orb-lat yr-hero-scene__orb-lat--one" />
          <div className="yr-hero-scene__orb-lat yr-hero-scene__orb-lat--two" />
          <div className="yr-hero-scene__orb-lat yr-hero-scene__orb-lat--three" />
          <div className="yr-hero-scene__orb-core" />
          <div className="yr-hero-scene__orb-shine" />
        </div>
        <div className="yr-hero-scene__platform" />
      </div>

      {chips.map(({ label, Icon, className }) => (
        <div key={label} className={`yr-hero-chip ${className}`}>
          <span className="yr-hero-chip__icon">
            <Icon className="h-3.5 w-3.5" strokeWidth={2} />
          </span>
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}
