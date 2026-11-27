import { qa } from "../support/env";
import { annotateIssue } from "../support/known-issues";
import { RegistrosPage } from "../support/pages/flows";
import { expect, test } from "../fixtures/auth";

test.describe("diário (registros)", () => {
  test.describe.configure({ mode: "serial" });

  test("cria uma anotação livre 'QA' e ela aparece na lista", async ({ app: page }) => {
    const registros = new RegistrosPage(page);
    await registros.open();
    const text = qa("Registro diário");
    await registros.createFreeNote(text);
    await expect(page.getByText(text).first()).toBeVisible();
  });

  test("registro feito à noite (23h30 em São Paulo) grava a data LOCAL, não a do dia seguinte", async ({
    app: page,
  }, testInfo) => {
    annotateIssue(
      testInfo,
      "P3",
      "src/components/records/RecordFormSheet.tsx usa toISOString().slice(0,10) (UTC)",
    );
    // 02/12/2026 23:30 (UTC-3) = 03/12/2026 02:30 UTC: é aqui que o bug aparece.
    await page.clock.setFixedTime(new Date("2026-12-02T23:30:00-03:00"));
    const registros = new RegistrosPage(page);
    await registros.open();

    const text = qa("Registro noturno");
    await registros.createFreeNote(text);
    await page.getByText(text).first().click(); // abre o detalhe do registro

    await expect(
      page.getByText(/02\/12\/2026/).first(),
      "data do registro deveria ser 02/12/2026",
    ).toBeVisible();
    await expect(
      page.getByText(/03\/12\/2026/),
      "registro não pode ir para o dia seguinte",
    ).toHaveCount(0);
  });
});
