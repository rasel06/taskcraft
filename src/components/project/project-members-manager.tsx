"use client";

import * as React from "react";
import { toast } from "sonner";
import { X } from "lucide-react";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { addProjectMember, removeProjectMember } from "@/actions/projects";
import { callAction } from "@/lib/action-result";
import type { UserLite } from "@/lib/types";

interface Member {
  userId: string;
  user: UserLite;
}

export function ProjectMembersManager({
  projectId,
  members,
  teamUsers,
  creator,
  leadId,
  canManage,
  currentUserId,
}: {
  projectId: string;
  members: Member[];
  // Members of the project's team: the only people who can be added.
  teamUsers: UserLite[];
  // Shown apart from the members; null when it isn't known.
  creator: UserLite | null;
  leadId: string;
  canManage: boolean;
  currentUserId: string;
}) {
  const memberIds = new Set(members.map((m) => m.userId));
  const addable = teamUsers.filter((u) => !memberIds.has(u.id) && u.id !== creator?.id);

  async function add(userId: string) {
    try {
      await callAction(addProjectMember(projectId, userId));
      toast.success("Member added");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add member");
    }
  }

  async function remove(userId: string) {
    try {
      await callAction(removeProjectMember(projectId, userId));
      toast.success("Member removed");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove member");
    }
  }

  return (
    <div className="flex max-w-md flex-col gap-3">
      {creator && (
        <div className="flex items-center gap-2 rounded-md border border-dashed border-input bg-muted/30 px-3 py-2">
          <UserAvatar user={creator} className="h-6 w-6" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm text-foreground">{creator.name}</div>
            <div className="text-xs text-muted-foreground">Created this project. Not counted as a member.</div>
          </div>
          <span className="text-xs text-muted-foreground">{creator.id === leadId ? "Creator and lead" : "Creator"}</span>
        </div>
      )}
      {canManage && addable.length > 0 && (
        <Select value="" onValueChange={add}>
          <SelectTrigger>
            <SelectValue placeholder="Add a member" />
          </SelectTrigger>
          <SelectContent>
            {addable.map((u) => (
              <SelectItem key={u.id} value={u.id}>
                <span className="flex items-center gap-2">
                  <UserAvatar user={u} className="h-4 w-4" /> {u.name}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {canManage && (
        <p className="text-xs text-faint-foreground">
          Only members of the project&apos;s team can be added. Change the lead under General.
        </p>
      )}
      {members.length === 0 && <p className="text-xs text-muted-foreground">No members yet.</p>}
      <ul className="flex flex-col gap-1">
        {members.map((m) => (
          <li
            key={m.userId}
            className="flex items-center gap-2 rounded-md border border-border px-3 py-2"
          >
            <UserAvatar user={m.user} className="h-6 w-6" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm text-foreground">{m.user.name}</div>
              <div className="truncate text-xs text-muted-foreground">{m.user.email}</div>
            </div>
            <span className="text-xs text-muted-foreground">{m.userId === leadId ? "Lead" : "Member"}</span>
            {canManage && m.userId !== leadId && m.userId !== currentUserId && (
              <button onClick={() => remove(m.userId)} className="text-faint-foreground hover:text-red-400">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
