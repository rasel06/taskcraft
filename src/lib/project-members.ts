// Whoever created a project is not one of its members: they have access as its
// creator. Projects made before this rule can still have a row for them, so
// every place that reads members goes through here.
export function withoutCreator<M extends { userId: string }>(project: { creatorId: string | null; members: M[] }): M[] {
  return project.members.filter((m) => m.userId !== project.creatorId);
}
