"use client";

import { useAuth } from "../context/AuthContext";
import { api } from "../lib/api";

/** Permanent strip while signed in to practice data. It never blocks clicks. */
export default function TrainingBanner() {
  const { user } = useAuth();
  const environment = user ? api.sessionEnvironment() : null;
  if (environment === null) return null;
  return (
    <div
      role="note"
      style={{
        position: "fixed",
        insetInline: 0,
        bottom: 0,
        zIndex: 2147483647,
        padding: "4px 8px",
        background: "#6a1b9a",
        color: "#fff",
        fontSize: 12,
        fontWeight: 700,
        textAlign: "center",
        pointerEvents: "none",
      }}
    >
      TRAINING ({environment}): practice data only · පුහුණු: අභ්‍යාස දත්ත පමණි · பயிற்சி: பயிற்சித் தரவு மட்டும்
    </div>
  );
}
