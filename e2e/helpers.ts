import { expect, type Browser, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

/** Abre una ventana nueva (contexto aislado, con su propia cookie) y crea una cuenta. */
export async function person(browser: Browser, name: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: '¿No tienes cuenta? Regístrate' }).click();
  await page.getByLabel('Nombre').fill(name);
  // UUID: varias pruebas corren en paralelo y Date.now() puede repetirse entre workers.
  await page.getByLabel('Correo').fill(`${name.toLowerCase()}.${randomUUID()}@ejemplo.com`);
  await page.getByLabel('Contraseña').fill('contraseña-segura');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByRole('heading', { name: 'Nueva retrospectiva' })).toBeVisible();
  return page;
}

export async function createBoard(page: Page, title: string): Promise<string> {
  await page.getByLabel('Título').fill(title);
  await page.getByRole('button', { name: 'Crear tablero' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('En vivo');
  return page.url();
}

export async function inviteLink(page: Page): Promise<string> {
  const code = await page.evaluate(async () => {
    const id = location.pathname.split('/').pop()!;
    const res = await fetch(`/api/boards/${id}`);
    return (await res.json()).inviteCode as string;
  });
  return `/join/${code}`;
}

export async function addCard(page: Page, column: string, text: string) {
  const box = page.getByLabel(`Nueva tarjeta en ${column}`);
  await box.fill(text);
  await box.press('Enter');
}

export const column = (page: Page, title: string) =>
  page.getByRole('region', { name: new RegExp(`^${title}`) });
