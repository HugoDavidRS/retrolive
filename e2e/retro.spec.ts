import { expect, test } from '@playwright/test';
import { addCard, column, createBoard, inviteLink, person } from './helpers';

test('una retro completa entre dos personas, en tiempo real', async ({ browser }) => {
  const ana = await person(browser, 'Ana');
  await createBoard(ana, 'Retro sprint 14');
  const link = await inviteLink(ana);

  const beto = await person(browser, 'Beto');
  await beto.goto(link);
  await expect(beto.getByRole('heading', { name: 'Retro sprint 14' })).toBeVisible();

  // Presencia: Ana ve a Beto conectado.
  await expect(ana.getByRole('list', { name: 'Personas en el tablero' })).toContainText('Beto');
  await expect(ana.getByText('2 en línea')).toBeVisible();

  // Escribir: cada quien ve su tarjeta y la del otro oculta.
  await addCard(beto, 'Por mejorar', 'Demasiadas juntas largas');
  await addCard(ana, 'Salió bien', 'Despliegues sin sustos');
  await expect(column(beto, 'Por mejorar')).toContainText('Demasiadas juntas largas');
  await expect(
    column(ana, 'Por mejorar').getByLabel('Tarjeta de otra persona, oculta hasta votar'),
  ).toBeVisible();
  await expect(column(ana, 'Por mejorar')).not.toContainText('Demasiadas juntas');

  // Beto no puede cambiar de fase; Ana sí.
  await expect(beto.getByRole('button', { name: 'Votar' }).first()).toBeDisabled();
  await ana.getByRole('list', { name: 'Fases' }).getByRole('button', { name: 'Votar' }).click();

  // Votar: todo se revela; los votos son privados.
  await expect(column(ana, 'Por mejorar')).toContainText('Demasiadas juntas largas');
  await expect(beto.getByText('Te quedan 5 de 5 votos.')).toBeVisible();
  await column(beto, 'Por mejorar').getByRole('button', { name: /Votar/ }).click();
  await expect(beto.getByText('Te quedan 4 de 5 votos.')).toBeVisible();
  await expect(ana.getByText('Te quedan 5 de 5 votos.')).toBeVisible();

  // Discutir: aparecen los totales y se pueden agregar acciones.
  await ana.getByRole('list', { name: 'Fases' }).getByRole('button', { name: 'Discutir' }).click();
  await expect(column(beto, 'Por mejorar').getByLabel('1 votos')).toBeVisible();
  await addCard(beto, 'Acciones', 'Juntas de 15 minutos con agenda');
  await expect(column(ana, 'Acciones')).toContainText('Juntas de 15 minutos con agenda');

  // Exportar a Markdown.
  const download = ana.waitForEvent('download');
  await ana.getByRole('link', { name: 'Exportar .md' }).click();
  const file = await (await download).createReadStream();
  const md = await new Promise<string>((resolve) => {
    let s = '';
    file.on('data', (c) => (s += c));
    file.on('end', () => resolve(s));
  });
  expect(md).toContain('- Demasiadas juntas largas (1 👍)');
  expect(md).toContain('- [ ] Juntas de 15 minutos con agenda');
});

test('el temporizador corre igual para todos', async ({ browser }) => {
  const ana = await person(browser, 'Ana');
  await createBoard(ana, 'Retro con tiempo');
  const beto = await person(browser, 'Beto');
  await beto.goto(await inviteLink(ana));
  await expect(beto.getByRole('status')).toHaveText('En vivo');

  await ana.getByRole('button', { name: '5 min' }).click();
  await expect(beto.getByText(/⏱ 4:5\d|⏱ 5:00/)).toBeVisible();
  await ana.getByRole('button', { name: 'Detener' }).click();
  await expect(beto.getByText(/⏱/)).toBeHidden();
});

test('se reconecta sola si se cae la conexión', async ({ browser }) => {
  const ana = await person(browser, 'Ana');
  // Guardamos los WebSocket que abra la página para poder tirarlos a mano.
  await ana.addInitScript(() => {
    const Native = window.WebSocket;
    const sockets: WebSocket[] = [];
    (window as unknown as { __sockets: WebSocket[] }).__sockets = sockets;
    window.WebSocket = class extends Native {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        sockets.push(this);
      }
    } as typeof WebSocket;
  });
  await ana.reload();
  await createBoard(ana, 'Retro con red inestable');

  await ana.evaluate(() =>
    (window as unknown as { __sockets: WebSocket[] }).__sockets.forEach((ws) => ws.close()),
  );
  await expect(ana.getByRole('status')).toHaveText('Reconectando…');
  await expect(ana.getByRole('status')).toHaveText('En vivo');
  await addCard(ana, 'Salió bien', 'Sigo aquí');
  await expect(column(ana, 'Salió bien')).toContainText('Sigo aquí');
});

test('quien no es miembro no ve el tablero', async ({ browser }) => {
  const ana = await person(browser, 'Ana');
  const url = await createBoard(ana, 'Retro privada');
  const intruso = await person(browser, 'Intruso');
  await intruso.goto(url);
  await expect(intruso.getByText('Este tablero no existe o no eres miembro.')).toBeVisible();
});
