import { callAction, type ActionResult } from "@/lib/action-result";

type Unwrapped<M> = {
  [K in keyof M]: M[K] extends (...args: infer A) => Promise<ActionResult<infer T>> ? (...args: A) => Promise<T> : M[K];
};

// Actions as the browser sees them through callAction(): problems are thrown.
export function unwrap<M extends object>(actions: M): Unwrapped<M> {
  return Object.fromEntries(
    Object.entries(actions).map(([name, action]) => [name, (...args: unknown[]) => callAction(action(...args))]),
  ) as Unwrapped<M>;
}
