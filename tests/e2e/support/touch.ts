import { expect, type Locator } from "@playwright/test";

export const MIN_TOUCH = 44;

/** Mede o alvo clicável (caixa do próprio elemento) e verifica >= 44x44 px. */
export async function expectTouchTarget(locator: Locator, label: string, min = MIN_TOUCH) {
  const target = locator.first();
  await expect(target, `${label}: elemento não encontrado`).toBeVisible();
  const box = await target.boundingBox();
  expect(box, `${label}: sem caixa de layout`).not.toBeNull();
  expect
    .soft(box!.width, `${label}: largura ${Math.round(box!.width)}px (mínimo ${min})`)
    .toBeGreaterThanOrEqual(min - 0.5);
  expect
    .soft(box!.height, `${label}: altura ${Math.round(box!.height)}px (mínimo ${min})`)
    .toBeGreaterThanOrEqual(min - 0.5);
}
