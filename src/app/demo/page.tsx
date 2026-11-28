"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DemoAccounts } from "@/contract";
import { Screen, Text } from "@/components";
import { api, API_BASE, ApiFailure } from "../_lib/api";
import { StubMarker } from "../_lib/StubMarker";
import { forgetDemoKey, storeDemoKey, storedDemoKey } from "./demoKey";
import { DemoKeyView, DemoView, type KeyResult, type ResetResult } from "./DemoView";

/** The server said no (403 a wrong or missing key, 404 the demo is off), as opposed to not answering. */
const refused = (e: unknown) => e instanceof ApiFailure && e.status >= 400 && e.status < 500;

/** The member's way in with no key (D-062, D-074): the open-member route, back to Today. */
export const OPEN_MEMBER_HREF = `${API_BASE}/demo/open-member?next=/`;

// The /demo page (D-209, D-049, D-213, D-074, D-075). It first asks the server for the accounts with no
// key: with MEMBER_OPEN on that is answered, and the page shows the member and the reset with nothing to
// type. Refused, it asks for the demo key once per browser tab, as before. This page never writes a cookie.
export default function DemoScreen() {
  const router = useRouter();
  /** "starting" until the keyless request and the tab's stored key have been tried. `key` null: no key needed. */
  const [open, setOpen] = useState<{ key: string | null; accounts: DemoAccounts } | "starting" | null>("starting");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [keyResult, setKeyResult] = useState<KeyResult>(null);
  const [signIn, setSignIn] = useState<KeyResult>(null);
  const [reset, setReset] = useState<ResetResult>(null);
  const lock = useRef(false);
  const looked = useRef(false);

  /** One request at a time: a second tap while one is being sent is ignored. */
  const alone = async (work: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    await work();
    lock.current = false;
    setBusy(false);
  };

  /** Asks the server for the links with this key. Only an accepted key is kept. */
  const unlock = useCallback(async (key: string) => {
    try {
      const accounts = await api.demoAccounts(key);
      storeDemoKey(key);
      setOpen({ key, accounts });
      setTyped("");
      setKeyResult(null);
    } catch (e) {
      console.error("[tufi] the demo key was not accepted, or the request failed", e instanceof ApiFailure ? e.status : e);
      if (refused(e)) forgetDemoKey();
      setOpen(null);
      setKeyResult(refused(e) ? "refused" : "failed");
    }
  }, []);

  // First with no key (D-074); then a key accepted earlier in this tab, so a reload does not ask for it.
  // Looked for once: in development React runs an effect twice, which would ask the server twice.
  useEffect(() => {
    if (looked.current) return;
    looked.current = true;
    void (async () => {
      try {
        setOpen({ key: null, accounts: await api.demoAccounts() });
        return;
      } catch (e) {
        if (!refused(e)) console.error("[tufi] the demo accounts request failed", e instanceof ApiFailure ? e.status : e);
      }
      const kept = storedDemoKey();
      if (kept) await unlock(kept);
      else setOpen(null);
    })();
  }, [unlock]);

  const openMember = (key: string) =>
    alone(async () => {
      try {
        await api.demoSignIn(key, "member");
        router.push("/");
      } catch (e) {
        console.error("[tufi] the sign-in failed", e instanceof ApiFailure ? e.status : e);
        if (refused(e)) {
          // The key this tab holds is not the server's any more: ask for it again.
          forgetDemoKey();
          setOpen(null);
          setKeyResult("refused");
        } else setSignIn("failed");
      }
    });

  const onReset = (key: string | null) =>
    alone(async () => {
      try {
        await api.demoReset(key ?? undefined);
        setReset("done");
      } catch (e) {
        console.error("[tufi] the reset failed", e instanceof ApiFailure ? e.status : e);
        setReset(refused(e) ? "refused" : "failed");
      }
    });

  return (
    <Screen title="Tufi demo" note={<StubMarker />}>
      {open === "starting" ? (
        <Text tone="muted">Loading</Text>
      ) : open === null ? (
        <DemoKeyView
          typed={typed}
          busy={busy}
          result={keyResult}
          onKey={(key) => {
            setTyped(key);
            setKeyResult(null);
          }}
          onSubmit={() => {
            if (typed !== "") void alone(() => unlock(typed));
          }}
        />
      ) : (
        <DemoView
          accounts={open.accounts}
          busy={busy}
          signIn={signIn}
          reset={reset}
          memberHref={open.key === null ? OPEN_MEMBER_HREF : null}
          onOpenMember={() => {
            setSignIn(null);
            if (open.key !== null) void openMember(open.key);
          }}
          onReset={() => {
            setReset(null);
            void onReset(open.key);
          }}
        />
      )}
    </Screen>
  );
}
