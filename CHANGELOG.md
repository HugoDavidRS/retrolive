# Cambios

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/); versiones con [SemVer](https://semver.org/lang/es/).

## [1.0.0] - 2026-12-04

### Agregado

- Imagen Docker multietapa (usuario sin privilegios, `HEALTHCHECK`, volumen para los datos) y `docker compose up`.
- CI en GitHub Actions: tipos, lint, Prettier, pruebas con cobertura, build, e2e con Playwright y prueba de la imagen Docker.
- Dependabot para npm, Actions y Docker.
- README con GIF, capturas, arquitectura y notas de seguridad; script `npm run demo` que las regenera.

### Corregido

- Registros simultáneos con el mismo correo ahora responden 409 en vez de 500.
- Las pruebas e2e generan correos únicos con `randomUUID` para no chocar entre workers.

## [0.3.0] - 2026-12-04

### Agregado

- Interfaz web en React 19: inicio de sesión, lista de tableros, invitación por enlace y tablero con tres columnas.
- Reconexión automática con espera exponencial y estado "En vivo / Reconectando".
- Temporizador visible para todos, avatares de quién está conectado y exportación en Markdown.
- Pruebas de punta a punta con Playwright y varias personas a la vez.

## [0.2.0] - 2026-12-04

### Agregado

- Tableros con fases (escribir, votar, discutir, cerrado), quien facilita e invitación por código.
- WebSocket por tablero: tarjetas, votos con presupuesto por persona, temporizador y presencia.
- Visibilidad por fase: tarjetas ajenas ocultas al escribir y votos privados hasta discutir.
- Límite de mensajes por conexión, tamaño máximo y rechazo por origen.

## [0.1.0] - 2026-12-04

### Agregado

- Servidor Fastify con SQLite y migraciones versionadas.
- Registro, inicio y cierre de sesión con scrypt y sesiones opacas en cookie `HttpOnly`.
- Protección CSRF por `Origin`, cabeceras de seguridad y límite de intentos por IP.

[1.0.0]: https://github.com/HugoDavidRS/retrolive/releases/tag/v1.0.0
[0.3.0]: https://github.com/HugoDavidRS/retrolive/releases/tag/v0.3.0
[0.2.0]: https://github.com/HugoDavidRS/retrolive/releases/tag/v0.2.0
[0.1.0]: https://github.com/HugoDavidRS/retrolive/releases/tag/v0.1.0
