"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Legend,
} from "recharts";

const axis = { stroke: "#8a94a3", fontSize: 12 };
const grid = "#dde2e8";

export function WeeklyChart({ data }: { data: { week: string; leads: number; sent: number; replies: number }[] }) {
  return (
    <div className="h-[260px]">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: -8, bottom: 0, left: -8 }}>
          <CartesianGrid stroke={grid} vertical={false} />
          <XAxis dataKey="week" tickLine={false} axisLine={false} tick={axis} />
          <YAxis yAxisId="l" tickLine={false} axisLine={false} tick={axis} />
          <YAxis yAxisId="r" orientation="right" tickLine={false} axisLine={false} tick={axis} />
          <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid #dde2e8", fontSize: 13 }} />
          <Legend iconType="plainline" wrapperStyle={{ fontSize: 13, paddingTop: 8 }} />
          <Line
            yAxisId="l"
            type="monotone"
            dataKey="leads"
            name="Leads in database (left)"
            stroke="#0e7c7b"
            strokeWidth={2.5}
            dot={false}
          />
          <Line
            yAxisId="r"
            type="monotone"
            dataKey="sent"
            name="Emails sent (right)"
            stroke="#5b5bd6"
            strokeWidth={2}
            dot={false}
          />
          <Line
            yAxisId="r"
            type="monotone"
            dataKey="replies"
            name="Replies (right)"
            stroke="#c2652a"
            strokeWidth={2}
            dot={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MeetingsChart({ data }: { data: { week: string; meetings: number }[] }) {
  return (
    <div className="h-[200px]">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
          <CartesianGrid stroke={grid} vertical={false} />
          <XAxis dataKey="week" tickLine={false} axisLine={false} tick={axis} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={axis} />
          <Tooltip
            cursor={{ fill: "#eef1f4" }}
            contentStyle={{ borderRadius: 8, border: "1px solid #dde2e8", fontSize: 13 }}
          />
          <Bar dataKey="meetings" name="Meetings booked" fill="#0e7c7b" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Funnel as horizontal bars, each as wide as its count relative to the first stage. */
export function Funnel({ data }: { data: { stage: string; count: number }[] }) {
  const max = data[0].count;
  return (
    <ol className="space-y-2.5">
      {data.map((d, i) => {
        const prev = i > 0 ? data[i - 1].count : null;
        return (
          <li key={d.stage} className="grid grid-cols-[120px_1fr_70px] items-center gap-3 text-[13px]">
            <span className="text-muted">{d.stage}</span>
            <div className="h-6 rounded bg-canvas">
              <div
                className="h-6 rounded bg-teal-600"
                style={{ width: `${Math.max(1.5, (d.count / max) * 100)}%`, opacity: 1 - i * 0.09 }}
              />
            </div>
            <span className="tabular text-right">
              <span className="font-bold text-ink">{d.count.toLocaleString("en-IN")}</span>
              {prev && <span className="ml-1 text-[11.5px] text-faint">{Math.round((d.count / prev) * 100)}%</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
