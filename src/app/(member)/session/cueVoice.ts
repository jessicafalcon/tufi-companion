// A voice says the cue (D-212). No React here, and nothing that can stop the session: every call
// into the browser is guarded, and a failure is silence. The cue on screen never depends on this.
//
// Nothing leaves the device: only a voice the browser marks as on-device (`localService`) and
// English is ever used. A browser's other voices may send the text to a server; with no on-device
// English voice there is no speech at all.

/** The parts of a browser voice this module reads. */
export type VoiceLike = { name: string; lang: string; localService: boolean; default?: boolean };

/** The parts of an utterance this module sets. */
export type UtteranceLike = { voice: VoiceLike | null; lang: string };

/** The parts of `window.speechSynthesis` this module calls. */
export type SpeechLike = {
  getVoices(): VoiceLike[];
  speak(utterance: UtteranceLike): void;
  cancel(): void;
};

export type SpeechEnv = { speech: SpeechLike; newUtterance: (text: string) => UtteranceLike };

export type Cue = { checkpointId: string; text: string };

export type CueVoice = {
  /** The scorer started on an exercise: cues are listened to from here. */
  started(): void;
  /** What the scorer's `cue` callback was given. */
  cue(cue: Cue | null): void;
  /** The scorer reported a finished rep. The next cue it sends is that rep's own. */
  repEnded(): void;
  /** The scorer was stopped: the cue leaves the screen, speech stops, later cues are not said. */
  stopped(): void;
};

/**
 * Ordinary voices of macOS, tried in this order when the browser's default voice is not an
 * on-device English one. Without this the first English voice in the browser's list would be
 * used, which on macOS is a novelty voice. A name not on the machine is skipped.
 */
export const PREFERRED_VOICES = ["Samantha", "Daniel", "Karen", "Moira", "Tessa", "Rishi", "Alex"];

const isEnglish = (lang: string) => /^en([-_]|$)/i.test(lang);

/**
 * The voice to speak with, or null for silence. Only an on-device English voice can be returned:
 * the browser's default if it is one, then a preferred name, then the first in the browser's order.
 */
export function pickVoice(voices: readonly VoiceLike[]): VoiceLike | null {
  const allowed = voices.filter((v) => v.localService === true && typeof v.lang === "string" && isEnglish(v.lang));
  if (allowed.length === 0) return null;
  const byDefault = allowed.find((v) => v.default === true);
  if (byDefault) return byDefault;
  for (const name of PREFERRED_VOICES) {
    const named = allowed.find((v) => v.name === name || v.name.startsWith(`${name} `));
    if (named) return named;
  }
  return allowed[0];
}

/** `?voice=on` or `?voice=off` decides; otherwise the camera scorer speaks and the stand-in does not. */
export function voiceWanted(query: string | string[] | undefined, scorer: "camera" | "standin"): boolean {
  const asked = Array.isArray(query) ? query[0] : query;
  if (asked === "on") return true;
  if (asked === "off") return false;
  return scorer === "camera";
}

/** The browser's speech synthesis, or null where there is none (the server, an old browser). */
export function browserSpeech(): SpeechEnv | null {
  try {
    if (typeof window === "undefined") return null;
    const speech = window.speechSynthesis;
    const Utterance = window.SpeechSynthesisUtterance;
    if (!speech || typeof Utterance !== "function") return null;
    return { speech: speech as unknown as SpeechLike, newUtterance: (text) => new Utterance(text) as unknown as UtteranceLike };
  } catch {
    return null;
  }
}

/**
 * Says each cue once per appearance.
 *
 * The camera scorer sends a cue during a rep as soon as a fault is seen, and the finished rep's
 * cue again right after reporting the rep (D-317). So within one rep the same cue can arrive
 * twice, and is said once; the same cue for the next rep is a new appearance and is said again.
 * A different cue replaces the one being said. `null` stops the voice.
 *
 * `env` is asked for at every use: the voices of a browser arrive a moment after the page (the
 * `voiceschanged` event), so the list is read afresh for each cue, and an empty list is silence.
 */
export function createCueVoice(env: () => SpeechEnv | null = browserSpeech): CueVoice {
  let listening = false;
  /** The cue already said for the rep in progress. */
  let said: string | null = null;
  /** A rep was just reported: the next cue is that rep's own, and closes it. */
  let repJustEnded = false;
  /** Held so the browser does not drop an utterance that is still being said. */
  const held: { utterance: UtteranceLike | null } = { utterance: null };

  const quiet = (speech: SpeechLike) => {
    try {
      speech.cancel();
    } catch {
      // Silence is the fallback.
    }
    held.utterance = null;
  };

  const say = (text: string) => {
    try {
      const found = env();
      if (!found) return;
      const voice = pickVoice(found.speech.getVoices() ?? []);
      // A new cue replaces the one being said, also when this one cannot be said.
      quiet(found.speech);
      if (!voice) return;
      const utterance = found.newUtterance(text);
      // Both are set: an utterance with no voice of its own would get the browser's default,
      // which may be a voice that is not on the device.
      utterance.voice = voice;
      utterance.lang = voice.lang;
      held.utterance = utterance;
      found.speech.speak(utterance);
    } catch {
      held.utterance = null;
    }
  };

  const silence = () => {
    try {
      const found = env();
      if (found) quiet(found.speech);
    } catch {
      held.utterance = null;
    }
  };

  return {
    started() {
      listening = true;
      said = null;
      repJustEnded = false;
      // A browser's first answer is an empty list, and asking is what makes it load its voices.
      // Asking here, when the scorer starts, has them ready by the time a cue comes.
      try {
        env()?.speech.getVoices();
      } catch {
        // Silence is the fallback.
      }
    },
    cue(cue) {
      if (!listening) return;
      const closesRep = repJustEnded;
      repJustEnded = false;
      if (cue === null) {
        said = null;
        silence();
        return;
      }
      const key = `${cue.checkpointId}\n${cue.text}`;
      const alreadySaid = key === said;
      // After a rep's own cue the next rep begins: the same cue then counts as new.
      said = closesRep ? null : key;
      if (!alreadySaid) say(cue.text);
    },
    repEnded() {
      repJustEnded = true;
    },
    stopped() {
      listening = false;
      said = null;
      repJustEnded = false;
      silence();
    },
  };
}
