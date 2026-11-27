import { qa } from "../support/env";
import { OnboardingPage } from "../support/pages/app";
import { expect, test } from "../fixtures/auth";

test.describe("onboarding e cadastro de criança", () => {
  test("cadastra criança fictícia 'QA' em poucos cliques e chega ao painel", async ({
    app: page,
  }) => {
    const onboarding = new OnboardingPage(page);
    await onboarding.open();

    const name = qa("Criança");
    const clicks = await onboarding.addChild(name);
    // Relatório: 3 cliques no dev; hoje há também a escolha do parentesco. Teto de 4 para não regredir.
    expect(clicks, "cliques até cadastrar a criança").toBeLessThanOrEqual(4);

    await onboarding.continueButton().click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText(name).first()).toBeVisible();
  });

  test("formulário da criança diz o que falta preencher", async ({ app: page }) => {
    const onboarding = new OnboardingPage(page);
    await onboarding.open();
    await onboarding.addChildButton().click();
    await onboarding.sheet().getByRole("button", { name: "Próximo" }).click();
    await expect(page.getByText("Informe o nome da criança.")).toBeVisible();
    await expect(page.getByText("Informe a data de nascimento.")).toBeVisible();
    await expect(page.getByText("Selecione sua relação com a criança.")).toBeVisible();
  });
});
