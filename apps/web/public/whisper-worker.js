// Speech-to-text in the browser with Whisper (transformers.js).
// The model downloads once, is cached by the browser, and the audio never leaves the device.
import { pipeline } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2";

let asr = null;
let loadedModel = null;

async function load(model) {
  if (asr && loadedModel === model) return asr;
  const progress_callback = (p) => self.postMessage({ type: "progress", progress: p });
  try {
    // WebGPU is much faster where available; fall back to WASM everywhere else.
    if (!("gpu" in navigator)) throw new Error("no webgpu");
    asr = await pipeline("automatic-speech-recognition", model, { device: "webgpu", progress_callback });
  } catch {
    asr = await pipeline("automatic-speech-recognition", model, { progress_callback });
  }
  loadedModel = model;
  return asr;
}

self.onmessage = async (e) => {
  const { audio, model, language } = e.data;
  try {
    const run = await load(model);
    self.postMessage({ type: "status", status: "transcribing" });
    // Hindi / Hinglish dictation is translated straight to English for the clinical note.
    const out = await run(audio, {
      language,
      task: language === "english" ? "transcribe" : "translate",
      chunk_length_s: 30,
      stride_length_s: 5,
    });
    self.postMessage({ type: "done", text: String(out.text ?? "").trim() });
  } catch (err) {
    self.postMessage({ type: "error", error: String(err?.message ?? err) });
  }
};
