import { useEffect, useRef, useState } from "react";
import { ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";

export function ScrollProgress() {
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const scrollable = document.documentElement.scrollHeight - window.innerHeight;
      const progress = scrollable > 0 ? Math.min(1, Math.max(0, window.scrollY / scrollable)) : 0;
      if (barRef.current) barRef.current.style.transform = `scaleX(${progress})`;
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  return (
    <div className="yr-scroll-progress" aria-hidden="true">
      <div ref={barRef} className="yr-scroll-progress__bar" />
    </div>
  );
}

export function BackToTop() {
  const [visible, setVisible] = useState(false);
  const [footerTopVisible, setFooterTopVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 640);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Hide the floating control while the footer's own back-to-top is on screen
  // so the two controls never stack on top of each other on small viewports.
  useEffect(() => {
    const footerTop = document.querySelector<HTMLElement>(".yr-footer__top");
    if (!footerTop || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setFooterTopVisible(entry.isIntersecting);
      },
      { rootMargin: "0px 0px 64px 0px" },
    );
    observer.observe(footerTop);
    return () => observer.disconnect();
  }, []);

  const show = visible && !footerTopVisible;

  const scrollToTop = () => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  };

  return (
    <button
      type="button"
      onClick={scrollToTop}
      aria-label="Back to top"
      className={cn("yr-back-to-top", show && "yr-back-to-top--visible")}
      tabIndex={show ? 0 : -1}
    >
      <ArrowUp aria-hidden="true" className="h-4 w-4" />
    </button>
  );
}

export function SectionIntro({
  eyebrow,
  title,
  description,
  align = "center",
  className,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  align?: "center" | "left";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "max-w-3xl",
        align === "center" ? "mx-auto text-center" : "text-left",
        className,
      )}
    >
      <span className="yr-kicker">{eyebrow}</span>
      <h2 className="yr-section-title mt-5">{title}</h2>
      {description && <p className="yr-section-desc mt-4">{description}</p>}
    </div>
  );
}
