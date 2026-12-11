import React, { useRef, useState } from 'react';
import type { GbaButton } from '../types';

interface TouchControlsProps {
  visible: boolean;
  opacity: number;
  scale: number;
  bottomOffset: number;
  showFastForward: boolean;
  fastForwardActive: boolean;
  onButtonChange: (button: GbaButton, pressed: boolean) => void;
  onDpadChange: (directions: GbaButton[]) => void;
  onToggleFastForward: () => void;
}

const DPAD_DIRECTIONS: GbaButton[] = ['Up', 'Down', 'Left', 'Right'];

function vibrateTap() {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    navigator.vibrate(8);
  }
}

export const TouchControls: React.FC<TouchControlsProps> = ({
  visible,
  opacity,
  scale,
  bottomOffset,
  showFastForward,
  fastForwardActive,
  onButtonChange,
  onDpadChange,
  onToggleFastForward,
}) => {
  const [activeDirs, setActiveDirs] = useState<GbaButton[]>([]);
  const [pressedBtns, setPressedBtns] = useState<Set<GbaButton>>(new Set());
  const dpadPointerId = useRef<number | null>(null);
  const dpadRef = useRef<HTMLDivElement>(null);

  if (!visible) return null;

  const updateDpadFromPoint = (clientX: number, clientY: number) => {
    const el = dpadRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const deadzone = rect.width * 0.14;
    const next: GbaButton[] = [];

    if (Math.hypot(dx, dy) >= deadzone) {
      if (dx < -deadzone * 0.7) next.push('Left');
      if (dx > deadzone * 0.7) next.push('Right');
      if (dy < -deadzone * 0.7) next.push('Up');
      if (dy > deadzone * 0.7) next.push('Down');
    }

    setActiveDirs(next);
    onDpadChange(next);
  };

  const releaseDpad = () => {
    dpadPointerId.current = null;
    setActiveDirs([]);
    onDpadChange([]);
  };

  const handleTouchBtnDown = (btn: GbaButton) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    vibrateTap();
    setPressedBtns((prev) => new Set(prev).add(btn));
    onButtonChange(btn, true);
  };

  const handleTouchBtnUp = (btn: GbaButton) => (e: React.PointerEvent) => {
    e.preventDefault();
    setPressedBtns((prev) => {
      const next = new Set(prev);
      next.delete(btn);
      return next;
    });
    onButtonChange(btn, false);
  };

  const isPressed = (btn: GbaButton) => pressedBtns.has(btn);

  return (
    <div
      className="touch-overlay"
      style={{
        bottom: `${bottomOffset}px`,
        opacity,
        transform: `scale(${scale})`,
        transformOrigin: 'bottom center',
      }}
    >
      <div className="touch-shoulders">
        <button
          type="button"
          className={`touch-shoulder ${isPressed('L') ? 'active' : ''}`}
          onPointerDown={handleTouchBtnDown('L')}
          onPointerUp={handleTouchBtnUp('L')}
          onPointerCancel={handleTouchBtnUp('L')}
        >
          L
        </button>

        {showFastForward && (
          <button
            type="button"
            className={`touch-ff-btn ${fastForwardActive ? 'active' : ''}`}
            onClick={onToggleFastForward}
          >
            FF
          </button>
        )}

        <button
          type="button"
          className={`touch-shoulder ${isPressed('R') ? 'active' : ''}`}
          onPointerDown={handleTouchBtnDown('R')}
          onPointerUp={handleTouchBtnUp('R')}
          onPointerCancel={handleTouchBtnUp('R')}
        >
          R
        </button>
      </div>

      <div className="touch-main-row">
        <div
          ref={dpadRef}
          className="touch-dpad"
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            dpadPointerId.current = e.pointerId;
            vibrateTap();
            updateDpadFromPoint(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (dpadPointerId.current === e.pointerId) {
              updateDpadFromPoint(e.clientX, e.clientY);
            }
          }}
          onPointerUp={(e) => {
            if (dpadPointerId.current === e.pointerId) {
              releaseDpad();
            }
          }}
          onPointerCancel={releaseDpad}
        >
          {DPAD_DIRECTIONS.map((dir) => (
            <div
              key={dir}
              className={`dpad-arm dpad-${dir.toLowerCase()} ${
                activeDirs.includes(dir) ? 'active' : ''
              }`}
            />
          ))}
          <div className="dpad-center" />
        </div>

        <div className="touch-center-pills">
          <button
            type="button"
            className={`touch-meta-btn ${isPressed('Select') ? 'active' : ''}`}
            onPointerDown={handleTouchBtnDown('Select')}
            onPointerUp={handleTouchBtnUp('Select')}
            onPointerCancel={handleTouchBtnUp('Select')}
          >
            SELECT
          </button>
          <button
            type="button"
            className={`touch-meta-btn ${isPressed('Start') ? 'active' : ''}`}
            onPointerDown={handleTouchBtnDown('Start')}
            onPointerUp={handleTouchBtnUp('Start')}
            onPointerCancel={handleTouchBtnUp('Start')}
          >
            START
          </button>
        </div>

        <div className="touch-ab-cluster">
          <button
            type="button"
            className={`touch-action-btn btn-b ${isPressed('B') ? 'active' : ''}`}
            onPointerDown={handleTouchBtnDown('B')}
            onPointerUp={handleTouchBtnUp('B')}
            onPointerCancel={handleTouchBtnUp('B')}
          >
            B
          </button>
          <button
            type="button"
            className={`touch-action-btn btn-a ${isPressed('A') ? 'active' : ''}`}
            onPointerDown={handleTouchBtnDown('A')}
            onPointerUp={handleTouchBtnUp('A')}
            onPointerCancel={handleTouchBtnUp('A')}
          >
            A
          </button>
        </div>
      </div>
    </div>
  );
};
