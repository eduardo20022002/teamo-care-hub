import { formatFindings, seriousViolations } from "../support/a11y";
import { annotateIssue, type IssueId } from "../support/known-issues";
import { expect, PUBLIC_ROUTES, test } from "../fixtures/public";

/**
 * axe-core (WCAG 2.2 AA), só serious/critical.
 *
 * KNOWN: violações já conhecidas, por rota, ligadas ao relatório de 26/11/2026.
 *  - O teste "sem violações novas" ignora as conhecidas e reprova qualquer outra.
 *  - Cada conhecida tem um teste test.fail(): enquanto a violação existir ele "passa como
 *    falha esperada"; quando a Engenharia corrigir, ele reprova com "expected to fail" e
 *    basta remover o item daqui para virar regressão permanente.
 */
const KNOWN: Record<string, Record<string, IssueId>> = {
  "/": { "target-size": "P6" }, // redireciona para /login
  "/login": { "target-size": "P6" }, // olho da senha 16x16
  "/cadastro": { "color-contrast": "A11Y_CONTRASTE_CADASTRO", "target-size": "P6" },
};

for (const route of PUBLIC_ROUTES) {
  const known = KNOWN[route.path] ?? {};

  test(`axe ${route.path}: sem violações serious/critical novas`, async ({ page }) => {
    await page.goto(route.path, { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: route.heading }).first()).toBeVisible();
    const fresh = (await seriousViolations(page)).filter((f) => !(f.rule in known));
    expect(fresh, `Violações novas em ${route.path}:\n${formatFindings(fresh)}`).toEqual([]);
  });

  for (const [rule, issue] of Object.entries(known)) {
    test(`axe ${route.path}: regra '${rule}' corrigida`, async ({ page }, testInfo) => {
      test.fail(true, `${issue} ainda aberto`);
      annotateIssue(testInfo, issue, `regra axe '${rule}' em ${route.path}`);
      await page.goto(route.path, { waitUntil: "networkidle" });
      const found = (await seriousViolations(page)).filter((f) => f.rule === rule);
      expect(found, formatFindings(found)).toEqual([]);
    });
  }
}

test("html tem lang pt-BR em todas as páginas públicas", async ({ page }) => {
  for (const route of PUBLIC_ROUTES) {
    await page.goto(route.path);
    await expect(page.locator("html"), `lang em ${route.path}`).toHaveAttribute("lang", /^pt/);
  }
});

test("botões só de ícone das páginas públicas têm nome acessível", async ({ page }) => {
  for (const path of ["/login", "/cadastro"]) {
    await page.goto(path);
    const findings = await seriousViolations(page, {
      rules: ["button-name", "label", "link-name"],
    });
    expect(findings, `${path}:\n${formatFindings(findings)}`).toEqual([]);
  }
});
