"use client";
import { useEffect, useState } from "react";

/** Light / dark switch. Follows the device setting until the user picks one. */
export default function ThemeToggle() {
  const [dark, setDark] = useState<boolean | null>(null);
  useEffect(() => {
    const set = document.documentElement.dataset.theme;
    setDark(set ? set === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches);
  }, []);
  if (dark === null) return <span className="theme-btn" aria-hidden style={{ visibility: "hidden" }} />;
  const flip = () => {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("sd-theme", next); } catch {}
    setDark(!dark);
  };
  return (
    <button type="button" className="theme-btn" onClick={flip} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} title={dark ? "Light mode" : "Dark mode"}>
      {dark ? "☀" : "☾"}
    </button>
  );
}
