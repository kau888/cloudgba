import React, { useEffect, useState } from 'react';
import { Battery, BatteryCharging, BatteryLow, Clock } from 'lucide-react';

interface BatteryManagerLike extends EventTarget {
  level: number;
  charging: boolean;
  chargingTime?: number;
  dischargingTime?: number;
}

interface NavigatorWithBattery extends Navigator {
  getBattery?: () => Promise<BatteryManagerLike>;
}

interface StatusHudProps {
  visible: boolean;
}

function formatClock(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const StatusHud: React.FC<StatusHudProps> = ({ visible }) => {
  const [timeText, setTimeText] = useState<string>(() => formatClock());
  const [battery, setBattery] = useState<{
    percent: number;
    charging: boolean;
    hasRealBattery: boolean;
  } | null>(null);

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
      const isMobileOrTablet = /Android|iPhone|iPad|Mobile|Tablet/i.test(
        navigator.userAgent,
      );
      const hasRealBattery =
        !manager.charging ||
        manager.level < 1 ||
        (typeof manager.dischargingTime === 'number' &&
          Number.isFinite(manager.dischargingTime) &&
          manager.dischargingTime > 0) ||
        (typeof manager.chargingTime === 'number' &&
          Number.isFinite(manager.chargingTime) &&
          manager.chargingTime > 0) ||
        isMobileOrTablet;

      setBattery({
        percent: Math.round(manager.level * 100),
        charging: manager.charging,
        hasRealBattery,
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

  const showBattery = battery !== null && battery.hasRealBattery;
  const isLow = showBattery && !battery.charging && battery.percent <= 20;

  return (
    <div
      className="status-hud-inline"
      aria-label="Clock and battery status"
    >
      <span className="status-hud-item">
        <Clock size={13} />
        <span>{timeText}</span>
      </span>

      {showBattery && (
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
