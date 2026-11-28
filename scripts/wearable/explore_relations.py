#!/usr/bin/env python3
"""Does a night relate to the day after it? Per behaviour cluster, over the first 200 users.

Usage:  python3 -I scripts/wearable/explore_relations.py <dataset folder>
Reads only. Standard library only. Its output is quoted in docs/wearable-preprocessing.md.
"""
import csv, sys, statistics as st, collections, datetime as dt
root = sys.argv[1]
users = list(csv.DictReader(open(f"{root}/users.csv")))
def corr(x, y):
    if len(x) < 30: return None
    mx, my = st.mean(x), st.mean(y)
    sx, sy = st.pstdev(x), st.pstdev(y)
    if sx == 0 or sy == 0: return None
    return sum((a-mx)*(b-my) for a, b in zip(x, y))/len(x)/sx/sy
def daily(u):
    d = collections.defaultdict(dict)
    for r in csv.DictReader(open(f"{root}/daily/{u}.csv")):
        d[r['day']][r['data_type']] = r['value']
    return d
# 1. daily-level correlations across a sample of users, by profile
res = collections.defaultdict(lambda: collections.defaultdict(list))
for u in users[:200]:
    d = daily(u['user_id'])
    days = sorted(d)
    sl, stp, rhr, rhr_next, stp_prev = [], [], [], [], []
    a=[];b=[];c=[];e=[];f=[];g=[]
    for i, day in enumerate(days):
        v = d[day]
        if 'SleepDuration' in v and 'Steps' in v:
            a.append(float(v['SleepDuration'])); b.append(float(v['Steps']))
        if 'SleepDuration' in v and 'HeartRateResting' in v:
            c.append(float(v['SleepDuration'])); e.append(float(v['HeartRateResting']))
        if i and 'Steps' in d[days[i-1]] and 'SleepDuration' in v:
            f.append(float(d[days[i-1]]['Steps'])); g.append(float(v['SleepDuration']))
    p = u['profile']
    for k, (x, y) in {'sleep~steps_same_day': (a, b), 'sleep~restHR': (c, e), 'steps_prev~sleep': (f, g)}.items():
        r = corr(x, y)
        if r is not None: res[p][k].append(r)
    res[p]['sleep_mean'].append(st.mean(a)); res[p]['sleep_sd'].append(st.pstdev(a))
for p in sorted(res):
    print('profile', p, {k: (round(st.mean(v), 2), round(min(v), 2), round(max(v), 2)) for k, v in res[p].items()})
