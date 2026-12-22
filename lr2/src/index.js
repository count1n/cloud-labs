import { Hono } from "hono";
import { z } from "zod";
import { userFromRequest } from "./auth.js";

const app = new Hono();

const toBool = (v) => (v === 1 ? true : v === 0 ? false : v);

const Room = z.object({
  number: z.coerce.string(),
  room_type: z.string(),
  floor: z.number().int().min(1).max(30),
  price_night: z.number().min(300).max(30000),
  balcony: z.preprocess(toBool, z.boolean()),
  clean: z.preprocess(toBool, z.boolean()),
  owner_uid: z.string().optional(),
});

// Схема для створення бронювання.
const Booking = z.object({
  check_in: z.string(),
  nights: z.number().int().min(1).max(60),
  guests: z.number().int().min(1).max(6),
  total: z.number().min(0).max(2000000),
});

// Параметри запитів.
const ListQuery = z.object({
  room_type: z.string(),
  limit: z.coerce.number().int().min(1).max(100).default(15),
  offset: z.coerce.number().int().min(0).default(0),
});

const StatsQuery = z.object({
  floor_above: z.coerce.number().int(),
});

const BookingsQuery = z.object({
  month: z.string().optional(),
});

// Допоміжна функція валідації.
const valid = (target, schema) => async (c, next) => {
  let data;
  if (target === "json") {
    try {
      data = await c.req.json();
    } catch {
      return c.json({ error: "некоректний JSON" }, 400);
    }
  } else {
    data = c.req.query();
  }
  const res = schema.safeParse(data);
  if (!res.success) {
    const issue = res.error.issues[0];
    return c.json({ error: `${issue.path.join(".")}: ${issue.message}` }, 400);
  }
  c.set(`valid_${target}`, res.data);
  await next();
};

// 1. Жодну відповідь API не зберігає кеш (cache-control: no-store замість max-age=60 з ЛР1).
app.use("*", async (c, next) => {
  await next();
  c.res.headers.set("cache-control", "no-store");
});

// 2. Авторизація для owner_public: усі GET проходять без токена,
//    а POST і DELETE потребують дійсного ID token.
app.use("/api/*", async (c, next) => {
  if (c.req.method === "GET") return next();
  const user = await userFromRequest(c.req.raw, c.env);
  if (!user.uid) return c.json({ error: user.error }, user.status);
  c.set("uid", user.uid);
  await next();
});

// 3. Відмова для номера:
//    404, якщо номера немає;
//    403, якщо він чужий і це не GET (для owner_public GET дозволено всім);
//    null, якщо доступ є.
const deny = (c, room) =>
  !room
    ? c.json({ error: "номера немає" }, 404)
    : room.owner_uid === c.get("uid") || c.req.method === "GET"
      ? null
      : c.json({ error: "чужий номер" }, 403);

// Отримання номера за id з адреси (або переданим id) чи null.
const getRoom = (c, id = c.req.param("id")) =>
  c.env.DB.prepare("SELECT * FROM rooms WHERE id = ?").bind(id).first();

// Запит 1: прибрані номери заданого типу, сортування за price_night ASC (публічне читання).
app.get("/api/rooms", valid("query", ListQuery), async (c) => {
  const q = c.get("valid_query");
  const r = await c.env.DB.prepare(
    `SELECT * FROM rooms
     WHERE clean = 1 AND room_type = ?
     ORDER BY price_night ASC, id ASC
     LIMIT ? OFFSET ?`
  )
    .bind(q.room_type, q.limit, q.offset)
    .all();

  if (r.meta?.rows_read !== undefined) {
    c.header("x-read-count", String(r.meta.rows_read));
  }
  const items = r.results ?? [];
  const next_offset = items.length === q.limit ? q.offset + q.limit : null;
  return c.json({ items, next_offset });
});

// Запит 2: кількість номерів із балконом на поверхах вище заданого (публічне читання).
app.get("/api/rooms/stats", valid("query", StatsQuery), async (c) => {
  const q = c.get("valid_query");
  const row = await c.env.DB.prepare(
    "SELECT COUNT(*) AS total FROM rooms WHERE balcony = 1 AND floor > ?"
  )
    .bind(q.floor_above)
    .first();
  return c.json({ total: row?.total ?? 0 });
});

// Отримання одного номера за id (публічне читання).
app.get("/api/rooms/:id", async (c) => {
  const room = await getRoom(c);
  const denied = deny(c, room);
  if (denied) return denied;
  return c.json(room);
});

// Запит 3: бронювання номера (публічне читання).
app.get("/api/rooms/:id/bookings", valid("query", BookingsQuery), async (c) => {
  const room = await getRoom(c);
  const denied = deny(c, room);
  if (denied) return denied;

  const { month } = c.get("valid_query");
  const id = c.req.param("id");
  let stmt;
  if (month) {
    const [y, m] = month.split("-").map(Number);
    const nextMonth = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
    stmt = c.env.DB.prepare(
      "SELECT * FROM bookings WHERE room_id = ? AND check_in >= ? AND check_in < ? ORDER BY check_in ASC, id ASC"
    ).bind(id, month, nextMonth);
  } else {
    stmt = c.env.DB.prepare(
      "SELECT * FROM bookings WHERE room_id = ? ORDER BY check_in ASC, id ASC"
    ).bind(id);
  }
  const r = await stmt.all();
  return c.json({ items: r.results ?? [] });
});

// Створення нового номера (лише з ID token; owner_uid береться з токена).
app.post("/api/rooms", valid("json", Room), async (c) => {
  const b = c.get("valid_json");
  if (b.owner_uid !== undefined && b.owner_uid !== c.get("uid")) {
    return c.json({ error: "owner_uid не ваш" }, 403);
  }
  const row = await c.env.DB.prepare(
    `INSERT INTO rooms (number, room_type, floor, price_night, balcony, clean, owner_uid)
     VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *`
  )
    .bind(b.number, b.room_type, b.floor, b.price_night, b.balcony ? 1 : 0, b.clean ? 1 : 0, c.get("uid"))
    .first();
  return c.json(row, 201);
});

// Створення бронювання для свого номера.
app.post("/api/rooms/:id/bookings", valid("json", Booking), async (c) => {
  const denied = deny(c, await getRoom(c));
  if (denied) return denied;

  const b = c.get("valid_json");
  const id = c.req.param("id");
  const row = await c.env.DB.prepare(
    `INSERT INTO bookings (room_id, check_in, nights, guests, total)
     VALUES (?, ?, ?, ?, ?) RETURNING *`
  )
    .bind(id, b.check_in, b.nights, b.guests, b.total)
    .first();
  return c.json(row, 201);
});

// Маршрут зміни з картки ЛР1: DELETE /api/rooms/:id (має стояти ПЕРЕД app.on(["PUT", "PATCH"], ...)).
app.delete("/api/rooms/:id", async (c) => {
  const denied = deny(c, await getRoom(c));
  if (denied) return denied;

  const id = c.req.param("id");
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM bookings WHERE room_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM rooms WHERE id = ?").bind(id),
  ]);
  return c.body(null, 204);
});

// Заборонені методи на /api/rooms/:id (405).
app.on(["PUT", "PATCH"], "/api/rooms/:id", (c) => {
  c.header("Allow", "GET, DELETE");
  return c.json({ error: "Метод не підтримується" }, 405);
});

// Невідомі маршрути (404) і неочікувані помилки (500).
app.notFound((c) => c.json({ error: "Не знайдено" }, 404));
app.onError((err, c) => {
  console.error(err);
  return c.json({ error: "Помилка сервера" }, 500);
});

export default app;
