import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import type Database from "better-sqlite3";
import { createApp } from "../src/app.js";
import { createDatabase } from "../src/database.js";

describe("Event ticket booking API", () => {
  let app: Express;
  let db: Database.Database;
  let adminToken: string;
  let userToken: string;
  let eventId: number;

  const futureDate = (days = 30) =>
    new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

  const eventDetails = (overrides: Record<string, unknown> = {}) => ({
    eventCode: `EVT-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
    name: "Midnight at the Museum",
    venue: "The Glasshouse",
    category: "concert",
    startsAt: futureDate(),
    ticketPrice: 42.5,
    seatsAvailable: 5,
    ...overrides
  });

  const register = async (email: string, password = "StrongPass123!") =>
    request(app)
      .post("/api/auth/register")
      .send({ name: "Ticket Holder", email, password });

  const createEvent = async (
    token = adminToken,
    data = eventDetails()
  ) => {
    const response = await request(app)
      .post("/api/events")
      .set("Authorization", `Bearer ${token}`)
      .send(data);
    if (response.status === 201) eventId = response.body.id;
    return response;
  };

  beforeEach(async () => {
    process.env.JWT_SECRET = "test-secret-with-at-least-32-characters";
    process.env.ADMIN_EMAIL = "admin@example.com";
    db = createDatabase(":memory:");
    app = createApp(db);
    const admin = await register("admin@example.com");
    const user = await register("person@example.com");
    adminToken = admin.body.token;
    userToken = user.body.token;
  });

  afterEach(() => {
    db.close();
  });

  describe("authentication", () => {
    it("registers users and grants the configured admin email the admin role", async () => {
      const response = await register("another@example.com");
      expect(response.status).toBe(201);
      expect(response.body.user.role).toBe("user");
      expect((await register("admin@example.com")).status).toBe(409);
      expect((await register("root@example.com", "weak")).status).toBe(400);
    });

    it("logs in with valid credentials and rejects invalid credentials", async () => {
      const valid = await request(app)
        .post("/api/auth/login")
        .send({ email: "person@example.com", password: "StrongPass123!" });
      const invalid = await request(app)
        .post("/api/auth/login")
        .send({ email: "person@example.com", password: "wrong" });

      expect(valid.status).toBe(200);
      expect(valid.body.token).toEqual(expect.any(String));
      expect(invalid.status).toBe(401);
    });
  });

  describe("events", () => {
    it("requires authentication and restricts event management to admins", async () => {
      expect((await request(app).get("/api/events")).status).toBe(401);
      expect((await createEvent(userToken)).status).toBe(403);
      expect((await createEvent()).status).toBe(201);
    });

    it("rejects duplicate event codes when creating or updating events", async () => {
      const event = eventDetails({ eventCode: "UNIQUE-1" });
      const first = await createEvent(adminToken, event);
      const second = await createEvent(adminToken, eventDetails({ eventCode: "UNIQUE-1" }));
      const other = await createEvent(adminToken, eventDetails({ eventCode: "UNIQUE-2" }));
      const update = await request(app)
        .put(`/api/events/${other.body.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ eventCode: "UNIQUE-1" });

      expect(first.status).toBe(201);
      expect(second.status).toBe(409);
      expect(update.status).toBe(409);
    });

    it("stores HTTPS thumbnail URLs, allows clearing them, and rejects unsafe image URLs", async () => {
      const imageUrl = "https://images.example.com/events/midnight.jpg";
      const created = await createEvent(adminToken, eventDetails({ imageUrl }));
      const updated = await request(app)
        .put(`/api/events/${created.body.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ imageUrl: "" });
      const invalid = await createEvent(adminToken, eventDetails({ imageUrl: "javascript:alert(1)" }));

      expect(created.body.imageUrl).toBe(imageUrl);
      expect(updated.body.imageUrl).toBe("");
      expect(invalid.status).toBe(400);
    });

    it("searches upcoming events across supported filters", async () => {
      await createEvent(adminToken, eventDetails({
        name: "Autumn Jazz",
        venue: "Blue Hall",
        category: "music",
        ticketPrice: 55
      }));
      const response = await request(app)
        .get("/api/events/search?name=jazz&venue=blue&category=music&minPrice=50&maxPrice=60")
        .set("Authorization", `Bearer ${userToken}`);

      expect(response.status).toBe(200);
      expect(response.body).toHaveLength(1);
      expect(response.body[0].name).toBe("Autumn Jazz");
    });

    it("includes the whole end date in a date-range search", async () => {
      const startsAt = futureDate(9);
      await createEvent(adminToken, eventDetails({ startsAt }));
      const date = startsAt.slice(0, 10);
      const response = await request(app)
        .get(`/api/events/search?from=${date}&to=${date}`)
        .set("Authorization", `Bearer ${userToken}`);

      expect(response.status).toBe(200);
      expect(response.body).toHaveLength(1);
    });

    it("adds seats and prevents deleting events that already have bookings", async () => {
      await createEvent();
      const booked = await request(app)
        .post(`/api/events/${eventId}/book`)
        .set("Authorization", `Bearer ${userToken}`)
        .send({ tickets: 1 });
      const added = await request(app)
        .post(`/api/events/${eventId}/add-seats`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ seats: 4 });
      const deleted = await request(app)
        .delete(`/api/events/${eventId}`)
        .set("Authorization", `Bearer ${adminToken}`);

      expect(booked.status).toBe(201);
      expect(added.body.seatsAvailable).toBe(8);
      expect(deleted.status).toBe(409);
    });
  });

  describe("bookings", () => {
    it("books tickets at the current price and rejects invalid or oversold requests without changing inventory", async () => {
      await createEvent(adminToken, eventDetails({ seatsAvailable: 2, ticketPrice: 17.25 }));
      const invalid = await request(app)
        .post(`/api/events/${eventId}/book`)
        .set("Authorization", `Bearer ${userToken}`)
        .send({ tickets: 0 });
      const oversold = await request(app)
        .post(`/api/events/${eventId}/book`)
        .set("Authorization", `Bearer ${userToken}`)
        .send({ tickets: 3 });
      const valid = await request(app)
        .post(`/api/events/${eventId}/book`)
        .set("Authorization", `Bearer ${userToken}`)
        .send({ tickets: 2 });
      const events = await request(app)
        .get("/api/events")
        .set("Authorization", `Bearer ${userToken}`);

      expect(invalid.status).toBe(400);
      expect(oversold.status).toBe(409);
      expect(valid.status).toBe(201);
      expect(valid.body.totalPrice).toBe(34.5);
      expect(events.body[0].seatsAvailable).toBe(0);
    });

    it("prevents booking past events", async () => {
      await createEvent(adminToken, eventDetails({
        startsAt: new Date(Date.now() - 60_000).toISOString()
      }));
      const response = await request(app)
        .post(`/api/events/${eventId}/book`)
        .set("Authorization", `Bearer ${userToken}`)
        .send({ tickets: 1 });

      expect(response.status).toBe(400);
    });

    it("does not oversell the last seat when booking requests arrive together", async () => {
      await createEvent(adminToken, eventDetails({ seatsAvailable: 1 }));
      const makeBooking = () => request(app)
        .post(`/api/events/${eventId}/book`)
        .set("Authorization", `Bearer ${userToken}`)
        .send({ tickets: 1 });
      const responses = await Promise.all([makeBooking(), makeBooking()]);
      const statuses = responses.map((response) => response.status).sort();

      expect(statuses).toEqual([201, 409]);
      expect(db.prepare("SELECT seats_available FROM events WHERE id = ?").get(eventId))
        .toEqual({ seats_available: 0 });
    });

    it("prevents cancelling a booking after its event starts", async () => {
      await createEvent();
      const booking = await request(app)
        .post(`/api/events/${eventId}/book`)
        .set("Authorization", `Bearer ${userToken}`)
        .send({ tickets: 1 });
      db.prepare("UPDATE events SET starts_at = ? WHERE id = ?")
        .run(new Date(Date.now() - 60_000).toISOString(), eventId);
      const cancelled = await request(app)
        .post(`/api/bookings/${booking.body.id}/cancel`)
        .set("Authorization", `Bearer ${userToken}`);

      expect(cancelled.status).toBe(400);
      expect(db.prepare("SELECT seats_available FROM events WHERE id = ?").get(eventId))
        .toEqual({ seats_available: 4 });
    });

    it("shows a user's bookings, restores seats on cancellation, and prevents duplicate or unauthorized cancellation", async () => {
      await createEvent();
      const booking = await request(app)
        .post(`/api/events/${eventId}/book`)
        .set("Authorization", `Bearer ${userToken}`)
        .send({ tickets: 2 });
      const otherUser = await register("other@example.com");
      const forbidden = await request(app)
        .post(`/api/bookings/${booking.body.id}/cancel`)
        .set("Authorization", `Bearer ${otherUser.body.token}`);
      const mine = await request(app)
        .get("/api/bookings/me")
        .set("Authorization", `Bearer ${userToken}`);
      const cancelled = await request(app)
        .post(`/api/bookings/${booking.body.id}/cancel`)
        .set("Authorization", `Bearer ${userToken}`);
      const repeated = await request(app)
        .post(`/api/bookings/${booking.body.id}/cancel`)
        .set("Authorization", `Bearer ${userToken}`);
      const events = await request(app)
        .get("/api/events")
        .set("Authorization", `Bearer ${userToken}`);

      expect(forbidden.status).toBe(403);
      expect(mine.body).toHaveLength(1);
      expect(cancelled.body.status).toBe("cancelled");
      expect(repeated.status).toBe(409);
      expect(events.body[0].seatsAvailable).toBe(5);
    });
  });
});
