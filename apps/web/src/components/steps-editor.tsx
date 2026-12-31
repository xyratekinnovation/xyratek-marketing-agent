"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button, inputCls } from "@/components/ui";
import { type CampaignStep, CHANNEL_WORDS, stepProblems } from "@/lib/campaigns";

/** Edits a campaign's sequence: day, channel and goal per step, with the same checks as the API. */
export function StepsEditor({
  steps,
  onChange,
  disabled,
}: {
  steps: CampaignStep[];
  onChange: (steps: CampaignStep[]) => void;
  disabled?: boolean;
}) {
  const set = (i: number, patch: Partial<CampaignStep>) =>
    onChange(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const problems = stepProblems(steps);
  return (
    <div className="space-y-3">
      <div className="hidden grid-cols-[80px_170px_1fr_40px] gap-2 text-[12.5px] font-semibold text-muted sm:grid">
        <span>Day</span>
        <span>Channel</span>
        <span>What this step is for</span>
      </div>
      {steps.map((s, i) => (
        <div key={i} className="grid grid-cols-[80px_170px_1fr_40px] items-center gap-2">
          <input
            aria-label={`Step ${i + 1} day`}
            type="number"
            min={0}
            max={45}
            value={s.day}
            disabled={disabled}
            onChange={(e) => set(i, { day: Number(e.target.value) })}
            className={inputCls}
          />
          <select
            aria-label={`Step ${i + 1} channel`}
            value={s.channel}
            disabled={disabled}
            onChange={(e) => set(i, { channel: e.target.value as CampaignStep["channel"] })}
            className={inputCls}
          >
            {(Object.keys(CHANNEL_WORDS) as CampaignStep["channel"][]).map((c) => (
              <option key={c} value={c}>
                {CHANNEL_WORDS[c]}
              </option>
            ))}
          </select>
          <input
            aria-label={`Step ${i + 1} goal`}
            value={s.goal}
            maxLength={160}
            disabled={disabled}
            onChange={(e) => set(i, { goal: e.target.value })}
            className={inputCls}
          />
          <button
            type="button"
            aria-label={`Remove step ${i + 1}`}
            disabled={disabled || steps.length === 1}
            onClick={() => onChange(steps.filter((_, j) => j !== i))}
            className="flex h-10 items-center justify-center rounded-lg text-faint hover:bg-bad-50 hover:text-bad disabled:opacity-40"
          >
            <Trash2 size={16} aria-hidden />
          </button>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        disabled={disabled || steps.length >= 6}
        onClick={() => onChange([...steps, { day: (steps.at(-1)?.day ?? 0) + 4, channel: "email", goal: "Follow-up" }])}
      >
        <Plus size={14} aria-hidden /> Add step
      </Button>
      {problems.length > 0 && (
        <ul role="alert" className="space-y-1 text-[13px] text-bad">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <p className="text-[12.5px] text-faint">
        A LinkedIn task is sent by a person, by hand. Every email is written for each brand and waits in the Review
        queue before anything is sent.
      </p>
    </div>
  );
}
