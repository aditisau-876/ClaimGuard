
import { useEffect, useState } from "react";
import {
  checkApiHealth,
  type ApiHealthResult,
} from "./api-health";

export function ApiHealthIndicator() {
  const [health, setHealth] = useState<ApiHealthResult | null>(null);

  useEffect(() => {
    let active = true;

    const check = async () => {
      const result = await checkApiHealth();

      if (active) {
        setHealth(result);
      }
    };

    void check();

    const interval = window.setInterval(() => {
      void check();
    }, 15_000);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  const connected = health?.status === "connected";

  const color = !health
    ? "#94a3b8"
    : connected
      ? "#16a34a"
      : "#dc2626";

  const label = !health
    ? "Checking API"
    : connected
      ? "API Connected"
      : "API Disconnected";

  return (
    <div
      role="status"
      aria-live="polite"
      title={
        health?.error ??
        (health
          ? `Last checked: ${health.checkedAt}`
          : "Checking ClaimGuard API")
      }
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "9px",
        padding: "9px 13px",
        border: "1px solid #334155",
        borderRadius: "999px",
        background: "#0f172a",
        color: "#e2e8f0",
        fontSize: "13px",
        fontWeight: 600,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: "9px",
          height: "9px",
          borderRadius: "50%",
          background: color,
          boxShadow: `0 0 8px ${color}`,
        }}
      />

      <span>{label}</span>
    </div>
  );
}
