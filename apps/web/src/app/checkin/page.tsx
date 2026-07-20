"use client";
import { Camera, CheckCircle2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Alert, Button, inputCls } from "@/components/ui";
import { api, HOSPITAL } from "@/lib/api";

interface CheckinResult {
  token: number;
  doctor: string;
  room: string;
  ahead: number;
}

// BarcodeDetector is built into Chrome/Edge/Android; elsewhere the patient types the code under the QR.
declare const BarcodeDetector: { new (o: { formats: string[] }): { detect(v: HTMLVideoElement): Promise<{ rawValue: string }[]> } };

export default function Kiosk() {
  const [code, setCode] = useState("");
  const [result, setResult] = useState<CheckinResult | null>(null);
  const [error, setError] = useState("");
  const [scanning, setScanning] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const busy = useRef(false);
  const [canScan, setCanScan] = useState(false);
  useEffect(() => setCanScan("BarcodeDetector" in window), []);

  async function checkin(c: string) {
    if (busy.current) return;
    busy.current = true;
    setError("");
    try {
      setResult(await api<CheckinResult>("/checkin", { code: c.trim().toUpperCase() }));
      setCode("");
      setTimeout(() => setResult(null), 10_000); // ready for the next patient
    } catch (e) {
      setError((e as Error).message);
    } finally {
      busy.current = false;
    }
  }

  useEffect(() => {
    if (!scanning) return;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setInterval>;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const detector = new BarcodeDetector({ formats: ["qr_code"] });
        timer = setInterval(async () => {
          const found = await detector.detect(video.current!).catch(() => []);
          if (found[0]?.rawValue) {
            setScanning(false);
            checkin(found[0].rawValue);
          }
        }, 400);
      } catch {
        setError("Camera not available. Please type the code printed under your QR.");
        setScanning(false);
      }
    })();
    return () => {
      clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanning]);


  return (
    <div data-fullscreen className="fixed inset-0 grid place-items-center overflow-auto bg-teal-950 p-6 text-white">
      <div className="w-full max-w-lg text-center">
        <p className="text-sm uppercase tracking-[0.2em] text-teal-300">{HOSPITAL}</p>
        {result ? (
          <div className="mt-8 rounded-3xl bg-white p-10 text-stone-900">
            <CheckCircle2 className="mx-auto text-teal-700" size={48} />
            <p className="mt-4 text-lg">You are checked in. Your token is</p>
            <p className="font-display text-8xl font-semibold text-teal-900">{result.token}</p>
            <p className="mt-4 text-lg">
              Please wait outside <b>{result.room}</b> for {result.doctor}.
            </p>
            <p className="mt-2 text-stone-600">
              {result.ahead === 0 ? "You are next in line." : `${result.ahead} ${result.ahead === 1 ? "patient" : "patients"} ahead of you.`}
            </p>
          </div>
        ) : (
          <>
            <h1 className="mt-4 font-display text-5xl font-semibold">Check in for your OPD token</h1>
            <p className="mt-3 text-lg text-teal-100">Show the QR code from your booking, or type the code under it.</p>

            {scanning ? (
              <div className="mt-8 overflow-hidden rounded-3xl border-4 border-teal-400">
                <video ref={video} muted playsInline className="aspect-video w-full -scale-x-100 bg-black object-cover" />
              </div>
            ) : (
              canScan && (
                <Button onClick={() => setScanning(true)} className="mt-8 w-full bg-white! py-5 text-lg text-teal-950!">
                  <Camera /> Scan QR code
                </Button>
              )
            )}

            <form
              className="mt-6 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                checkin(code);
              }}
            >
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="8-character code"
                maxLength={8}
                aria-label="Check-in code"
                className={`${inputCls} py-4 text-center font-mono text-xl tracking-[0.3em] text-stone-900`}
              />
              <Button disabled={code.length !== 8} className="bg-teal-500! px-6 text-teal-950!">
                Check in
              </Button>
            </form>
            <div className="mt-4">
              <Alert>{error}</Alert>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
