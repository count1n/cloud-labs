# Лабораторна робота №3 — Контейнеризація API, Render та Firebase Remote Config

**Варіант:** В20 («Готель»)  
**Модель доступу:** `owner_public` (власник + публічне читання)  
**Платформа та мова:** Node.js 24 (JavaScript, Hono, Zod) + Docker + Render (CaaS)  
**База даних:** SQLite (`data/lr3.sqlite`) як адаптер до схеми D1 із ЛР2  
**Автентифікація:** Firebase Authentication (ID token у заголовку `Authorization: Bearer <token>`)  
**Динамічна конфігурація:** Firebase Remote Config (шаблон `Server`)

## Публічні адреси
- **API на Render (CaaS, ЛР3):** `https://lr3-hotel-api.onrender.com`
- **Перевірка стану (Render):** `https://lr3-hotel-api.onrender.com/api/health`
- **Сторінка входу (Render):** `https://lr3-hotel-api.onrender.com/login`
- **Worker (FaaS, ЛР2):** `https://lr1-games.lr1-db.workers.dev`
- **Репозиторій (ЛР3):** `https://github.com/count1n/cloud-labs/tree/main/lr3`

## Параметри варіанта В20
Значення картки зберігаються у файлі `config.env` (без секретів, копіюється в Docker-образ):
- `PORT=3000` (локально; на Render платформа передає `PORT=10000` і перекриває локальне значення)
- `HEALTH_PATH=/api/health`
- `RC_PARAM=show_shipments_count` (тип `Boolean`: за замовчуванням `false` → за умовою `true`)
- **Умова Remote Config:** `Custom signal` → `browser` = `Edge`
- `LIST_PATH=/api/rooms`
- `FIREBASE_API_KEY` — публічний вебключ проєкту Firebase (із `wrangler.jsonc` ЛР2)

## Змінні середовища (секрети)
- **Локально (`.dev.vars`, не комітиться):** `GCP_SA_KEY` (ключ сервісного акаунта Firebase Admin SDK для читання шаблону Remote Config).
- **На Render (Environment Variables):** додається лише секрет `GCP_SA_KEY`.
- Роль модератора у моделі `owner_public` не використовується, тому `MODERATOR_UIDS` не задається.

## Модель доступу (`owner_public`)
- **Читання (`GET`)** — публічне, доступне без токена для всіх записів у базі.
- **Створення (`POST /api/rooms`)** — лише з дійсним `ID token`; `owner_uid` береться сервером із токена (передача чужого `owner_uid` повертає `403`).
- **Видалення (`DELETE /api/rooms/:id`) та бронювання (`POST /api/rooms/:id/bookings`)** — лише для власника запису (`room.owner_uid === uid`); інший користувач отримує `403`, неіснуючий запис — `404`, без токена — `401`.
- **Заборонені методи (`PUT`, `PATCH /api/rooms/:id`)** — без токена `401`, із токеном `405` (`Allow: GET, DELETE`).
- **Кешування:** усі відповіді повертають заголовок `Cache-Control: no-store`.

## Локальний запуск (Node.js без Docker)
```powershell
npm install
node --env-file=config.env --env-file=.dev.vars server.mjs