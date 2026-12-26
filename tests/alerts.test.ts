import { test } from "node:test";
import assert from "node:assert/strict";
import { settingsFrom } from "../src/domain.js";
import { evaluateAlert, type AlertState } from "../src/background/alerts.js";
import { normalize } from "../src/providers/github.js";
import { summary } from "./fixtures.js";

const incident = (id: string, impact: string) => ({
  id,
  name: `Incident ${id}`,
  status: "investigating",
  impact,
});
const snap = (status: string, incidents: unknown[] = []) =>
  normalize({ ...summary(status), incidents });
function replay(
  setting: "off" | "outage" | "degraded",
  snapshots: ReturnType<typeof snap>[],
) {
  let state: AlertState | undefined;
  return snapshots.map((snapshot) => {
    const result = evaluateAlert(state, snapshot, setting);
    state = result.state;
    return result.alert?.title;
  });
}

test("notifications are off by default and reject unknown values", () => {
  assert.equal(settingsFrom(undefined).notifications, "off");
  assert.equal(
    settingsFrom({ notifications: "everything" }).notifications,
    "off",
  );
  assert.equal(
    settingsFrom({ notifications: "outage" }).notifications,
    "outage",
  );
  assert.deepEqual(replay("off", [snap("major_outage")]), [undefined]);
});
test("alerts once per outage, on escalation, and on recovery", () => {
  assert.deepEqual(
    replay("outage", [
      snap("operational"),
      snap("partial_outage"),
      snap("partial_outage"),
      snap("major_outage"),
      snap("partial_outage"),
      snap("degraded_performance"),
      snap("major_outage"),
      snap("operational"),
      snap("operational"),
    ]),
    [
      undefined,
      "GitHub: Partial Outage",
      undefined,
      "GitHub: Major Outage",
      undefined,
      undefined,
      undefined,
      "GitHub has recovered",
      undefined,
    ],
  );
});
test("degraded performance alerts only when selected; maintenance never does", () => {
  const sequence = [
    snap("degraded_performance"),
    snap("operational"),
    snap("under_maintenance"),
  ];
  assert.deepEqual(replay("outage", sequence), [
    undefined,
    undefined,
    undefined,
  ]);
  assert.deepEqual(replay("degraded", sequence), [
    "GitHub: Degraded Performance",
    "GitHub has recovered",
    undefined,
  ]);
});
test("a new incident alerts during an ongoing outage", () => {
  const a = incident("a", "major");
  const b = incident("b", "major");
  assert.deepEqual(
    replay("outage", [
      snap("operational", [a]),
      snap("operational", [a, b]),
      snap("operational", [b]),
      snap("operational", [b, incident("c", "minor")]),
    ]),
    ["GitHub: Partial Outage", "GitHub: Partial Outage", undefined, undefined],
  );
});
test("unknown status is neither an outage nor a recovery", () => {
  assert.deepEqual(
    replay("outage", [
      snap("new_value"),
      snap("major_outage"),
      snap("new_value"),
      snap("major_outage"),
    ]),
    [undefined, "GitHub: Major Outage", undefined, undefined],
  );
});
test("messages name incidents first, then affected services", () => {
  const message = (s: ReturnType<typeof snap>) =>
    evaluateAlert(undefined, s, "outage").alert?.message;
  assert.equal(message(snap("major_outage")), "API Requests");
  assert.equal(
    message(
      snap(
        "major_outage",
        ["a", "b", "c", "d"].map((id) => incident(id, "major")),
      ),
    ),
    "Incident a, Incident b, Incident c and 1 more",
  );
});
