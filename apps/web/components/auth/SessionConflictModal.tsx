"use client";

import { useEffect, useRef, useState } from "react";
import { checkSessionConflict, resolveSessionConflict } from "@/actions/auth";
import { Dialog as CustomDialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@algofox/ui";
import { Button } from "@algofox/ui";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ShieldAlertIcon, LogOutIcon } from "lucide-react";
import { authClient } from "@algofox/auth/client";

export function SessionConflictModal() {
  const [mounted, setMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();
  const hasSession = !isPending && !!session?.user;
  const forceSignOutRef = useRef(false);

  const check = async () => {
    try {
      const result = await checkSessionConflict();

      // This browser's own session was revoked (e.g. someone chose
      // "Logout Other Session" on another device). Do not let the cached
      // cookie keep it looking signed in.
      if (result.currentRevoked) {
        if (forceSignOutRef.current) return;
        forceSignOutRef.current = true;
        setIsOpen(false);
        try {
          await resolveSessionConflict("LOGOUT_CURRENT");
        } catch {
          // Session is already gone; still clear the local cookie below.
        }
        toast.error("This account was signed in on another device. You have been logged out.");
        router.push("/signin");
        router.refresh();
        return;
      }

      setIsOpen(result.conflict);
    } catch (e) {
        console.error("Failed to check session conflict", e);
    }
  };

  useEffect(() => {
    setMounted(true);
  }, []);

  // PERF: only poll for session conflicts while actually signed in, and pause
  // the polling while the tab is hidden (previously every visitor — including
  // anonymous ones on the landing page — polled a server action every 30s).
  useEffect(() => {
    if (!hasSession) return;

    check();

    let cancelled = false;
    const interval = setInterval(() => {
      if (cancelled || document.hidden) return;
      check();
    }, 30000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [hasSession]);

  if (!mounted) return null;

  const handleLogoutOthers = async () => {
    setLoading(true);
    try {
      const result = await resolveSessionConflict("LOGOUT_OTHERS");
      if (result?.success) {
        toast.success("Other sessions have been logged out.");
        setIsOpen(false);
      }
    } catch (e) {
      toast.error("Failed to logout other sessions.");
    } finally {
      setLoading(false);
    }
  };

  const handleLogoutCurrent = async () => {
    setLoading(true);
    try {
      await resolveSessionConflict("LOGOUT_CURRENT");
      toast.success("Logged out successfully.");
      setIsOpen(false);
      router.push("/"); // Redirect to home as requested
      router.refresh(); // Ensure state is cleared
    } catch (e) {
      toast.error("Failed to logout.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <CustomDialog
      open={isOpen}
      onOpenChange={() => {}}
    >
      <div className="flex flex-col items-center text-center p-2">
        <div className="w-12 h-12 bg-orange-100 dark:bg-orange-900/20 rounded-full flex items-center justify-center mb-4">
          <ShieldAlertIcon className="w-6 h-6 text-orange-600 dark:text-orange-500" />
        </div>

        <DialogHeader>
          <DialogTitle className="text-xl font-bold text-center">Active Session Detected</DialogTitle>
          <DialogDescription className="text-center pt-2">
            You are currently logged in on another device. For security reasons, you can only have one active session at a time.
            <br className="my-2" />
            Do you want to logout from the other session or logout from this device?
          </DialogDescription>
        </DialogHeader>

        <DialogFooter className="w-full gap-2 sm:gap-0 mt-6 pt-2">
          <Button
            variant="outline"
            onClick={handleLogoutCurrent}
            disabled={loading}
            className="w-full sm:w-1/2 border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700 dark:border-red-900/30 dark:text-red-400 dark:hover:bg-red-900/20"
          >
            <LogOutIcon className="w-4 h-4 mr-2" />
            Logout Here
          </Button>
          <Button
            onClick={handleLogoutOthers}
            disabled={loading}
            className="w-full sm:w-1/2 bg-orange-500 hover:bg-orange-600 text-white"
          >
            Logout Other Session
          </Button>
        </DialogFooter>
      </div>
    </CustomDialog>
  );
}
