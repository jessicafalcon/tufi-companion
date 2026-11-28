#!/usr/bin/env python3
"""Audit of the interval files against the daily files, for every twelfth user (84 of 1,000).

Usage:  python3 -I scripts/wearable/explore_intervals.py <dataset folder>
Reads only. Standard library only. Its output is quoted in docs/wearable-preprocessing.md.
"""
import csv, sys, statistics as st, collections, datetime as dt
root = sys.argv[1]
users = list(csv.DictReader(open(f"{root}/users.csv")))[::12]
P = dt.datetime.fromisoformat
def pct(xs, ps=(0, 1, 5, 25, 50, 75, 95, 99, 100)):
    xs = sorted(xs); n = len(xs)
    return ' '.join(f"p{p}={xs[min(n-1, int(p/100*n))]:.0f}" for p in ps) if n else 'none'
C = collections.Counter(); V = collections.defaultdict(list)
for u in users:
    uid = u['user_id']
    d = collections.defaultdict(dict)
    for r in csv.DictReader(open(f"{root}/daily/{uid}.csv")): d[r['day']][r['data_type']] = r['value']
    inbed = []; asleep = []; stages = []; hr = collections.defaultdict(dict); stp = collections.defaultdict(float); stp_slots = {}
    for r in csv.DictReader(open(f"{root}/epoch/{uid}.csv")):
        t = r['data_type_id']; a, b = P(r['start']), P(r['end'])
        if t == '2001': inbed.append((a, b))
        elif t == '2000': asleep.append((a, b))
        elif t in ('2002', '2003', '2005', '2006'): stages.append((a, b, t))
        elif t == '3000':
            h = float(r['value']); hr[a.date().isoformat()][a] = h; V['hr'].append(h)
            if h < 35 or h > 190: C['epoch HR <35 or >190'] += 1
        elif t == '1000':
            s = float(r['value']); stp[a.date().isoformat()] += s; stp_slots[a] = s; V['steps15'].append(s)
            if s > 2500: C['steps in 15 min > 2500'] += 1
    C['users'] += 1
    # periods per day (by end date)
    by_end = collections.defaultdict(list)
    for a, b in inbed: by_end[b.date().isoformat()].append((a, b))
    for a, b in inbed:
        V['inbed_len'].append((b - a).total_seconds() / 60)
    # overlap between in-bed periods
    s = sorted(inbed)
    for (a1, b1), (a2, b2) in zip(s, s[1:]):
        if a2 < b1: C['in-bed periods overlapping'] += 1
    for day, v in d.items():
        if 'SleepDuration' not in v: 
            if day in by_end: C['epoch has a sleep period, daily has no sleep row'] += 1
            continue
        C['daily nights'] += 1
        ps = by_end.get(day)
        if not ps: C['daily night with no epoch period ending that day'] += 1; continue
        V['periods_per_day'].append(len(ps))
        a, b = max(ps, key=lambda p: p[1] - p[0])
        tot_inbed = sum((y - x).total_seconds() for x, y in ps) / 60
        m_ep = sum((y - x).total_seconds() for x, y in asleep if any(pa <= x and y <= pb for pa, pb in ps)) / 60
        m = float(v['SleepDuration']); da, db = P(v['SleepStartTime']), P(v['SleepEndTime'])
        V['start_diff'].append(abs((da - a).total_seconds()) / 60); V['end_diff'].append(abs((db - b).total_seconds()) / 60)
        V['min_diff'].append(abs(m - m_ep)); V['min_signed'].append(m - m_ep)
        if abs((db - b).total_seconds()) > 3600: C['wake time differs by > 60 min'] += 1
        if abs(m - m_ep) > 60: C['minutes asleep differ by > 60'] += 1
        if m_ep < 180: C['epoch asleep < 3 h'] += 1
        if m < 180: C['daily asleep < 3 h'] += 1
        if m < 180 and m_ep >= 300: C['daily < 3 h but epoch >= 5 h'] += 1
        if m_ep > (tot_inbed + 1): C['epoch asleep > epoch in bed'] += 1
    # steps / HR epoch vs daily
    if hr:
        for day, slots in hr.items():
            V['hr_slots_per_day'].append(len(slots))
        for day, tot in stp.items():
            if 'Steps' in d.get(day, {}):
                ds = float(d[day]['Steps']); V['steps_ratio'].append(100 * tot / ds if ds else 0)
        # steps while asleep
        for a, b in asleep:
            t = a.replace(minute=a.minute // 15 * 15, second=0) + dt.timedelta(minutes=15)
            while t + dt.timedelta(minutes=15) <= b:
                C['15-min slots fully asleep'] += 1
                if stp_slots.get(t, 0) > 50: C['...with > 50 steps'] += 1
                t += dt.timedelta(minutes=15)
        days_hr = set(hr); days_daily = set(d)
        C['days with daily rows but no epoch HR'] += len(days_daily - days_hr); C['non-Fitbit user-days'] += len(days_daily)
print('== counts'); [print(f"  {k}: {v}") for k, v in C.items()]
for k, lab in [('periods_per_day', 'in-bed periods ending on a day'), ('inbed_len', 'in-bed period length, min'), ('start_diff', 'daily vs epoch sleep start, |min|'), ('end_diff', 'daily vs epoch wake, |min|'), ('min_diff', 'daily vs epoch minutes asleep, |min|'), ('min_signed', 'daily minus epoch minutes asleep'), ('hr', 'epoch HR'), ('steps15', 'steps per 15 min'), ('hr_slots_per_day', 'HR slots per day (96 = full)'), ('steps_ratio', 'epoch steps as % of daily steps')]:
    print(f"  {lab} n={len(V[k])}: {pct(V[k])}")
