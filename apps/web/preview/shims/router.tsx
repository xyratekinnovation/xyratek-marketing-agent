"use client";
// Hash router used only by the single-file preview build. The real app uses Next.js routing.
import { createContext, useContext, useEffect, useState } from "react";

export const toHash = (path: string) => {
  const p = path.replace(/\/+$/, "") || "/";
  if (p === "/") return "#dashboard";
  const lead = p.match(/^\/leads\/(co_\d+)$/);
  if (lead) return "#lead-" + lead[1].replace("_", "-");
  return "#" + p.slice(1).replace(/\//g, "-");
};
export const fromHash = (hash: string) => {
  const h = hash.replace(/^#/, "");
  if (!h || h === "dashboard") return "/";
  const lead = h.match(/^lead-co-(\d+)$/);
  if (lead) return `/leads/co_${lead[1]}`;
  if (h === "campaigns-new") return "/campaigns/new";
  return "/" + h;
};

const Ctx = createContext("/");
export const usePath = () => useContext(Ctx);

export function HashRouter({ children }: { children: (path: string) => React.ReactNode }) {
  const [path, setPath] = useState(() => (typeof location === "undefined" ? "/" : fromHash(location.hash)));
  useEffect(() => {
    const on = () => {
      setPath(fromHash(location.hash));
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return <Ctx.Provider value={path}>{children(path)}</Ctx.Provider>;
}
