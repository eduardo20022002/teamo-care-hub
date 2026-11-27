import { qa } from "../support/env";
import { annotateIssue } from "../support/known-issues";
import { AGENDA_TYPES, AgendaPage, localISODate } from "../support/pages/flows";
import { expect, test } from "../fixtures/auth";

test.describe("agenda: todos os tipos de compromisso", () => {
  test.describe.configure({ mode: "serial" });

  test("o formulário oferece os 5 tipos, incluindo Consulta", async ({ app: page }) => {
    const agenda = new AgendaPage(page);
    await agenda.open();
    await agenda.openForm();
    for (const type of AGENDA_TYPES) {
      await expect(
        agenda.dialog().getByRole("button", { name: type.label, exact: true }).first(),
      ).toBeVisible();
    }
  });

  for (const type of AGENDA_TYPES) {
    test(`salva compromisso do tipo ${type.label} (HTTP 201)`, async ({ app: page }, testInfo) => {
      if (type.label === "Consulta")
        annotateIssue(
          testInfo,
          "P2",
          "banco: agenda_events_type_check; rótulo no relatório: 'Consulta médica'",
        );
      const agenda = new AgendaPage(page);
      await agenda.open();
      const response = await agenda.createEvent(type, qa(`Agenda ${type.label}`), localISODate(7));
      expect(
        response.status(),
        `POST agenda_events (${type.label}) respondeu ${response.status()}`,
      ).toBe(201);
      await expect(page.getByText("Compromisso cadastrado.")).toBeVisible();
    });
  }

  test("visões Hoje, Semana e Mês alternam sem erro", async ({ app: page }) => {
    const agenda = new AgendaPage(page);
    await agenda.open();
    for (const view of ["Semana", "Mês", "Hoje"]) {
      await page.getByRole("button", { name: view, exact: true }).first().click();
    }
  });

  test("não usa gramática errada no resumo do dia", async ({ app: page }, testInfo) => {
    annotateIssue(testInfo, "P9", "src/lib/agenda/format.ts:128");
    const agenda = new AgendaPage(page);
    await agenda.open();
    await expect(page.locator("body")).not.toContainText("Você tem nenhum compromisso");
  });
});
