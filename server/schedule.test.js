import assert from "node:assert/strict";
import test from "node:test";
import { addDays, nextSchedule, readSchedule, todayISO, writeSchedule } from "./schedule.js";

test("a new card uses the plugin intervals", () => {
  assert.deepEqual(nextSchedule(null, "good", "2026-12-11"), {
    due: "2026-12-14",
    interval: 3,
    ease: 250,
  });
  assert.deepEqual(nextSchedule(null, "easy", "2026-12-11"), {
    due: "2026-12-15",
    interval: 4,
    ease: 270,
  });
  assert.deepEqual(nextSchedule(null, "hard", "2026-12-11"), {
    due: "2026-12-12",
    interval: 1,
    ease: 230,
  });
});

test("an overdue card adds the late days before scheduling", () => {
  const next = nextSchedule({ due: "2026-12-07", interval: 10, ease: 250 }, "good", "2026-12-11");
  assert.equal(next.interval, 30);
  assert.equal(next.due, addDays("2026-12-11", 30));
  assert.equal(next.ease, 250);
});

test("load balance moves off a crowded day", () => {
  const crowded = new Map([[25, 4]]);
  const next = nextSchedule({ due: "2026-12-11", interval: 10, ease: 250 }, "good", "2026-12-11", crowded);
  assert.equal(next.interval, 24);
});

test("the review line is replaced and the rest of the note stays", () => {
  const note = "1. e4 e5 *\n<!--SR:!2026-12-01,2,250-->\n";
  assert.deepEqual(readSchedule(note), { due: "2026-12-01", interval: 2, ease: 250 });
  const saved = writeSchedule(note, { due: "2026-12-14", interval: 4, ease: 270 });
  assert.equal(saved, "1. e4 e5 *\n<!--SR:!2026-12-14,4,270-->\n");
  assert.equal(readSchedule("no schedule\n"), null);
});

test("today follows the review timezone", () => {
  assert.equal(todayISO(new Date("2026-12-11T20:30:00Z"), "Asia/Tehran"), "2026-12-12");
  assert.equal(todayISO(new Date("2026-12-11T20:00:00Z"), "Asia/Tehran"), "2026-12-11");
});
