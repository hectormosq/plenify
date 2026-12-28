const LOCK = "plenify-data-writes";

const underWay = new Set<Promise<unknown>>();
let holds = 0;

export class DataWritesHeldError extends Error {
  constructor() {
    super("Your data is being deleted, so nothing else can be written now.");
  }
}

const locksSharedByTabs = () => (typeof navigator === "undefined" ? undefined : navigator.locks);

export function writingData<T>(write: () => Promise<T>): Promise<T> {
  if (holds) return Promise.reject(new DataWritesHeldError());
  const locks = locksSharedByTabs();
  const writing: Promise<T> = locks ? locks.request(LOCK, { mode: "shared" }, write) : write();
  underWay.add(writing);
  const forget = () => void underWay.delete(writing);
  writing.then(forget, forget);
  return writing;
}

function holdOtherTabs(): Promise<() => void> {
  const locks = locksSharedByTabs();
  if (!locks) return Promise.resolve(() => undefined);
  return new Promise((held) => void locks.request(LOCK, () => new Promise<void>((release) => held(release))));
}

export async function holdDataWrites() {
  holds++;
  await Promise.allSettled(underWay);
  const releaseOtherTabs = await holdOtherTabs();
  return () => {
    holds--;
    releaseOtherTabs();
  };
}
