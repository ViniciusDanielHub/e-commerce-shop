import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

async function signUp(page: Page) {
  await page.goto("/entrar");
  await page.getByRole("button", { name: "Criar conta" }).click();
  await page.getByLabel("E-mail").fill(`e2e-${randomUUID()}@exemplo.com`);
  await page.getByLabel("Senha (mínimo 10)").fill("senha-segura-123");
  await page.getByRole("button", { name: "Criar conta" }).click();
  await expect(page).toHaveURL("/");
}

/** Coloca uma caneca no carrinho e preenche o frete. */
async function fillCart(page: Page) {
  await page.getByRole("link", { name: /Caneca de cerâmica/ }).click();
  await page.getByRole("button", { name: "Adicionar ao carrinho" }).click();
  await expect(page.getByText("Adicionado", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Carrinho" }).click();
  await page.getByLabel("CEP").fill("01001000");
  await expect(page.getByRole("radio")).toBeChecked();
}

test("cria conta, compra com cartão aprovado e vê o pedido pago", async ({ page }) => {
  await signUp(page);
  await fillCart(page);
  await page.getByRole("button", { name: "Finalizar compra" }).click();
  await expect(page).toHaveURL(/\/pedidos\//);
  await expect(page.getByRole("heading", { name: "Pago" })).toBeVisible({ timeout: 30_000 });
  // o carrinho esvazia quando o evento order.paid chega
  await expect(async () => {
    await page.goto("/carrinho");
    await expect(page.getByText("Seu carrinho está vazio.")).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
});

test("cartão recusado cancela o pedido e mantém o carrinho", async ({ page }) => {
  await signUp(page);
  await fillCart(page);
  await page.getByLabel("Pagamento (ambiente de teste)").selectOption("recusar");
  await page.getByRole("button", { name: "Finalizar compra" }).click();
  await expect(page.getByRole("heading", { name: /Cancelado/ })).toBeVisible({ timeout: 30_000 });
  await page.goto("/carrinho");
  await expect(page.getByText("Caneca de cerâmica (Única)")).toBeVisible();
});

test("sem login, o carrinho leva para a tela de entrada", async ({ page }) => {
  await page.goto("/carrinho");
  await expect(page).toHaveURL("/entrar");
});
