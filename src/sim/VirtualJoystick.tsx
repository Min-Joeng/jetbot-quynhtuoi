import { useCallback, useRef, useState } from 'react';

interface VirtualJoystickProps {
  onMove: (linear: number, angular: number) => void;
}

const MAX_RADIUS = 34;

export default function VirtualJoystick({ onMove }: VirtualJoystickProps) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  const updateFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const el = padRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;

      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > MAX_RADIUS) {
        dx = (dx / dist) * MAX_RADIUS;
        dy = (dy / dist) * MAX_RADIUS;
      }

      setKnob({ x: dx, y: dy });
      // Up (-y) = forward (+linear), Left (-x) = turn left (+angular)
      const linear = (-dy / MAX_RADIUS) * 0.24;
      const angular = (-dx / MAX_RADIUS) * 0.09;
      onMove(linear, angular);
    },
    [onMove],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  };

  return (
    <div className="pointer-events-auto flex flex-col items-center gap-1 rounded-xl border border-white/15 bg-slate-950/65 p-2.5">
      <div
        ref={padRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="relative flex h-24 w-24 touch-none items-center justify-center rounded-full border border-white/20 bg-white/5 cursor-pointer"
        aria-label="Joystick điều khiển tay"
      >
        <div className="h-px w-full bg-white/10" />
        <div className="absolute h-full w-px bg-white/10" />
        <div
          style={{
            transform: `translate(${knob.x}px, ${knob.y}px)`,
          }}
          className="absolute h-9 w-9 rounded-full border border-sky-300/70 bg-sky-500/80 shadow"
        />
      </div>
      <span className="font-mono text-[10px] text-slate-300">
        Joystick / Mũi tên
      </span>
    </div>
  );
}
