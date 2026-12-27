import { NextRequest, NextResponse } from "next/server";
import { containsText, prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { projectWhere } from "@/lib/policy";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim() ?? "";
  const projectFilter = searchParams.get("project") ?? undefined;
  const teamFilter = searchParams.get("team")?.toUpperCase() ?? undefined;

  const user = await getCurrentUser();

  const matches = containsText(q);
  const readable = projectWhere(user, "project.read");

  if (q.length === 0 && !projectFilter && !teamFilter) {
    return NextResponse.json({ issues: [], projects: [] });
  }

  const [issues, projects] = await Promise.all([
    prisma.issue.findMany({
      where: {
        project: {
          id: projectFilter,
          team: teamFilter ? { identifier: teamFilter } : undefined,
          AND: readable,
        },
        OR: q
          ? [{ title: matches }, { id: matches }, { description: matches }]
          : undefined,
      },
      orderBy: { updatedAt: "desc" },
      take: 20,
      include: { project: { select: { name: true, team: { select: { identifier: true } } } } },
    }),
    projectFilter || teamFilter
      ? []
      : prisma.project.findMany({
          where: {
            name: q ? matches : undefined,
            AND: readable,
          },
          orderBy: { updatedAt: "desc" },
          take: 10,
          include: { team: { select: { identifier: true } } },
        }),
  ]);

  return NextResponse.json({
    issues: issues.map((i) => ({
      id: i.id,
      title: i.title,
      status: i.status,
      priority: i.priority,
      projectId: i.projectId,
      parentId: i.parentId,
      projectName: i.project.name,
      teamIdentifier: i.project.team.identifier,
    })),
    projects: projects.map((p) => ({
      id: p.id,
      name: p.name,
      teamIdentifier: p.team.identifier,
    })),
  });
}
