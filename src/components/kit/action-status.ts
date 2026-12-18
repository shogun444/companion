// Pure view model for the kit ActionStatus pill (Requirement 16.15).

export type ActionState = "idle" | "working" | "success" | "error";

export interface ActionStatusView {
  role: "status" | "alert";
  icon: "spinner" | "check" | "cross";
  fg: string;
  bg: string;
  label: string;
}

const VIEWS: Record<Exclude<ActionState, "idle">, Omit<ActionStatusView, "label">> = {
  working: { role: "status", icon: "spinner", fg: "#52525b", bg: "rgba(17, 17, 17, 0.06)" },
  success: { role: "status", icon: "check", fg: "#15803d", bg: "rgba(21, 128, 61, 0.09)" },
  error: { role: "alert", icon: "cross", fg: "#b91c1c", bg: "rgba(185, 28, 28, 0.08)" },
};

/**
 * Returns null for "idle", unknown states, or an empty label. Success is shown
 * only when the caller passes state "success"; it is never inferred.
 */
export function actionStatusView(state: unknown, label: unknown): ActionStatusView | null {
  if (state !== "working" && state !== "success" && state !== "error") return null;
  const text = typeof label === "string" ? label.trim() : "";
  if (!text) return null;
  return { ...VIEWS[state], label: text };
}
