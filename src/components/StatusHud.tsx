import React, { useEffect, useState } from 'react';
import { Battery, BatteryCharging, BatteryLow, Clock } from 'lucide-react';

interface BatteryManagerLike extends EventTarget {
  level: number;
  charging: boolean;
}

interface NavigatorWithBattery extends Navigator {
  getBattery?: () => Promise<BatteryManagerLike>;
}

interface StatusHudProps {
  visible: boolean;
  toolbarHidden: boolean;
}

function formatClock(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const StatusHud: React.FC<StatusHudProps> = ({ visible, toolbarHidden }) => {
  const [timeText, setTimeText] = useState<string>(() => formatClock());
  const [battery, setBattery] = useState<{ percent: number; charging: boolean } | null>(null);

  useEffect(() => {
    if (!visible) return;
    setTimeText(formatClock());
    const id = window.setInterval(() => {
      setTimeText(formatClock());
    }, 10_000);
    return () => window.clearInterval(id);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const nav = navigator as NavigatorWithBattery;
    if (typeof nav.getBattery !== 'function') return;

    let disposed = false;
    let manager: BatteryManagerLike | null = null;

    const syncBattery = () => {
      if (!manager || disposed) return;
      setBattery({
        percent: Math.round(manager.level * 100),
        charging: manager.charging,
      });
    };

    void nav
      .getBattery()
      .then((bat) => {
        if (disposed) return;
        manager = bat;
        syncBattery();
        bat.addEventListener('levelchange', syncBattery);
        bat.addEventListener('chargingchange', syncBattery);
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      if (manager) {
        manager.removeEventListener('levelchange', syncBattery);
        manager.removeEventListener('chargingchange', syncBattery);
      }
    };
  }, [visible]);

  if (!visible) return null;

  const isLow = battery !== null && !battery.charging && battery.percent <= 20;

  return (
    <div
      className={`status-hud ${toolbarHidden ? 'status-hud-fullscreen' : ''}`}
      aria-label="Clock and battery status"
    >
      <span className="status-hud-item">
        <Clock size={13} />
        <span>{timeText}</span>
      </span>

      {battery !== null && (
        <span
          className={`status-hud-item ${
            battery.charging
              ? 'status-hud-charging'
              : isLow
                ? 'status-hud-low'
                : ''
          }`}
        >
          {battery.charging ? (
            <BatteryCharging size={14} />
          ) : isLow ? (
            <BatteryLow size={14} />
          ) : (
            <Battery size={14} />
          )}
          <span>{battery.percent}%</span>
        </span>
      )}
    </div>
  );
};
