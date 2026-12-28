const underWay = new Set<Promise<unknown>>();
let holds = 0;

export class DataWritesHeldError extends Error {
  constructor() {
    super("Your data is being deleted, so nothing else can be written now.");
  }
}

export function writingData<T>(write: () => Promise<T>): Promise<T> {
  if (holds) return Promise.reject(new DataWritesHeldError());
  const writing = write();
  underWay.add(writing);
  const forget = () => void underWay.delete(writing);
  writing.then(forget, forget);
  return writing;
}

export async function holdDataWrites() {
  holds++;
  await Promise.allSettled(underWay);
  return () => void holds--;
}
