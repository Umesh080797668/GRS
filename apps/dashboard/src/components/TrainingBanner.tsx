/** Permanent strip on the training deployment (NEXT_PUBLIC_APP_ENV=training). It never blocks clicks. */
export default function TrainingBanner() {
  if (process.env.NEXT_PUBLIC_APP_ENV !== "training") return null;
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
      TRAINING: practice data only · පුහුණු: අභ්‍යාස දත්ත පමණි · பயிற்சி: பயிற்சித் தரவு மட்டும்
    </div>
  );
}
