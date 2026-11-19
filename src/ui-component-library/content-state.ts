export class ContentState<T> {
  private readonly subscribers = new Set<(value: T) => void>();

  constructor(private value: T) {}

  get(): T {
    return this.value;
  }

  set(value: T): void {
    if (!Object.is(this.value, value)) {
      this.value = value;
      const errors: unknown[] = [];
      this.subscribers.forEach((listener) => {
        try {
          listener(this.value);
        } catch (error) {
          errors.push(error);
        }
      });
      if (errors.length > 0) throw errors[0];
    }
  }

  subscribe(listener: (value: T) => void): () => void {
    listener(this.value);
    this.subscribers.add(listener);
    return () => {
      this.subscribers.delete(listener);
    };
  }
}
