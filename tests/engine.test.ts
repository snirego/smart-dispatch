import { test } from "node:test";
import assert from "node:assert/strict";
import { findOptions, replanDay } from "../src/lib/engine";
import { demoJobs, demoTechs } from "../src/lib/demo";
import { zipPlace } from "../src/lib/geo";

const today = "2026-11-28";
const techs = demoTechs();
const jobs = demoJobs(today);

test("demo has 30 jobs on 5 workdays", () => {
  assert.equal(jobs.length, 30);
  assert.equal(new Set(jobs.map((j) => j.day)).size, 5);
});

test("Towson call goes to Marcus first", () => {
  const opts = findOptions({ techs, jobs, place: zipPlace("21212")!, durationMin: 90, today, nowMin: 600 });
  assert.ok(opts.length >= 3);
  assert.equal(opts[0].techName, "Marcus");
  assert.ok(opts[0].match >= opts[1].match);
  console.log(opts.slice(0, 3).map((o) => `${o.techName} ${o.day} ${o.windowStart} ${o.match}% +${o.addedDriveMin} ${o.reason} changes=${o.changes.length}`));
});

test("Salisbury goes to Ana, Cumberland to Luis", () => {
  const a = findOptions({ techs, jobs, place: zipPlace("21804")!, durationMin: 90, today, nowMin: 600 });
  assert.equal(a[0].techName, "Ana");
  const c = findOptions({ techs, jobs, place: zipPlace("21502")!, durationMin: 90, today, nowMin: 600 });
  assert.equal(c[0].techName, "Luis");
});

test("every option keeps existing customers inside their window", () => {
  const opts = findOptions({ techs, jobs, place: zipPlace("21401")!, durationMin: 120, today, nowMin: 600, limit: 20 });
  for (const o of opts) for (const c of o.changes) assert.ok(c.to >= c.from, "never earlier than planned");
});

test("reschedule excludes the job itself", () => {
  const j = jobs[0];
  const opts = findOptions({ techs, jobs, place: j.place!, durationMin: 90, today, nowMin: 600, excludeJobId: j.id });
  assert.ok(opts.every((o) => o.route.every((s) => s.customer !== j.customer || s.kind === "new")));
});

test("replanDay never increases driving", () => {
  for (const t of techs) {
    const days = new Set(jobs.filter((j) => j.techId === t.id).map((j) => j.day));
    for (const d of days) {
      const r = replanDay(t, jobs.filter((j) => j.techId === t.id && j.day === d))!;
      assert.ok(r.after <= r.before + 0.5);
    }
  }
});

test("soft limits lower the score but never remove the option", async () => {
  const { DEFAULT_PREFS } = await import("../src/lib/types");
  const place = zipPlace("21502")!;
  const loose = findOptions({ techs, jobs, place, durationMin: 90, today, nowMin: 600, limit: 50 });
  const strict = findOptions({ techs, jobs, place, durationMin: 90, today, nowMin: 600, limit: 50, prefs: { ...DEFAULT_PREFS, radius: 5, legLimit: 5, jobsPerDay: 1 } });
  assert.ok(strict.length > 0 && loose.length > 0, "soft limits never empty the list");
  assert.ok(strict[0].match < loose[0].match);
  assert.ok(strict[0].warnings.length > 0);
});
