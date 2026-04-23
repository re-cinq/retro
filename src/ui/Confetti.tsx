import { useEffect, useMemo } from 'react';

const PIECE_COUNT = 140;
const DURATION_MS = 3500;

type Piece = {
  left: number;
  hue: number;
  delay: number;
  duration: number;
  rotate: number;
  size: number;
};

export function Confetti({ onDone }: { onDone: () => void }) {
  const pieces = useMemo<Piece[]>(
    () =>
      Array.from({ length: PIECE_COUNT }, () => ({
        left: Math.random() * 100,
        hue: Math.floor(Math.random() * 360),
        delay: Math.random() * 0.4,
        duration: 2.2 + Math.random() * 1.3,
        rotate: Math.random() * 360,
        size: 6 + Math.random() * 8,
      })),
    [],
  );

  useEffect(() => {
    const id = setTimeout(onDone, DURATION_MS);
    return () => clearTimeout(id);
  }, [onDone]);

  return (
    <div className="confetti-overlay" aria-hidden="true" data-testid="confetti">
      {pieces.map((p, i) => (
        <span
          key={i}
          className="confetti-piece"
          style={{
            left: `${p.left}%`,
            background: `hsl(${p.hue} 85% 60%)`,
            width: `${p.size}px`,
            height: `${p.size * 1.6}px`,
            animationDelay: `${p.delay}s`,
            animationDuration: `${p.duration}s`,
            ['--rot' as string]: `${p.rotate}deg`,
          }}
        />
      ))}
    </div>
  );
}
