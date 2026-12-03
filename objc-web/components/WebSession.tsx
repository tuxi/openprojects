"use client";

import type { User } from "@objc/api-client";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

type Session =
  | { status: "authenticated"; user: User }
  | { status: "loading" | "anonymous" | "expired" | "unavailable" };

type SessionContext = Session & { refresh: () => Promise<void>; invalidate: (expired: boolean) => void };

const Context = createContext<SessionContext | null>(null);

export function WebSession({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>({ status: "loading" });
  const lastAuthenticated = useRef(false);
  const request = useRef<AbortController | null>(null);
  const pathname = usePathname();

  const invalidate = useCallback((expired: boolean) => {
    request.current?.abort();
    request.current = null;
    lastAuthenticated.current = expired;
    setSession({ status: expired ? "expired" : "anonymous" });
  }, []);

  const refresh = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const timer = window.setTimeout(() => controller.abort("timeout"), 5000);
    try {
      const response = await fetch("/api/v1/me", { cache: "no-store", signal: controller.signal });
      if (controller.signal.aborted) return;
      if (response.status === 401) {
        setSession({ status: lastAuthenticated.current ? "expired" : "anonymous" });
        return;
      }
      if (!response.ok) throw new Error("Session request failed");
      const { data: user } = await response.json() as { data: User };
      if (controller.signal.aborted) return;
      if (!user?.id || !user.email) throw new Error("Incomplete session");
      lastAuthenticated.current = true;
      setSession({ status: "authenticated", user });
    } catch {
      if (request.current === controller && (!controller.signal.aborted || controller.signal.reason === "timeout")) {
        setSession({ status: "unavailable" });
      }
    } finally {
      window.clearTimeout(timer);
    }
  }, []);

  useEffect(() => { void refresh(); }, [pathname, refresh]);
  useEffect(() => {
    function recheck() {
      if (document.visibilityState === "visible") void refresh();
    }
    function restore(event: PageTransitionEvent) {
      if (!event.persisted) return;
      setSession({ status: "loading" });
      void refresh();
    }

    window.addEventListener("pageshow", restore);
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      request.current?.abort();
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [refresh]);

  return <Context.Provider value={{ ...session, invalidate, refresh }}>{children}</Context.Provider>;
}

export function useWebSession() {
  const session = useContext(Context);
  if (!session) throw new Error("WebSession is required");
  return session;
}
