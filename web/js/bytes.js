// Small helpers for working with bytes coming in from a board.

export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export class TimeoutError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TimeoutError';
  }
}

export const hex = (n, width = 2) => '0x' + n.toString(16).toUpperCase().padStart(width, '0');

export const hexBytes = bytes =>
  Array.from(bytes, b => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');

/**
 * A first-in, first-out queue of received bytes.
 * Transports push whatever arrives from the board; flashers read exact byte counts with a timeout,
 * and the serial monitor listens to everything as it arrives.
 */
export class ByteQueue {
  constructor() {
    this.chunks = [];
    this.length = 0;
    this.waiters = [];
    this.listeners = new Set();
    this.error = null;
  }

  push(bytes) {
    if (!bytes || !bytes.length) return;
    const copy = Uint8Array.from(bytes);
    this.chunks.push(copy);
    this.length += copy.length;
    for (const listener of this.listeners) listener(copy);
    this.wake();
  }

  /** Throws away anything received so far. */
  clear() {
    this.chunks = [];
    this.length = 0;
  }

  /** Calls `listener` with every chunk as it arrives. Returns a function that stops listening. */
  listen(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Resolves with exactly `n` bytes, or rejects with a TimeoutError after `timeoutMs`. */
  read(n, timeoutMs = 1000) {
    if (this.error) return Promise.reject(this.error);
    if (this.length >= n && this.waiters.length === 0) return Promise.resolve(this.take(n));
    return new Promise((resolve, reject) => {
      const waiter = { n, resolve, reject };
      waiter.timer = setTimeout(() => {
        this.waiters = this.waiters.filter(w => w !== waiter);
        reject(new TimeoutError(`No reply from the board (waited ${timeoutMs} ms for ${n} byte${n === 1 ? '' : 's'})`));
      }, timeoutMs);
      this.waiters.push(waiter);
    });
  }

  /** Rejects every pending read, for example when the board is unplugged. */
  fail(error) {
    this.error = error;
    for (const w of this.waiters) {
      clearTimeout(w.timer);
      w.reject(error);
    }
    this.waiters = [];
  }

  take(n) {
    const out = new Uint8Array(n);
    let offset = 0;
    while (offset < n) {
      const chunk = this.chunks[0];
      const count = Math.min(chunk.length, n - offset);
      out.set(chunk.subarray(0, count), offset);
      offset += count;
      if (count === chunk.length) this.chunks.shift();
      else this.chunks[0] = chunk.subarray(count);
    }
    this.length -= n;
    return out;
  }

  wake() {
    while (this.waiters.length && this.length >= this.waiters[0].n) {
      const w = this.waiters.shift();
      clearTimeout(w.timer);
      w.resolve(this.take(w.n));
    }
  }
}
