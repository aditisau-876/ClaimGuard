
import { describe, expect, it } from "vitest";

import {
  ClaimableBalanceWatcher,
} from "./watcher.js";

import type {
  HorizonWatchBalance,
  WatchSource,
  WatcherSnapshot,
  WatcherStore,
} from "./types.js";

function createBalance(
  predicate: unknown,
): HorizonWatchBalance {
  return {
    id: "test-balance-1",
    asset: "native",
    amount: "10.0000000",
    claimants: [
      {
        destination:
          "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
        predicate,
      },
    ],
  };
}

function createMemoryStore(
  initial: WatcherSnapshot | null = null,
): WatcherStore & {
  getSaved: () => WatcherSnapshot | null;
} {
  let saved = initial;

  return {
    async load() {
      return saved;
    },

    async save(snapshot) {
      saved = structuredClone(snapshot);
    },

    getSaved() {
      return saved;
    },
  };
}

describe("ClaimableBalanceWatcher", () => {
  it("creates a deadline warning inside the configured alert window", async () => {
    const store = createMemoryStore();

    const source: WatchSource = {
      async getClaimableBalance() {
        return createBalance({
          abs_before: "1100",
        });
      },
    };

    const watcher = new ClaimableBalanceWatcher(
      store,
      source,
    );

    const result = await watcher.runCycle(
      [
        {
          balanceId: "test-balance-1",
          alertBeforeSeconds: 200,
        },
      ],
      {
        now: new Date(1_000_000),
      },
    );

    expect(result.checked).toBe(1);
    expect(result.failed).toBe(0);
    expect(result.notFound).toBe(0);

    expect(
      result.alerts.some(
        (alert) => alert.type === "deadline-approaching",
      ),
    ).toBe(true);

    expect(
      result.snapshot.states[0]?.claimability,
    ).toBe("claimable");

    expect(
      result.snapshot.states[0]?.nextDeadlineAt,
    ).toBe(new Date(1_100_000).toISOString());
  });

  it("detects when all known claim windows expire", async () => {
    const store = createMemoryStore();

    const source: WatchSource = {
      async getClaimableBalance() {
        return createBalance({
          abs_before: "1100",
        });
      },
    };

    const watcher = new ClaimableBalanceWatcher(
      store,
      source,
    );

    await watcher.runCycle(
      [{ balanceId: "test-balance-1" }],
      {
        now: new Date(1_000_000),
      },
    );

    const result = await watcher.runCycle(
      [{ balanceId: "test-balance-1" }],
      {
        now: new Date(1_200_000),
      },
    );

    expect(
      result.snapshot.states[0]?.claimability,
    ).toBe("not-currently-claimable");

    expect(
      result.alerts.some(
        (alert) =>
          alert.type === "all-claim-windows-expired",
      ),
    ).toBe(true);
  });

  it("does not invent a creation time for relative predicates", async () => {
    const store = createMemoryStore();

    const source: WatchSource = {
      async getClaimableBalance() {
        return createBalance({
          rel_before: "3600",
        });
      },
    };

    const watcher = new ClaimableBalanceWatcher(
      store,
      source,
    );

    const result = await watcher.runCycle(
      [{ balanceId: "test-balance-1" }],
      {
        now: new Date("2026-12-02T10:00:00.000Z"),
      },
    );

    expect(
      result.snapshot.states[0]?.claimability,
    ).toBe("unknown");

    expect(
      result.snapshot.states[0]?.relativeTimeUnknown,
    ).toBe(true);

    expect(
      result.alerts.some(
        (alert) => alert.type === "relative-time-unknown",
      ),
    ).toBe(true);
  });

  it("reports a balance that Horizon no longer returns", async () => {
    const store = createMemoryStore();

    const source: WatchSource = {
      async getClaimableBalance() {
        return null;
      },
    };

    const watcher = new ClaimableBalanceWatcher(
      store,
      source,
    );

    const result = await watcher.runCycle([
      { balanceId: "missing-balance" },
    ]);

    expect(result.notFound).toBe(1);
    expect(result.failed).toBe(0);
    expect(result.snapshot.states[0]?.status).toBe("not-found");

    expect(
      result.alerts[0]?.type,
    ).toBe("balance-not-found");
  });

  it("records malformed predicates as failed checks", async () => {
    const store = createMemoryStore();

    const source: WatchSource = {
      async getClaimableBalance() {
        return createBalance({
          unsupported: true,
        });
      },
    };

    const watcher = new ClaimableBalanceWatcher(
      store,
      source,
    );

    const result = await watcher.runCycle([
      { balanceId: "test-balance-1" },
    ]);

    expect(result.failed).toBe(1);
    expect(result.snapshot.states[0]?.status).toBe("error");

    expect(
      result.alerts.some(
        (alert) => alert.type === "check-failed",
      ),
    ).toBe(true);
  });

  it("rejects duplicate watch targets", async () => {
    const watcher = new ClaimableBalanceWatcher(
      createMemoryStore(),
      {
        async getClaimableBalance() {
          return null;
        },
      },
    );

    await expect(
      watcher.runCycle([
        { balanceId: "same-id" },
        { balanceId: "same-id" },
      ]),
    ).rejects.toThrow(
      "Duplicate watch target: same-id",
    );
  });
});
