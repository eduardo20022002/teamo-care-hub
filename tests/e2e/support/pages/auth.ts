import { expect, type Page } from "@playwright/test";

export class LoginPage {
  constructor(private readonly page: Page) {}

  async open() {
    await this.page.goto("/login", { waitUntil: "networkidle" });
  }

  async fill(email: string, password: string) {
    await this.page.locator("#login-email").fill(email);
    await this.page.locator("#login-password").fill(password);
  }

  submit() {
    return this.page.getByRole("button", { name: "Entrar", exact: true }).click();
  }

  /** Login completo pela interface; espera sair de /login. */
  async login(email: string, password: string) {
    await this.open();
    await this.fill(email, password);
    await this.submit();
    await expect(
      this.page,
      "login não saiu da tela /login (credencial inválida ou conta sem e-mail confirmado?)",
    ).not.toHaveURL(/\/login/, { timeout: 20_000 });
  }
}

export class VerificarContaPage {
  constructor(private readonly page: Page) {}
  heading = () => this.page.getByRole("heading", { name: "Confirme seu e-mail" });
  codeInput = () => this.page.locator('input[autocomplete="one-time-code"]');
  confirmButton = () => this.page.getByRole("button", { name: "Confirmar código" });
  resendButton = () => this.page.getByRole("button", { name: /Reenviar código|Aguarde/ });
}
