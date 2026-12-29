class MemoryStorage implements Storage {
  private items = new Map<string, string>();
  get length() {
    return this.items.size;
  }
  key(index: number) {
    return [...this.items.keys()][index] ?? null;
  }
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, String(value));
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
  clear() {
    this.items.clear();
  }
}

export function installBrowserStorage() {
  globalThis.localStorage = new MemoryStorage();
  globalThis.sessionStorage = new MemoryStorage();
}

type Grant = () => Promise<unknown>;

class MemoryLocks {
  private shared = 0;
  private exclusive = false;
  private waiting: { mode: LockMode; grant: () => void }[] = [];

  request(_name: string, optionsOrGrant: LockOptions | Grant, grantWithOptions?: Grant) {
    const grant = typeof optionsOrGrant === "function" ? optionsOrGrant : grantWithOptions!;
    const mode = typeof optionsOrGrant === "function" ? "exclusive" : (optionsOrGrant.mode ?? "exclusive");
    return new Promise((resolve, reject) => {
      this.waiting.push({
        mode,
        grant: () => {
          if (mode === "shared") this.shared++;
          else this.exclusive = true;
          grant()
            .then(resolve, reject)
            .finally(() => {
              if (mode === "shared") this.shared--;
              else this.exclusive = false;
              this.grantNext();
            });
        },
      });
      this.grantNext();
    });
  }

  private grantNext() {
    const free = ({ mode }: { mode: LockMode }) => !this.exclusive && (mode === "shared" || this.shared === 0);
    while (this.waiting.length && free(this.waiting[0])) this.waiting.shift()!.grant();
  }
}

export function installBrowserLocks() {
  Object.defineProperty(navigator, "locks", { value: new MemoryLocks(), configurable: true });
}
