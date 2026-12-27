import type { TelemetryEvent } from './types';

export class BoundedEventBuffer {
  private readonly maxSize: number;
  private items: TelemetryEvent[] = [];
  private droppedCount = 0;

  constructor(maxSize: number) {
    this.maxSize = Number.isFinite(maxSize) ? Math.max(1, Math.floor(maxSize)) : 1000;
  }

  push(event: TelemetryEvent): void {
    if (this.items.length >= this.maxSize) {
      // Drop oldest event to enforce a strict memory ceiling while keeping recent telemetry.
      this.items.shift();
      this.droppedCount += 1;
    }
    this.items.push(event);
  }

  drain(count: number): TelemetryEvent[] {
    if (count <= 0 || this.items.length === 0) {
      return [];
    }
    return this.items.splice(0, Math.min(count, this.items.length));
  }

  size(): number {
    return this.items.length;
  }

  getDroppedCount(): number {
    return this.droppedCount;
  }

  clear(): void {
    this.items = [];
  }
}
