import { expect, type Locator, type Page } from "@playwright/test";
import { headerButtonByText } from "./app";

export const AGENDA_TYPES = [
  { label: "Medicação", titlePlaceholder: "Ex.: Risperidona — 0,5 mg" },
  { label: "Terapia", titlePlaceholder: "Ex.: Terapia ABA" },
  // "Consulta médica" do relatório: no código atual o rótulo é "Consulta" (valor interno 'consulta').
  { label: "Consulta", titlePlaceholder: "Ex.: Retorno neuropediatra" },
  { label: "Escola", titlePlaceholder: "Ex.: Reunião AEE" },
  { label: "Outro", titlePlaceholder: "Ex.: Passeio sensorial" },
] as const;

/** AAAA-MM-DD local, daqui a N dias (nunca via toISOString, que é UTC). */
export function localISODate(daysAhead = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export class RegistrosPage {
  constructor(private readonly page: Page) {}
  async open() {
    await this.page.goto("/registros", { waitUntil: "networkidle" });
  }
  newButton = () => this.page.getByRole("button", { name: "Novo registro" });
  searchButton = () => this.page.getByRole("button", { name: "Buscar registros" });

  /** Cria uma "Anotação livre". Devolve a página já com o toast de sucesso visível. */
  async createFreeNote(text: string) {
    await this.newButton()
      .or(this.page.getByRole("button", { name: "Criar primeiro registro" }))
      .first()
      .click();
    await this.page.getByRole("button", { name: /^Anotação livre/ }).click();
    await this.page
      .getByPlaceholder("Anote qualquer observação, detalhe ou ideia que queira lembrar...")
      .fill(text);
    await this.page.getByRole("button", { name: "Salvar registro" }).click();
    await expect(this.page.getByText("Registro criado.")).toBeVisible();
  }
}

export class AgendaPage {
  constructor(private readonly page: Page) {}

  async open() {
    await this.page.goto("/agenda", { waitUntil: "networkidle" });
    // Responsável sem eventos pode cair no tutorial: pula.
    if (/\/agenda\/onboarding/.test(this.page.url())) {
      await this.page.getByRole("button", { name: "Pular tutorial" }).click();
      await expect(this.page).toHaveURL(/\/agenda$/);
    }
  }
  newEventButton = () =>
    this.page
      .getByRole("button", { name: "Novo compromisso" })
      .or(this.page.getByRole("button", { name: "Adicionar compromisso" }))
      .first();
  filterButton = () => this.page.getByRole("button", { name: "Filtrar" });
  dialog = () => this.page.getByRole("dialog");
  saveButton = () => this.dialog().getByRole("button", { name: "Salvar compromisso" });

  async openForm(typeLabel?: string) {
    await this.newEventButton().click();
    await expect(this.dialog().getByRole("heading", { name: "Novo compromisso" })).toBeVisible();
    if (typeLabel)
      await this.dialog().getByRole("button", { name: typeLabel, exact: true }).first().click();
  }

  /** Preenche o mínimo para salvar cada tipo e devolve a resposta HTTP da gravação. */
  async createEvent(type: (typeof AGENDA_TYPES)[number], title: string, date: string) {
    await this.openForm(type.label);
    const dialog = this.dialog();
    await dialog.getByPlaceholder(type.titlePlaceholder).fill(title);
    await dialog.locator('input[type="date"]').first().fill(date);
    for (const time of await dialog.locator('input[type="time"]').all()) {
      if (!(await time.inputValue())) await time.fill("09:00");
    }
    if (type.label === "Medicação") {
      await dialog
        .getByPlaceholder("Ex.: Risperidona", { exact: true })
        .fill("QA Medicamento Ficticio");
      await dialog.getByPlaceholder("0", { exact: true }).fill("1");
    }
    await expect(
      this.saveButton(),
      `Salvar compromisso ficou desabilitado para o tipo ${type.label}`,
    ).toBeEnabled();
    const [response] = await Promise.all([
      this.page.waitForResponse(
        (r) => /agenda_events/.test(r.url()) && r.request().method() === "POST",
      ),
      this.saveButton().click(),
    ]);
    return response;
  }
}

export class DocumentosPage {
  constructor(private readonly page: Page) {}
  async open() {
    await this.page.goto("/documentos", { waitUntil: "networkidle" });
  }
  addButton = (): Locator =>
    headerButtonByText(this.page, "Adicionar")
      .or(this.page.getByRole("button", { name: "Adicionar documento" }))
      .first();
  sheet = () => this.page.getByRole("dialog");

  async uploadPng(title: string) {
    await this.addButton().click();
    await expect(this.sheet().getByRole("heading", { name: "Adicionar documento" })).toBeVisible();
    // PNG 1x1 válido (assinatura PNG exigida pela validação de conteúdo do app)
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    await this.sheet()
      .locator('input[type="file"]')
      .setInputFiles({ name: "qa-documento.png", mimeType: "image/png", buffer: png });
    await this.sheet().getByPlaceholder("Ex.: Laudo neurológico — abril/2026").fill(title);
    await this.sheet()
      .getByRole("button", { name: /^Enviar (arquivo|\d+ arquivos)$/ })
      .click();
    await expect(this.page.getByText(/Documento enviado\.|documentos enviados\./)).toBeVisible();
  }
}

export class ProfissionaisPage {
  constructor(private readonly page: Page) {}
  async open() {
    await this.page.goto("/profissionais", { waitUntil: "networkidle" });
  }
  addButton = (): Locator =>
    headerButtonByText(this.page, "Cadastrar")
      .or(this.page.getByRole("button", { name: "+ Cadastrar profissional" }))
      .first();
  dialog = () => this.page.getByRole("dialog");

  /** Abre o formulário e preenche nome + especialidade (sem e-mail). */
  async fillWithoutEmail(name: string) {
    await this.addButton().click();
    await expect(
      this.dialog().getByRole("heading", { name: "Cadastrar profissional" }),
    ).toBeVisible();
    await this.dialog().getByPlaceholder("Ex.: Dra. Mariana Silva").fill(name);
    await this.dialog().getByRole("combobox").first().click();
    await this.page.getByRole("option", { name: "Psicólogo(a)", exact: true }).click();
  }
  submitButton = () => this.dialog().getByRole("button", { name: "Cadastrar", exact: true });
}

export class CompartilhamentosPage {
  constructor(private readonly page: Page) {}
  async open() {
    await this.page.goto("/compartilhamentos", { waitUntil: "networkidle" });
  }
  newButton = (): Locator =>
    headerButtonByText(this.page, "Novo")
      .or(this.page.getByRole("button", { name: "Criar compartilhamento" }))
      .first();
  sheet = () => this.page.getByRole("dialog");
}

export class BuscaPage {
  constructor(private readonly page: Page) {}
  searchInput = () => this.page.getByPlaceholder("Buscar registros, profissionais ou documentos…");
  heading = () => this.page.getByRole("heading", { name: "Buscar no histórico" });
}
