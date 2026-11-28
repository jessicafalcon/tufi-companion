#!/usr/bin/env python3
"""Build the wearable fixture: one synthetic user's nights, cleaned.

Usage:  python3 -I scripts/wearable/preprocess.py <dataset folder> <user id> [output file]

Reads   <dataset>/users.csv and <dataset>/epoch/<user id>.csv (the Thryve synthetic dataset).
Writes  data/fixtures/wearable.json (git-ignored: the dataset's licence forbids passing it on).

The steps, in order (docs/wearable-preprocessing.md explains each one):
  1. Take the in-bed periods (data type 2001) and the asleep intervals (2000) from the interval file.
     The daily sleep rows (2000, 2100, 2101 in daily/) are not read.
  2. A period belongs to the day on which it ends.
  3. A day's night is its longest in-bed period. Equal lengths: the one that starts first.
  4. The night is kept only if it lasts MIN_PERIOD_MINUTES to MAX_PERIOD_MINUTES.
  5. Minutes asleep = the asleep intervals inside the night, clipped to it, rounded to a whole minute.
  6. Every day of the user's span appears once: as a night, or as a day without one, with the reason.
Nothing is filled in here. A missing night is filled by the energy rule when it runs (src/domain).

Standard library only. The same input gives the same output, byte for byte.
"""
import csv
import datetime as dt
import hashlib
import json
import os
import sys

VERSION = "wearable-fixture-1"
MIN_PERIOD_MINUTES = 180
MAX_PERIOD_MINUTES = 840
IN_BED, ASLEEP = "2001", "2000"


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def minutes(a, b):
    return (b - a).total_seconds() / 60


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    root, user_id = sys.argv[1], sys.argv[2]
    out = sys.argv[3] if len(sys.argv) > 3 else os.path.join("data", "fixtures", "wearable.json")
    users_file = os.path.join(root, "users.csv")
    epoch_file = os.path.join(root, "epoch", f"{user_id}.csv")

    user = next((u for u in csv.DictReader(open(users_file, encoding="utf-8")) if u["user_id"] == user_id), None)
    if user is None:
        sys.exit(f"{user_id} is not in users.csv")

    in_bed, asleep = [], []
    with open(epoch_file, encoding="utf-8") as f:
        for row in csv.DictReader(f):
            if row["data_type_id"] == IN_BED:
                in_bed.append((dt.datetime.fromisoformat(row["start"]), dt.datetime.fromisoformat(row["end"])))
            elif row["data_type_id"] == ASLEEP:
                asleep.append((dt.datetime.fromisoformat(row["start"]), dt.datetime.fromisoformat(row["end"])))

    by_end_day = {}
    for period in in_bed:
        by_end_day.setdefault(period[1].date(), []).append(period)

    first, last = dt.date.fromisoformat(user["first_day"]), dt.date.fromisoformat(user["last_day"])
    nights, without = [], []
    day = first
    while day <= last:
        periods = by_end_day.get(day, [])
        if not periods:
            without.append({"day": day.isoformat(), "reason": "no_period"})
        else:
            start, end = sorted(periods, key=lambda p: (-minutes(*p), p[0]))[0]
            length = minutes(start, end)
            if length < MIN_PERIOD_MINUTES:
                without.append({"day": day.isoformat(), "reason": "too_short"})
            elif length > MAX_PERIOD_MINUTES:
                without.append({"day": day.isoformat(), "reason": "too_long"})
            else:
                slept = sum(minutes(max(a, start), min(b, end)) for a, b in asleep if a < end and b > start)
                nights.append({
                    "day": day.isoformat(),
                    "start": start.isoformat(timespec="minutes"),
                    "end": end.isoformat(timespec="minutes"),
                    "minutesAsleep": int(slept + 0.5),
                })
        day += dt.timedelta(days=1)

    fixture = {
        "version": VERSION,
        "source": {
            "dataset": "hackathon_thryve_wearable_data_1k (synthetic, Thryve data type ids)",
            "userId": user_id,
            "device": user["data_source"],
            "firstDay": user["first_day"],
            "lastDay": user["last_day"],
            "usersCsvSha256": sha256(users_file),
            "epochFileSha256": sha256(epoch_file),
        },
        "cleaning": {"minPeriodMinutes": MIN_PERIOD_MINUTES, "maxPeriodMinutes": MAX_PERIOD_MINUTES},
        "times": "local wall-clock time, no zone, as in the dataset",
        "nights": nights,
        "daysWithoutNight": without,
    }
    text = json.dumps(fixture, indent=2, sort_keys=True) + "\n"
    os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
    with open(out, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)

    reasons = {}
    for w in without:
        reasons[w["reason"]] = reasons.get(w["reason"], 0) + 1
    span = (last - first).days + 1
    print(f"user {user_id} ({user['data_source']}), {user['first_day']} to {user['last_day']}: {span} days")
    print(f"in-bed periods read: {len(in_bed)}; asleep intervals read: {len(asleep)}")
    print(f"nights kept: {len(nights)}; days without a night: {len(without)} {dict(sorted(reasons.items()))}")
    print(f"wrote {out}, sha256 {hashlib.sha256(text.encode('utf-8')).hexdigest()}")


if __name__ == "__main__":
    main()
