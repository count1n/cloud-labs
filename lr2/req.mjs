
// Запит до API з виводом коду, заголовків і тіла відповіді

const [method, url] = process.argv.slice(2);

// Надсилаємо запит до API
const r = await fetch(url, { method });

// Отримуємо значення заголовка або "-" якщо його немає
const h = (name) => r.headers.get(name) ?? "-";

// Виводимо HTTP-статус і заголовки
console.log(
  `${r.status} cache-control: ${h("cache-control")} x-read-count: ${h("x-read-count")}`
);

// Виводимо тіло відповіді
console.log(await r.text());
