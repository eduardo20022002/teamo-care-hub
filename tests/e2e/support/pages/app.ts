import { expect, type Locator, type Page } from "@playwright/test";

/** Botão do cabeçalho "Menu" (drawer da conta) e seus itens. */
export class AppMenu {
  constructor(private readonly page: Page) {}
  openButton = () => this.page.getByRole("button", { name: "Menu", exact: true });
  async open() {
    await this.openButton().click();
    await expect(this.page.getByRole("button", { name: "Sair da conta" })).toBeVisible();
  }
  item = (name: string | RegExp) => this.page.getByRole("button", { name });
  async logout() {
    await this.open();
    await this.item("Sair da conta").click();
    await expect(this.page.getByText("Você saiu com segurança.")).toBeVisible();
    await expect(this.page).toHaveURL(/\/login/);
  }
}

export class DashboardPage {
  constructor(private readonly page: Page) {}
  async open() {
    await this.page.goto("/dashboard", { waitUntil: "networkidle" });
  }
  notifications = () => this.page.getByRole("button", { name: "Notificações" });
  searchToggle = () => this.page.getByRole("button", { name: "Buscar no histórico" });
}

export class OnboardingPage {
  constructor(private readonly page: Page) {}
  async open() {
    await this.page.goto("/onboarding", { waitUntil: "networkidle" });
  }
  addChildButton = () => this.page.getByRole("button", { name: /^Adicionar (outra )?criança$/ });
  sheet = () => this.page.getByRole("dialog");

  /** Cadastra uma criança fictícia ("QA ...") pelo formulário em 2 passos. Retorna a quantidade de cliques. */
  async addChild(name: string): Promise<number> {
    let clicks = 0;
    await this.addChildButton().click();
    clicks++;
    const sheet = this.sheet();
    await sheet.locator("#child-name").fill(name);
    await sheet.locator("#child-birth").fill("2018-05-10");
    await sheet.getByRole("button", { name: "Cuidador(a)" }).click();
    clicks++;
    await sheet.getByRole("button", { name: "Próximo" }).click();
    clicks++;
    await sheet.getByRole("button", { name: "Cadastrar", exact: true }).click();
    clicks++;
    await expect(this.page.getByText("Criança cadastrada.")).toBeVisible();
    return clicks;
  }
  continueButton = () => this.page.getByRole("button", { name: "Continuar" });
}

/** Botão do cabeçalho cujo texto só aparece em telas largas (hidden sm:inline): localiza pelo texto, não pelo nome acessível. */
export function headerButtonByText(page: Page, text: string): Locator {
  return page
    .locator("button")
    .filter({ has: page.locator("span", { hasText: new RegExp(`^${text}$`) }) });
}
