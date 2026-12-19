import { expect, test } from "@playwright/test";

// Regresión layout responsive <=900px: la sidenav cerrada no debe reservar
// columna del grid .app-shell (chat.css redefinía .app-shell a 264/240px tras
// el media query de style.css y aplastaba .main-shell a 240px en móvil).
for (const { width, height } of [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
]) {
  test(`sin desborde horizontal y shell a todo ancho a ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(page.getByLabel("Tu petición", { exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBe(true);
    const shell = await page.locator(".app-shell").boundingBox();
    const main = await page.locator(".main-shell").boundingBox();
    const topbar = await page.locator(".topbar").boundingBox();
    expect(shell!.width).toBe(width);
    expect(main!.x).toBe(0);
    expect(main!.width).toBe(width);
    expect(topbar!.width).toBe(width);
    // Drawer cerrado: fuera de pantalla y sin reservar columna (main x=0).
    const nav = await page.locator(".sidenav").boundingBox();
    expect(nav!.x + nav!.width).toBeLessThanOrEqual(0);
    // Composer y enviar dentro del viewport (sin quedar bajo la barra del navegador).
    const composer = await page.locator(".conversation-main .composer").boundingBox();
    const send = await page.getByLabel("Enviar petición").boundingBox();
    expect(composer!.x).toBeGreaterThanOrEqual(0);
    expect(composer!.x + composer!.width).toBeLessThanOrEqual(width);
    expect(composer!.y + composer!.height).toBeLessThanOrEqual(height);
    expect(send!.x).toBeGreaterThanOrEqual(0);
    expect(send!.x + send!.width).toBeLessThanOrEqual(width);
    expect(send!.y + send!.height).toBeLessThanOrEqual(height);
    // Drawer abierto visible y Esc lo cierra.
    await page.getByLabel("Abrir navegación").click();
    await expect.poll(async () => {
      const b = await page.locator(".sidenav").boundingBox();
      return !!b && b.x >= 0 && b.width > 0;
    }).toBe(true);
    await page.keyboard.press("Escape");
    await expect.poll(async () => {
      const b = await page.locator(".sidenav").boundingBox();
      return !!b && b.x + b.width <= 0;
    }).toBe(true);
  });

  test(`work area a ancho completo y bandeja Te esperan dentro del viewport a ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(page.getByLabel("Tu petición", { exact: true })).toBeVisible();
    await page.getByLabel("Ver flujo de ideas").click();
    const panel = page.getByLabel("Contexto de la conversación");
    await expect(panel).toBeVisible();
    const box = await panel.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    expect(box!.width).toBeGreaterThanOrEqual(width * 0.9);
    await expect(page.getByLabel("Cerrar contexto")).toBeVisible();
    // Tabs alcanzables: visibles o por scroll horizontal del contenedor.
    const tabs = page.locator(".context-tabs");
    const agentes = tabs.getByRole("button", { name: "Agentes" });
    const reachable = await agentes.evaluate((el) => {
      const c = el.closest(".context-tabs") as HTMLElement;
      c.scrollLeft = c.scrollWidth;
      const r = el.getBoundingClientRect();
      return r.right <= innerWidth && r.left >= 0;
    });
    expect(reachable).toBe(true);
    await agentes.click();
    await page.getByLabel("Cerrar contexto").click();
    await expect(page.getByLabel("Tu petición", { exact: true })).toBeVisible();
    // Bandeja «Te esperan»: sheet con márgenes dentro del viewport.
    await page.getByLabel("Abrir navegación").click();
    await page.locator(".sidenav").getByRole("button", { name: /Te esperan/ }).click();
    await page.keyboard.press("Escape");
    const tray = page.locator(".waiting-tray");
    await expect(tray).toBeVisible();
    const t = await tray.boundingBox();
    expect(t!.x).toBeGreaterThanOrEqual(8);
    expect(t!.x + t!.width).toBeLessThanOrEqual(width - 8);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBe(true);
  });
}

test("escritorio >1150px conserva sidenav en columna y main a la derecha", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await expect(page.getByLabel("Tu petición", { exact: true })).toBeVisible();
  await expect(page.locator(".sidenav")).toBeVisible();
  const main = await page.locator(".main-shell").boundingBox();
  expect(main!.x).toBeGreaterThanOrEqual(240);
  expect(main!.x + main!.width).toBeLessThanOrEqual(1280);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
});
