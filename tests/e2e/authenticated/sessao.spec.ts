import { AppMenu, DashboardPage } from "../support/pages/app";
import { expect, test } from "../fixtures/auth";

test.describe("sessão", () => {
  test("logout pelo menu leva ao /login e protege as rotas", async ({ app: page }) => {
    await new DashboardPage(page).open();
    await new AppMenu(page).logout();
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });
});
