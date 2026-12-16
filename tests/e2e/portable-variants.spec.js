import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

async function switchWorkspace(page, mode) {
  await page.locator("#workspace-menu > summary").click();
  await page.locator(`#workspace-menu [data-mode='${mode}']`).click();
}

async function solidPng(page, color) {
  const dataUrl = await page.evaluate((fill) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 40;
    const context = canvas.getContext("2d");
    context.fillStyle = fill;
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  }, color);
  return Buffer.from(dataUrl.split(",")[1], "base64");
}

async function setTime(page, ms) {
  await page.locator("#scrub").evaluate((scrubber, time) => {
    scrubber.value = String(time);
    scrubber.dispatchEvent(new Event("input", { bubbles: true }));
  }, ms);
}

async function hasSpriteColor(page, rgb) {
  return page.locator("#canvas").evaluate((canvas, [red, green, blue]) => {
    const context = canvas.getContext("2d");
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let count = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] === red && pixels[i + 1] === green && pixels[i + 2] === blue && pixels[i + 3] === 255) {
        if (++count >= 16) return true;
      }
    }
    return false;
  }, rgb);
}

test("conserva una variante animada al exportar tras reabrir y abrir en otro perfil", async ({ page, browser }) => {
  await page.goto("/");
  await page.locator("#new-project-tab").click();
  await page.locator("[data-project-template='blank']").click();
  const base = await solidPng(page, "#ff0000");
  const variant = await solidPng(page, "#00ff00");

  await switchWorkspace(page, "calibrador");
  await page.locator("#image-files").setInputFiles({ name: "mano.png", mimeType: "image/png", buffer: base });
  await page.locator("[data-panel='layers'] [data-hierarchy-id='mano'] .tree-select").click();
  await page.locator("#variant-files").setInputFiles({ name: "agarre.png", mimeType: "image/png", buffer: variant });
  await expect(page.locator("[data-variant-id='agarre']")).toBeVisible();

  await switchWorkspace(page, "animador");
  await page.locator(".dock-tab:visible", { hasText: "Capas" }).click();
  await setTime(page, 300);
  await page.locator("[data-variant-id='agarre'] .tree-select").click();
  await expect(page.locator("#status")).toContainText("Variante agarre aplicada en 300 ms");
  await page.locator("#save-local").click();
  await expect(page.locator("#save-state")).toContainText("Guardado en este navegador");

  await page.reload();
  await expect.poll(() => hasSpriteColor(page, [255, 0, 0])).toBe(true);
  await setTime(page, 300);
  await expect.poll(() => hasSpriteColor(page, [0, 255, 0])).toBe(true);
  const downloading = page.waitForEvent("download");
  await page.locator(".app-menu-bar .app-menu").first().locator("summary").click();
  await page.locator("[data-menu-command='export-project']").click();
  const exported = await readFile(await (await downloading).path());
  const bundle = JSON.parse(exported.toString());
  const hand = bundle.layers.find((layer) => layer.id === "mano");
  const baseAsset = bundle.assets.find((asset) => asset.id === hand.assetId);
  const variantAsset = bundle.assets.find((asset) => asset.id === hand.variants[0].assetId);
  expect(baseAsset.src).toBe(`data:image/png;base64,${base.toString("base64")}`);
  expect(variantAsset.src).toBe(`data:image/png;base64,${variant.toString("base64")}`);
  expect(bundle.clips[0].spriteEvents).toContainEqual({ t: 300, slot: "mano", variant: "agarre" });

  await page.close();
  const fresh = await browser.newContext();
  try {
    const imported = await fresh.newPage();
    await imported.goto("/");
    await imported.locator("#file").setInputFiles({
      name: "mano.kinetra.json",
      mimeType: "application/json",
      buffer: exported
    });
    await expect.poll(() => hasSpriteColor(imported, [255, 0, 0])).toBe(true);
    await setTime(imported, 300);
    await expect.poll(() => hasSpriteColor(imported, [0, 255, 0])).toBe(true);
  } finally {
    await fresh.close();
  }
});
