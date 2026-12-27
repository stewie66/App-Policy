// PLP, the protocol PsiWin used over the serial cable. A port of PLPFrame, PLPLink and PLPSession,
// which are based on the client in Psion Web Emulator by Joe Haines — https://joehaines.com/psion

const SYNC = 0x16;
const ESCAPE = 0x10;
const START = 0x02;
const END = 0x03;

/** CRC-16-CCITT, starting from 0. */
export function checksum(bytes) {
  let value = 0;
  for (const byte of bytes) {
    value ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) value = (value & 0x8000 ? (value << 1) ^ 0x1021 : value << 1) & 0xffff;
  }
  return value;
}

export function encodeFrame(payload) {
  const frame = [SYNC, ESCAPE, START];
  for (const byte of payload) {
    frame.push(byte);
    if (byte === ESCAPE) frame.push(ESCAPE);
  }
  const sum = checksum(payload);
  frame.push(ESCAPE, END, sum >> 8, sum & 0xff);
  return frame;
}

/** Finds the frames in a stream of bytes, leaving out damaged ones. */
export class FrameDecoder {
  #state = 'searching';
  #payload = [];
  #high = 0;

  /** The payload that `byte` completes, or null. */
  add(byte) {
    switch (this.#state) {
      case 'searching':
        if (byte === ESCAPE) this.#state = 'escapeOutside';
        break;
      case 'escapeOutside':
        if (byte === START) {
          this.#payload = [];
          this.#state = 'inside';
        } else if (byte !== ESCAPE) {
          this.#state = 'searching';
        }
        break;
      case 'inside':
        if (byte === ESCAPE) this.#state = 'escapeInside'; else this.#payload.push(byte);
        break;
      case 'escapeInside':
        if (byte === ESCAPE) {
          this.#payload.push(byte);
          this.#state = 'inside';
        } else {
          this.#state = byte === END ? 'checksumHigh' : 'searching';
        }
        break;
      case 'checksumHigh':
        this.#high = byte;
        this.#state = 'checksumLow';
        break;
      case 'checksumLow':
        this.#state = 'searching';
        if (((this.#high << 8) | byte) === checksum(this.#payload)) return this.#payload;
        break;
    }
    return null;
  }
}

const Frame = { acknowledge: 0, disconnect: 1, request: 2, data: 3, confirm: 4 };
const RESEND_AFTER = 0.6;
const MOST_RESENDS = 10;
const NUMBER_MASK = 0x7ff;
const randomBytes = () => [...crypto.getRandomValues(new Uint8Array(4))];

/**
 * The two ends of the cable: connecting, and making sure everything sent arrives in order. Times
 * are in seconds. Events are `{ type: 'connected' }`, `{ type: 'lost' }`, when the Psion started
 * again or went quiet and has forgotten everything above this level, and `{ type: 'received', data }`.
 */
class PLPLink {
  isConnected = false;
  #decoder = new FrameDecoder();
  #outgoing = [];
  #lastSent = 0;
  #lastReceived = null;
  #owesAcknowledgement = false;
  #unacknowledged = [];
  #resendTime = 0;
  #resends = 0;
  #lastKeepAlive = 0;
  /** Tells the two ends apart, so it only has to differ from the Psion's. */
  #identifier = randomBytes();

  /** Asks the Psion to connect. */
  connect() { if (!this.isConnected) this.#send(Frame.request, 1); }

  send(data, time) {
    this.#lastSent = (this.#lastSent + 1) & NUMBER_MASK;
    const frame = frameOf(Frame.data, this.#lastSent, data);
    if (this.#unacknowledged.length === 0) this.#resendTime = time + RESEND_AFTER;
    this.#unacknowledged.push({ number: this.#lastSent, frame });
    this.#outgoing.push(...frame);
  }

  receive(bytes, time) {
    const events = [];
    for (const byte of bytes) {
      const payload = this.#decoder.add(byte);
      if (payload) this.#handle(payload, time, events);
    }
    if (this.#owesAcknowledgement) {
      // One for everything that arrived together, or EPOC resends more than it needs to.
      this.#owesAcknowledgement = false;
      this.#send(Frame.acknowledge, this.#lastReceived ?? 0);
    }
    return events;
  }

  /**
   * Resends what wasn't acknowledged. EPOC's side only runs when something arrives, so this also
   * sends an acknowledgement every `keepAlive` seconds.
   */
  tick(time, keepAlive) {
    if (!this.isConnected) return [];
    if (this.#unacknowledged.length > 0 && time >= this.#resendTime) {
      if (this.#resends >= MOST_RESENDS) {
        this.#reset();
        return [{ type: 'lost' }];
      }
      this.#resends += 1;
      this.#resendTime = time + RESEND_AFTER;
      for (const { frame } of this.#unacknowledged) this.#outgoing.push(...frame);
    }
    // From the last one, so a wait that starts part-way through a long gap cuts it short.
    if (time - this.#lastKeepAlive >= keepAlive) {
      this.#lastKeepAlive = time;
      this.#send(Frame.acknowledge, this.#lastReceived ?? 0);
    }
    return [];
  }

  /** The bytes to put on the cable. */
  takeOutgoing() {
    const bytes = this.#outgoing;
    this.#outgoing = [];
    return bytes;
  }

  #handle(payload, time, events) {
    if (payload.length === 0) return;
    let number = payload[0] & 0xf;
    let start = 1;
    if (number & 8) {
      if (payload.length < 2) return;
      number = (number & 7) | (payload[1] << 3);
      start = 2;
    }
    const data = payload.slice(start);

    switch (payload[0] >> 4) {
      case Frame.request:
      case Frame.confirm:
        if (data.length === 0) {
          // The Psion wants to connect, or to start again.
          if (this.isConnected) events.push({ type: 'lost' });
          this.#reset();
          this.#send(Frame.request, 4, this.#identifier);
        } else if (data.join() !== this.#identifier.join()) {
          this.#send(Frame.acknowledge, 0);
          this.#connected(time, events);
        }
        break;
      case Frame.acknowledge: {
        if (!this.isConnected) {
          this.#connected(time, events);
          break;
        }
        const index = this.#unacknowledged.findIndex((item) => item.number === number);
        if (index < 0) break;
        this.#unacknowledged.splice(0, index + 1);
        this.#resends = 0;
        this.#resendTime = time + RESEND_AFTER;
        break;
      }
      case Frame.disconnect:
        if (this.isConnected) events.push({ type: 'lost' });
        this.#reset();
        break;
      case Frame.data:
        if (!this.isConnected) {
          // Left over from before. EPOC gives up on a link that doesn't acknowledge these.
          this.#send(Frame.acknowledge, number);
          break;
        }
        if (this.#lastReceived === null || ((this.#lastReceived + 1) & NUMBER_MASK) === number) {
          this.#lastReceived = number;
          events.push({ type: 'received', data });
        }
        this.#owesAcknowledgement = true;
        break;
    }
  }

  #connected(time, events) {
    if (this.isConnected) return;
    this.isConnected = true;
    this.#lastKeepAlive = time;
    events.push({ type: 'connected' });
  }

  #reset() {
    this.isConnected = false;
    this.#lastSent = 0;
    this.#lastReceived = null;
    this.#owesAcknowledgement = false;
    this.#unacknowledged = [];
    this.#resends = 0;
  }

  #send(kind, number, data = []) { this.#outgoing.push(...frameOf(kind, number, data)); }
}

function frameOf(kind, number, data) {
  const header = number < 8 ? [(kind << 4) | number] : [(kind << 4) | (number & 7) | 8, number >> 3];
  return encodeFrame([...header, ...data]);
}

const Packet = { whole: 1, part: 2, open: 3, opened: 4, information: 6 };
/** The most of a message that fits in one frame. */
const LONGEST_PART = 297;
/** The channel for asking EPOC to start a service. */
export const LINK_CHANNEL = 1;

/**
 * Conversations with the Psion's programs, sharing one link. Events are connected and lost, as
 * above, `{ type: 'opened', channel, remote }`, the answer to `open`, where remote is null if the
 * Psion doesn't have the service running, and `{ type: 'message', channel, data }`.
 */
export class PLPSession {
  #link = new PLPLink();
  #parts = new Map();
  #nextChannel = 2;

  get isConnected() { return this.#link.isConnected; }
  connect() { this.#link.connect(); }
  takeOutgoing() { return this.#link.takeOutgoing(); }

  /** Asks for a service by name, and returns the channel its answer comes to. */
  open(service, time) {
    const channel = this.#nextChannel;
    this.#nextChannel = channel === 250 ? 2 : channel + 1;
    this.#link.send([0, channel, Packet.open, ...new TextEncoder().encode(service), 0], time);
    return channel;
  }

  send(message, from, to, time) {
    let start = 0;
    for (; message.length - start > LONGEST_PART; start += LONGEST_PART) {
      this.#link.send([to, from, Packet.part, ...message.slice(start, start + LONGEST_PART)], time);
    }
    this.#link.send([to, from, Packet.whole, ...message.slice(start)], time);
  }

  receive(bytes, time) { return this.#handleAll(this.#link.receive(bytes, time), time); }
  tick(time, keepAlive) { return this.#handleAll(this.#link.tick(time, keepAlive), time); }

  #handleAll(events, time) {
    return events.map((event) => this.#handle(event, time)).filter(Boolean);
  }

  #handle(event, time) {
    if (event.type === 'connected') {
      const version = 6;
      this.#link.send([0, 0, Packet.information, version, ...randomBytes()], time);
      return event;
    }
    if (event.type === 'lost') {
      this.#parts.clear();
      return event;
    }
    const [destination, source, kind, ...data] = event.data;
    const waiting = this.#parts.get(destination) ?? [];
    switch (kind) {
      case Packet.part:
        this.#parts.set(destination, waiting.concat(data));
        return null;
      case Packet.whole:
        this.#parts.delete(destination);
        return { type: 'message', channel: destination, data: waiting.concat(data) };
      case Packet.open:
        // EPOC looks for its own link service at this end. It only needs an answer.
        this.#link.send([0, source, Packet.opened, source, 0], time);
        return null;
      case Packet.opened:
        if (data.length < 2) return null;
        return { type: 'opened', channel: data[0], remote: data[1] === 0 ? source : null };
      default:
        return null;
    }
  }
}
