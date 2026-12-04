# retrolive

[![CI](https://github.com/HugoDavidRS/retrolive/actions/workflows/ci.yml/badge.svg)](https://github.com/HugoDavidRS/retrolive/actions/workflows/ci.yml)
![Node 22](https://img.shields.io/badge/Node-22-339933)
![TypeScript](https://img.shields.io/badge/TypeScript-estricto-3178c6)
![Licencia MIT](https://img.shields.io/badge/licencia-MIT-blue)

**Tablero de retrospectivas en tiempo real.** Varias personas escriben, votan y discuten en el mismo
tablero desde sus navegadores, y cada cambio llega a todos al instante por WebSocket.

![Ana y Beto en la misma retro, cada quien en su navegador](docs/img/demo.gif)

## Cómo funciona una retro

1. **Escribir.** Cada quien agrega tarjetas en _Salió bien_ y _Por mejorar_. Las tarjetas de los
   demás se ven **ocultas** para que nadie se influya.
2. **Votar.** Todo se revela. Cada persona tiene un número limitado de votos y **sus votos son
   privados**: nadie ve totales todavía.
3. **Discutir.** Aparecen los totales, las tarjetas se ordenan por votos y se agregan **acciones**.
4. **Cerrar.** El tablero queda de solo lectura y se puede **exportar en Markdown**.

Quien crea el tablero lo **facilita**: cambia de fase, usa el **temporizador compartido** (3, 5 o
10 minutos) y puede borrar tarjetas. Los demás entran con un **enlace de invitación** y se ve quién
está conectado.

| Escribir: lo ajeno se ve oculto             | Votar: votos privados                   | Discutir: totales y acciones                |
| ------------------------------------------- | --------------------------------------- | ------------------------------------------- |
| ![Fase de escritura](docs/img/escribir.png) | ![Fase de votación](docs/img/votar.png) | ![Fase de discusión](docs/img/discutir.png) |

## Arquitectura

```mermaid
flowchart LR
  subgraph Navegador
    UI[React 19] -->|useBoard| WSC[WebSocket]
    UI -->|fetch| HTTP
  end
  WSC <-->|JSON validado con zod| HUB[Hub de salas]
  HTTP --> API[Fastify: sesiones y tableros]
  HUB --> SVC[BoardService: reglas y permisos]
  API --> SVC
  SVC --> DB[(SQLite)]
```

- **El servidor es la única fuente de verdad.** El navegador no aplica cambios por su cuenta: manda
  una intención (`card.add`, `vote.toggle`, `phase.set`…), el servidor la valida con zod, revisa
  permisos y fase, la guarda en una transacción y avisa a la sala.
- **Cada quien recibe su propia vista.** Como las tarjetas ajenas van ocultas y los votos son
  privados, el hub no reenvía el mismo mensaje a todos: calcula con `viewCard` lo que puede ver cada
  conexión. El texto oculto nunca sale del servidor.
- **Al cambiar de fase** todos reciben el tablero completo de nuevo, porque cambia la visibilidad de
  todo. Al reconectar también: así no se pierde nada aunque se caiga la red.
- **Reconexión automática** con espera exponencial (0.5 s → 10 s con azar) y _heartbeat_ cada 30 s
  para cerrar conexiones muertas.

```text
shared/protocol.ts     contrato cliente ↔ servidor (esquemas zod y tipos)
server/
├── app.ts             Fastify: cookies, CSRF por Origin, cabeceras, límites, errores
├── db.ts              SQLite con migraciones versionadas (user_version)
├── auth/              registro, inicio de sesión, contraseñas (scrypt) y sesiones
├── boards/            repositorio SQL, reglas del tablero y visibilidad por fase
└── realtime/          hub de salas por WebSocket y límite de mensajes
web/src/               React: pantallas, hook useBoard y reducer del estado
e2e/                   Playwright con varias personas en ventanas separadas
```

## Seguridad

- Contraseñas con **scrypt** (parámetros de OWASP), sal por usuario y comparación en tiempo constante;
  el inicio de sesión tarda lo mismo exista o no el correo.
- **Sesiones opacas** en cookie `HttpOnly`, `SameSite=Lax` (y `Secure` en HTTPS). En la base solo se
  guarda el SHA-256 del token.
- **CSRF y _cross-site WebSocket hijacking_:** las peticiones que cambian datos y la apertura del
  WebSocket se rechazan si el `Origin` no es el propio sitio.
- Límite de intentos de inicio de sesión por IP, de mensajes por conexión (cubeta de fichas) y de
  tamaño de cada mensaje (4 KB).
- Quien no es miembro recibe "no encontrado", así no se puede saber si un tablero existe.
- Cabeceras: CSP estricta sin `unsafe-inline`, `X-Frame-Options: DENY`, `Referrer-Policy`, etc.

## Correrlo

### Con Docker (un solo comando)

```powershell
docker compose up --build
```

Abre http://localhost:3000, crea una cuenta y un tablero, y abre el enlace de invitación en otra
ventana privada (u otro navegador) para ver el tiempo real. Los datos quedan en el volumen
`retrolive-data`.

### Sin Docker

Requiere Node.js 22.13 o superior (trae SQLite integrado; no hace falta instalar nada más).

```powershell
git clone https://github.com/HugoDavidRS/retrolive.git
cd retrolive
npm ci
npm run dev          # API en :3000 y Vite en http://localhost:5173
```

Variables opcionales: `PORT` (3000), `DATABASE_FILE` (`data/retrolive.db`), `SECURE_COOKIES`
(`true` detrás de HTTPS), `ALLOWED_ORIGINS` (orígenes extra separados por comas) y `AUTH_BURST`
(intentos seguidos de inicio de sesión por IP, 10 por omisión).

## Pruebas

```powershell
npm run typecheck    # servidor, web y pruebas con TypeScript estricto
npm run lint
npm run coverage     # Vitest: reglas, sesiones y WebSocket con clientes reales
npm run build
npx playwright install chromium
npm run e2e          # Playwright: dos personas en ventanas separadas
```

![Pruebas en PowerShell](docs/img/pruebas.png)

Las pruebas del WebSocket levantan el servidor en un puerto libre y conectan varios clientes `ws`
reales: comprueban que las tarjetas ajenas lleguen ocultas, que los votos solo le lleguen a quien
vota, la presencia, el temporizador, los mensajes inválidos, el límite de mensajes y el rechazo por
origen. Las e2e cubren una retro completa, el temporizador compartido, la reconexión y el acceso de
quien no es miembro.

Las capturas y el GIF de este README se generan con `npm run build && npm run demo` (requiere `ffmpeg`).

## Decisiones

| Decisión                                                               | Por qué                                                                                                                                                                                 |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WebSocket nativo (`ws` vía `@fastify/websocket`) en lugar de Socket.IO | El protocolo es pequeño y propio; sin capa extra se entiende y se prueba mejor                                                                                                          |
| SQLite integrado en Node (`node:sqlite`)                               | Cero configuración y sin dependencias nativas que compilar (funciona igual en Windows); suficiente para un equipo; las consultas están aisladas en `BoardRepo` para migrar a PostgreSQL |
| Sin librería de estado en React                                        | Un `useReducer` con los mensajes del servidor basta; el reducer es puro y tiene pruebas                                                                                                 |
| Enrutador propio de 40 líneas                                          | Solo hay cuatro pantallas                                                                                                                                                               |

## Versiones

Ver [CHANGELOG.md](CHANGELOG.md) y las [releases](https://github.com/HugoDavidRS/retrolive/releases).

## Licencia

[MIT](LICENSE) © Hugo David Rosas Labra
