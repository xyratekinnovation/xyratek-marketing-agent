"use client";

import type { ApiTeam } from "@xyratek/api-client";
import { useActionState, useState, useTransition } from "react";
import { changeRoleAction, inviteAction, removeAction, revokeAction } from "@/app/(app)/settings/actions";
import { can, ROLE_LABELS, type Role, useAccount } from "./account";
import { Badge, Button, Panel, inputCls } from "./ui";

const ROLE_HELP: Record<Role, string> = {
  admin: "Everything, including inviting people and changing roles",
  growth_manager: "Runs campaigns, budgets and rules",
  reviewer: "Approves or rejects drafts; cannot change campaigns, budgets or rules",
  viewer: "Sees everything with emails and phone numbers masked; cannot change anything",
};

function RoleSelect({
  name,
  defaultValue,
  ...rest
}: { name?: string; defaultValue: Role } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      name={name}
      defaultValue={defaultValue}
      className="h-9 rounded-lg border border-line-strong px-2 text-[13.5px]"
      {...rest}
    >
      {(Object.keys(ROLE_LABELS) as Role[]).map((r) => (
        <option key={r} value={r}>
          {ROLE_LABELS[r]}
        </option>
      ))}
    </select>
  );
}

/** Settings, Team and roles: live members and invitations. Admins can change them; others can only look. */
export function TeamPanel({ state }: { state: { state: "ok"; team: ApiTeam } | { state: "error"; message: string } }) {
  const account = useAccount();
  const isAdmin = can(account?.role, "manage_team");
  const [inviteState, invite, inviting] = useActionState(inviteAction, {});
  const [rowError, setRowError] = useState<string>();
  // Bumped after a failed change, so role pickers snap back to the saved role.
  const [resets, setResets] = useState(0);
  const [pending, startTransition] = useTransition();

  const run = (action: () => Promise<{ error?: string }>) =>
    startTransition(async () => {
      const { error } = await action();
      setRowError(error);
      if (error) setResets((n) => n + 1);
    });

  if (state.state === "error") {
    return (
      <Panel title="Team">
        <p className="text-[14px] text-muted">{state.message}</p>
      </Panel>
    );
  }
  const { members, invitations } = state.team;

  return (
    <div className="space-y-5">
      {isAdmin && (
        <Panel title="Invite someone">
          <form action={invite} className="flex flex-wrap items-end gap-3">
            <label className="min-w-[240px] flex-1">
              <span className="mb-1.5 block text-[13px] font-semibold">Google account email</span>
              <input name="email" type="email" required placeholder="name@xyratek.in" className={inputCls} />
            </label>
            <label>
              <span className="mb-1.5 block text-[13px] font-semibold">Role</span>
              <RoleSelect name="role" defaultValue="viewer" />
            </label>
            <Button variant="primary" type="submit" disabled={inviting}>
              {inviting ? "Inviting…" : "Invite"}
            </Button>
          </form>
          {inviteState.error && (
            <p role="alert" className="mt-3 text-[13.5px] text-bad">
              {inviteState.error}
            </p>
          )}
          <p className="mt-3 text-[13px] text-muted">
            They sign in at this site with Google using that email. No email is sent: tell them yourself.
          </p>
        </Panel>
      )}

      <Panel pad={false} title={`Team (${members.length})`}>
        {rowError && (
          <p role="alert" className="border-b border-line px-5 py-3 text-[13.5px] text-bad">
            {rowError}
          </p>
        )}
        <table className="w-full text-[14px]">
          <tbody>
            {members.map((m) => (
              <tr key={m.userId} className="border-t border-line first:border-t-0">
                <td className="px-5 py-3 font-semibold">
                  {m.name} {m.isYou && <span className="font-normal text-muted">(you)</span>}
                </td>
                <td className="px-3 py-3 text-muted">{m.email}</td>
                <td className="px-3 py-3">
                  {isAdmin ? (
                    <RoleSelect
                      key={`${m.role}-${resets}`}
                      defaultValue={m.role}
                      aria-label={`Role for ${m.name}`}
                      disabled={pending}
                      onChange={(e) => run(() => changeRoleAction(m.userId, e.target.value))}
                    />
                  ) : (
                    <Badge>{ROLE_LABELS[m.role]}</Badge>
                  )}
                </td>
                <td className="px-5 py-3 text-right">
                  {isAdmin && !m.isYou && (
                    <Button
                      size="sm"
                      disabled={pending}
                      onClick={() => {
                        if (confirm(`Remove ${m.name} from this workspace? They will lose access at once.`)) {
                          run(() => removeAction(m.userId));
                        }
                      }}
                    >
                      Remove
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>

      {invitations.length > 0 && (
        <Panel pad={false} title="Invited, not signed in yet">
          <table className="w-full text-[14px]">
            <tbody>
              {invitations.map((i) => (
                <tr key={i.id} className="border-t border-line first:border-t-0">
                  <td className="px-5 py-3">{i.email}</td>
                  <td className="px-3 py-3">
                    <Badge>{ROLE_LABELS[i.role]}</Badge>
                  </td>
                  <td className="px-3 py-3 text-[13px] text-muted">
                    Invited {new Date(i.invitedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                  </td>
                  <td className="px-5 py-3 text-right">
                    {isAdmin && (
                      <Button size="sm" disabled={pending} onClick={() => run(() => revokeAction(i.id))}>
                        Withdraw
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}

      <Panel title="What each role can do">
        <dl className="grid gap-2 text-[13.5px] sm:grid-cols-2">
          {(Object.keys(ROLE_HELP) as Role[]).map((r) => (
            <div key={r}>
              <dt className="font-semibold">{ROLE_LABELS[r]}</dt>
              <dd className="text-muted">{ROLE_HELP[r]}</dd>
            </div>
          ))}
        </dl>
      </Panel>
    </div>
  );
}
