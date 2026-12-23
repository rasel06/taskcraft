// How Server Actions tell the browser what went wrong. Next.js hides the
// message of anything an action throws in production, so problems the user can
// act on are returned instead, and turned back into errors by callAction().

// A problem whose message is written for the person using the app. Anything else
// that is thrown counts as a bug: it is logged, and they see a general message.
export class UserError extends Error {}

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

// Wraps every exported Server Action.
export function reportErrors<A extends unknown[], T>(action: (...args: A) => Promise<T>) {
  return async (...args: A): Promise<ActionResult<T>> => {
    try {
      return { ok: true, data: await action(...args) };
    } catch (err) {
      if (err instanceof UserError) return { ok: false, error: err.message };
      throw err;
    }
  };
}

// Wraps every call to one in the browser: gives the action's own return value,
// or throws an error whose message can be shown as it is.
export async function callAction<T>(call: Promise<ActionResult<T>>): Promise<T> {
  let result: ActionResult<T>;
  try {
    result = await call;
  } catch (err) {
    console.error(err);
    throw new Error("Something went wrong. Check your connection and try again.");
  }
  if (result.ok === false) throw new Error(result.error);
  return result.data;
}
