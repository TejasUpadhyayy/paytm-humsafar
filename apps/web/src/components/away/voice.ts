"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { Key } from "@/lib/i18n";
import { useSurface } from "@/lib/surface";

/** The browser speech API is not in TypeScript's DOM types yet. */
interface Recognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type RecognitionClass = new () => Recognition;

function recognitionClass(): RecognitionClass | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export type VoiceState = "idle" | "listening" | "writing";

interface Options {
  lang: string;
  onText: (text: string) => void;
  onProblem: (key: Key) => void;
}

/**
 * Speech to text. Uses the browser's own recogniser where there is one, and otherwise records and
 * sends the clip to the server's transcription provider.
 */
export function useVoice({ lang, onText, onProblem }: Options) {
  const surface = useSurface();
  const [state, setState] = useState<VoiceState>("idle");
  const analyser = useRef<AnalyserNode | null>(null);
  const cleanup = useRef<(() => void) | null>(null);
  const finish = useRef<(() => void) | null>(null);

  const release = useCallback(() => {
    cleanup.current?.();
    cleanup.current = null;
    finish.current = null;
    analyser.current = null;
  }, []);
  useEffect(() => release, [release]);

  /** Opens the microphone for the level meter, and for recording when there is no recogniser. */
  const listen = useCallback(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const context = new AudioContext();
    const node = context.createAnalyser();
    node.fftSize = 256;
    node.smoothingTimeConstant = 0.75;
    context.createMediaStreamSource(stream).connect(node);
    analyser.current = node;
    return {
      stream,
      close: () => {
        stream.getTracks().forEach((track) => track.stop());
        void context.close();
      },
    };
  }, []);

  const transcribe = useCallback(
    async (blob: Blob) => {
      setState("writing");
      const form = new FormData();
      form.append("audio", blob, "speech.webm");
      try {
        const { text } = await api<{ text: string }>(surface, "/speech", { form });
        if (text.trim()) onText(text.trim());
        else onProblem("away.notHeard");
      } catch (error) {
        onProblem(error instanceof ApiError && error.code === "no_speech_provider" ? "away.noMic" : "away.notHeard");
      } finally {
        setState("idle");
      }
    },
    [surface, onText, onProblem],
  );

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) return onProblem("away.noMic");
    const Recogniser = recognitionClass();
    const android = /android/i.test(navigator.userAgent);
    setState("listening");

    if (Recogniser) {
      const recogniser = new Recogniser();
      recogniser.lang = lang;
      recogniser.interimResults = true;
      // Android repeats earlier words in continuous mode.
      recogniser.continuous = !android;
      let heard = false;
      let failed = false;
      recogniser.onresult = (event) => {
        heard = true;
        onText(
          Array.from(event.results, (result) => result[0]?.transcript ?? "")
            .join(" ")
            .replace(/\s+/g, " ")
            .trim(),
        );
      };
      recogniser.onerror = ({ error }) => {
        if (error === "aborted") return;
        failed = true;
        onProblem(
          error === "not-allowed" ? "away.micBlocked" : error === "no-speech" ? "away.notHeard" : "away.noMic",
        );
      };
      recogniser.onend = () => {
        release();
        setState("idle");
        if (!heard && !failed) onProblem("away.notHeard");
      };
      finish.current = () => recogniser.stop();
      cleanup.current = () => {
        recogniser.onend = null;
        recogniser.abort();
      };
      recogniser.start();
      // Android allows one microphone user at a time, so the meter stays off there.
      if (!android)
        await listen()
          .then(({ close }) => {
            const stopRecogniser = cleanup.current;
            if (!stopRecogniser) return close();
            cleanup.current = () => {
              stopRecogniser();
              close();
            };
          })
          .catch(() => undefined);
      return;
    }

    try {
      const { stream, close } = await listen();
      const recorder = new MediaRecorder(stream);
      const parts: Blob[] = [];
      recorder.ondataavailable = (event) => parts.push(event.data);
      recorder.onstop = () => {
        release();
        void transcribe(new Blob(parts, { type: recorder.mimeType }));
      };
      cleanup.current = close;
      finish.current = () => recorder.stop();
      recorder.start();
    } catch {
      release();
      setState("idle");
      onProblem("away.micBlocked");
    }
  }, [lang, listen, onProblem, onText, release, transcribe]);

  const stop = useCallback(() => finish.current?.(), []);
  return { state, start, stop, analyser };
}
