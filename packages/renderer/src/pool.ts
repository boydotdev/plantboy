export class ReusablePool<T> {
  #available: T[] = [];

  constructor(private readonly maxSize = 128) {}

  get availableCount(): number {
    return this.#available.length;
  }

  acquire(factory: () => T): T {
    return this.#available.pop() ?? factory();
  }

  release(value: T): void {
    if (this.#available.length < this.maxSize) {
      this.#available.push(value);
    }
  }

  clear(): void {
    this.#available.length = 0;
  }
}
