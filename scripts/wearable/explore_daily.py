#!/usr/bin/env python3
"""Audit of the daily files of every user: gaps, impossible values, outliers.

Usage:  python3 -I scripts/wearable/explore_daily.py <dataset folder>
Reads only. Standard library only. Its output is quoted in docs/wearable-preprocessing.md.
"""
import csv, sys, statistics as st, collections, datetime as dt
root = sys.argv[1]
users = list(csv.DictReader(open(f"{root}/users.csv")))
P = lambda s: dt.datetime.fromisoformat(s)
def pct(xs, ps=(0, 1, 5, 25, 50, 75, 95, 99, 100)):
    xs = sorted(xs); n = len(xs)
    return ' '.join(f"p{p}={xs[min(n-1, int(p/100*n))]:.0f}" for p in ps)
C = collections.Counter(); vals = collections.defaultdict(list); ex = collections.defaultdict(list)
gap_runs = []; miss_share = collections.defaultdict(list)
for u in users:
    uid = u['user_id']; d = collections.defaultdict(dict); seen = set()
    for r in csv.DictReader(open(f"{root}/daily/{uid}.csv")):
        k = (r['day'], r['data_type'])
        if k in seen: C['duplicate day/type rows'] += 1
        seen.add(k); d[r['day']][r['data_type']] = r['value']
    listed = set(u['daily_data_types'].split()); 
    C['users'] += 1
    first, last = dt.date.fromisoformat(u['first_day']), dt.date.fromisoformat(u['last_day'])
    span = (last - first).days + 1
    if sorted(d)[0] != u['first_day'] or sorted(d)[-1] != u['last_day']: C['users.csv first/last mismatch'] += 1
    if len(d) != int(u['days_with_data']): C['users.csv days_with_data mismatch'] += 1
    C['user-days in span'] += span; C['user-days with any row'] += len(d)
    # gap runs
    run = 0
    for i in range(span):
        day = (first + dt.timedelta(days=i)).isoformat()
        if day not in d: run += 1
        elif run: gap_runs.append(run); run = 0
    types = ['Steps', 'SleepDuration', 'SleepStartTime', 'SleepEndTime'] + (['HeartRateResting'] if '3001' in listed else []) + (['VO2max'] if '3030' in listed else [])
    for t in types:
        miss_share[t].append(1 - sum(1 for v in d.values() if t in v) / span)
    prev_rhr = None
    for day in sorted(d):
        v = d[day]; C['days'] += 1
        if 'Steps' in v:
            s = float(v['Steps']); vals['Steps'].append(s)
            if s == 0: C['steps == 0'] += 1
            if s < 500: C['steps < 500'] += 1
            if s > 40000: C['steps > 40000'] += 1; ex['steps>40000'].append((uid, day, s))
        if 'HeartRateResting' in v:
            h = float(v['HeartRateResting']); vals['RHR'].append(h)
            if h < 35 or h > 100: C['RHR <35 or >100'] += 1; ex['rhr'].append((uid, day, h))
            if prev_rhr is not None and abs(h - prev_rhr) >= 10: C['RHR day-to-day jump >= 10'] += 1
            prev_rhr = h
        if 'VO2max' in v:
            x = float(v['VO2max']); vals['VO2max'].append(x)
        has = [t in v for t in ('SleepDuration', 'SleepStartTime', 'SleepEndTime')]
        if any(has) and not all(has): C['sleep: only some of the 3 fields'] += 1
        if all(has):
            C['sleep nights'] += 1
            m = float(v['SleepDuration']); a, b = P(v['SleepStartTime']), P(v['SleepEndTime'])
            span_min = (b - a).total_seconds() / 60
            vals['SleepDuration'].append(m); vals['span'].append(span_min)
            if b.date().isoformat() != day: C['sleep end not on the row day'] += 1; ex['endday'].append((uid, day, v['SleepStartTime'], v['SleepEndTime'], m))
            if span_min <= 0: C['sleep end <= start'] += 1
            if m > span_min + 1: C['minutes asleep > end - start'] += 1; ex['m>span'].append((uid, day, v['SleepStartTime'], v['SleepEndTime'], m))
            if m < 180: C['asleep < 3 h'] += 1
            if m > 660: C['asleep > 11 h'] += 1
            if span_min > 14*60: C['end - start > 14 h'] += 1; ex['span>14h'].append((uid, day, v['SleepStartTime'], v['SleepEndTime'], m))
            if span_min > 0 and m / span_min < 0.6: C['asleep < 60% of end - start'] += 1
            if 10 <= a.hour < 19: C['sleep start between 10:00 and 19:00'] += 1
            if 12 <= b.hour < 24 and b.date().isoformat() == day: C['sleep end after noon'] += 1
            vals['start_h'].append((a.hour + a.minute/60 - 12) % 24); vals['end_h'].append(b.hour + b.minute/60)
print('== counts'); [print(f"  {k}: {v}") for k, v in C.items()]
print('== distributions')
for k in ('Steps', 'SleepDuration', 'span', 'RHR', 'VO2max'): print(f"  {k} n={len(vals[k])}: {pct(vals[k])}")
print('  sleep start, hours after noon:', pct([x*10 for x in vals['start_h']]), '(x10)')
print('  sleep end, hour of day:', pct([x*10 for x in vals['end_h']]), '(x10)')
print('== missing share of days in span, per user'); [print(f"  {k} (users={len(v)}): mean={st.mean(v):.3f} max={max(v):.3f} users>10%={sum(x>0.1 for x in v)}") for k, v in miss_share.items()]
print('== runs of days with no row at all: n=%d' % len(gap_runs), pct(gap_runs) if gap_runs else '')
print('== examples'); [print(' ', k, v[:4]) for k, v in ex.items()]
