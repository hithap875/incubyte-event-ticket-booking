import { resolve } from "node:path";
import bcrypt from "bcryptjs";
import { config } from "dotenv";
import { createDatabase } from "./database.js";

config({ path: resolve(process.cwd(), "../.env") });

const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;
if (!email || !password || password.length < 12 || password.length > 72) {
  throw new Error("Set ADMIN_EMAIL and an ADMIN_PASSWORD between 12 and 72 characters before seeding.");
}

const db = createDatabase();
const passwordHash = await bcrypt.hash(password, 12);
db.prepare(`
  INSERT INTO users (name, email, password_hash, role, created_at)
  VALUES ('Event Admin', ?, ?, 'admin', ?)
  ON CONFLICT(email) DO UPDATE SET
    name = excluded.name,
    password_hash = excluded.password_hash,
    role = 'admin'
`).run(email, passwordHash, new Date().toISOString());

const samples = [
  { code: "MUSEUM-001", name: "Midnight at the Concert", venue: "The Glasshouse", category: "Concert", days: 12, price: 42, seats: 38, imageUrl: "https://images.unsplash.com/photo-1506157786151-b8491531f063?auto=format&fit=crop&w=1000&q=85" },
  { code: "JAZZ-002", name: "Autumn Jazz Sessions", venue: "Blue Note Room", category: "Music", days: 19, price: 28, seats: 64, imageUrl: "https://images.unsplash.com/photo-1511192336575-5a79af67a629?auto=format&fit=crop&w=1000&q=85" },
  { code: "STAGE-003", name: "The Shape of Things", venue: "Marlow Theatre", category: "Theatre", days: 25, price: 36.5, seats: 22, imageUrl: "https://images.unsplash.com/photo-1503095396549-807759245b35?auto=format&fit=crop&w=1000&q=85" },
  { code: "CITY-004", name: "City Lights Night Swim", venue: "Riverside Park", category: "Sports", days: 32, price: 18, seats: 120, imageUrl: "https://images.unsplash.com/photo-1530549387789-4c1017266635?auto=format&fit=crop&w=1000&q=85" }
];
const insertEvent = db.prepare(`
  INSERT INTO events (
    event_code, name, venue, category, starts_at, ticket_price, seats_available, image_url, created_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(event_code) DO UPDATE SET image_url = excluded.image_url
  WHERE events.image_url = ''
`);
const seedEvents = db.transaction(() => {
  for (const event of samples) {
    const startsAt = new Date(Date.now() + event.days * 24 * 60 * 60 * 1000);
    startsAt.setHours(19, 0, 0, 0);
    insertEvent.run(
      event.code, event.name, event.venue, event.category,
      startsAt.toISOString(), event.price, event.seats, event.imageUrl, new Date().toISOString()
    );
  }
});
seedEvents();
db.close();
console.log(`Seeded admin account ${email} and ${samples.length} sample events.`);
