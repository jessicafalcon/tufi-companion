// The voice that says the cue (D-212), against a fake of the browser's speech synthesis.
import { describe, expect, it } from "vitest";
import type { Exercise, Scorer } from "@/contract";
import { createCueVoice, pickVoice, voiceWanted, type Cue, type CueVoice, type SpeechEnv, type UtteranceLike, type VoiceLike } from "./cueVoice";
import { createSessionScorer, type ScorerKind, type ScorerModule } from "./scorers";

const voice = (name: string, lang: string, localService: boolean, isDefault = false): VoiceLike => ({ name, lang, localService, default: isDefault });

// What Chrome offers on a Mac, in short: the system's voices are on the device, Google's are not.
const samantha = voice("Samantha", "en-US", true);
const albert = voice("Albert", "en-US", true);
const daniel = voice("Daniel", "en-GB", true);
const thomas = voice("Thomas", "fr-FR", true);
const googleUs = voice("Google US English", "en-US", false);
const googleUk = voice("Google UK English Female", "en-GB", false);

/** A fake `speechSynthesis` that writes down what it was asked. */
function fakeSpeech(voices: VoiceLike[], options: { speakThrows?: boolean; cancelThrows?: boolean; voicesThrow?: boolean } = {}) {
  const log: string[] = [];
  const state = { voices };
  const env: SpeechEnv = {
    speech: {
      getVoices: () => {
        if (options.voicesThrow) throw new Error("getVoices failed");
        return state.voices;
      },
      speak: (u: UtteranceLike & { text?: string }) => {
        if (options.speakThrows) throw new Error("speak failed");
        log.push(`speak "${u.text}" with ${u.voice?.name} [${u.lang}]`);
      },
      cancel: () => {
        if (options.cancelThrows) throw new Error("cancel failed");
        log.push("cancel");
      },
    },
    newUtterance: (text) => ({ text, voice: null, lang: "" }) as UtteranceLike,
  };
  /** Only what was said, without the cancels. */
  const said = () => log.filter((l) => l.startsWith("speak")).map((l) => l.slice(7, l.indexOf('" with')));
  return { env, log, said, state };
}

const shrug: Cue = { checkpointId: "shrug", text: "Keep your shoulders down." };
const hold: Cue = { checkpointId: "hold", text: "Hold a little longer." };

function started(voices: VoiceLike[], options?: Parameters<typeof fakeSpeech>[1]) {
  const fake = fakeSpeech(voices, options);
  const v = createCueVoice(() => fake.env);
  v.started();
  return { ...fake, v };
}

describe("which voice says the cue", () => {
  it("is only ever an on-device English voice", () => {
    expect(pickVoice([googleUs, googleUk, thomas, daniel])).toBe(daniel);
    expect(pickVoice([googleUs, samantha])).toBe(samantha);
  });

  it("is none when the only English voices are not on the device, or the only on-device ones are not English", () => {
    expect(pickVoice([googleUs, googleUk])).toBeNull();
    expect(pickVoice([thomas, googleUs])).toBeNull();
    expect(pickVoice([])).toBeNull();
    // A remote voice that is the browser's default is still refused.
    expect(pickVoice([voice("Google US English", "en-US", false, true), thomas])).toBeNull();
    // A voice that does not say where it runs is not trusted.
    expect(pickVoice([{ name: "Unknown", lang: "en-US" } as unknown as VoiceLike])).toBeNull();
  });

  it("is the browser's default when that is on-device and English, then an ordinary voice before a novelty one", () => {
    expect(pickVoice([albert, daniel, voice("Karen", "en-AU", true, true)])?.name).toBe("Karen");
    expect(pickVoice([albert, daniel, samantha])?.name).toBe("Samantha");
    expect(pickVoice([voice("Thomas", "fr-FR", true, true), albert, daniel])?.name).toBe("Daniel");
    expect(pickVoice([albert, voice("Samantha (Enhanced)", "en-US", true)])?.name).toBe("Samantha (Enhanced)");
    expect(pickVoice([albert])?.name).toBe("Albert");
    expect(pickVoice([voice("Any", "en", true)])?.name).toBe("Any");
    expect(pickVoice([voice("Any", "en_GB", true)])?.name).toBe("Any");
    expect(pickVoice([voice("Esperanto", "eo", true), voice("Spanish", "es-ES", true)])).toBeNull();
  });
});

describe("saying a cue", () => {
  it("says it with the on-device English voice, in that voice's language", () => {
    const { v, log } = started([googleUs, thomas, samantha]);
    v.cue(shrug);
    expect(log).toEqual(["cancel", 'speak "Keep your shoulders down." with Samantha [en-US]']);
  });

  it("stays silent when there is no on-device English voice, and never falls back to a remote one", () => {
    const { v, log } = started([googleUs, googleUk, thomas]);
    v.cue(shrug);
    v.repEnded();
    v.cue(shrug);
    v.cue(hold);
    expect(log.filter((l) => l.startsWith("speak"))).toEqual([]);
  });

  it("stays silent while the browser has not listed its voices yet, and speaks once it has", () => {
    const { v, said, state } = started([]);
    v.cue(shrug);
    expect(said()).toEqual([]);
    // voiceschanged: the list is read afresh at the next cue.
    state.voices = [samantha];
    v.repEnded();
    v.cue(shrug);
    v.cue(hold);
    expect(said()).toEqual([hold.text]);
    v.repEnded();
    v.cue(hold);
    v.cue(shrug);
    expect(said()).toEqual([hold.text, shrug.text]);
  });

  it("asks for the voices when the scorer starts, so the browser has them loaded before the first cue", () => {
    let asked = 0;
    const fake = fakeSpeech([samantha]);
    const getVoices = fake.env.speech.getVoices;
    fake.env.speech.getVoices = () => {
      asked += 1;
      return getVoices();
    };
    const v = createCueVoice(() => fake.env);
    expect(asked).toBe(0);
    v.started();
    expect(asked).toBe(1);
    expect(fake.log).toEqual([]);
    // And a list that throws when asked does not stop the start.
    const broken = fakeSpeech([samantha], { voicesThrow: true });
    expect(() => createCueVoice(() => broken.env).started()).not.toThrow();
  });

  it("stays silent where there is no speech synthesis at all", () => {
    const v = createCueVoice(() => null);
    v.started();
    expect(() => {
      v.cue(shrug);
      v.repEnded();
      v.cue(null);
      v.stopped();
    }).not.toThrow();
    // The real lookup, here where there is no window.
    const real = createCueVoice();
    real.started();
    expect(() => real.cue(shrug)).not.toThrow();
  });
});

describe("once per appearance", () => {
  it("camera scorer: the cue during the rep, then the same cue when the rep ends, is said once", () => {
    const { v, said } = started([samantha]);
    v.cue(shrug); // during the rep (D-317)
    v.repEnded();
    v.cue(shrug); // the finished rep's own cue
    expect(said()).toEqual([shrug.text]);
  });

  it("the same cue for the next rep is said again", () => {
    const { v, said } = started([samantha]);
    v.cue(shrug);
    v.repEnded();
    v.cue(shrug);
    v.cue(shrug); // the next rep, during it
    v.repEnded();
    v.cue(shrug);
    expect(said()).toEqual([shrug.text, shrug.text]);
  });

  it("the same cue sent again within one rep is not repeated", () => {
    const { v, said } = started([samantha]);
    v.cue(shrug);
    v.cue(shrug);
    v.cue(shrug);
    expect(said()).toEqual([shrug.text]);
  });

  it("stand-in scorer: a cue only after each rep is said for each rep that has it", () => {
    const { v, said } = started([samantha]);
    v.cue(null); // the stand-in clears the cue when it starts
    v.repEnded();
    v.cue(shrug);
    v.repEnded();
    v.cue(shrug);
    v.repEnded();
    v.cue(null);
    v.repEnded();
    v.cue(shrug);
    expect(said()).toEqual([shrug.text, shrug.text, shrug.text]);
  });

  it("a new cue cancels the one being said and is said in its place", () => {
    const { v, log } = started([samantha]);
    v.cue(hold);
    v.cue(shrug); // a more important fault later in the same rep
    expect(log).toEqual(["cancel", `speak "${hold.text}" with Samantha [en-US]`, "cancel", `speak "${shrug.text}" with Samantha [en-US]`]);
  });

  it("a different cue when the rep ends replaces the one said during it, and the next rep starts afresh", () => {
    const { v, said } = started([samantha]);
    v.cue(hold);
    v.repEnded();
    v.cue(shrug);
    v.cue(shrug); // the next rep
    expect(said()).toEqual([hold.text, shrug.text, shrug.text]);
  });

  it("null stops the voice, and the cue is said again when it comes back", () => {
    const { v, log, said } = started([samantha]);
    v.cue(shrug);
    v.repEnded();
    v.cue(null);
    expect(log.at(-1)).toBe("cancel");
    v.cue(shrug);
    expect(said()).toEqual([shrug.text, shrug.text]);
  });

  it("a stopped scorer stops the voice, and a cue that arrives after the stop is not said", () => {
    const { v, log, said } = started([samantha]);
    v.cue(shrug);
    v.stopped();
    expect(log.at(-1)).toBe("cancel");
    v.cue(hold); // the last rep of a set: its cue arrives after the screen has stopped the scorer
    expect(said()).toEqual([shrug.text]);
    v.started();
    v.cue(shrug);
    expect(said()).toEqual([shrug.text, shrug.text]);
  });
});

describe("it cannot break the session", () => {
  it("survives a speak that throws, and tries again at the next cue", () => {
    const { v, log } = started([samantha], { speakThrows: true });
    expect(() => {
      v.cue(shrug);
      v.repEnded();
      v.cue(shrug);
      v.cue(hold);
      v.cue(null);
      v.stopped();
    }).not.toThrow();
    expect(log.filter((l) => l.startsWith("speak"))).toEqual([]);
  });

  it("survives a cancel or a voice list that throws", () => {
    const a = started([samantha], { cancelThrows: true });
    expect(() => {
      a.v.cue(shrug);
      a.v.cue(null);
      a.v.stopped();
    }).not.toThrow();
    // A cancel that failed does not stop the cue from being said.
    expect(a.said()).toEqual([shrug.text]);
    const b = started([samantha], { voicesThrow: true });
    expect(() => b.v.cue(shrug)).not.toThrow();
    expect(b.said()).toEqual([]);
  });

  it("survives a lookup of the browser's speech that throws", () => {
    const v = createCueVoice(() => {
      throw new Error("no window");
    });
    v.started();
    expect(() => {
      v.cue(shrug);
      v.cue(null);
      v.stopped();
    }).not.toThrow();
  });
});

describe("the switch", () => {
  it("is on for the camera scorer and off for the stand-in, and ?voice= overrides either way", () => {
    expect(voiceWanted(undefined, "camera")).toBe(true);
    expect(voiceWanted(undefined, "standin")).toBe(false);
    expect(voiceWanted("off", "camera")).toBe(false);
    expect(voiceWanted("on", "standin")).toBe(true);
    expect(voiceWanted("on", "camera")).toBe(true);
    expect(voiceWanted("off", "standin")).toBe(false);
    expect(voiceWanted(["off", "on"], "camera")).toBe(false);
    expect(voiceWanted("nonsense", "camera")).toBe(true);
    expect(voiceWanted("nonsense", "standin")).toBe(false);
  });
});

// The wiring: the scorer the session screen holds passes every cue on unchanged, and tells the voice.
describe("the session screen's scorer and the voice", () => {
  const exercise = { id: "lateral-raise" } as Exercise;

  /** A scorer whose callbacks the test calls by hand, as the camera scorer would. */
  function wired(kind: ScorerKind, query: string | undefined, speaker?: CueVoice) {
    let callbacks: Parameters<Scorer["start"]>[1] | null = null;
    const make = (k: ScorerKind): ScorerModule => ({ kind: k, Panel: () => null, scorer: { start: async (_e, on) => void (callbacks = on), stop: () => {} } });
    const fake = fakeSpeech([samantha]);
    const scorers = createSessionScorer(kind, make, { query, speaker: speaker ?? createCueVoice(() => fake.env) });
    const seen: (Cue | null)[] = [];
    const reps: number[] = [];
    const start = () => scorers.scorer.start(exercise, { status: () => {}, cue: (c) => void seen.push(c), rep: () => void reps.push(1) });
    return { scorers, start, on: () => callbacks!, seen, reps, said: fake.said, log: fake.log };
  }
  const rep = {} as Parameters<Parameters<Scorer["start"]>[1]["rep"]>[0];

  it("camera: the screen gets every cue as before, and the voice says each appearance once", async () => {
    const w = wired("camera", undefined);
    await w.start();
    w.on().cue(shrug);
    w.on().rep(rep);
    w.on().cue(shrug);
    w.on().rep(rep);
    w.on().cue(null);
    expect(w.seen).toEqual([shrug, shrug, null]);
    expect(w.reps).toHaveLength(2);
    expect(w.said()).toEqual([shrug.text]);
    expect(w.log.at(-1)).toBe("cancel");
  });

  it("stand-in: silent, and the cues reach the screen all the same", async () => {
    const w = wired("standin", undefined);
    await w.start();
    w.on().rep(rep);
    w.on().cue(shrug);
    w.scorers.scorer.stop();
    expect(w.seen).toEqual([shrug]);
    expect(w.log).toEqual([]); // switched off, the browser's speech is not touched at all
  });

  it("?voice=off silences the camera, ?voice=on makes the stand-in speak", async () => {
    const off = wired("camera", "off");
    await off.start();
    off.on().cue(shrug);
    expect(off.seen).toEqual([shrug]);
    expect(off.said()).toEqual([]);

    const on = wired("standin", "on");
    await on.start();
    on.on().rep(rep);
    on.on().cue(shrug);
    expect(on.said()).toEqual([shrug.text]);
  });

  it("stopping the scorer stops the voice", async () => {
    const w = wired("camera", undefined);
    await w.start();
    w.on().cue(shrug);
    w.scorers.scorer.stop();
    expect(w.log).toEqual(["cancel", `speak "${shrug.text}" with Samantha [en-US]`, "cancel"]);
  });

  it("a voice that throws from every call changes nothing for the screen or the scorer", async () => {
    const boom = () => {
      throw new Error("voice broke");
    };
    const w = wired("camera", undefined, { started: boom, cue: boom, repEnded: boom, stopped: boom });
    await expect(w.start()).resolves.toBeUndefined();
    expect(() => {
      w.on().cue(shrug);
      w.on().rep(rep);
      w.on().cue(null);
      w.scorers.scorer.stop();
    }).not.toThrow();
    expect(w.seen).toEqual([shrug, null]);
    expect(w.reps).toHaveLength(1);
  });
});
