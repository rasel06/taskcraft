// Stands in for next/headers: tests choose who is signed in through globalThis.testSession.
export const cookies = async () => ({
  get: () => (globalThis.testSession ? { value: globalThis.testSession } : undefined),
  set() {},
  delete() {},
});
