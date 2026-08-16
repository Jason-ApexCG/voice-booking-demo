const bookings = new Map();
const displayClients = new Set();

function broadcast(message) {
  const data = JSON.stringify(message);
  for (const ws of displayClients) {
    if (ws.readyState === 1) ws.send(data);
  }
}

export function initBooking(callSid, { from } = {}) {
  const booking = {
    callSid,
    name: null,
    phone: from || null,
    subject: null,
    preferredTime: null,
    notes: null,
    confirmed: false,
    callEnded: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  bookings.set(callSid, booking);
  broadcast({ type: "booking_update", booking });
  return booking;
}

export function updateBooking(callSid, fields = {}) {
  const booking = bookings.get(callSid);
  if (!booking) return null;
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null && value !== "") {
      booking[key] = value;
    }
  }
  booking.updatedAt = Date.now();
  broadcast({ type: "booking_update", booking });
  return booking;
}

export function getBooking(callSid) {
  return bookings.get(callSid) || null;
}

export function endCall(callSid) {
  const booking = bookings.get(callSid);
  if (!booking || booking.callEnded) return;
  booking.callEnded = true;
  booking.updatedAt = Date.now();
  broadcast({ type: "booking_update", booking });
}

export function registerDisplayClient(ws) {
  displayClients.add(ws);

  const latest = [...bookings.values()].sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (latest) {
    ws.send(JSON.stringify({ type: "booking_update", booking: latest }));
  }

  ws.on("close", () => displayClients.delete(ws));
}
