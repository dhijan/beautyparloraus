import { useEffect, useState } from "react";
import { getAdminSession } from "../api/adminAuthApi";

const SCOPE_KEY = "bbh_studio_scope";

function readScope() {
  try {
    return localStorage.getItem(SCOPE_KEY) || "all";
  } catch {
    return "all";
  }
}

/**
 * Which studio the console is looking at. Owners pick, and the choice is kept
 * in localStorage so it survives moving between views. Managers and staff are
 * always pinned to their own studio (the server enforces the same rule).
 */
export function useStudioScope() {
  const pinned = getAdminSession()?.studio || null;
  const [studio, setStudio] = useState(() => pinned || readScope());

  useEffect(() => {
    if (pinned) return;
    try {
      localStorage.setItem(SCOPE_KEY, studio);
    } catch {
      // Storage blocked: the scope just resets on reload.
    }
  }, [studio, pinned]);

  const setScope = (next: string) => {
    if (!pinned) setStudio(next);
  };

  return [pinned || studio, setScope, Boolean(pinned)] as const;
}
