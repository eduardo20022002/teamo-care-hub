import { expect, PUBLIC_ROUTES, test } from "../fixtures/public";

/** Sem rolagem horizontal em nenhum dos dois viewports (390x844 e 1366x768). */
for (const route of PUBLIC_ROUTES) {
  test(`sem overflow horizontal em ${route.path}`, async ({ page }, testInfo) => {
    await page.goto(route.path, { waitUntil: "networkidle" });
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(
      scrollWidth,
      `${route.path} (${testInfo.project.name}): scrollWidth ${scrollWidth} > clientWidth ${clientWidth}`,
    ).toBeLessThanOrEqual(clientWidth);
  });
}

test("viewport do projeto mobile é 390x844", async ({ page }, testInfo) => {
  const size = page.viewportSize();
  if (testInfo.project.name === "mobile") expect(size).toEqual({ width: 390, height: 844 });
  else expect(size).toEqual({ width: 1366, height: 768 });
});
