import { config } from "./config.js";
export class UpdateBatcher {
    io;
    store;
    pending = new Map();
    timer;
    constructor(io, store) {
        this.io = io;
        this.store = store;
    }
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
    queue(update) {
        this.pending.set(update.index, update);
    }
    async flush() {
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
