# Cambios

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/); versiones con [SemVer](https://semver.org/lang/es/).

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

[0.2.0]: https://github.com/HugoDavidRS/retrolive/releases/tag/v0.2.0
[0.1.0]: https://github.com/HugoDavidRS/retrolive/releases/tag/v0.1.0
