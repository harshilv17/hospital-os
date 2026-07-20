"use client";
import { Loader2, Mic, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, inputCls } from "./ui";

const MODELS = [
  ["onnx-community/whisper-base", "Whisper Base (~150 MB, better)"],
  ["onnx-community/whisper-tiny", "Whisper Tiny (~75 MB, faster)"],
] as const;
const LANGS = [
  ["english", "Doctor speaks English"],
  ["hindi", "Doctor speaks Hindi / Hinglish → English"],
] as const;

let worker: Worker | null = null; // one model load per tab

/** Record the consultation and transcribe it in the browser. Calls onText with the transcript. */
export function Recorder({ onText }: { onText: (text: string) => void }) {
  const [state, setState] = useState<"idle" | "recording" | "loading" | "transcribing">("idle");
  const [seconds, setSeconds] = useState(0);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [model, setModel] = useState<string>(MODELS[0][0]);
  const [language, setLanguage] = useState<string>(LANGS[0][0]);
  const rec = useRef<MediaRecorder | null>(null);

  useEffect(() => {
    if (state !== "recording") return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [state]);

  async function start() {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const r = new MediaRecorder(stream);
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        transcribe(new Blob(chunks, { type: r.mimeType }));
      };
      r.start();
      rec.current = r;
      setSeconds(0);
      setState("recording");
    } catch {
      setError("Microphone permission is needed to record.");
    }
  }

  async function transcribe(blob: Blob) {
    setState("loading");
    // Whisper expects 16 kHz mono PCM.
    const ctx = new AudioContext({ sampleRate: 16_000 });
    const audio = (await ctx.decodeAudioData(await blob.arrayBuffer())).getChannelData(0);
    await ctx.close();

    worker ??= new Worker("/whisper-worker.js", { type: "module" });
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === "progress" && m.progress.status === "progress" && m.progress.file?.endsWith(".onnx")) {
        setProgress(`Downloading model ${Math.round(m.progress.progress)}% (first time only)`);
      } else if (m.type === "status") {
        setState("transcribing");
        setProgress("");
      } else if (m.type === "done") {
        setState("idle");
        if (m.text) onText(m.text);
        else setError("No speech detected. Try again closer to the microphone.");
      } else if (m.type === "error") {
        setState("idle");
        setError(`Transcription failed: ${m.error}`);
      }
    };
    worker.postMessage({ audio, model, language }, [audio.buffer]);
  }

  const busy = state === "loading" || state === "transcribing";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        {state === "recording" ? (
          <Button variant="danger" onClick={() => rec.current?.stop()}>
            <Square size={16} className="fill-current" /> Stop · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
          </Button>
        ) : (
          <Button onClick={start} disabled={busy}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Mic size={16} />}
            {state === "loading" ? progress || "Loading speech model…" : state === "transcribing" ? "Transcribing…" : "Record consultation"}
          </Button>
        )}
        {state === "recording" && <span className="size-2.5 animate-pulse rounded-full bg-red-600" aria-label="recording" />}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <select value={language} onChange={(e) => setLanguage(e.target.value)} disabled={busy} className={inputCls} aria-label="Spoken language">
          {LANGS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <select value={model} onChange={(e) => setModel(e.target.value)} disabled={busy} className={inputCls} aria-label="Speech model">
          {MODELS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <p className="text-xs text-stone-500">Speech is transcribed on this device. Audio is never uploaded.</p>
      {error && <p className="text-sm text-red-700">{error}</p>}
    </div>
  );
}
