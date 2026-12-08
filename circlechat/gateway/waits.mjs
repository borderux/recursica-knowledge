// Where a model request's time goes, for the spend log: waiting at the gateway, waiting at the model
// server, and the server's own work.
//
// The gateway's wait is measured: from the request's arrival to the send of the try that answers it,
// so it holds every retry, back-off and wait for a busy cluster or for the task's own wait. The model
// server's wait is estimated, because Ollama's own timings hold its work, not its wait: the gateway sees
// every request it sends to each cluster model, and a server with `parallel` slots for a model starts
// them in the order they came, so a request sent while every slot is busy waits until the oldest
// request ahead of it ends. Requests that reach the server some other way (a bench, a person's curl)
// don't count, so the estimate is a floor.

/**
 * The lanes of the cluster's models: one per model, with its slots (`parallel`) taken and the requests
 * waiting for one. `parallelOf(model)` is the server's parallel setting for the model, or null when
 * site.json leaves it to the server, and then no wait is estimated.
 */
export function createLanes(parallelOf) {
  const lanes = new Map();
  const lane = (model) => {
    if (!lanes.has(model)) lanes.set(model, { busy: 0, waiting: [] });
    return lanes.get(model);
  };
  return {
    /** A request sent to `model` at `at`: its ticket, with slotAt set now when a slot is free. */
    enter(model, at) {
      const t = { model, sentAt: at, slotAt: null, ahead: 0 };
      const p = parallelOf(model);
      const l = lane(model);
      if (!p) {
        t.slotAt = at;
        return t;
      }
      if (l.busy < p) {
        l.busy++;
        t.slotAt = at;
      } else {
        t.ahead = l.waiting.length + 1;
        l.waiting.push(t);
      }
      return t;
    },
    /** The request ended at `at`: its slot passes to the oldest request waiting for one. */
    leave(t, at) {
      const p = parallelOf(t.model);
      if (!p || t.left) return;
      t.left = true;
      const l = lane(t.model);
      if (t.slotAt === null) {
        l.waiting = l.waiting.filter((x) => x !== t);
        return;
      }
      l.busy--;
      while (l.waiting.length && l.busy < p) {
        const next = l.waiting.shift();
        next.slotAt = at;
        l.busy++;
      }
    },
    /** For the tests and a health line: each model's slots taken and requests waiting. */
    state: (model) => ({ busy: lane(model).busy, waiting: lane(model).waiting.length }),
  };
}

/**
 * A request's wait fields for its spend log line, in milliseconds: gateway_wait_ms, then for a
 * cluster model server_wait_ms (estimated, as above), and upstream_ms, from the send of the
 * answering try to the answer's end; tries is how many tries the gateway sent.
 */
export function waitFields({ receivedAt, sentAt, endAt, ticket = null, tries = 1 }) {
  const out = { gateway_wait_ms: Math.max(0, sentAt - receivedAt), upstream_ms: Math.max(0, endAt - sentAt), tries };
  if (ticket) {
    out.server_wait_ms = Math.max(0, (ticket.slotAt ?? endAt) - sentAt);
    if (ticket.ahead) out.ahead = ticket.ahead;
  }
  return out;
}

/**
 * Each agent's share of a cluster model's slots: site.json's `slots` on the model, such as
 * { "barb": 3, "betty": 1 }. Unlike the lanes above, the share is enforced: a request whose agent
 * already has its share of requests in flight on the model waits at the gateway, oldest first, until
 * one of the agent's requests on the model ends. The queue itself never refuses a request: the router
 * (router.mjs SHARE_WAIT_MS) answers 429 to a request that waited too long.
 * `capOf(model, agent)` is the agent's share of the model's slots, or null for an agent the model's
 * `slots` leaves out, and then the request goes at once.
 */
export function createAgentSlots(capOf) {
  const pools = new Map();
  const pool = (model, agent) => {
    const k = `${model}\n${agent}`;
    if (!pools.has(k)) pools.set(k, { busy: 0, waiting: [] });
    return pools.get(k);
  };
  return {
    /**
     * Waits for one of the agent's slots on the model. Resolves { cap, ahead, release } once a slot
     * is the request's: cap is the agent's share (null without one), and ahead is the request's place
     * in the agent's queue when it came, 1 for the first, or 0 when a slot was free. Resolves null
     * when `signal` aborts first, and the request then leaves the queue. release() ends the
     * request's hold on the slot; a second call does nothing. `seen`, when given, gets the request's
     * place when it joined the queue (seen.ahead), and its place when it left without a slot
     * (seen.place, 1 for the next in line).
     */
    take(model, agent, signal, seen = {}) {
      const cap = model && agent ? capOf(model, agent) : null;
      if (!cap) return Promise.resolve({ cap: null, ahead: 0, release() {} });
      if (signal?.aborted) return Promise.resolve(null);
      const p = pool(model, agent);
      const hold = (ahead) => {
        let done = false;
        return {
          cap, ahead,
          release() {
            if (done) return;
            done = true;
            p.busy--;
            while (p.waiting.length && p.busy < cap) {
              p.busy++;
              p.waiting.shift().grant();
            }
          },
        };
      };
      if (p.busy < cap && !p.waiting.length) {
        p.busy++;
        return Promise.resolve(hold(0));
      }
      const ahead = p.waiting.length + 1;
      seen.ahead = ahead;
      return new Promise((resolve) => {
        const w = {
          grant() { signal?.removeEventListener("abort", leave); resolve(hold(ahead)); },
        };
        const leave = () => { seen.place = p.waiting.indexOf(w) + 1; p.waiting = p.waiting.filter((x) => x !== w); resolve(null); };
        signal?.addEventListener("abort", leave, { once: true });
        p.waiting.push(w);
      });
    },
    /** For the tests and /health/slots: the agent's share, slots taken and requests waiting. */
    state: (model, agent) => {
      const p = pool(model, agent);
      return { cap: capOf(model, agent) ?? null, busy: p.busy, waiting: p.waiting.length };
    },
  };
}
