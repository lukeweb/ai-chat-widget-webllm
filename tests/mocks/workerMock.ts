export class MockWorker extends EventTarget {
  static instances: MockWorker[] = [];

  terminated = false;

  constructor() {
    super();
    MockWorker.instances.push(this);
  }

  fireError(message?: string): void {
    const event = new Event("error", { cancelable: true });
    if (message !== undefined) Object.defineProperty(event, "message", { value: message });
    this.dispatchEvent(event);
  }

  fireMessageError(): void {
    this.dispatchEvent(new Event("messageerror"));
  }

  terminate(): void {
    this.terminated = true;
  }
}

export const createEngineWorker = (): MockWorker => new MockWorker();

export default MockWorker;
