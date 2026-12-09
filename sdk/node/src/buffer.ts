import type { TelemetryEvent } from './types';

export class BoundedEventBuffer {
  private readonly maxSize: number;
  private items: TelemetryEvent[] = [];
  private droppedCount = 0;

  constructor(maxSize: number) {
    this.maxSize = Math.max(1, maxSize);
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

  requeueFront(events: TelemetryEvent[]): void {
    if (events.length === 0) {
      return;
    }
    const available = this.maxSize - this.items.length;
    if (available <= 0) {
      this.droppedCount += events.length;
      return;
    }
    if (events.length > available) {
      const overflow = events.length - available;
      this.droppedCount += overflow;
      this.items = [...events.slice(overflow), ...this.items];
      return;
    }
    this.items = [...events, ...this.items];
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
