import { Redis } from "ioredis";
import { CHECKBOX_COUNT, config } from "./config.js";

export type BitUpdate = {
  index: number;
  value: 0 | 1;
};

export type StoredBitUpdate = BitUpdate & {
  previous: 0 | 1;
};

export type UpdateHistoryEntry = StoredBitUpdate & {
  id: string;
  serverTime: number;
};

export class BitmapStore {
  constructor(private readonly redis: Redis) {}

  async setBit(index: number, value: 0 | 1): Promise<StoredBitUpdate> {
    this.assertIndex(index);
    const previous = await this.redis.eval(
      `
      local previous = redis.call("SETBIT", KEYS[1], tonumber(ARGV[2]), tonumber(ARGV[3]))
      if previous ~= tonumber(ARGV[3]) then
        redis.call(
          "XADD",
          KEYS[2],
          "MAXLEN",
          "~",
          tonumber(ARGV[1]),
          "*",
          "index",
          ARGV[2],
          "previous",
          tostring(previous),
          "value",
          ARGV[3],
          "serverTime",
          ARGV[4]
        )
      end
      return previous
      `,
      2,
      config.REDIS_BITMAP_KEY,
      config.REDIS_UPDATES_STREAM_KEY,
      config.REDIS_UPDATES_MAXLEN,
      index,
      value,
      Date.now()
    );

    return {
      index,
      value,
      previous: previous === 1 ? 1 : 0
    };
  }

  async getBit(index: number): Promise<0 | 1> {
    this.assertIndex(index);
    const value = await this.redis.getbit(config.REDIS_BITMAP_KEY, index);
    return value as 0 | 1;
  }

  async countChecked(): Promise<number> {
    return this.redis.bitcount(config.REDIS_BITMAP_KEY);
  }

  async getRange(start: number, length: number): Promise<Uint8Array> {
    if (length < 1 || length > 20_000) {
      throw new RangeError("Range length must be between 1 and 20000");
    }
    this.assertIndex(start);
    this.assertIndex(start + length - 1);

    const byteStart = Math.floor(start / 8);
    const byteEnd = Math.floor((start + length - 1) / 8);
    const bytes = await this.redis.callBuffer("GETRANGE", config.REDIS_BITMAP_KEY, byteStart, byteEnd) as Buffer;

    const bits = new Uint8Array(length);
    for (let offset = 0; offset < length; offset += 1) {
      const bitIndex = start + offset;
      const byteIndex = Math.floor(bitIndex / 8) - byteStart;
      const byte = byteIndex < bytes.length ? bytes[byteIndex] : 0;
      bits[offset] = ((byte >> (7 - (bitIndex % 8))) & 1) as 0 | 1;
    }

    return bits;
  }

  async getRecentUpdates(limit: number): Promise<UpdateHistoryEntry[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw new RangeError("Update limit must be between 1 and 500");
    }

    const rows = await this.redis.xrevrange(config.REDIS_UPDATES_STREAM_KEY, "+", "-", "COUNT", limit);
    return rows.map(([id, fields]) => {
      const values = this.fieldsToRecord(fields);
      return {
        id,
        index: Number(values.index),
        previous: values.previous === "1" ? 1 : 0,
        value: values.value === "1" ? 1 : 0,
        serverTime: Number(values.serverTime)
      };
    });
  }

  private assertIndex(index: number) {
    if (!Number.isInteger(index) || index < 0 || index >= CHECKBOX_COUNT) {
      throw new RangeError(`Index must be between 0 and ${CHECKBOX_COUNT - 1}`);
    }
  }

  private fieldsToRecord(fields: string[]): Record<string, string> {
    const record: Record<string, string> = {};
    for (let index = 0; index < fields.length; index += 2) {
      record[fields[index]] = fields[index + 1];
    }
    return record;
  }
}
