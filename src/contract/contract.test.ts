import { describe, expect, it } from 'vitest';
import {
  CircleView,
  DayState,
  EnergyRules,
  EventType,
  circleVisibleEvents,
  dayTransitions,
  eventPayloads,
  eventStream,
  invitationTransitions,
  MemberCalendar,
  nudgeText,
  routineTransitions,
  SlotFacts,
  WearableFixture,
} from './index';

describe('contract', () => {
  it('gives every event type a payload schema and a stream', () => {
    for (const type of EventType.options) {
      expect(eventPayloads[type], type).toBeDefined();
      expect(eventStream[type], type).toBeDefined();
    }
  });

  it('lets the five beats run through the day transitions', () => {
    // The seed leaves the day at slot_proposed (10:00 missed, then "now").
    const beats = ['slot_accepted', 'circle_invited', 'session_started', 'session_scored', 'berries_awarded'] as const;
    let state: DayState = 'slot_proposed';
    for (const event of beats) {
      const transition = dayTransitions[event];
      expect(transition.from as readonly string[], `${event} from ${state}`).toContain(state);
      state = transition.to;
    }
    expect(state).toBe('berries_awarded');
  });

  it('lets a session start without the circle, and a missed slot be proposed again', () => {
    expect(dayTransitions.session_started.from).toContain('circle_suggested');
    expect(dayTransitions.slot_proposed.from).toContain('slot_skipped');
  });

  it('can reach every day state', () => {
    const reachable = new Set<string>(['no_slot']);
    for (const transition of Object.values(dayTransitions)) reachable.add(transition.to);
    expect([...reachable].sort()).toEqual([...DayState.options].sort());
  });

  it('only moves an invitation or a routine forward', () => {
    expect(invitationTransitions.circle_joined.from).toEqual(['invited']);
    expect(routineTransitions.routine_validated.from).toEqual(['sent']);
    expect(routineTransitions.routine_changed.from).toEqual(['sent']);
  });

  it('shows the circle no event that carries a count, an exercise or berries', () => {
    const withHealthData = ['set_recorded', 'berries_awarded', 'history_entry_recorded', 'routine_drafted'];
    for (const type of withHealthData) {
      expect(circleVisibleEvents as readonly string[]).not.toContain(type);
    }
  });

  it('refuses a circle view with any extra field', () => {
    const view = { memberFirstName: 'Nicolas', invitation: 'joined', session: 'finished', showedUp: true, canCheer: false };
    expect(CircleView.safeParse(view).success).toBe(true);
    expect(CircleView.safeParse({ ...view, metForm: 15 }).success).toBe(false);
    expect(CircleView.safeParse({ ...view, ache: 'neck' }).success).toBe(false);
  });
});

describe('the member calendar (D-051)', () => {
  const interval = { start: '2026-11-28T08:00:00.000Z', end: '2026-11-28T09:00:00.000Z' };
  const day = (d: string) => ({ day: d, window: interval, busy: [interval], free: [] });
  const calendar = {
    now: '2026-11-28T07:00:00.000Z',
    answeredBy: 'fixture',
    days: ['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map(day),
  };
  it('holds seven days of start and end times', () => {
    expect(MemberCalendar.safeParse(calendar).success).toBe(true);
    expect(MemberCalendar.safeParse({ ...calendar, days: calendar.days.slice(0, 6) }).success).toBe(false);
  });
  it('refuses a title, a guest or a calendar name anywhere', () => {
    const withBusy = (busy: object) => ({ ...calendar, days: [{ ...day('2026-11-28'), busy: [busy] }, ...calendar.days.slice(1)] });
    expect(MemberCalendar.safeParse(withBusy({ ...interval, summary: 'Dentist' })).success).toBe(false);
    expect(MemberCalendar.safeParse(withBusy({ ...interval, attendees: ['x'] })).success).toBe(false);
    expect(MemberCalendar.safeParse({ ...calendar, calendarName: 'Work' }).success).toBe(false);
  });
});

describe('picking the slot by energy (D-053)', () => {
  const slot = { start: '2026-11-28T14:25:00.000Z', end: '2026-11-28T14:35:00.000Z' };
  it('keeps a stored slot_proposed valid, with or without the new fields', () => {
    const payload = eventPayloads.slot_proposed;
    expect(payload.safeParse({ ...slot, ruleVersion: 'slot-1@00000000' }).success).toBe(true);
    expect(payload.safeParse({ ...slot, ruleVersion: 'slot-1@00000000', reason: 'free_and_energy', energyRuleVersion: 'energy-1@00000000' }).success).toBe(true);
    expect(payload.safeParse({ ...slot, ruleVersion: 'slot-1@00000000', reason: 'rested' }).success).toBe(false);
  });
  it('reads the energy rules and a fixture night, and refuses a fixture time with a zone', () => {
    const rules = { version: 'energy-1', baselineNights: 28, minValidNights: 14, wakeLowMinutes: 60, dipStart: '13:00', dipMinutes: 90, dipMaxExtraMinutes: 90, eveningLowMinutesBeforeBedtime: 120, fixtureShiftWeeks: 52 };
    expect(EnergyRules.safeParse(rules).success).toBe(true);
    expect(EnergyRules.safeParse({ ...rules, dipStart: '25:00' }).success).toBe(false);
    const night = { day: '2025-11-29', start: '2025-11-28T23:10', end: '2025-11-29T07:05', minutesAsleep: 431 };
    expect(WearableFixture.safeParse({ version: 'wearable-fixture-1', nights: [night] }).success).toBe(true);
    expect(WearableFixture.safeParse({ version: 'wearable-fixture-1', nights: [{ ...night, end: '2025-11-29T07:05:00.000Z' }] }).success).toBe(false);
  });
  it('lets the slot facts say only that energy was considered, never a number', () => {
    const facts = { memberFirstName: 'Nicolas', aches: [], skippedSlotLabel: null, proposedSlotLabel: '15:25', exerciseCount: 3, minutes: 10, validated: true };
    expect(SlotFacts.safeParse({ ...facts, energy: true }).success).toBe(true);
    expect(SlotFacts.safeParse({ ...facts, energy: 367 }).success).toBe(false);
  });
});

describe('the nudge (D-054)', () => {
  it('has four fixed texts, and says "with energy" only when told to', () => {
    expect(nudgeText('daily', true, 'https://t.example')).toBe("Tufi: you're free and with energy right now. Ten minutes? https://t.example");
    expect(nudgeText('missed', true, 'https://t.example')).toBe("Tufi: this morning slipped by. You're free and with energy now. Ten minutes? https://t.example");
    expect(nudgeText('daily', false, 'x')).toBe("Tufi: you're free right now. Ten minutes? x");
    expect(nudgeText('missed', false, 'x')).toBe("Tufi: this morning slipped by. You're free now. Ten minutes? x");
  });
  it('stores no text and no phone number in the event', () => {
    const payload = eventPayloads.nudge_sent;
    expect(payload.safeParse({ kind: 'missed', energy: true, channel: 'whatsapp', delivered: true }).success).toBe(true);
    expect(Object.keys(payload.shape).sort()).toEqual(['channel', 'delivered', 'energy', 'kind']);
  });
});
