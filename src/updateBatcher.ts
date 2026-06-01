import type { Server } from "socket.io";
import type { BitmapStore, BitUpdate } from "./bitmapStore.js";
import { config } from "./config.js";

type PendingUpdate = BitUpdate & {
  userId: string;
};

export class UpdateBatcher {
  private readonly pending = new Map<number, PendingUpdate>();
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly io: Server,
    private readonly store: BitmapStore
  ) {}

  start() {
    this.timer = setInterval(() => {
      void this.flush();
    }, config.BROADCAST_INTERVAL_MS);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  queue(update: PendingUpdate) {
    this.pending.set(update.index, update);
  }

  private async flush() {
    if (this.pending.size === 0) {
      return;
    }

    const updates = [...this.pending.values()].map(({ index, value }) => ({ index, value }));
    this.pending.clear();
    const checkedCount = await this.store.countChecked();

    this.io.emit("checkbox:patch", {
      updates,
      checkedCount,
      serverTime: Date.now()
    });
  }
}
