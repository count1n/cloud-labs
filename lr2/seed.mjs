
const base = process.argv[2];
const count = Number(process.argv[3] ?? 30);

if (!base) {
  throw new Error("Вкажи адресу API");
}

const ROOM_TYPES = [
  "одномісний",
  "двомісний",
  "сімейний",
  "люкс"
];

const two = (n) => String(n).padStart(2, "0");

async function post(path, body) {
  const response = await fetch(base + path, {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.ADMIN_TOKEN}`,
      "content-type": "application/json"
    },
    body: JSON.stringify(body)
  });

  if (response.status !== 201) {
    throw new Error(
      `${path}: ${response.status} ${await response.text()}`
    );
  }

  return response.json();
}

for (let i = 1; i <= count; i++) {
  const room = await post("/api/rooms", {
    number: String(100 + i),
    room_type: ROOM_TYPES[i % ROOM_TYPES.length],
    floor: 1 + (i % 5),
    price_night: 500 + ((i * 137) % 2000),
    balcony: i % 2 === 0 ? 1 : 0,
    clean: i % 3 === 0 ? 0 : 1
  });

  for (let k = 0; k < 3; k++) {
    const nights = 1 + ((i + k) % 7);

    await post(`/api/rooms/${room.id}/bookings`, {
      check_in: `2026-${two(1 + ((i + k) % 12))}-15`,
      nights,
      guests: 1 + ((i + k) % 4),
      total: (500 + ((i * 137) % 2000)) * nights
    });
  }
}

console.log(
  `Створено ${count} номерів і ${count * 3} бронювань`
);
