import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, CalendarDays, Check, ChevronDown,
  Clock3, Compass, MapPin, Menu, Minus, Plus, Search, ShieldCheck, Sparkles,
  Ticket, TicketCheck, X
} from "lucide-react";

type User = { id: number; name: string; email: string; role: "user" | "admin" };
type EventItem = {
  id: number; eventCode: string; name: string; venue: string; category: string;
  startsAt: string; ticketPrice: number; seatsAvailable: number; imageUrl: string;
};
type Booking = {
  id: number; eventId: number; eventCode: string; eventName: string; venue: string;
  startsAt: string; tickets: number; totalPrice: number; bookedAt: string;
  status: "confirmed" | "cancelled";
};
type Session = { user: User; token: string };
type View = "discover" | "bookings";

const categoryColors: Record<string, string> = {
  music: "blue", concert: "blue", conference: "beige", arts: "burgundy",
  theatre: "burgundy", sports: "blue", food: "beige"
};
const categoryImages: Record<string, string> = {
  music: "https://images.unsplash.com/photo-1511192336575-5a79af67a629?auto=format&fit=crop&w=1000&q=85",
  concert: "https://images.unsplash.com/photo-1506157786151-b8491531f063?auto=format&fit=crop&w=1000&q=85",
  theatre: "https://images.unsplash.com/photo-1503095396549-807759245b35?auto=format&fit=crop&w=1000&q=85",
  sports: "https://images.unsplash.com/photo-1530549387789-4c1017266635?auto=format&fit=crop&w=1000&q=85"
};
const eventImage = (event: EventItem) => event.imageUrl || categoryImages[event.category.toLowerCase()] || categoryImages.concert;
const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
const eventDate = (value: string) => new Date(value);
const prettyDate = (value: string) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(eventDate(value));
const prettyTime = (value: string) =>
  new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(eventDate(value));
const isPast = (value: string) => eventDate(value).getTime() <= Date.now();
const localDateTimeValue = (value: string) => {
  const date = eventDate(value);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

async function api<T>(path: string, token?: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(path, { ...options, headers });
  if (response.status === 204) return undefined as T;
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error ?? "Something went wrong. Please try again.");
  return payload as T;
}

function App() {
  const [session, setSession] = useState<Session | null>(() => {
    try { return JSON.parse(localStorage.getItem("elsewhere-session") ?? "null") as Session | null; }
    catch { return null; }
  });
  const [events, setEvents] = useState<EventItem[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [view, setView] = useState<View>("discover");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [fromDateFilter, setFromDateFilter] = useState("");
  const [toDateFilter, setToDateFilter] = useState("");
  const [minPriceFilter, setMinPriceFilter] = useState("");
  const [maxPriceFilter, setMaxPriceFilter] = useState("");
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [bookingEvent, setBookingEvent] = useState<EventItem | null>(null);
  const [cancellingBooking, setCancellingBooking] = useState<Booking | null>(null);
  const [adminOpen, setAdminOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventItem | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const [loading, setLoading] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);

  const loadData = useCallback(async (activeSession: Session) => {
    const [nextEvents, nextBookings] = await Promise.all([
      api<EventItem[]>("/api/events", activeSession.token),
      api<Booking[]>("/api/bookings/me", activeSession.token)
    ]);
    setEvents(nextEvents);
    setBookings(nextBookings);
  }, []);

  useEffect(() => {
    if (!session) return;
    loadData(session).catch((reason: unknown) => {
      const message = reason instanceof Error ? reason.message : "Unable to load your account.";
      if (message.includes("token")) {
        localStorage.removeItem("elsewhere-session");
        setSession(null);
      } else setError(message);
    });
  }, [session, loadData]);

  useEffect(() => {
    const handleSearchShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInput.current?.focus();
      }
    };
    window.addEventListener("keydown", handleSearchShortcut);
    return () => window.removeEventListener("keydown", handleSearchShortcut);
  }, []);

  const filteredEvents = useMemo(() => {
    return events.filter((event) => {
      const query = search.trim().toLowerCase();
      const matchesSearch = !query || [event.name, event.venue, event.category].some((value) => value.toLowerCase().includes(query));
      const matchesCategory = category === "all" || event.category.toLowerCase() === category;
      const eventDay = localDateTimeValue(event.startsAt).slice(0, 10);
      const matchesDate = (!fromDateFilter || eventDay >= fromDateFilter) && (!toDateFilter || eventDay <= toDateFilter);
      const matchesPrice = (!minPriceFilter || event.ticketPrice >= Number(minPriceFilter)) &&
        (!maxPriceFilter || event.ticketPrice <= Number(maxPriceFilter));
      return matchesSearch && matchesCategory && matchesDate && matchesPrice;
    });
  }, [events, search, category, fromDateFilter, toDateFilter, minPriceFilter, maxPriceFilter]);

  const signOut = () => {
    localStorage.removeItem("elsewhere-session");
    setSession(null);
    setEvents([]);
    setBookings([]);
    setView("discover");
    setNotice("You’ve signed out. See you soon.");
  };

  const onAuthSubmit = async (form: FormEvent<HTMLFormElement>) => {
    form.preventDefault();
    setError("");
    setLoading(true);
    const formData = new FormData(form.currentTarget);
    const payload: Record<string, string> = {
      email: String(formData.get("email")),
      password: String(formData.get("password"))
    };
    if (authMode === "register") payload.name = String(formData.get("name"));
    try {
      const result = await api<Session & { user: User }>(`/api/auth/${authMode === "register" ? "register" : "login"}`, undefined, {
        method: "POST",
        body: JSON.stringify(payload)
      });
      const nextSession = { user: result.user, token: result.token };
      setSession(nextSession);
      localStorage.setItem("elsewhere-session", JSON.stringify(nextSession));
      setAuthOpen(false);
      setNotice(`Welcome${authMode === "register" ? " to Elsewhere" : " back"}, ${result.user.name.split(" ")[0]}.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to sign in.");
    } finally { setLoading(false); }
  };

  const bookTickets = async (event: EventItem, tickets: number) => {
    if (!session) { setAuthOpen(true); return; }
    setLoading(true);
    try {
      await api(`/api/events/${event.id}/book`, session.token, {
        method: "POST", body: JSON.stringify({ tickets })
      });
      setBookingEvent(null);
      setNotice("You’re going! Booking confirmed.");
      await loadData(session);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to book tickets.");
    } finally { setLoading(false); }
  };

  const cancelBooking = async (booking: Booking) => {
    if (!session) return;
    setError("");
    setLoading(true);
    try {
      await api(`/api/bookings/${booking.id}/cancel`, session.token, { method: "POST" });
      setCancellingBooking(null);
      setNotice("Your booking has been cancelled.");
      await loadData(session);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to cancel booking.");
    } finally { setLoading(false); }
  };

  const saveEvent = async (eventInput: Record<string, string | number>) => {
    if (!session) return;
    setLoading(true);
    try {
      await api(editingEvent ? `/api/events/${editingEvent.id}` : "/api/events", session.token, {
        method: editingEvent ? "PUT" : "POST", body: JSON.stringify(eventInput)
      });
      setAdminOpen(false);
      setEditingEvent(null);
      setNotice(editingEvent ? "Event details updated." : "Your new event is live.");
      await loadData(session);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to save the event.");
    } finally { setLoading(false); }
  };

  const deleteEvent = async (event: EventItem) => {
    if (!session || !window.confirm(`Delete “${event.name}”?`)) return;
    try {
      await api(`/api/events/${event.id}`, session.token, { method: "DELETE" });
      setNotice("Event removed.");
      await loadData(session);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to delete the event.");
    }
  };

  const addSeats = async (event: EventItem) => {
    if (!session) return;
    const raw = window.prompt(`How many seats should be added to ${event.name}?`);
    if (raw === null) return;
    const seats = Number(raw);
    if (!Number.isInteger(seats) || seats < 1) { setError("Enter a whole number greater than zero."); return; }
    try {
      await api(`/api/events/${event.id}/add-seats`, session.token, {
        method: "POST", body: JSON.stringify({ seats })
      });
      setNotice(`${seats} seats added.`);
      await loadData(session);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to add seats.");
    }
  };

  const openEdit = (event: EventItem) => { setEditingEvent(event); setAdminOpen(true); };
  const openCreate = () => { setEditingEvent(null); setAdminOpen(true); };

  return (
    <div className="app-shell min-h-screen bg-[#f7f1e8] text-[#34252a]">
      <header className="topbar">
        <a className="brand" href="#" onClick={() => { setView("discover"); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
          <span className="brand-mark"><Compass size={19} strokeWidth={2.2} /></span>
          elsewhere<span className="brand-period">.</span>
        </a>
        <button className="mobile-menu" aria-label="Toggle navigation" onClick={() => setMobileNav(!mobileNav)}><Menu size={21} /></button>
        <nav className={`main-nav ${mobileNav ? "nav-open" : ""}`}>
          <button className={view === "discover" ? "nav-link active" : "nav-link"} onClick={() => { setView("discover"); setMobileNav(false); }}>Discover</button>
          {session && <button className={view === "bookings" ? "nav-link active" : "nav-link"} onClick={() => { setView("bookings"); setMobileNav(false); }}>My bookings <span className="nav-count">{bookings.filter((booking) => booking.status === "confirmed").length}</span></button>}
          <a className="nav-link" href="#about">Our story</a>
        </nav>
        <div className="top-actions">
          {session ? (
            <>
              {session.user.role === "admin" && <button className="admin-shortcut" onClick={openCreate}><Plus size={15} /> Create event</button>}
              <button className="user-chip" onClick={signOut} title="Sign out"><span className="avatar">{session.user.name.charAt(0).toUpperCase()}</span><span>{session.user.name.split(" ")[0]}</span><ChevronDown size={14} /></button>
            </>
          ) : <button className="button button-dark sign-in" onClick={() => { setAuthMode("login"); setAuthOpen(true); }}>Sign in <ArrowUpRight size={15} /></button>}
        </div>
      </header>

      <main>
        {(error || notice) && <div className="global-alerts">
          {error && <div className="alert alert-error" role="alert"><span>{error}</span><button onClick={() => setError("")} aria-label="Dismiss error"><X size={15} /></button></div>}
          {notice && <div className="alert alert-success" role="status" aria-live="polite"><Check size={16} /><span>{notice}</span><button onClick={() => setNotice("")} aria-label="Dismiss message"><X size={15} /></button></div>}
        </div>}
        {view === "discover" ? (
          <>
            <section className="hero">
              <div className="hero-copy">
                <span className="eyebrow"><span className="eyebrow-dot" /> GOOD THINGS HAPPEN OUT THERE</span>
                <h1>Find your next<br /><span>unforgettable</span> night.</h1>
                <p>Little moments. Big feelings. Discover the events that make a city feel like yours.</p>
                <a className="hero-cta" href="#events">Explore what’s on <ArrowDownRight size={17} /></a>
                <div className="hero-proof"><div className="proof-avatars"><span>J</span><span>M</span><span>A</span><span>+</span></div><div><strong>Good company, guaranteed.</strong><small>Join people finding their kind of fun.</small></div></div>
              </div>
              <div className="hero-art">
                <div className="art-glow" />
                <div className="hero-ticket">
                  <div className="ticket-top"><span className="ticket-tag">TONIGHT’S PICK</span><span className="ticket-spark"><Sparkles size={16} /></span></div>
                  <div className="poster-art"><div className="poster-sun" /><div className="poster-line line-one" /><div className="poster-line line-two" /><span>AFTER<br />HOURS</span><small>LIVE SESSIONS · VOL. 08</small></div>
                  <div className="featured-info"><div><small>LIVE MUSIC · FIND YOUR NEXT NIGHT</small><h3>After Hours<br />at The Greenhouse</h3></div><span className="featured-arrow"><ArrowUpRight size={19} /></span></div>
                  <div className="ticket-divider"><span /><i /><span /></div>
                  <div className="ticket-bottom"><MapPin size={14} /><span>Eastside Conservatory</span><strong>FROM $28</strong></div>
                </div>
                <span className="art-note note-left">your city, but<br />make it a story <ArrowDownRight size={17} /></span>
                <span className="art-note note-right">#goodnightout</span>
                <div className="art-stamp">MAKE<br />A NIGHT<br />OF IT <span>↗</span></div>
              </div>
              <div className="hero-edge">DISCOVER · CONNECT · GO</div>
            </section>

            <section className="event-section" id="events">
              <div className="section-head">
                <div><span className="eyebrow muted-eyebrow">YOUR NEXT STORY STARTS HERE</span><h2>Out there, <em>waiting.</em></h2></div>
                <div className="section-side"><span>{session ? `${events.length} ways to make a night` : "There’s always somewhere to go"}</span><span className="side-rule" /></div>
              </div>
              {!session && <div className="login-nudge"><ShieldCheck size={18} /><span>Sign in to see live events, book tickets and keep all your plans in one place.</span><button onClick={() => setAuthOpen(true)}>Get started <ArrowRight size={15} /></button></div>}
              {session && <div className="filter-bar">
                <label className="search-field"><Search size={17} /><input ref={searchInput} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find your kind of night..." /><kbd>⌘ K</kbd></label>
                <label className="filter-select"><span>TYPE</span><select value={category} onChange={(event) => setCategory(event.target.value)}><option value="all">All events</option><option value="concert">Concerts</option><option value="music">Music</option><option value="conference">Conference</option><option value="theatre">Theatre</option><option value="sports">Sports</option><option value="arts">Arts</option></select></label>
                <div className="filter-date"><CalendarDays size={16} /><input type="date" value={fromDateFilter} onChange={(event) => setFromDateFilter(event.target.value)} aria-label="Events from date" /><span>–</span><input type="date" value={toDateFilter} onChange={(event) => setToDateFilter(event.target.value)} aria-label="Events through date" /></div>
                <div className="filter-price"><span>PRICE</span><input type="number" min="0" step="0.01" placeholder="Min" value={minPriceFilter} onChange={(event) => setMinPriceFilter(event.target.value)} aria-label="Minimum ticket price" /><span>–</span><input type="number" min="0" step="0.01" placeholder="Max" value={maxPriceFilter} onChange={(event) => setMaxPriceFilter(event.target.value)} aria-label="Maximum ticket price" /></div>
              </div>}
              {!session ? (
                <div className="empty-state sign-in-state"><div className="empty-icon"><Ticket size={24} /></div><h3>Your next night out starts here.</h3><p>Create an account or sign in to browse upcoming events and book tickets.</p><button className="button button-dark" onClick={() => setAuthOpen(true)}>Explore events <ArrowRight size={16} /></button></div>
              ) : events.length === 0 ? (
                <div className="empty-state"><div className="empty-icon"><Sparkles size={22} /></div><h3>Something good is coming.</h3><p>There aren’t any upcoming events just yet. Check back soon, or ask your admin to add the first one.</p>{session.user.role === "admin" && <button className="button button-dark" onClick={openCreate}>Create your first event <Plus size={16} /></button>}</div>
              ) : filteredEvents.length === 0 ? (
                <div className="empty-state compact-empty"><h3>No plans found (yet).</h3><p>Try another search or loosen up those filters.</p><button className="text-button" onClick={() => { setSearch(""); setCategory("all"); setFromDateFilter(""); setToDateFilter(""); setMinPriceFilter(""); setMaxPriceFilter(""); }}>Clear all filters <ArrowRight size={15} /></button></div>
              ) : (
                <div className="event-grid">
                  {filteredEvents.map((event, index) => <EventCard key={event.id} event={event} index={index} isAdmin={session.user.role === "admin"} onBook={() => setBookingEvent(event)} onEdit={() => openEdit(event)} onDelete={() => deleteEvent(event)} onAddSeats={() => addSeats(event)} />)}
                </div>
              )}
              <div className="bottom-note"><span>Make room for a little <em>unexpected.</em></span><a href="#events">See what’s on <ArrowRight size={14} /></a></div>
            </section>
          </>
        ) : (
          <BookingsView bookings={bookings} onCancel={(booking) => setCancellingBooking(booking)} onDiscover={() => setView("discover")} />
        )}
      </main>

      <section className="about-strip" id="about"><div><span className="eyebrow">LESS SCROLLING. MORE LIVING.</span><h2>We’re here for the<br /><em>“remember when?”</em></h2></div><p>Elsewhere is a little nudge to put your phone down, say yes to the invite, and collect stories worth telling.</p><span className="about-aside">BE PRESENT.<br />GO SOMEWHERE.</span></section>
      <footer className="footer"><a className="brand footer-brand" href="#"><span className="brand-mark"><Compass size={18} /></span>elsewhere<span className="brand-period">.</span></a><span>Make a night of it. © {new Date().getFullYear()} Elsewhere</span><div><a href="#about">About</a><a href="mailto:hello@elsewhere.events">Say hello</a></div></footer>

      {authOpen && <AuthModal mode={authMode} setMode={setAuthMode} onClose={() => setAuthOpen(false)} onSubmit={onAuthSubmit} loading={loading} error={error} />}
      {bookingEvent && <BookingModal event={bookingEvent} onClose={() => setBookingEvent(null)} onBook={bookTickets} loading={loading} />}
      {cancellingBooking && <CancelBookingModal booking={cancellingBooking} onClose={() => setCancellingBooking(null)} onConfirm={() => cancelBooking(cancellingBooking)} loading={loading} />}
      {adminOpen && session?.user.role === "admin" && <EventFormModal event={editingEvent} onClose={() => { setAdminOpen(false); setEditingEvent(null); }} onSave={saveEvent} loading={loading} />}
    </div>
  );
}

function EventCard({ event, index, isAdmin, onBook, onEdit, onDelete, onAddSeats }: {
  event: EventItem; index: number; isAdmin: boolean; onBook: () => void;
  onEdit: () => void; onDelete: () => void; onAddSeats: () => void;
}) {
  const started = isPast(event.startsAt);
  const soldOut = event.seatsAvailable === 0;
  const palette = categoryColors[event.category.toLowerCase()] ?? "beige";
  return (
    <article className={`event-card ${index === 0 ? "featured-card" : ""}`}>
      <div className={`event-visual visual-${palette}`}>
        <img className="event-thumbnail" src={eventImage(event)} alt="" loading="lazy" onError={(error) => error.currentTarget.classList.add("image-unavailable")} />
        <span className="event-category">{event.category}</span>
        <span className="visual-index">Nº {String(index + 1).padStart(2, "0")}</span>
        <div className={`visual-shape shape-${index % 4}`}><span>{event.category.slice(0, 1).toUpperCase()}</span></div>
        <span className="visual-code">{event.eventCode}</span>
        <span className="visual-squiggle">✳</span>
      </div>
      <div className="event-info">
        <div className="event-meta"><span><CalendarDays size={14} />{prettyDate(event.startsAt)}</span><span><Clock3 size={14} />{prettyTime(event.startsAt)}</span></div>
        <h3>{event.name}</h3>
        <p className="event-venue"><MapPin size={15} />{event.venue}</p>
        <div className="event-foot">
          <div className="event-price"><strong>{currency.format(event.ticketPrice)}</strong><small> / person</small><span className={soldOut ? "availability sold" : ""}>{soldOut ? "Sold out" : `${event.seatsAvailable} spots left`}</span></div>
          {!isAdmin ? <button className="book-button" disabled={soldOut || started} onClick={onBook}>{started ? "Started" : soldOut ? "Sold out" : "Book a spot"} <ArrowUpRight size={15} /></button> : <div className="admin-event-actions"><button title="Edit event" onClick={onEdit}><span>Edit</span></button><button title="Add seats" onClick={onAddSeats}><Plus size={14} /><span>Seats</span></button><button title="Delete event" onClick={onDelete} className="delete-action"><X size={14} /></button></div>}
        </div>
      </div>
    </article>
  );
}

function BookingsView({ bookings, onCancel, onDiscover }: { bookings: Booking[]; onCancel: (booking: Booking) => void; onDiscover: () => void }) {
  const upcoming = bookings.filter((booking) => booking.status === "confirmed" && !isPast(booking.startsAt));
  const past = bookings.filter((booking) => booking.status === "cancelled" || isPast(booking.startsAt));
  return (
    <section className="bookings-page">
      <div className="bookings-heading"><span className="eyebrow muted-eyebrow">YOUR PLANS, ALL IN ONE PLACE</span><h1>A little something<br /><em>to look forward to.</em></h1><p>Every good night starts with a plan. Here are yours.</p></div>
      {bookings.length === 0 ? <div className="empty-state"><div className="empty-icon"><TicketCheck size={22} /></div><h3>Nothing on the calendar. Yet.</h3><p>Your next story is out there waiting. Find it, book it, make a night of it.</p><button className="button button-dark" onClick={onDiscover}>Find an event <ArrowRight size={16} /></button></div> : <>
        <div className="booking-group"><h2>Coming up <span>{upcoming.length}</span></h2>
          {upcoming.length === 0 ? <p className="muted-copy">Nothing coming up. Time to find your next adventure.</p> : upcoming.map((booking) => <BookingRow key={booking.id} booking={booking} onCancel={() => onCancel(booking)} />)}
        </div>
        {past.length > 0 && <div className="booking-group past-group"><h2>Past plans <span>{past.length}</span></h2>{past.map((booking) => <BookingRow key={booking.id} booking={booking} />)}</div>}
      </>}
    </section>
  );
}

function BookingRow({ booking, onCancel }: { booking: Booking; onCancel?: () => void }) {
  return <article className="booking-row"><div className="booking-date"><strong>{eventDate(booking.startsAt).getDate()}</strong><span>{new Intl.DateTimeFormat("en-US", { month: "short" }).format(eventDate(booking.startsAt)).toUpperCase()}</span></div><div className="booking-details"><span className="booking-code">{booking.eventCode} · {booking.status === "cancelled" ? "CANCELLED" : "CONFIRMED"}</span><h3>{booking.eventName}</h3><p><MapPin size={14} />{booking.venue} <span>·</span><Clock3 size={14} />{prettyTime(booking.startsAt)}</p></div><div className="booking-tickets"><strong>{booking.tickets} {booking.tickets === 1 ? "ticket" : "tickets"}</strong><span>{currency.format(booking.totalPrice)}</span></div>{onCancel && <button className="cancel-booking" onClick={onCancel}>Cancel booking <X size={14} /></button>}</article>;
}

function CancelBookingModal({ booking, onClose, onConfirm, loading }: {
  booking: Booking; onClose: () => void; onConfirm: () => void; loading: boolean;
}) {
  return <div className="modal-backdrop" role="presentation" onMouseDown={(click) => { if (click.target === click.currentTarget) onClose(); }}><section className="modal cancel-modal" role="alertdialog" aria-modal="true" aria-labelledby="cancel-title" aria-describedby="cancel-description"><button className="modal-close" onClick={onClose} aria-label="Close" disabled={loading}><X size={19} /></button><span className="eyebrow muted-eyebrow">YOUR PLANS</span><h2 id="cancel-title">Cancel this booking?</h2><p id="cancel-description">Are you sure you want to cancel your booking for <strong>{booking.eventName}</strong>? This can’t be undone.</p><div className="cancel-modal-actions"><button className="button cancel-keep" onClick={onClose} disabled={loading}>Keep booking</button><button className="button cancel-confirm" onClick={onConfirm} disabled={loading}>{loading ? "Cancelling..." : "Yes, cancel booking"} <X size={15} /></button></div></section></div>;
}

function AuthModal({ mode, setMode, onClose, onSubmit, loading, error }: {
  mode: "login" | "register"; setMode: (mode: "login" | "register") => void;
  onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  loading: boolean; error: string;
}) {
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="modal auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title"><button className="modal-close" onClick={onClose} aria-label="Close"><X size={19} /></button><div className="modal-brand"><Compass size={21} /><span>elsewhere.</span></div><span className="eyebrow muted-eyebrow">{mode === "register" ? "MAKE ROOM FOR MORE" : "GOOD TO SEE YOU AGAIN"}</span><h2 id="auth-title">{mode === "register" ? "Let’s get you out there." : "Welcome back."}</h2><p>{mode === "register" ? "Create an account and find your people, your place, your next great night." : "Your next unforgettable night is just around the corner."}</p><form onSubmit={onSubmit} className="modal-form">{mode === "register" && <label>Your name<input name="name" autoComplete="name" placeholder="How should we call you?" required minLength={2} /></label>}<label>Email address<input name="email" type="email" autoComplete="email" placeholder="you@example.com" required /></label><label>Password<input name="password" type="password" autoComplete={mode === "register" ? "new-password" : "current-password"} placeholder={mode === "register" ? "At least 10 characters" : "Your password"} required minLength={mode === "register" ? 10 : 1} /></label>{error && <p className="form-error">{error}</p>}<button className="button button-dark modal-submit" disabled={loading}>{loading ? "One moment..." : mode === "register" ? "Create my account" : "Sign in"} <ArrowRight size={16} /></button></form><div className="modal-switch">{mode === "register" ? "Already found us?" : "New around here?"} <button onClick={() => setMode(mode === "register" ? "login" : "register")}>{mode === "register" ? "Sign in" : "Create an account"}</button></div><div className="modal-footnote"><ShieldCheck size={14} />Your details are only used to take care of your bookings.</div></section></div>;
}

function BookingModal({ event, onClose, onBook, loading }: {
  event: EventItem; onClose: () => void; onBook: (event: EventItem, tickets: number) => void; loading: boolean;
}) {
  const [tickets, setTickets] = useState(1);
  const maxTickets = Math.min(8, event.seatsAvailable);
  return <div className="modal-backdrop" role="presentation" onMouseDown={(click) => { if (click.target === click.currentTarget) onClose(); }}><section className="modal booking-modal" role="dialog" aria-modal="true" aria-labelledby="booking-title"><button className="modal-close" onClick={onClose} aria-label="Close"><X size={19} /></button><span className="eyebrow muted-eyebrow">SAVE YOUR SPOT</span><div className={`booking-modal-art visual-${categoryColors[event.category.toLowerCase()] ?? "beige"}`}><img className="booking-modal-image" src={eventImage(event)} alt="" onError={(error) => error.currentTarget.classList.add("image-unavailable")} /><span>{event.category.slice(0, 1).toUpperCase()}</span><Sparkles size={21} /></div><span className="booking-code">{event.eventCode} · {event.category}</span><h2 id="booking-title">{event.name}</h2><p className="booking-modal-venue"><MapPin size={15} />{event.venue} <span>·</span> {prettyDate(event.startsAt)} at {prettyTime(event.startsAt)}</p><div className="ticket-quantity"><div><strong>How many?</strong><small>{event.seatsAvailable} spots still open</small></div><div className="quantity-control"><button aria-label="Remove one ticket" disabled={tickets <= 1} onClick={() => setTickets(tickets - 1)}><Minus size={15} /></button><span>{tickets}</span><button aria-label="Add one ticket" disabled={tickets >= maxTickets} onClick={() => setTickets(tickets + 1)}><Plus size={15} /></button></div></div><div className="booking-total"><span>Total <small>incl. all fees</small></span><strong>{currency.format(event.ticketPrice * tickets)}</strong></div><button className="button button-dark modal-submit" disabled={loading || event.seatsAvailable < 1 || isPast(event.startsAt)} onClick={() => onBook(event, tickets)}>{loading ? "Holding your spot..." : "Confirm booking"} <ArrowRight size={16} /></button><div className="modal-footnote"><ShieldCheck size={14} />You can cancel before the event starts.</div></section></div>;
}

function EventFormModal({ event, onClose, onSave, loading }: {
  event: EventItem | null; onClose: () => void;
  onSave: (event: Record<string, string | number>) => void; loading: boolean;
}) {
  const submit = (formEvent: FormEvent<HTMLFormElement>) => {
    formEvent.preventDefault();
    const data = new FormData(formEvent.currentTarget);
    onSave({
      eventCode: String(data.get("eventCode")),
      name: String(data.get("name")),
      venue: String(data.get("venue")),
      category: String(data.get("category")),
      imageUrl: String(data.get("imageUrl")),
      startsAt: new Date(String(data.get("startsAt"))).toISOString(),
      ticketPrice: Number(data.get("ticketPrice")),
      seatsAvailable: Number(data.get("seatsAvailable"))
    });
  };
  const localStart = event ? localDateTimeValue(event.startsAt) : "";
  return <div className="modal-backdrop" role="presentation" onMouseDown={(click) => { if (click.target === click.currentTarget) onClose(); }}><section className="modal event-form-modal" role="dialog" aria-modal="true"><button className="modal-close" onClick={onClose} aria-label="Close"><X size={19} /></button><span className="eyebrow muted-eyebrow">THE GOOD STUFF STARTS HERE</span><h2>{event ? "Edit this event." : "Put something good out there."}</h2><p>Give people a reason to clear their calendar.</p><form className="modal-form event-fields" onSubmit={submit}><label>Event name<input name="name" defaultValue={event?.name} required minLength={2} maxLength={120} placeholder="e.g. Rooftop Jazz & Rosé" /></label><div className="field-pair"><label>Event code<input name="eventCode" defaultValue={event?.eventCode} required minLength={3} maxLength={32} placeholder="JAZZ-2026" /></label><label>Category<input name="category" defaultValue={event?.category} required placeholder="Music, arts..." /></label></div><label>Venue<input name="venue" defaultValue={event?.venue} required placeholder="Where the night happens" /></label><label>Thumbnail image URL <span className="field-hint">(optional, HTTPS)</span><input name="imageUrl" type="url" defaultValue={event?.imageUrl ?? ""} placeholder="https://example.com/event-photo.jpg" /></label><div className="field-pair"><label>Date & time<input name="startsAt" type="datetime-local" defaultValue={localStart} required /></label><label>Ticket price<input name="ticketPrice" type="number" min="0" step="0.01" defaultValue={event?.ticketPrice ?? ""} required placeholder="0.00" /></label></div><label>Available seats<input name="seatsAvailable" type="number" min="0" step="1" defaultValue={event?.seatsAvailable ?? ""} required placeholder="How many spots?" /></label><button className="button button-dark modal-submit" disabled={loading}>{loading ? "Saving..." : event ? "Save changes" : "Publish event"} <ArrowRight size={16} /></button></form></section></div>;
}

export default App;
