
import { Hono } from "hono";
import { bearerAuth } from "hono/bearer-auth";
import { validator } from "hono/validator";
import { object, string, number, coerce } from "zod";

// Параметри твого варіанта №20
const PAGE_SIZE = 15;
const MAX_AGE = 60;

// Перевірка полів номера готелю
const Room = object({
  number: string(),
  room_type: string(),
  floor: number().int().min(1).max(30),
  price_night: number().min(300).max(30000),
  balcony: number().int().min(0).max(1),
  clean: number().int().min(0).max(1),
});

// Перевірка полів бронювання
const Booking = object({
  check_in: string(),
  nights: number().int().min(1).max(60),
  guests: number().int().min(1).max(6),
  total: number().min(0).max(2000000),
});

// Параметри першого запиту
const ListQuery = object({
  room_type: string(),
  limit: coerce.number().int().min(1).max(100).default(PAGE_SIZE),
  offset: coerce.number().int().min(0).default(0),
});

// Параметри другого запиту
const StatsQuery = object({
  floor_above: coerce.number().int().min(0).max(30),
});

// Параметри третього запиту
const BookingsQuery = object({
  month: string().regex(/^\d{4}-\d{2}$/),
});

// Перевірка параметрів і JSON-тіла
const valid = (target, schema) =>
  validator(target, (value, c) => {
    const result = schema.safeParse(value);

    if (!result.success) {
      const issue = result.error.issues[0];
      return c.json(
        { error: `${issue.path.join(".")}: ${issue.message}` },
        400
      );
    }

    return result.data;
  });

const app = new Hono();

// Кешування успішних GET-відповідей на 60 секунд
app.use("*", async (c, next) => {
  await next();

  if (c.req.method === "GET" && c.res.status === 200) {
    c.res.headers.set("cache-control", `max-age=${MAX_AGE}`);
  }
});

// POST-запити дозволені лише з правильним токеном
app.post(
  "/api/*",
  bearerAuth({
    verifyToken: (token, c) =>
      !!c.env.ADMIN_TOKEN && token === c.env.ADMIN_TOKEN,
  })
);

// Запит 1: прибрані номери заданого типу,
// від дешевших до дорожчих
app.get("/api/rooms", valid("query", ListQuery), async (c) => {
  const q = c.req.valid("query");

  const r = await c.env.DB.prepare(
    `SELECT * FROM rooms
     WHERE clean = 1 AND room_type = ?
     ORDER BY price_night ASC, id ASC
     LIMIT ? OFFSET ?`
  )
    .bind(q.room_type, q.limit, q.offset)
    .all();

  c.header("x-read-count", String(r.meta.rows_read));

  return c.json({
    items: r.results,
    next_offset:
      r.results.length === q.limit
        ? q.offset + q.limit
        : null,
  });
});

// Запит 2: кількість номерів із балконом
// на поверхах вище заданого
app.get("/api/rooms/stats", valid("query", StatsQuery), async (c) => {
  const q = c.req.valid("query");

  const row = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total
     FROM rooms
     WHERE balcony = 1 AND floor > ?`
  )
    .bind(q.floor_above)
    .first();

  return c.json(row);
});

// Отримання одного номера за id
const getRoom = (c) =>
  c.env.DB.prepare(
    "SELECT * FROM rooms WHERE id = ?"
  )
    .bind(c.req.param("id"))
    .first();

app.get("/api/rooms/:id", async (c) => {
  const room = await getRoom(c);

  return room
    ? c.json(room)
    : c.json({ error: "Номер не знайдено" }, 404);
});

// Запит 3: бронювання номера за заданий місяць
app.get(
  "/api/rooms/:id/bookings",
  valid("query", BookingsQuery),
  async (c) => {
    const room = await getRoom(c);

    if (!room) {
      return c.json({ error: "Номер не знайдено" }, 404);
    }

    const q = c.req.valid("query");

    const r = await c.env.DB.prepare(
      `SELECT * FROM bookings
       WHERE room_id = ?
       AND check_in >= ?
       AND check_in < date(? || '-01', '+1 month')
       ORDER BY check_in DESC`
    )
      .bind(c.req.param("id"), q.month, q.month)
      .all();

    return c.json({ items: r.results });
  }
);

// Додавання нового номера
app.post("/api/rooms", valid("json", Room), async (c) => {
  const b = c.req.valid("json");

  const row = await c.env.DB.prepare(
    `INSERT INTO rooms
     (number, room_type, floor, price_night, balcony, clean)
     VALUES (?, ?, ?, ?, ?, ?)
     RETURNING *`
  )
    .bind(
      b.number,
      b.room_type,
      b.floor,
      b.price_night,
      b.balcony,
      b.clean
    )
    .first();

  return c.json(row, 201);
});

// Додавання бронювання до номера
app.post(
  "/api/rooms/:id/bookings",
  valid("json", Booking),
  async (c) => {
    const room = await getRoom(c);

    if (!room) {
      return c.json({ error: "Номер не знайдено" }, 404);
    }

    const b = c.req.valid("json");

    const row = await c.env.DB.prepare(
      `INSERT INTO bookings
       (room_id, check_in, nights, guests, total)
       VALUES (?, ?, ?, ?, ?)
       RETURNING *`
    )
      .bind(
        c.req.param("id"),
        b.check_in,
        b.nights,
        b.guests,
        b.total
      )
      .first();

    return c.json(row, 201);
  }
);

// Інші методи не підтримуються
app.on(["PUT", "PATCH", "DELETE"], "/api/*", (c) =>
  c.json({ error: "Метод не підтримується" }, 405)
);

export default app;
