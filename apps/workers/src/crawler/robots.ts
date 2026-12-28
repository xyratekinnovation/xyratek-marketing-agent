// A small robots.txt reader: the group for our bot if there is one, otherwise "*"; the longest matching
// rule wins, and Allow beats Disallow on a tie. "*" and "$" patterns are supported.

export interface Robots {
  allowed(path: string): boolean;
}

const OURS = "xyratekbot";

export function parseRobots(text: string): Robots {
  const groups = new Map<string, { allow: boolean; pattern: string }[]>();
  let agents: string[] = [];
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const value = m[2]!.trim();
    if (key === "user-agent") {
      if (!lastWasAgent) agents = [];
      agents.push(value.toLowerCase());
      for (const a of agents) if (!groups.has(a)) groups.set(a, []);
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if ((key === "allow" || key === "disallow") && agents.length) {
        for (const a of agents) groups.get(a)!.push({ allow: key === "allow", pattern: value });
      }
    }
  }
  const rules =
    [...groups.entries()].find(([a]) => a !== "*" && OURS.includes(a.replace(/\/.*$/, "")))?.[1] ??
    groups.get("*") ??
    [];

  const toRegex = (p: string) =>
    new RegExp(
      "^" +
        p
          .replace(/[.+?^{}()|[\]\\]/g, "\\$&")
          .replace(/\*/g, ".*")
          .replace(/\\\$$|\$$/, "$"),
    );

  return {
    allowed(path: string) {
      let best: { allow: boolean; len: number } | null = null;
      for (const r of rules) {
        if (r.pattern === "") continue; // "Disallow:" with nothing means allow everything
        if (!toRegex(r.pattern).test(path)) continue;
        const len = r.pattern.length;
        if (!best || len > best.len || (len === best.len && r.allow)) best = { allow: r.allow, len };
      }
      return best ? best.allow : true;
    },
  };
}
