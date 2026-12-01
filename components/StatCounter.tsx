"use client";

import { useEffect, useRef, useState } from "react";

interface StatCounterProps {
  value: string;
  duration?: number;
}

/**
 * Menganimasikan bagian angka statistik ketika terlihat sambil mempertahankan prefix dan suffix.
 * @param value Teks statistik seperti "5+" atau "100%".
 * @param duration Lama animasi dalam milidetik.
 * @returns Nilai statistik dengan angka yang bertambah sampai target.
 */
export default function StatCounter({ value, duration = 900 }: StatCounterProps) {
  const match = value.match(/\d+/);
  const target = match ? parseInt(match[0], 10) : null;
  const suffix = target !== null && match ? value.slice(match.index! + match[0].length) : "";
  const prefix = target !== null && match ? value.slice(0, match.index!) : "";

  const [count, setCount] = useState(0);
  const started = useRef(false);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (target === null) return;
    const el = ref.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !started.current) {
          started.current = true;
          const start = performance.now();

          /** Memperbarui angka dengan kurva perlambatan agar animasi berhenti tepat di target. */
          const step = (now: number) => {
            const progress = Math.min((now - start) / duration, 1);
            // easeOutQuad biar terasa "landing" di akhir, bukan flat
            const eased = 1 - (1 - progress) * (1 - progress);
            setCount(Math.round(eased * target));
            if (progress < 1) requestAnimationFrame(step);
          };

          requestAnimationFrame(step);
          observer.unobserve(el);
        }
      },
      { threshold: 0.4 }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [target, duration]);

  if (target === null) {
    return <span ref={ref}>{value}</span>;
  }

  return (
    <span ref={ref}>
      {prefix}
      {count}
      {suffix}
    </span>
  );
}