import express from "express";
import cors from "cors";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type Database from "better-sqlite3";
import { authRoutes, requireAdmin, requireAuth } from "./auth.js";
import { AppError, errorHandler, isUniqueConstraintError } from "./errors.js";

const eventFields = `
  id,
  event_code AS eventCode,
  name,
  venue,
  category,
  starts_at AS startsAt,
  ticket_price AS ticketPrice,
  seats_available AS seatsAvailable,
  image_url AS imageUrl
`;

const bookingFields = `
  b.id,
  b.user_id AS userId,
  b.event_id AS eventId,
  b.tickets,
  b.total_price AS totalPrice,
  b.booked_at AS bookedAt,
  b.status,
  e.event_code AS eventCode,
  e.name AS eventName,
  e.venue,
  e.starts_at AS startsAt
`;

export function createApp(db: Database.Database) {
  const app = express();
  const isProduction = process.env.NODE_ENV === "production";
  const clientDist = resolve(dirname(fileURLToPath(import.meta.url)), "../../client/dist");
  app.use(cors());
  app.use(express.json({ limit: "32kb" }));
  if (isProduction) app.use(express.static(clientDist));

  app.get("/api/health", (_request, response) => response.json({ status: "ok" }));
  app.use("/api/auth", authRoutes(db));

  const api = express.Router();
  api.use(requireAuth);

  api.get("/events", (request, response) => {
    const events = db.prepare(`
      SELECT ${eventFields}
      FROM events
      WHERE starts_at > ?
      ORDER BY starts_at ASC
    `).all(new Date().toISOString());
    response.json(events);
  });

  api.get("/events/search", (request, response) => {
    const clauses = ["starts_at > ?"];
    const values: (string | number)[] = [new Date().toISOString()];
    const addLikeFilter = (key: string, field: string) => {
      const value = request.query[key];
      if (typeof value === "string" && value.trim()) {
        clauses.push(`${field} LIKE ? COLLATE NOCASE`);
        values.push(`%${value.trim()}%`);
      }
    };

    addLikeFilter("name", "name");
    addLikeFilter("venue", "venue");
    addLikeFilter("category", "category");

    for (const [key, operator] of [["from", ">="], ["to", "<="]] as const) {
      const value = request.query[key];
      if (typeof value === "string") {
        const parsed = new Date(value);
        if (Number.isNaN(parsed.getTime())) throw new AppError(400, `Invalid ${key} date`);
        const boundary = key === "to" && /^\d{4}-\d{2}-\d{2}$/.test(value)
          ? new Date(parsed.getTime() + 24 * 60 * 60 * 1000 - 1)
          : parsed;
        clauses.push(`starts_at ${operator} ?`);
        values.push(boundary.toISOString());
      }
    }

    for (const [key, operator] of [["minPrice", ">="], ["maxPrice", "<="]] as const) {
      const value = request.query[key];
      if (typeof value === "string") {
        const parsed = Number(value);
        if (!Number.isFinite(parsed) || parsed < 0) throw new AppError(400, `Invalid ${key}`);
        clauses.push(`ticket_price ${operator} ?`);
        values.push(parsed);
      }
    }

    response.json(db.prepare(`
      SELECT ${eventFields}
      FROM events
      WHERE ${clauses.join(" AND ")}
      ORDER BY starts_at ASC
    `).all(...values));
  });

  api.post("/events", requireAdmin, (request, response, next) => {
    try {
      const input = validateEvent(request.body);
      const result = db.prepare(`
        INSERT INTO events (event_code, name, venue, category, starts_at, ticket_price, seats_available, image_url, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        input.eventCode, input.name, input.venue, input.category,
        input.startsAt, input.ticketPrice, input.seatsAvailable, input.imageUrl, new Date().toISOString()
      );
      const event = db.prepare(`SELECT ${eventFields} FROM events WHERE id = ?`).get(result.lastInsertRowid);
      response.status(201).json(event);
    } catch (error) {
      if (isUniqueConstraintError(error)) return next(new AppError(409, "An event with this event code already exists"));
      next(error);
    }
  });

  api.put("/events/:id", requireAdmin, (request, response, next) => {
    try {
      const id = parseId(request.params.id);
      const existing = db.prepare(`SELECT ${eventFields} FROM events WHERE id = ?`).get(id);
      if (!existing) throw new AppError(404, "Event not found");
      const input = validateEvent(request.body, true);
      const current = existing as Record<string, unknown>;
      const updated = {
        eventCode: input.eventCode ?? current.eventCode,
        name: input.name ?? current.name,
        venue: input.venue ?? current.venue,
        category: input.category ?? current.category,
        startsAt: input.startsAt ?? current.startsAt,
        ticketPrice: input.ticketPrice ?? current.ticketPrice,
        seatsAvailable: input.seatsAvailable ?? current.seatsAvailable,
        imageUrl: input.imageUrl ?? current.imageUrl
      };
      db.prepare(`
        UPDATE events SET event_code = ?, name = ?, venue = ?, category = ?,
          starts_at = ?, ticket_price = ?, seats_available = ?, image_url = ?
        WHERE id = ?
      `).run(
        updated.eventCode, updated.name, updated.venue, updated.category,
        updated.startsAt, updated.ticketPrice, updated.seatsAvailable, updated.imageUrl, id
      );
      response.json(db.prepare(`SELECT ${eventFields} FROM events WHERE id = ?`).get(id));
    } catch (error) {
      if (isUniqueConstraintError(error)) return next(new AppError(409, "An event with this event code already exists"));
      next(error);
    }
  });

  api.delete("/events/:id", requireAdmin, (request, response, next) => {
    try {
      const id = parseId(request.params.id);
      const result = db.prepare(`
        DELETE FROM events
        WHERE id = ? AND NOT EXISTS (SELECT 1 FROM bookings WHERE event_id = ?)
      `).run(id, id);
      if (result.changes === 0) {
        const exists = db.prepare("SELECT id FROM events WHERE id = ?").get(id);
        if (!exists) throw new AppError(404, "Event not found");
        throw new AppError(409, "Events with booking history cannot be deleted");
      }
      response.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  api.post("/events/:id/add-seats", requireAdmin, (request, response, next) => {
    try {
      const id = parseId(request.params.id);
      const seats = positiveInteger(request.body?.seats, "seats");
      const result = db.prepare("UPDATE events SET seats_available = seats_available + ? WHERE id = ?")
        .run(seats, id);
      if (result.changes === 0) throw new AppError(404, "Event not found");
      response.json(db.prepare(`SELECT ${eventFields} FROM events WHERE id = ?`).get(id));
    } catch (error) {
      next(error);
    }
  });

  api.post("/events/:id/book", (request, response, next) => {
    try {
      const id = parseId(request.params.id);
      const tickets = positiveInteger(request.body?.tickets, "tickets");
      const createBooking = db.transaction(() => {
        const event = db.prepare(`
          SELECT id, starts_at AS startsAt, ticket_price AS ticketPrice, seats_available AS seatsAvailable
          FROM events WHERE id = ?
        `).get(id) as
          | { id: number; startsAt: string; ticketPrice: number; seatsAvailable: number }
          | undefined;

        if (!event) throw new AppError(404, "Event not found");
        if (new Date(event.startsAt).getTime() <= Date.now()) throw new AppError(400, "Past events cannot be booked");
        if (tickets > event.seatsAvailable) throw new AppError(409, "Not enough seats available");

        db.prepare("UPDATE events SET seats_available = seats_available - ? WHERE id = ?")
          .run(tickets, id);
        const result = db.prepare(`
          INSERT INTO bookings (user_id, event_id, tickets, total_price, booked_at, status)
          VALUES (?, ?, ?, ?, ?, 'confirmed')
        `).run(
          request.user!.id,
          id,
          tickets,
          Math.round(event.ticketPrice * tickets * 100) / 100,
          new Date().toISOString()
        );
        return db.prepare(`
          SELECT ${bookingFields} FROM bookings b
          JOIN events e ON e.id = b.event_id WHERE b.id = ?
        `).get(result.lastInsertRowid);
      });

      response.status(201).json(createBooking());
    } catch (error) {
      next(error);
    }
  });

  api.get("/bookings/me", (request, response) => {
    const bookings = db.prepare(`
      SELECT ${bookingFields} FROM bookings b
      JOIN events e ON e.id = b.event_id
      WHERE b.user_id = ?
      ORDER BY b.booked_at DESC
    `).all(request.user!.id);
    response.json(bookings);
  });

  api.post("/bookings/:id/cancel", (request, response, next) => {
    try {
      const id = parseId(request.params.id);
      const cancelBooking = db.transaction(() => {
        const booking = db.prepare(`
          SELECT b.id, b.user_id AS userId, b.event_id AS eventId, b.tickets,
            b.status, e.starts_at AS startsAt
          FROM bookings b JOIN events e ON e.id = b.event_id
          WHERE b.id = ?
        `).get(id) as
          | { id: number; userId: number; eventId: number; tickets: number; status: string; startsAt: string }
          | undefined;
        if (!booking) throw new AppError(404, "Booking not found");
        if (booking.userId !== request.user!.id) throw new AppError(403, "You can only cancel your own bookings");
        if (booking.status === "cancelled") throw new AppError(409, "Booking has already been cancelled");
        if (new Date(booking.startsAt).getTime() <= Date.now()) {
          throw new AppError(400, "Bookings cannot be cancelled after the event starts");
        }

        db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(id);
        db.prepare("UPDATE events SET seats_available = seats_available + ? WHERE id = ?")
          .run(booking.tickets, booking.eventId);
        return db.prepare(`
          SELECT ${bookingFields} FROM bookings b
          JOIN events e ON e.id = b.event_id WHERE b.id = ?
        `).get(id);
      });
      response.json(cancelBooking());
    } catch (error) {
      next(error);
    }
  });

  app.use("/api", api);
  if (isProduction) {
    app.get("/{*path}", (request, response, next) => {
      if (request.path === "/api" || request.path.startsWith("/api/")) return next();
      response.sendFile(resolve(clientDist, "index.html"), (error) => {
        if (error) next(error);
      });
    });
  }
  app.use((_request, response) => response.status(404).json({ error: "Route not found" }));
  app.use(errorHandler);
  return app;
}

function parseId(value: string) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new AppError(400, "Invalid resource ID");
  return id;
}

function positiveInteger(value: unknown, field: string) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    throw new AppError(400, `${field} must be a whole number of at least 1`);
  }
  return Number(value);
}

function validateEvent(body: unknown, partial = false) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new AppError(400, "Invalid request body");
  }
  const input = body as Record<string, unknown>;
  const rules: Record<string, (value: unknown) => string | number> = {
    eventCode: (value) => requiredString(value, "eventCode", 3, 32).toUpperCase(),
    name: (value) => requiredString(value, "name", 2, 120),
    venue: (value) => requiredString(value, "venue", 2, 120),
    category: (value) => requiredString(value, "category", 2, 40),
    startsAt: (value) => {
      if (typeof value !== "string" || Number.isNaN(Date.parse(value))) throw new AppError(400, "startsAt must be a valid date");
      return new Date(value).toISOString();
    },
    ticketPrice: (value) => {
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new AppError(400, "ticketPrice must be a non-negative number");
      return value;
    },
    seatsAvailable: (value) => {
      if (!Number.isSafeInteger(value) || Number(value) < 0) throw new AppError(400, "seatsAvailable must be a non-negative whole number");
      return Number(value);
    },
    imageUrl: (value) => {
      if (typeof value !== "string") throw new AppError(400, "imageUrl must be a valid HTTPS URL");
      const trimmed = value.trim();
      if (!trimmed) return "";
      try {
        const url = new URL(trimmed);
        if (url.protocol !== "https:") throw new Error();
        return url.toString();
      } catch {
        throw new AppError(400, "imageUrl must be a valid HTTPS URL");
      }
    }
  };
  const result: Record<string, string | number> = {};
  for (const [field, validate] of Object.entries(rules)) {
    if (!(field in input)) {
      if (field === "imageUrl" && !partial) {
        result[field] = "";
        continue;
      }
      if (!partial) throw new AppError(400, `${field} is required`);
      continue;
    }
    result[field] = validate(input[field]);
  }
  if (partial && Object.keys(result).length === 0) throw new AppError(400, "Provide at least one event field to update");
  return result as {
    eventCode?: string;
    name?: string;
    venue?: string;
    category?: string;
    startsAt?: string;
    ticketPrice?: number;
    seatsAvailable?: number;
    imageUrl?: string;
  };
}

function requiredString(value: unknown, field: string, min: number, max: number) {
  if (typeof value !== "string" || value.trim().length < min || value.trim().length > max) {
    throw new AppError(400, `${field} must be between ${min} and ${max} characters`);
  }
  return value.trim();
}
