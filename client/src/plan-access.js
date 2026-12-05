/** Team functionality is unchanged; a private Personal workspace uses account access. */
export const allowsWorkspaceFeature = ({ team, workspacePlan }, feature) =>
  team?.kind !== 'personal' ||
  (workspacePlan?.id === team.id && workspacePlan?.kind === 'personal' && workspacePlan.capabilities?.[feature] === true);
