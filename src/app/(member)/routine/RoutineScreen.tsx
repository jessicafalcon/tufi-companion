"use client";

import { useState } from "react";
import type { MemberToday } from "@/contract";
import { Page, Row, Text } from "@/components";
import { api } from "../../_lib/api";
import { ScreenNotes } from "../../_lib/ScreenNotes";
import { useTap } from "../../_lib/useTap";
import { useMemberToday } from "../MemberTodayProvider";
import { changesOf, dropOnto, localFrom, moved, routineSubtitle, type ExerciseFiles } from "./routineEdits";
import { RoutineStatusPill, RoutineView, type Draft, type Notices } from "./RoutineView";

// The routine page (D-059, D-237): the server's routine, and the page's own copy for local edits.
export function RoutineScreen({ files }: { files: ExerciseFiles }) {
  const { today, version, reconnecting, refresh } = useMemberToday();
  if (!today) {
    return (
      <Page title="Routine" note={<ScreenNotes reconnecting={reconnecting} />}>
        <Text tone="muted">Loading</Text>
      </Page>
    );
  }
  // The page's copy starts again whenever the server's routine changes (a send, a reviewer's change).
  const serverKey = JSON.stringify([today.routine.id, today.routine.status, today.routine.exercises]);
  return <RoutineEditor key={serverKey} today={today} files={files} reconnecting={reconnecting} refresh={refresh} version={version} />;
}

function RoutineEditor({
  today,
  files,
  reconnecting,
  refresh,
  version,
}: {
  today: MemberToday;
  files: ExerciseFiles;
  reconnecting: boolean;
  refresh: () => Promise<number>;
  version: number;
}) {
  const { routine } = today;
  const { busy, tap, failed } = useTap(refresh, version);
  const [local, setLocal] = useState(() => localFrom(routine, files));
  const [editing, setEditing] = useState<{ index: number; draft: Draft } | null>(null);
  const [notices, setNotices] = useState<Notices>({ add: false, upload: false, sendChanges: false });
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const changes = changesOf(routine, local, files);

  // The page's own copy's count: a removed exercise leaves it (the code review of D-237).
  const subtitle = routineSubtitle(local.length, today.day.proposedSlot);

  const on = {
    edit: (index: number) => {
      const e = local[index];
      setEditing({ index, draft: { sets: e.sets, reps: e.reps, formCheck: e.formCheck } });
    },
    draft: (patch: Partial<Draft>) => setEditing((open) => (open ? { ...open, draft: { ...open.draft, ...patch } } : open)),
    save: () => {
      if (!editing) return;
      const { sets, reps, formCheck } = editing.draft;
      setLocal((list) => list.map((e, i) => (i === editing.index ? { ...e, sets: Math.max(1, Math.round(sets) || 1), reps: Math.max(1, Math.round(reps) || 1), formCheck } : e)));
      setEditing(null);
    },
    cancel: () => setEditing(null),
    remove: () => {
      if (!editing) return;
      setLocal((list) => list.filter((_, i) => i !== editing.index));
      setEditing(null);
    },
    move: (from: number, to: number) => {
      setLocal((list) => moved(list, from, to));
      setEditing(null);
    },
    dragStart: (index: number) => setDragFrom(index),
    // A drag that ends anywhere, dropped or not, forgets where it started.
    dragEnd: () => setDragFrom(null),
    dropOn: (index: number) => {
      const next = dropOnto({ local, editing, dragFrom }, index);
      setLocal(next.local);
      setEditing(next.editing);
      setDragFrom(next.dragFrom);
    },
    add: () => setNotices((n) => ({ ...n, add: true })),
    pick: () => setNotices((n) => ({ ...n, upload: true })),
    // The real send, while the routine is drafted and the page has no local edit (task 2.7).
    send: tap(api.sendRoutine),
    // Local edits are never sent (D-059 (6), D-237).
    sendChanges: () => setNotices((n) => ({ ...n, sendChanges: true })),
    traceOptIn: (enabled: boolean) => tap(() => api.setTraceOptIn(enabled))(),
  };

  return (
    <Page
      title="Routine"
      subtitle={subtitle}
      note={
        <Row>
          <RoutineStatusPill routine={routine} changes={changes.length} />
          <ScreenNotes reconnecting={reconnecting} />
        </Row>
      }
    >
      <RoutineView routine={routine} history={today.history} files={files} local={local} changes={changes} editing={editing} notices={notices} busy={busy} tapFailed={failed} on={on} />
    </Page>
  );
}
