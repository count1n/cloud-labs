-- Видалення старих таблиць
-- Спочатку дочірня, потім основна
DROP TABLE IF EXISTS bookings;
DROP TABLE IF EXISTS rooms;

-- Основна таблиця номерів
CREATE TABLE rooms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL,
    room_type TEXT NOT NULL,
    floor INTEGER NOT NULL,
    price_night REAL NOT NULL,
    balcony INTEGER NOT NULL,
    clean INTEGER NOT NULL
);

-- Дочірня таблиця бронювань
CREATE TABLE bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER NOT NULL REFERENCES rooms(id),
    check_in TEXT NOT NULL,
    nights INTEGER NOT NULL,
    guests INTEGER NOT NULL,
    total REAL NOT NULL
);