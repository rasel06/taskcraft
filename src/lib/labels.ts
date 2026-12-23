// Labels and templates as the browser gets them.
export interface IssueLabelDef {
  id: string;
  name: string;
  color: string;
}

export interface IssueTemplateDef {
  id: string;
  name: string;
  title: string;
  description: string;
  priority: string;
  labels: string;
}

export interface IssueOptions {
  labels: IssueLabelDef[];
  templates: IssueTemplateDef[];
}

export const MAX_LABEL_LENGTH = 40;

// Issues store label names separated by commas.
export function parseLabels(csv: string): string[] {
  return csv.split(",").filter(Boolean);
}

export const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
