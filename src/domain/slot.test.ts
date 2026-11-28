import { describe, expect, it } from "vitest";
import { SlotRules, type Interval } from "@/contract";
import calendarFixture from "../../data/fixtures/calendar.json";
import seedFile from "../../data/seed.json";
import slotRulesFile from "../../data/slot-rules.json";
import { nextSlot, plannedSlot, seedMissedSlot, slotHorizon } from "./slot";
import { addDays, parisDay, parisInstant, parisParts } from "./time";

const rules: SlotRules = { version: "slot-1", lengthMinutes: 10, earliest: "07:00", latest: "23:00", gridMinutes: 5, timezone: "Europe/Paris" };

// Saturday 28 Nov 2026. Paris is one hour ahead of UTC in winter.
const paris = (time: string, day = "2026-11-28") => parisInstant(day, Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)));
const busy = (start: string, end: string, day?: string): Interval => ({ start: paris(start, day), end: paris(end, day) });
const shown = (instant: string) => {
  const { day, minutes } = parisParts(instant);
  return `${day} ${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
};

describe("Paris time", () => {
  it("converts both ways, in winter and in summer", () => {
    expect(paris("10:00")).toBe("2026-11-28T09:00:00.000Z");
    expect(parisInstant("2026-07-01", 600)).toBe("2026-07-01T08:00:00.000Z");
    expect(parisDay("2026-11-27T23:30:00.000Z")).toBe("2026-11-28");
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
  });
});

describe("the slot rule", () => {
  it("starts now when the member is free now (D-035)", () => {
    const slot = nextSlot({ rules, now: "2026-11-28T15:02:41.000Z", busy: [busy("09:00", "09:45")], skipped: [{ start: paris("10:00") }] });
    expect(slot).toEqual({ start: "2026-11-28T15:02:00.000Z", end: "2026-11-28T15:12:00.000Z", isNow: true });
  });

  it("a skipped slot produces the next free slot the same day", () => {
    const now = paris("16:02");
    const first = nextSlot({ rules, now, busy: [], skipped: [] })!;
    expect(shown(first.start)).toBe("2026-11-28 16:02");
    // The member declines it. The next one is on the grid, after the skipped one ends.
    const second = nextSlot({ rules, now, busy: [], skipped: [{ start: first.start }] })!;
    expect(shown(second.start)).toBe("2026-11-28 16:15");
    expect(shown(second.end)).toBe("2026-11-28 16:25");
    expect(second.isNow).toBe(false);
    // Declined again, with a meeting in the way: the first free start after the meeting.
    const third = nextSlot({ rules, now, busy: [busy("16:20", "17:00")], skipped: [{ start: first.start }, { start: second.start }] })!;
    expect(shown(third.start)).toBe("2026-11-28 17:00");
  });

  it("when busy now, takes the first free start on the grid", () => {
    const slot = nextSlot({ rules, now: paris("09:03"), busy: [busy("09:00", "09:45")], skipped: [] })!;
    expect(shown(slot.start)).toBe("2026-11-28 09:45");
    expect(slot.isNow).toBe(false);
  });

  it("does not offer a slot that would run into a meeting", () => {
    const slot = nextSlot({ rules, now: paris("09:53"), busy: [busy("10:00", "10:30")], skipped: [] })!;
    expect(shown(slot.start)).toBe("2026-11-28 10:30");
  });

  it("a slot may end exactly when a meeting starts", () => {
    const slot = nextSlot({ rules, now: paris("09:50"), busy: [busy("10:00", "10:30")], skipped: [] })!;
    expect(slot).toMatchObject({ isNow: true });
    expect(shown(slot.end)).toBe("2026-11-28 10:00");
  });

  it("must end by the latest time; otherwise the first slot tomorrow", () => {
    expect(shown(nextSlot({ rules, now: paris("22:50"), busy: [], skipped: [] })!.start)).toBe("2026-11-28 22:50");
    const tomorrow = nextSlot({ rules, now: paris("22:51"), busy: [], skipped: [] })!;
    expect(shown(tomorrow.start)).toBe("2026-11-29 07:00");
    expect(tomorrow.isNow).toBe(false);
  });

  it("before the earliest time, waits for it", () => {
    expect(shown(nextSlot({ rules, now: paris("05:30"), busy: [], skipped: [] })!.start)).toBe("2026-11-28 07:00");
  });

  it("tomorrow's slot respects tomorrow's busy times", () => {
    const slot = nextSlot({ rules, now: paris("23:10"), busy: [busy("07:00", "08:00", "2026-11-29")], skipped: [] })!;
    expect(shown(slot.start)).toBe("2026-11-29 08:00");
  });

  it("returns nothing when today and tomorrow are full", () => {
    const full = [busy("00:00", "23:59"), busy("00:00", "23:59", "2026-11-29")];
    expect(nextSlot({ rules, now: paris("12:00"), busy: full, skipped: [] })).toBeNull();
  });

  it("an old skipped slot, like the seed's 10:00, does not hold back a slot now", () => {
    const slot = nextSlot({ rules, now: paris("18:30"), busy: [], skipped: [{ start: paris("10:00") }] })!;
    expect(slot.isNow).toBe(true);
  });

  it("looks ahead to the end of tomorrow's window", () => {
    expect(slotHorizon(rules, paris("12:00"))).toBe(paris("23:00", "2026-11-29"));
  });
});

describe("the seed's missed slot (D-052, D-128)", () => {
  const missed = (now: string, busyTimes: Interval[], preferredStart = "10:00") => {
    const slot = seedMissedSlot({ rules, now: paris(now), busy: busyTimes, preferredStart });
    return slot && `${shown(slot.start).slice(11)}-${shown(slot.end).slice(11)}`;
  };

  it("10:00 free, reset at 18:00: 10:00", () => {
    expect(missed("18:00", [])).toBe("10:00-10:10");
    expect(seedMissedSlot({ rules, now: paris("18:00"), busy: [], preferredStart: "10:00" })).toEqual({ start: paris("10:00"), end: paris("10:10") });
  });

  it("busy 09:30 to 10:25: 10:25, the first grid start after it", () => {
    expect(missed("18:00", [busy("09:30", "10:25")])).toBe("10:25-10:35");
    // A busy end off the grid moves the slot to the next grid start.
    expect(missed("18:00", [busy("09:30", "10:22")])).toBe("10:25-10:35");
  });

  it("a reset at 10:05: null, because the 10:00 slot has not ended", () => {
    expect(missed("10:05", [])).toBeNull();
    expect(missed("10:09", [])).toBeNull();
    expect(missed("10:10", [])).toBe("10:00-10:10");
  });

  it("busy from 10:00 until after now: null", () => {
    expect(missed("18:00", [busy("10:00", "18:30")])).toBeNull();
    // Busy until just before now, with too little room left for a slot: still null.
    expect(missed("18:00", [busy("10:00", "17:55")])).toBeNull();
    expect(missed("18:00", [busy("10:00", "17:50")])).toBe("17:50-18:00");
  });

  it("the fixture's day at 18:00: 10:00", () => {
    const todays = calendarFixture.busy.filter((b) => b.dayOffset === 0).map((b) => busy(b.start, b.end));
    expect(todays.length).toBeGreaterThan(0);
    const slot = seedMissedSlot({ rules: slotRulesFile as SlotRules, now: paris("18:00"), busy: todays, preferredStart: seedFile.missedSlot.start });
    expect(slot && shown(slot.start)).toBe("2026-11-28 10:00");
  });

  it("never starts before the preferred start or before `earliest`, and never ends after `latest`", () => {
    // Free before 10:00 does not count.
    expect(missed("18:00", [busy("10:00", "10:30")])).toBe("10:30-10:40");
    expect(missed("12:00", [], "06:00")).toBe("07:00-07:10");
    expect(seedMissedSlot({ rules, now: paris("23:30"), busy: [busy("10:00", "22:55")], preferredStart: "10:00" })).toBeNull();
  });

  it("a busy interval that only touches the slot leaves it free", () => {
    expect(missed("18:00", [busy("09:00", "10:00"), busy("10:10", "11:00")])).toBe("10:00-10:10");
  });
});

describe("picking by energy (SLOT_PICK=energy, D-053)", () => {
  // Made-up windows for Saturday and Sunday: after waking, the early afternoon, before bedtime.
  const window = (start: string, end: string, day = "2026-11-28"): Interval =>
    end === "24:00" ? { start: paris(start, day), end: parisInstant(addDays(day, 1), 0) } : busy(start, end, day);
  const today = [window("07:20", "08:20"), window("13:00", "15:20"), window("22:15", "24:00")];
  const tomorrow = [window("07:30", "08:30", "2026-11-29"), window("13:00", "14:30", "2026-11-29"), window("22:15", "24:00", "2026-11-29")];
  const energy = { today, tomorrow };
  const pick = (now: string, more: Partial<Parameters<typeof nextSlot>[0]> = {}) => nextSlot({ rules, now, busy: [], skipped: [], energy, ...more });

  it("without the energy input the result is the plain rule's and carries no reason", () => {
    const plain = nextSlot({ rules, now: paris("13:10"), busy: [], skipped: [] })!;
    expect(plain).toStrictEqual({ start: paris("13:10"), end: paris("13:20"), isNow: true });
    expect("reason" in plain).toBe(false);
  });

  it("free now and outside every window: now, with the reason 'free_and_energy'", () => {
    expect(pick(paris("10:02"))).toStrictEqual({ start: paris("10:02"), end: paris("10:12"), isNow: true, reason: "free_and_energy" });
  });

  it("free now but inside a window: still now, with the reason 'free' (D-054)", () => {
    expect(pick(paris("13:10"))).toStrictEqual({ start: paris("13:10"), end: paris("13:20"), isNow: true, reason: "free" });
    // Late in the evening too: the member is not sent to tomorrow.
    expect(pick(paris("22:20"))).toStrictEqual({ start: paris("22:20"), end: paris("22:30"), isNow: true, reason: "free" });
  });

  it("a slot touches a window when it starts before the window ends and ends after it starts", () => {
    // Free now: the slot is now each time, and only the reason tells.
    // 12:50 to 13:00 ends as the window starts: it does not touch it. 12:51 to 13:01 does.
    expect(pick(paris("12:50"))).toMatchObject({ start: paris("12:50"), reason: "free_and_energy" });
    expect(pick(paris("12:51"))).toMatchObject({ start: paris("12:51"), reason: "free" });
    // 15:20 starts as the window ends: it does not touch it. 15:19 does.
    expect(pick(paris("15:19"))).toMatchObject({ start: paris("15:19"), reason: "free" });
    expect(pick(paris("15:20"))).toMatchObject({ start: paris("15:20"), isNow: true, reason: "free_and_energy" });
    // Not free now (busy until 12:50, then until 12:51): the same edge decides among the grid starts.
    expect(shown(pick(paris("12:40"), { busy: [busy("12:30", "12:50")] })!.start)).toBe("2026-11-28 12:50");
    expect(shown(pick(paris("12:40"), { busy: [busy("12:30", "12:51")] })!.start)).toBe("2026-11-28 15:20");
  });

  it("not free now: the first free grid start that touches no window, and a busy time and a skipped slot still rule a start out", () => {
    // In a meeting until 13:30, inside the afternoon window: the plain rule would say 13:30.
    const meeting = [busy("13:00", "13:30")];
    expect(shown(nextSlot({ rules, now: paris("13:10"), busy: meeting, skipped: [] })!.start)).toBe("2026-11-28 13:30");
    const slot = pick(paris("13:10"), { busy: meeting })!;
    expect([shown(slot.start), slot.isNow, slot.reason]).toEqual(["2026-11-28 15:20", false, "free_and_energy"]);
    const later = pick(paris("13:10"), { busy: [...meeting, busy("15:15", "15:40")], skipped: [{ start: paris("15:40") }] })!;
    expect([shown(later.start), later.reason]).toEqual(["2026-11-28 15:50", "free_and_energy"]);
    // A slot just declined: the member is no longer "free now", so the windows pick the next one.
    const declined = pick(paris("13:10"), { skipped: [{ start: paris("13:10") }] })!;
    expect([shown(declined.start), declined.isNow, declined.reason]).toEqual(["2026-11-28 15:20", false, "free_and_energy"]);
  });

  it("not free now and nothing left today outside a window: the first slot tomorrow that touches none of tomorrow's", () => {
    // 22:20, busy until 22:45: the evening window runs to midnight, and the day closes at 23:00.
    const evening = [busy("22:00", "22:45")];
    const slot = pick(paris("22:20"), { busy: evening })!;
    expect([shown(slot.start), slot.isNow, slot.reason]).toEqual(["2026-11-29 07:00", false, "free_and_energy"]);
    // With tomorrow busy until 07:25, the first start that clears the waking window is 08:30.
    const later = pick(paris("22:20"), { busy: [...evening, busy("07:00", "07:25", "2026-11-29")] })!;
    expect([shown(later.start), later.reason]).toEqual(["2026-11-29 08:30", "free_and_energy"]);
  });

  it("not free now and no candidate passes on either day: the first candidate, with the reason 'free'", () => {
    const allDay = (day: string) => [{ start: parisInstant(day, 0), end: parisInstant(addDays(day, 1), 0) }];
    const slot = nextSlot({ rules, now: paris("13:10"), busy: [busy("13:00", "13:30")], skipped: [], energy: { today: allDay("2026-11-28"), tomorrow: allDay("2026-11-29") } });
    expect(slot).toStrictEqual({ start: paris("13:30"), end: paris("13:40"), isNow: false, reason: "free" });
  });

  it("a day without windows follows the plain rule, with the reason 'free'", () => {
    // No windows at all (too few nights, or no wearable): free now, and nothing is said about energy.
    expect(nextSlot({ rules, now: paris("13:10"), busy: [], skipped: [], energy: { today: [], tomorrow: [] } })).toStrictEqual({
      start: paris("13:10"), end: paris("13:20"), isNow: true, reason: "free",
    });
    expect(nextSlot({ rules, now: paris("10:02"), busy: [], skipped: [], energy: { today: [], tomorrow } })).toMatchObject({ start: paris("10:02"), reason: "free" });
    // Not free now, today has none, tomorrow has some: today's first free slot is not passed over for tomorrow.
    const meeting = [busy("13:00", "13:30")];
    expect(nextSlot({ rules, now: paris("13:10"), busy: meeting, skipped: [], energy: { today: [], tomorrow } })).toMatchObject({ start: paris("13:30"), reason: "free" });
    // Not free now, today has windows and nothing passes, tomorrow has none: the first candidate, today.
    const slot = nextSlot({ rules, now: paris("22:20"), busy: [busy("22:00", "22:30")], skipped: [], energy: { today, tomorrow: [] } });
    expect(slot).toMatchObject({ start: paris("22:30"), isNow: false, reason: "free" });
    // Today is over and has no windows: tomorrow's windows are still respected.
    const overnight = nextSlot({ rules, now: paris("23:30"), busy: [busy("07:00", "07:25", "2026-11-29")], skipped: [], energy: { today: [], tomorrow } })!;
    expect([shown(overnight.start), overnight.reason]).toEqual(["2026-11-29 08:30", "free_and_energy"]);
  });

  it("no free slot today or tomorrow: null, as in the plain rule", () => {
    const blocked = [{ start: paris("00:00"), end: paris("23:59", "2026-11-29") }];
    expect(nextSlot({ rules, now: paris("10:00"), busy: blocked, skipped: [], energy })).toBeNull();
  });

  it("for every minute of the day: free now is never moved, a later pick is never earlier than the plain rule's, and the reason tells the truth", () => {
    const fixtureBusy = [busy("07:30", "08:15"), busy("09:00", "09:45"), busy("09:00", "10:00", "2026-11-29")];
    for (let minute = 0; minute < 24 * 60; minute += 1) {
      const now = parisInstant("2026-11-28", minute);
      const plain = nextSlot({ rules, now, busy: fixtureBusy, skipped: [] })!;
      const picked = nextSlot({ rules, now, busy: fixtureBusy, skipped: [], energy })!;
      if (plain.isNow) expect(picked).toMatchObject(plain);
      expect(picked.start >= plain.start).toBe(true);
      const windows = parisDay(picked.start) === "2026-11-28" ? today : tomorrow;
      const touches = windows.some((w) => picked.start < w.end && picked.end > w.start);
      expect(picked.reason).toBe(touches ? "free" : "free_and_energy");
      if (picked.reason === "free") expect(picked).toMatchObject(plain);
    }
  });
});

describe("the planned slot of a day (D-054)", () => {
  const day = "2026-11-28";
  const midnightAfter = parisInstant(addDays(day, 1), 0);
  // energy-2 windows: from midnight until after waking, the early afternoon, before bedtime.
  const lowEnergy: Interval[] = [{ start: parisInstant(day, 0), end: paris("08:23") }, busy("13:00", "15:21"), { start: paris("22:15"), end: midnightAfter }];
  const planned = (more: Partial<Parameters<typeof plannedSlot>[0]> = {}) => plannedSlot({ rules, day, busy: [], lowEnergy, ...more });
  const times = (slot: Interval | null) => slot && `${shown(slot.start)} to ${shown(slot.end)}`;

  it("is the first grid start in the day's window whose slot touches no low-energy window", () => {
    // 08:20 to 08:30 still touches the window that ends at 08:23; 08:25 is the first that does not.
    expect(times(planned())).toBe("2026-11-28 08:25 to 2026-11-28 08:35");
  });

  it("is free: a busy time moves it to the next free grid start outside the windows", () => {
    expect(times(planned({ busy: [busy("08:00", "09:02")] }))).toBe("2026-11-28 09:05 to 2026-11-28 09:15");
    // Busy all morning until 13:10: the afternoon window is skipped too.
    expect(times(planned({ busy: [busy("07:00", "13:10")] }))).toBe("2026-11-28 15:25 to 2026-11-28 15:35");
    // A busy time that only touches the slot leaves it free.
    expect(times(planned({ busy: [busy("08:00", "08:25"), busy("08:35", "09:00")] }))).toBe("2026-11-28 08:25 to 2026-11-28 08:35");
  });

  it("starts no earlier than `earliest` and ends no later than `latest`", () => {
    // Awake since 05:00: the first window ends at 06:00, and the day opens at 07:00.
    const early = [{ start: parisInstant(day, 0), end: paris("06:00") }];
    expect(times(planned({ lowEnergy: early }))).toBe("2026-11-28 07:00 to 2026-11-28 07:10");
    // Only 22:50 to 23:00 is left free and clear.
    const late = [{ start: parisInstant(day, 0), end: paris("22:50") }];
    expect(times(planned({ lowEnergy: late }))).toBe("2026-11-28 22:50 to 2026-11-28 23:00");
    expect(planned({ lowEnergy: [{ start: parisInstant(day, 0), end: paris("22:51") }] })).toBeNull();
  });

  it("does not read the time or the skipped slots: it takes neither, so today's may lie in the past", () => {
    expect(Object.keys({ rules, day, busy: [], lowEnergy } satisfies Parameters<typeof plannedSlot>[0]).sort()).toEqual(["busy", "day", "lowEnergy", "rules"]);
    expect(planned()).toStrictEqual({ start: paris("08:25"), end: paris("08:35") });
  });

  it("is null when the day has no windows, and when no free slot is outside them", () => {
    expect(planned({ lowEnergy: [] })).toBeNull();
    expect(planned({ lowEnergy: [{ start: parisInstant(day, 0), end: midnightAfter }] })).toBeNull();
    expect(planned({ busy: [busy("07:00", "23:00")] })).toBeNull();
    // Free only inside the windows.
    expect(planned({ busy: [busy("08:00", "13:00"), busy("15:00", "22:30")] })).toBeNull();
  });

  it("on another day it uses that day's own window", () => {
    const sunday = "2026-11-29";
    const windows = [{ start: parisInstant(sunday, 0), end: paris("08:57", sunday) }];
    expect(times(plannedSlot({ rules, day: sunday, busy: [busy("09:00", "10:00", sunday)], lowEnergy: windows }))).toBe("2026-11-29 10:00 to 2026-11-29 10:10");
  });
});

describe("a day's hours (slot-2, D-064)", () => {
  // The real file: Monday to Friday 09:00 to 17:00, Saturday and Sunday 07:00 to 22:00.
  const slot2 = SlotRules.parse(slotRulesFile);
  const friday = "2026-11-27";
  const saturday = "2026-11-28";
  const sunday = "2026-11-29";
  const monday = "2026-11-30";
  const next = (now: string, more: Partial<Parameters<typeof nextSlot>[0]> = {}) => {
    const slot = nextSlot({ rules: slot2, now, busy: [], skipped: [], ...more });
    return slot && `${shown(slot.start)}${slot.isNow ? " now" : ""}${slot.reason ? ` ${slot.reason}` : ""}`;
  };
  // energy-2's usual windows: from midnight until after waking, the early afternoon, before bedtime.
  const usual = (day: string): Interval[] => [{ start: parisInstant(day, 0), end: paris("08:23", day) }, busy("13:00", "15:21", day), { start: paris("22:15", day), end: parisInstant(addDays(day, 1), 0) }];

  it("on a weekday the 'now' slot is refused before 09:00 and after 16:50", () => {
    expect(next(paris("08:30", monday))).toBe("2026-11-30 09:00");
    expect(next(paris("08:59", monday))).toBe("2026-11-30 09:00");
    expect(next(paris("09:00", monday))).toBe("2026-11-30 09:00 now");
    expect(next(paris("16:50", monday))).toBe("2026-11-30 16:50 now");
    // 16:51 to 17:01 ends after 17:00, and no grid start is left today: Tuesday at 09:00.
    expect(next(paris("16:51", monday))).toBe("2026-12-01 09:00");
    // Without the hours, the same moments are "now".
    expect(nextSlot({ rules, now: paris("08:30", monday), busy: [], skipped: [] })!.isNow).toBe(true);
    expect(nextSlot({ rules, now: paris("16:51", monday), busy: [], skipped: [] })!.isNow).toBe(true);
  });

  it("at the weekend the 'now' slot runs from 07:00 and ends by 22:00", () => {
    expect(next(paris("06:58", saturday))).toBe("2026-11-28 07:00");
    expect(next(paris("07:00", saturday))).toBe("2026-11-28 07:00 now");
    expect(next(paris("21:50", saturday))).toBe("2026-11-28 21:50 now");
    // Saturday 21:55: refused, and the next is Sunday's first, at 07:00.
    expect(next(paris("21:55", saturday))).toBe("2026-11-29 07:00");
  });

  it("a later candidate on tomorrow uses tomorrow's hours", () => {
    // Sunday 21:55: Monday opens at 09:00, not at 07:00.
    expect(next(paris("21:55", sunday))).toBe("2026-11-30 09:00");
    // Friday 16:55, busy until 17:00: Saturday's first slot, 07:00.
    const busyFriday = [busy("16:00", "17:00", friday)];
    expect(next(paris("16:55", friday), { busy: busyFriday })).toBe("2026-11-28 07:00");
    // The same with the windows: Saturday's first slot from 07:00 outside them.
    expect(next(paris("16:55", friday), { busy: busyFriday, energy: { today: usual(friday), tomorrow: usual(saturday) } })).toBe("2026-11-28 08:25 free_and_energy");
    // Saturday 21:55 with the windows: Sunday's first clear slot.
    expect(next(paris("21:55", saturday), { energy: { today: usual(saturday), tomorrow: usual(sunday) } })).toBe("2026-11-29 08:25 free_and_energy");
    // Friday 16:55, busy until 17:00, and Saturday busy 07:00 to 10:00: 10:00.
    expect(next(paris("16:55", friday), { busy: [...busyFriday, busy("07:00", "10:00", saturday)] })).toBe("2026-11-28 10:00");
  });

  it("the horizon is the end of tomorrow's own window", () => {
    expect(slotHorizon(slot2, paris("12:00", friday))).toBe(paris("22:00", saturday));
    expect(slotHorizon(slot2, paris("12:00", saturday))).toBe(paris("22:00", sunday));
    expect(slotHorizon(slot2, paris("12:00", sunday))).toBe(paris("17:00", monday));
    expect(slotHorizon(slot2, paris("12:00", monday))).toBe(paris("17:00", "2026-12-01"));
  });

  it("the planned slot uses the day's own hours", () => {
    const planned = (day: string, more: Partial<Parameters<typeof plannedSlot>[0]> = {}) => {
      const slot = plannedSlot({ rules: slot2, day, busy: [], lowEnergy: usual(day), ...more });
      return slot && shown(slot.start);
    };
    // Saturday: the morning window ends at 08:23, so 08:25. Monday: the day opens at 09:00.
    expect(planned(saturday)).toBe("2026-11-28 08:25");
    expect(planned(monday)).toBe("2026-11-30 09:00");
    // Monday, busy until 16:50: 16:50 still ends by 17:00; busy until 16:52, nothing is left.
    expect(planned(monday, { busy: [busy("09:00", "16:50", monday)] })).toBe("2026-11-30 16:50");
    expect(planned(monday, { busy: [busy("09:00", "16:52", monday)] })).toBeNull();
    // Saturday, busy 07:00 to 10:00 and 21:00 to 22:00: 10:00.
    expect(planned(saturday, { busy: [busy("07:00", "10:00", saturday), busy("21:00", "22:00", saturday)] })).toBe("2026-11-28 10:00");
  });

  it("the seeded missed slot uses today's hours", () => {
    const missed = (now: string, busyTimes: Interval[], preferredStart = "10:00") => {
      const slot = seedMissedSlot({ rules: slot2, now, busy: busyTimes, preferredStart });
      return slot && `${shown(slot.start)}-${shown(slot.end).slice(11)}`;
    };
    // A preferred start before the day opens: Monday's first is 09:00, Saturday's 07:00.
    expect(missed(paris("18:00", monday), [], "08:00")).toBe("2026-11-30 09:00-09:10");
    expect(missed(paris("18:00", saturday), [], "06:00")).toBe("2026-11-28 07:00-07:10");
    // Monday busy 10:00 to 16:55: 16:55 to 17:05 ends after 17:00, so none.
    expect(missed(paris("18:00", monday), [busy("10:00", "16:55", monday)])).toBeNull();
    expect(missed(paris("18:00", monday), [busy("10:00", "16:50", monday)])).toBe("2026-11-30 16:50-17:00");
    // Saturday busy 10:00 to 21:55, reset at 23:30: 21:55 to 22:05 ends after 22:00, so none.
    expect(missed(paris("23:30", saturday), [busy("10:00", "21:55", saturday)])).toBeNull();
    // The demo's Saturday, busy 07:00 to 10:00: 10:00, once it has ended.
    expect(missed(paris("10:05", saturday), [busy("07:00", "10:00", saturday)])).toBeNull();
    expect(missed(paris("10:15", saturday), [busy("07:00", "10:00", saturday)])).toBe("2026-11-28 10:00-10:10");
  });
});
