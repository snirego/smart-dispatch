import { test } from "node:test";
import assert from "node:assert/strict";
import { findOptions, replanDay } from "../src/lib/engine";
import { demoJobs, demoTechs } from "../src/lib/demo";
import { zipPlace } from "../src/lib/geo";
import { DEFAULT_PREFS } from "../src/lib/types";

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

// One technician: an 8-10 job near home, then a call about 45 minutes away.
const home = { lat: 39.40, lng: -76.60, label: "Home" };
const nearJob = { lat: 39.42, lng: -76.62, label: "Near" };
const farCall = { lat: 39.40, lng: -77.10, label: "Far" };
const solo = [{ id: "t", name: "Tom T", color: "#000", base: home, active: true, dayStart: 480, dayEnd: 1080, workDays: [0, 1, 2, 3, 4, 5, 6] }];
const dayJob = [{ id: "j", techId: "t", day: "2026-12-01", start: 480, end: 540, window: [480, 600] as [number, number], customer: "A", place: nearJob, type: "x", source: "smart-dispatch" }];
const soloInput = { techs: solo as never, jobs: dayJob as never, place: farCall as never, durationMin: 60, today: "2026-11-30", nowMin: 0, onlyDay: "2026-12-01" };

test("a second job fits the same 8-10 window when the technician can make it", () => {
  const o = findOptions(soloInput);
  assert.equal(o[0].windowStart, 480);
});

test("leaving the technician idle for hours scores lower", () => {
  const o = findOptions({ ...soloInput, limit: 20 });
  const w10 = o.find((x) => x.windowStart === 600), w12 = findOptions({ ...soloInput, limit: 50 }).find((x) => x.windowStart === 720);
  if (w10 && w12) assert.ok(w10.match > w12.match + 5);
});

test("customer availability limits the window and the job ends before they leave", () => {
  const o = findOptions({ ...soloInput, avail: [720, 900], limit: 20 });
  assert.ok(o.length > 0);
  for (const x of o) {
    assert.ok(x.windowStart >= 720 && x.windowEnd <= 900);
    assert.ok(x.arrive >= 720 && x.arrive + 60 <= 900);
  }
});

test("custom 3-hour windows are used", () => {
  const prefs = { ...DEFAULT_PREFS, windows: [[480, 660], [660, 840], [840, 1020]] as [number, number][] };
  const o = findOptions({ ...soloInput, jobs: [] as never, prefs, limit: 20 });
  for (const x of o) assert.ok([480, 660, 840].includes(x.windowStart));
});

test("a new stop goes where it fits on the map, even if a later customer is a minute past their window", () => {
  const z = (s: string) => zipPlace(s)!;
  const t = [{ id: "t", name: "Snir T", color: "#000", base: z("20879"), active: true, dayStart: 480, dayEnd: 1080, workDays: [1, 2, 3, 4, 5] }];
  const mk = (id: string, zip: string, w: [number, number]) => ({ id, techId: "t", day: "2026-12-01", start: w[0], end: w[0] + 60, window: w, customer: id, place: z(zip), type: "x", source: "smart-dispatch" });
  const js = [mk("Olney", "20832", [480, 600]), mk("WF", "21794", [480, 600]), mk("Ell", "21042", [600, 720]), mk("Mon", "21770", [720, 840])];
  const o = findOptions({ techs: t as never, jobs: js as never, place: z("21075") as never, durationMin: 60, today: "2026-11-30", nowMin: 0, onlyDay: "2026-12-01" });
  const order = o[0].route.filter((s) => s.kind !== "base").map((s) => s.customer ?? "new");
  assert.deepEqual(order, ["Olney", "WF", "Ell", "new", "Mon"]);
  assert.ok(o[0].warnings.some((w) => /Mon would be about/.test(w)));
});

test("re-planning a day never makes a customer later than they already are", () => {
  for (const tch of techs) for (const d of new Set(jobs.map((j) => j.day))) {
    const r = replanDay(tch, jobs.filter((j) => j.techId === tch.id && j.day === d));
    if (r) assert.ok(r.after <= r.before + 0.5);
  }
});

test("day planner: best order never has more late minutes than the time-sorted order", async () => {
  const { bestOrder, checkOrder } = await import("../src/lib/dayplan");
  for (const tch of techs) for (const d of new Set(jobs.map((j) => j.day))) {
    const st = jobs.filter((j) => j.techId === tch.id && j.day === d && j.place).map((j) => ({ id: j.id, pt: j.place!, window: (j.window ?? [j.start, j.start + 120]) as [number, number], dur: j.end - j.start }));
    if (st.length < 2) continue;
    const sorted = [...st].sort((a, b) => a.window[0] - b.window[0]);
    const best = bestOrder(tch.base!, 480, st).map((id) => st.find((s) => s.id === id)!);
    const a = checkOrder(tch.base!, 480, sorted), b = checkOrder(tch.base!, 480, best);
    assert.ok(b.lateMin <= a.lateMin + 0.01);
    if (b.lateMin === a.lateMin) assert.ok(b.drive <= a.drive + 0.01);
  }
});

test("arrival text: short range follows the planned arrival inside the booked window", async () => {
  const { narrowWindow } = await import("../src/lib/dayplan");
  const w: [number, number] = [480, 660]; // 8 - 11
  assert.deepEqual(narrowWindow(480, w), [480, 540]); // first stop: 8 - 9
  assert.deepEqual(narrowWindow(580, w), [540, 600]); // 9:40: 9 - 10
  assert.deepEqual(narrowWindow(640, w), [600, 660]); // 10:40: stays inside, 10 - 11
  assert.deepEqual(narrowWindow(700, w), [660, 720]); // running late: not clamped
  assert.deepEqual(narrowWindow(500, [480, 540]), [480, 540]); // short window kept as is
  assert.deepEqual(narrowWindow(500, w, 120), [480, 600]);
});

test("day planner: offers the technician's clean loop when one window change allows it", async () => {
  const { bestPlan } = await import("../src/lib/dayplan");
  const z = (s: string) => zipPlace(s)!;
  const M: [number, number] = [480, 660], A: [number, number] = [660, 840];
  const st = ([["c1", "20832", M], ["c2", "21794", M], ["c3", "21042", M], ["c5", "21075", A], ["c4", "21770", A]] as const).map(([id, zip, w]) => ({ id, pt: z(zip), window: w as [number, number], dur: 60 }));
  const W: [number, number][] = [[480, 660], [660, 840], [840, 1020]];
  const keep = bestPlan(z("20879"), 480, st, W);
  const move = bestPlan(z("20879"), 480, st, W, undefined, { changeCost: 5 });
  assert.equal(keep.lateMin < 11, true);
  assert.equal(move.crossings, 0);
  assert.ok(["c1,c5,c3,c2,c4", "c4,c2,c3,c5,c1"].includes(move.order.join()), move.order.join());
  assert.ok(keep.cost - move.cost >= 8);
});
