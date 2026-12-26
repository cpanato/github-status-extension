import {
  labels,
  rank,
  type Health,
  type Settings,
  type Snapshot,
} from "../domain.js";
/** What the user has already been told about the ongoing disruption. */
export interface AlertState {
  level: Health;
  incidentIds: string[];
}
export interface Alert {
  title: string;
  message: string;
}
const thresholds = {
  outage: rank.partial_outage,
  degraded: rank.degraded,
};
function describe(snapshot: Snapshot, threshold: number): string {
  const incidents = snapshot.incidents
    .filter((i) => rank[i.severity] >= threshold)
    .map((i) => i.title);
  const affected = snapshot.components
    .filter((c) => rank[c.state] >= threshold)
    .map((c) => c.name);
  const names = incidents.length ? incidents : affected;
  if (!names.length) return "See GitHub Status for details.";
  const extra = names.length - 3;
  return names.slice(0, 3).join(", ") + (extra > 0 ? ` and ${extra} more` : "");
}
/**
 * Decides whether a successful check deserves a notification. A disruption stays
 * open until GitHub is operational again, so a status that flaps between levels
 * does not alert repeatedly; escalations and new qualifying incidents still do.
 */
export function evaluateAlert(
  previous: AlertState | undefined,
  snapshot: Snapshot,
  setting: Settings["notifications"],
): { state?: AlertState; alert?: Alert } {
  if (setting === "off") return {};
  // Unknown data proves neither an outage nor a recovery.
  if (snapshot.overall === "unknown") return { state: previous };
  const threshold = thresholds[setting];
  const level = snapshot.overall;
  if (rank[level] < rank.degraded) {
    return previous && rank[previous.level] >= threshold
      ? {
          alert: {
            title: "GitHub has recovered",
            message:
              level === "operational"
                ? "All systems are operational."
                : "The disruption is over. Maintenance is in progress.",
          },
        }
      : {};
  }
  if (rank[level] < threshold) return { state: previous };
  const incidentIds = snapshot.incidents
    .filter((i) => rank[i.severity] >= threshold)
    .map((i) => i.id);
  const escalated = !previous || rank[level] > rank[previous.level];
  const newIncident = incidentIds.some(
    (id) => !previous?.incidentIds.includes(id),
  );
  return {
    state: {
      level: escalated ? level : previous.level,
      incidentIds: [
        ...new Set([...(previous?.incidentIds ?? []), ...incidentIds]),
      ],
    },
    alert:
      escalated || newIncident
        ? {
            title: `GitHub: ${labels[level]}`,
            message: describe(snapshot, threshold),
          }
        : undefined,
  };
}
