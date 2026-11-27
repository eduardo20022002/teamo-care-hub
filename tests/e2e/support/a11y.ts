import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

export const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

export type AxeFinding = { rule: string; impact: string; nodes: string[] };

/** Roda o axe (WCAG 2.2 AA) e devolve só serious/critical, de forma legível. */
export async function seriousViolations(
  page: Page,
  opts: { rules?: string[]; include?: string } = {},
): Promise<AxeFinding[]> {
  let builder = new AxeBuilder({ page });
  builder = opts.rules ? builder.withRules(opts.rules) : builder.withTags(WCAG_TAGS);
  if (opts.include) builder = builder.include(opts.include);
  const { violations } = await builder.analyze();
  return violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => ({
      rule: v.id,
      impact: String(v.impact),
      nodes: v.nodes.map((n) => `${n.target.join(" ")} :: ${n.html.slice(0, 120)}`),
    }));
}

export function formatFindings(findings: AxeFinding[]): string {
  return findings
    .map((f) => `[${f.impact}] ${f.rule} (${f.nodes.length})\n  - ${f.nodes.join("\n  - ")}`)
    .join("\n");
}
