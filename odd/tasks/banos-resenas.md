# Feature — Estrellas y reseñas en Baño Cercano (corazón `ads`)

## Objetivo

Cada tarjeta de lugar de Baño Cercano (la mejor opción y las alternativas) muestra
un promedio de estrellas y permite dejar una reseña sobre el lugar. La reseña
obliga nombre, correo electrónico y mensaje; las estrellas (1–5) son opcionales y
alimentan el promedio. Los endpoints viven en `api-independent` bajo el corazón
`ads` y la tabla se crea en su base de datos (MySQL `asistente_judicial`).

## Decisiones

- Tabla `banos_resenas` (migración `087_banos_resenas.sql`), `heart_id = 'ads'`,
  `lugar_key` estable (`node/123`, `way/45`, fallback `ll/lat,lon`), `estrellas`
  NULL o 1–5, `nombre`, `email`, `mensaje`, `ip_hash` (seudonimizado), `status`.
  El correo nunca se devuelve en las lecturas públicas.
- Endpoint único `https://api.djlabs.cl/banos/resenas.php`:
  - `GET ?lugares=key1,key2,...` → resumen (promedio + total) para las tarjetas.
  - `GET ?lugar=key` → resumen + últimas reseñas visibles.
  - `POST` JSON/form → crea reseña y devuelve resumen actualizado.
  - CORS igual que `banos/api.php` (`*.djlabs.cl`, `localhost*`).
- Anti-spam: honeypot `website`, tiempo mínimo de llenado (`elapsed`), límites de
  largo y enlaces, rate limit por IP y por correo (`rate_limits`), bloqueo de
  duplicados recientes, hash de IP con la clave de almacenamiento.
- Frontend: bloque de reseñas en cada tarjeta con promedio (`★★★★☆ 4.5 (12)`),
  selector de estrellas, formulario y lista de comentarios; carga perezosa.

## Tareas

- [x] Crear migración `087_banos_resenas.sql` y aplicarla a `asistente_judicial`.
- [x] Crear `public/banos/resenas.php` con GET/POST y anti-spam.
- [x] Integrar valoración ⭐/💩, promedio y reseñas en las tarjetas de mecago.
- [x] Probar API (válido, inválidos, anti-spam) y E2E en navegador móvil.
- [x] Build, commits y push (front `main`; `api-independent` solo archivos nuevos).

## Cambio de valoración (elección del dueño)

- La valoración es de dos opciones: **⭐ Bueno** o **💩 Malo** (voto obligatorio).
  Columna `voto ENUM('estrella','mojon')` en `banos_resenas` (se cambió
  `estrellas` por `voto` en la migración 087 y en la tabla viva).
- Promedio: porcentaje de estrellas sobre votos (`promedio` = 0..100, o null si
  no hay votos); la tarjeta muestra el emoji dominante, el porcentaje y el
  detalle `(N⭐ · M💩)`. Si no hay votos: "Sin votos".
- Anti-spam vigente: 1 envío/20 s por IP, 8/hora por IP, 5/hora por correo,
  duplicado 24 h (409), honeypot, `elapsed` ≥ 2 s, validación de campos.

## E2E CDP público (2026-12-28)

- `scripts/e2e/banos-resenas-public.mjs` (npm `test:e2e:banos`): entra a
  `https://metalgym88.djlabs.cl/mecago/`, busca direcciones en el buscador,
  genera cada comentario con `meta-api` (`/v1/chat/completions`, tono aleatorio
  positivo/neutro/malo; positivo→⭐, malo→💩, neutro→aleatorio; mezcla garantizada),
  valora, comenta, abre el mapa de ruta y lo cierra. Recibe por parámetro la
  cantidad de lugares (`node scripts/e2e/banos-resenas-public.mjs 100`).
- Apaga `banos_resenas.anti_spam` durante la corrida y lo restaura al final;
  limpia las reseñas de prueba (`e2e.banos.%@example.com`) salvo `E2E_KEEP_DATA=1`.

## Documentación del script E2E

- `scripts/e2e/banos-resenas-public.md` documenta el flujo completo, el
  parámetro de cantidad de lugares, variables de entorno, generación de
  identidades realistas (dominios gmail/hotmail/outlook/yahoo/icloud),
  comentarios meta-api con tono aleatorio y voto ⭐/💩, apertura del mapa de
  ruta, apagado/restauración de `banos_resenas.anti_spam` y el criterio PASS.
- Por defecto las reseñas quedan en la base; `E2E_CLEANUP=1` las borra.

- Variante sin navegador `scripts/e2e/banos-resenas-curl.sh` (solo curl):
  parámetro = total de lugares distintos, retomable (completa los faltantes),
  valida POST 201, GET público sin correo y ruta OSRM; apaga/restaura
  anti-spam; aviso por correo configurable con `banos_resenas.notify_every`
  (en la corrida de 100 se dejó en 5).
