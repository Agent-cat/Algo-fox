"use client";

import { useEffect, useState } from "react";
import {
  Monitor,
  ArrowRight,
  Check,
  Lock,
  X,
  Clipboard,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  User,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { startContestSession, verifyContestPassword } from "@/actions/contest";
import { hasOtherAppTabs } from "@/components/TabPresence";
import { toast } from "sonner";
import { cn } from "@algofox/utils";

interface ContestEntryModalProps {
  contestId: string;
  contestTitle: string;
  requiresPassword?: boolean;
  isOpen: boolean;
  onClose: () => void;
  onStart: (sessionId: string) => void;
}

type WizardStep = 1 | 2 | 3 | 4;
type CheckStatus = "idle" | "checking" | "success" | "error";

const STEPS: { id: WizardStep; title: string; description: string }[] = [
  { id: 1, title: "Terms", description: "Review contest rules" },
  { id: 2, title: "Access", description: "Verify contest entry" },
  { id: 3, title: "System check", description: "Confirm your setup" },
  { id: 4, title: "Start", description: "Begin securely" },
];

export default function ContestEntryModal(props: ContestEntryModalProps) {
  if (!props.isOpen) return null;
  return <ContestEntryModalContent {...props} />;
}

function ContestEntryModalContent({
  contestId,
  contestTitle,
  requiresPassword,
  onClose,
  onStart,
}: ContestEntryModalProps) {
  const [step, setStep] = useState<WizardStep>(1);
  const [isLoading, setIsLoading] = useState(false);

  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [tabCheckStatus, setTabCheckStatus] = useState<CheckStatus>("idle");
  const [clipboardStatus, setClipboardStatus] = useState<"idle" | "requesting" | "granted" | "denied">("idle");
  const [sysCheckError, setSysCheckError] = useState<string | null>(null);

  const [finalAgreed, setFinalAgreed] = useState(false);

  const [isStarting, setIsStarting] = useState(false);
  const [countdown, setCountdown] = useState(30);
  const [finalSessionId, setFinalSessionId] = useState<string | null>(null);

  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (isStarting && countdown > 0) {
      timer = setTimeout(() => setCountdown((prev) => prev - 1), 1000);
    } else if (isStarting && countdown === 0 && finalSessionId) {
      onStart(finalSessionId);
    }
    return () => clearTimeout(timer);
  }, [isStarting, countdown, finalSessionId, onStart]);

  const handleVerifyPassword = async () => {
    if (!password.trim()) {
      setPasswordError("Enter the contest password to continue.");
      return;
    }
    setIsLoading(true);
    setPasswordError(null);
    try {
      const result = await verifyContestPassword(contestId, password);
      if (result.success) {
        toast.success("Access granted");
        setStep(3);
      } else {
        const message = result.error || "Incorrect password";
        setPasswordError(message);
        toast.error(message);
      }
    } catch {
      const message = "Verification failed. Please try again.";
      setPasswordError(message);
      toast.error(message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRequestClipboard = async () => {
    setClipboardStatus("requesting");
    try {
      await navigator.clipboard.readText();
      setClipboardStatus("granted");
    } catch {
      setClipboardStatus("denied");
    }
  };

  const waitForExtensionTabBlock = () =>
    new Promise<string | null>((resolve) => {
      if (typeof window === "undefined") {
        resolve(null);
        return;
      }

      let finished = false;
      const timer = setTimeout(() => finish(null), 1200);

      function finish(error: string | null) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        window.removeEventListener("message", onMessage);
        resolve(error);
      }

      function onMessage(event: MessageEvent) {
        if (event.source !== window) return;
        if (event.data?.type !== "SAFE_EXAM_ACK" || event.data.action !== "start") return;

        const payload = event.data.payload || {};
        if (payload.status === "blocked" && payload.reason === "other_tabs_open") {
          finish(`Close ${payload.count || "other"} open tab(s) before starting the contest.`);
          return;
        }
        finish(null);
      }

      window.addEventListener("message", onMessage);
      window.postMessage({ type: "SAFE_EXAM_START" }, "*");
    });

  const runSystemChecks = async () => {
    setSysCheckError(null);
    setTabCheckStatus("checking");

    if (await hasOtherAppTabs()) {
      setTabCheckStatus("error");
      setSysCheckError("Close all other Algo-fox tabs, then run the check again.");
      return;
    }

    const extensionError = await waitForExtensionTabBlock();
    if (extensionError) {
      window.postMessage({ type: "SAFE_EXAM_END" }, "*");
      setTabCheckStatus("error");
      setSysCheckError(extensionError);
      return;
    }

    setTabCheckStatus("success");
  };

  const handleStartContest = async () => {
    if (!finalAgreed) return;
    setIsLoading(true);

    try {
      if (await hasOtherAppTabs()) {
        window.postMessage({ type: "SAFE_EXAM_END" }, "*");
        toast.error("Close all other Algo-fox tabs before starting the contest.");
        setIsLoading(false);
        return;
      }

      const result = await startContestSession(contestId, password);
      if (!result.success) {
        const error = (result as { error?: string }).error || "Could not start session";
        toast.error(String(error));
        setIsLoading(false);
        return;
      }

      const sessionId = (result as { sessionId?: string }).sessionId;
      if (!sessionId) {
        toast.error("Failed to generate a valid session ID. Please try again.");
        setIsLoading(false);
        return;
      }

      setFinalSessionId(sessionId);

      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
        }
      } catch (err) {
        console.warn("Fullscreen failed", err);
      }

      setIsStarting(true);
      setIsLoading(false);
    } catch {
      toast.error("Failed to initialize contest");
      setIsLoading(false);
    }
  };

  const closeModal = () => {
    window.postMessage({ type: "SAFE_EXAM_END" }, "*");
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[9999] bg-white p-3 dark:bg-[#121317] sm:p-6">
      <div className="mx-auto flex h-full w-full max-w-5xl items-center justify-center">
        <div className={cn(
          "relative flex h-full max-h-[860px] min-h-[620px] w-full overflow-hidden rounded-[22px] border border-slate-200 bg-[#FCFCFA] shadow-[0_20px_70px_-30px_rgba(15,23,42,0.35)] dark:border-[#2f3138] dark:bg-[#1D1E23]",
          isStarting && "pointer-events-none"
        )}>
          {isStarting && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#FCFCFA]/96 px-6 dark:bg-[#1D1E23]/96">
              <div className="max-w-sm text-center">
                <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-[18px] border border-emerald-200 text-emerald-600 dark:border-emerald-500/20 dark:text-emerald-400">
                  <ShieldCheck className="h-7 w-7" />
                </div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-orange-600 dark:text-orange-400">Starting</p>
                <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">Contest starts in</h2>
                <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-gray-400">
                  Keep this window open and stay on this screen.
                </p>

                <div className="relative mx-auto mt-10 flex h-44 w-44 items-center justify-center">
                  <svg className="absolute inset-0 h-full w-full -rotate-90">
                    <circle cx="88" cy="88" r="80" className="fill-none stroke-slate-200 dark:stroke-[#333842]" strokeWidth="8" />
                    <circle
                      cx="88"
                      cy="88"
                      r="80"
                      className="fill-none stroke-orange-500 transition-all duration-1000 ease-linear"
                      strokeWidth="8"
                      strokeDasharray={2 * Math.PI * 80}
                      strokeDashoffset={(2 * Math.PI * 80) * (1 - countdown / 30)}
                      strokeLinecap="round"
                    />
                  </svg>
                  <div>
                    <div className="text-5xl font-semibold tabular-nums text-slate-900 dark:text-white">{countdown}</div>
                    <div className="mt-1 text-[11px] font-medium uppercase tracking-[0.2em] text-slate-500 dark:text-gray-400">seconds</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          <aside className="hidden w-[300px] shrink-0 border-r border-slate-200 p-8 dark:border-[#2f3138] lg:flex lg:flex-col">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-orange-600 dark:text-orange-400">Contest setup</p>
              <h1 className="mt-4 text-[28px] font-semibold tracking-tight text-slate-900 dark:text-white">Before you start</h1>
              <p className="mt-3 text-sm leading-6 text-slate-500 dark:text-gray-400 line-clamp-3">{contestTitle}</p>
            </div>

            <div className="mt-10 space-y-6">
              {STEPS.map((s) => {
                const isActive = step === s.id;
                const isCompleted = step > s.id;
                return (
                  <div key={s.id} className="flex items-start gap-4">
                    <div className={cn(
                      "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] border text-xs font-semibold",
                      isActive
                        ? "border-orange-300 text-orange-600 dark:border-orange-500/40 dark:text-orange-400"
                        : isCompleted
                          ? "border-emerald-300 text-emerald-600 dark:border-emerald-500/30 dark:text-emerald-400"
                          : "border-slate-300 text-slate-400 dark:border-[#3a3d45] dark:text-gray-500"
                    )}>
                      {isCompleted ? <Check className="h-3.5 w-3.5" /> : s.id}
                    </div>
                    <div className="pt-0.5">
                      <p className={cn("text-sm font-medium", isActive ? "text-slate-900 dark:text-white" : isCompleted ? "text-slate-700 dark:text-gray-200" : "text-slate-500 dark:text-gray-500")}>
                        {s.title}
                      </p>
                      <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-gray-500">{s.description}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-5 dark:border-[#2f3138] sm:px-8 sm:py-6">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-500 dark:text-gray-400">
                  Step {step} / 4
                </p>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white sm:text-[30px]">
                  {STEPS[step - 1].title}
                </h2>
                <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500 dark:text-gray-400">
                  {step === 1 && "Read the rules and confirm you’re ready to continue."}
                  {step === 2 && "Confirm access to this contest."}
                  {step === 3 && "Run a quick check before entering."}
                  {step === 4 && "Review the final details, then start."}
                </p>
                <p className="mt-3 truncate text-xs text-slate-400 dark:text-gray-500 lg:hidden">{contestTitle}</p>
              </div>
              <button
                onClick={closeModal}
                className="rounded-[10px] border border-slate-200 p-2 text-slate-500 transition-colors hover:border-slate-300 hover:text-slate-900 dark:border-[#34363d] dark:text-gray-400 dark:hover:border-[#4a4d55] dark:hover:text-white"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-6 sm:px-8 sm:py-8">
              <div className="mx-auto flex h-full w-full max-w-2xl flex-col">
                {step === 1 && (
                  <div className="space-y-8">
                    <p className="text-sm leading-7 text-slate-600 dark:text-gray-400">
                      Please review these conditions before entering <span className="font-medium text-slate-900 dark:text-white">{contestTitle}</span>.
                    </p>

                    <div className="space-y-5">
                      {[
                        "Your contest activity may be monitored for fairness, including focus changes and rule violations.",
                        "Use only this contest window during the session. Switching tabs or leaving fullscreen can be flagged.",
                        "By continuing, you confirm the details you submit are yours and you agree to follow the contest rules.",
                      ].map((item, index) => (
                        <div key={item} className="flex gap-4 border-b border-slate-200 pb-5 last:border-b-0 last:pb-0 dark:border-[#2f3138]">
                          <span className="mt-0.5 w-5 shrink-0 text-xs font-semibold tabular-nums text-orange-600 dark:text-orange-400">0{index + 1}</span>
                          <p className="text-sm leading-7 text-slate-700 dark:text-gray-300">{item}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {step === 2 && (
                  <div className="space-y-6">
                    <p className="text-sm leading-6 text-slate-600 dark:text-gray-400">
                      {requiresPassword
                        ? "This contest is protected. Enter the password shared by your instructor or contest host."
                        : "No password is required for this contest. You can continue to system checks."}
                    </p>

                    {requiresPassword ? (
                      <div className="mx-auto w-full max-w-lg border-t border-slate-200 pt-8 dark:border-[#2f3138]">
                        <label className="block text-sm font-medium text-slate-900 dark:text-white" htmlFor="contest-password">
                          Contest password
                        </label>
                        <div className="relative mt-3">
                          <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-gray-500" />
                          <input
                            id="contest-password"
                            type="password"
                            value={password}
                            onChange={(e) => {
                              setPassword(e.target.value);
                              if (passwordError) setPasswordError(null);
                            }}
                            onKeyDown={(e) => e.key === "Enter" && handleVerifyPassword()}
                            placeholder="Enter password"
                            autoFocus
                            className={cn(
                              "w-full rounded-[10px] border bg-white py-3.5 pl-11 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 dark:bg-[#22242A] dark:text-white dark:placeholder:text-gray-500",
                              passwordError
                                ? "border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-500/15 dark:border-red-500/50"
                                : "border-slate-300 focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15 dark:border-[#3a3d45] dark:focus:border-orange-500"
                            )}
                          />
                        </div>
                        {passwordError ? (
                          <p className="mt-3 text-sm text-red-600 dark:text-red-400">{passwordError}</p>
                        ) : (
                          <p className="mt-3 text-xs leading-5 text-slate-500 dark:text-gray-500">Password is checked before your contest session starts.</p>
                        )}
                      </div>
                    ) : (
                      <div className="mx-auto w-full max-w-lg border-t border-slate-200 pt-8 dark:border-[#2f3138]">
                        <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">Open contest</p>
                        <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-gray-400">No password needed. Continue to the quick system check.</p>
                      </div>
                    )}
                  </div>
                )}

                {step === 3 && (
                  <div className="space-y-6">
                    <p className="text-sm leading-7 text-slate-600 dark:text-gray-400">
                      We’ll run a quick check before starting. Keep only this contest tab open.
                    </p>

                    <div className="border-t border-slate-200 dark:border-[#2f3138]">
                      <div className="flex items-start justify-between gap-6 border-b border-slate-200 py-5 dark:border-[#2f3138]">
                        <div className="flex items-start gap-4">
                          <Monitor className="mt-0.5 h-5 w-5 shrink-0 text-slate-500 dark:text-gray-400" />
                          <div>
                            <p className="text-sm font-medium text-slate-900 dark:text-white">Other tabs</p>
                            <p className="mt-1 text-sm leading-6 text-slate-500 dark:text-gray-400">Checks for other open Algo-fox tabs. The extension can also block other browser tabs.</p>
                          </div>
                        </div>
                        <StatusPill status={tabCheckStatus} />
                      </div>

                      <div className="flex items-start justify-between gap-6 py-5">
                        <div className="flex items-start gap-4">
                          <Clipboard className="mt-0.5 h-5 w-5 shrink-0 text-slate-500 dark:text-gray-400" />
                          <div>
                            <p className="text-sm font-medium text-slate-900 dark:text-white">Clipboard permission</p>
                            <p className="mt-1 text-sm leading-6 text-slate-500 dark:text-gray-400">Optional. Helps copy/paste controls work smoothly.</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          {clipboardStatus === "idle" && (
                            <button
                              onClick={handleRequestClipboard}
                              className="rounded-[10px] border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-slate-400 hover:text-slate-900 dark:border-[#3a3d45] dark:text-gray-200 dark:hover:border-[#5a5d66]"
                            >
                              Allow
                            </button>
                          )}
                          {clipboardStatus === "requesting" && <Loader2 className="h-4 w-4 animate-spin text-orange-500" />}
                          {clipboardStatus === "granted" && <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">Allowed</span>}
                          {clipboardStatus === "denied" && <span className="text-xs font-medium text-slate-500 dark:text-gray-400">Skipped</span>}
                        </div>
                      </div>
                    </div>

                    {sysCheckError && (
                      <div className="flex items-start gap-3 border-l-2 border-red-400 pl-4 text-sm text-red-700 dark:text-red-300">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <div>
                          <p className="font-medium">System check failed</p>
                          <p className="mt-1 leading-6 text-red-600 dark:text-red-300/90">{sysCheckError}</p>
                        </div>
                      </div>
                    )}

                    {tabCheckStatus === "success" && (
                      <div className="flex items-start gap-3 border-l-2 border-emerald-400 pl-4 text-sm text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                        <p className="leading-6">Setup looks good. You can continue.</p>
                      </div>
                    )}
                  </div>
                )}

                {step === 4 && (
                  <div className="space-y-8">
                    <p className="text-sm leading-7 text-slate-600 dark:text-gray-400">
                      When you start, the contest opens in a secure session.
                    </p>

                    <div className="border-t border-slate-200 dark:border-[#2f3138]">
                      {[
                        { title: "Stay in fullscreen", body: "Leaving fullscreen or switching focus may be recorded." },
                        { title: "Keep this tab active", body: "Don’t open other tabs until you finish." },
                        { title: "Start when ready", body: "You’ll see a short countdown before entering." },
                      ].map((item) => (
                        <div key={item.title} className="grid gap-1 border-b border-slate-200 py-4 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-4 dark:border-[#2f3138]">
                          <p className="text-sm font-medium text-slate-900 dark:text-white">{item.title}</p>
                          <p className="text-sm leading-6 text-slate-600 dark:text-gray-400">{item.body}</p>
                        </div>
                      ))}
                    </div>

                    <label className="flex cursor-pointer items-start gap-3 pt-1">
                      <input
                        type="checkbox"
                        checked={finalAgreed}
                        onChange={(e) => setFinalAgreed(e.target.checked)}
                        className="mt-1 h-4 w-4 rounded-[4px] border-slate-300 text-orange-600 focus:ring-orange-500 dark:border-[#4a4d55] dark:bg-[#22242A]"
                      />
                      <span className="text-sm leading-6 text-slate-700 dark:text-gray-300">
                        I’m ready to start and I understand the contest rules.
                      </span>
                    </label>
                  </div>
                )}

                <div className="mt-auto flex flex-col-reverse gap-3 border-t border-slate-200 pt-6 dark:border-[#2f3138] sm:flex-row sm:items-center sm:justify-between">
                  <button
                    onClick={() => {
                      if (step === 1) closeModal();
                      else setStep((s) => (s - 1) as WizardStep);
                    }}
                    className="inline-flex items-center justify-center rounded-[10px] border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-[#3a3d45] dark:text-gray-200 dark:hover:bg-[#25272C]"
                  >
                    {step === 1 ? "Cancel" : "Back"}
                  </button>

                  <div className="flex flex-col gap-3 sm:flex-row">
                    {step === 1 && (
                      <button
                        onClick={() => setStep(2)}
                        className="inline-flex items-center justify-center gap-2 rounded-[10px] bg-orange-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-orange-700"
                      >
                        Continue <ArrowRight className="h-4 w-4" />
                      </button>
                    )}

                    {step === 2 && (
                      <button
                        onClick={() => {
                          if (requiresPassword) handleVerifyPassword();
                          else setStep(3);
                        }}
                        disabled={isLoading}
                        className="inline-flex items-center justify-center gap-2 rounded-[10px] bg-orange-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                        {requiresPassword ? "Verify & continue" : "Continue"}
                      </button>
                    )}

                    {step === 3 && (
                      <>
                        {tabCheckStatus !== "success" ? (
                          <button
                            onClick={runSystemChecks}
                            disabled={tabCheckStatus === "checking"}
                            className="inline-flex items-center justify-center gap-2 rounded-[10px] bg-orange-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {tabCheckStatus === "checking" && <Loader2 className="h-4 w-4 animate-spin" />}
                            {tabCheckStatus === "error"
                              ? "Run check again"
                              : tabCheckStatus === "checking"
                                ? "Checking..."
                                : "Run system check"}
                          </button>
                        ) : (
                          <button
                            onClick={() => setStep(4)}
                            className="inline-flex items-center justify-center gap-2 rounded-[10px] bg-orange-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-orange-700"
                          >
                            Continue <ArrowRight className="h-4 w-4" />
                          </button>
                        )}
                      </>
                    )}

                    {step === 4 && (
                      <button
                        onClick={handleStartContest}
                        disabled={!finalAgreed || isLoading}
                        className="inline-flex items-center justify-center gap-2 rounded-[10px] bg-orange-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
                        {isLoading ? "Starting..." : "Start contest"}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatusPill({ status }: { status: CheckStatus }) {
  if (status === "checking") {
    return <span className="inline-flex items-center gap-1.5 text-xs font-medium text-orange-600 dark:text-orange-400"><Loader2 className="h-3.5 w-3.5 animate-spin" />Checking</span>;
  }
  if (status === "success") {
    return <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" />Passed</span>;
  }
  if (status === "error") {
    return <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400"><XCircle className="h-3.5 w-3.5" />Action needed</span>;
  }
  return <span className="text-xs font-medium text-slate-500 dark:text-gray-400">Not checked</span>;
}
