import { devices, expect, test } from "@playwright/test";
import { loginUi, SHOTS } from "./helpers.ts";

test.describe.configure({ mode: "serial" });

const EVENT = "Congresso Brasileiro de Pediatria 2027";
let eventUrl = "";

test("modo congresso: cria um QR único, mostra contagem e projeta no telão", async ({ page }) => {
  // O spec visual encerra a sessão no final: entra de novo.
  await loginUi(page);
  await page.getByRole("navigation").getByRole("link", { name: "Pesquisas" }).click();
  const card = page.locator(".survey-card").filter({ hasText: "Avaliação de Interface" }).first();
  await card.getByRole("button", { name: "Congresso" }).click();

  const drawer = page.getByRole("dialog", { name: /Modo congresso/ });
  await expect(drawer.getByText("Um único QR Code para o evento inteiro.")).toBeVisible();
  await drawer.getByLabel("Nome do evento").fill(EVENT);
  await drawer.getByLabel(/Limite de respostas/).fill("300");
  await drawer.getByRole("button", { name: "Criar QR do evento" }).click();

  const passCard = drawer.locator(".event-card").filter({ hasText: EVENT });
  await expect(passCard).toContainText("Recebendo respostas");
  await expect(passCard).toContainText("de 300 respostas");
  eventUrl = (await passCard.locator(".url-box").innerText()).trim();
  expect(eventUrl).toMatch(/\/r\/[a-z0-9]+\?e=[a-z0-9]{10}$/);
  const qr = passCard.getByRole("img", { name: `QR Code do evento ${EVENT}` });
  await expect(qr).toBeVisible();
  // A imagem do QR precisa carregar de fato (gerada pelo servidor), não só existir no DOM.
  await expect.poll(() => qr.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  await page.screenshot({ path: `${SHOTS}/admin-congress-panel.png` });

  await passCard.getByRole("button", { name: "Projetar" }).click();
  const projection = page.getByRole("dialog", { name: `QR Code do evento ${EVENT}` });
  await expect(projection.getByRole("heading", { name: EVENT })).toBeVisible();
  await expect(projection).toContainText("Aponte a câmera do celular");
  const bigQr = projection.locator(".event-projection-qr");
  await expect.poll(() => bigQr.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(1000);
  await page.screenshot({ path: `${SHOTS}/admin-congress-projection.png` });
  await projection.getByRole("button", { name: "Fechar projeção" }).click();
  await expect(projection).toHaveCount(0);
});

test("participante abre o QR do evento no celular e vê o nome do congresso", async ({ browser }) => {
  const context = await browser.newContext({ ...devices["Pixel 7"], locale: "pt-BR" });
  const phone = await context.newPage();
  await phone.goto(eventUrl);
  await expect(phone.getByRole("heading", { level: 1 })).toContainText("Avaliação de Interface");
  await expect(phone.locator(".welcome .eyebrow")).toHaveText(EVENT);
  await phone.screenshot({ path: `${SHOTS}/mobile-congress-welcome.png`, fullPage: true });
  await context.close();
});
