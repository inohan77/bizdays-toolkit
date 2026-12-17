// Counts how the library observes the values a caller passes (T-2 of the design of the inspection tools; basic
// design, chapter 6 (a), (b), (d), (h)).
// The input is wrapped in Proxies, and every place (a key of an object, an index or the length of an array) counts
// the operations on it: get (reading a value; [[Get]]), has, ownKeys, getOwnPropertyDescriptor and getPrototypeOf.
// Only get decides a check (the promise is about [[Get]]; the others are given for reference).
// Values that cannot be wrapped are passed as they are: values made by this library (frozen: calendars, schedules,
// providers and the holidays they return), Date, and a property that a Proxy must return unchanged (a frozen data
// property), and a value found on a built-in prototype (Array.prototype.slice, ...). Functions of the caller are
// wrapped so that what they read while they run is not counted (decision
// D-1 of 0.34.2: what the caller's own code reads is not a read of the library), and the value they return is
// wrapped at the place "<place>()".

/** The operations that are counted */
export const OPERATIONS = [
  "get",
  "has",
  "ownKeys",
  "getOwnPropertyDescriptor",
  "getPrototypeOf",
] as const;
export type Operation = (typeof OPERATIONS)[number];
export type Counts = Record<Operation, number>;

/** What is counted and what is wrapped */
export interface ReadCountOptions {
  /** Counts the gets of Symbol.iterator (0.34.2 copies arrays by iteration; 0.35.0 reads by index) */
  readonly iterator: boolean;
  /**
   * Replaces the value of a place from a read on: after `after` gets of the place, a get returns `value` (an object
   * of the caller: test/checked-values.test.ts gives a value that changes between reads)
   */
  readonly flip?: { readonly place: string; readonly after: number; readonly value: object };
}

/** A counter: wraps inputs and keeps the counts of every place */
export interface ReadCounter {
  /**
   * Wraps a value at a place (a root such as "arg1"). The value itself is returned when it cannot be wrapped.
   * @param value - The value.
   * @param place - The name of the place.
   * @returns The wrapped value.
   */
  wrap<T>(value: T, place: string): T;
  /** The counts per place (a place is written as in "arg1.closedDates[0].date"; a call result as "arg1.f()#2") */
  readonly places: ReadonlyMap<string, Counts>;
  /** The gets of symbol keys other than Symbol.iterator (not a read of a value of the caller; for reference) */
  readonly symbolGets: ReadonlyMap<string, number>;
  /**
   * Whether a value is one of the wrapped values or a value given to wrap (an object of the caller).
   * @param value - Any value.
   * @returns true for an object of the caller.
   */
  isCallerObject(value: unknown): boolean;
  /** Forgets the counts (the wrapped values stay wrapped) */
  reset(): void;
}

const isObject = (v: unknown): v is object =>
  v !== null && (typeof v === "object" || typeof v === "function");

/** The prototypes of the built-in objects: what is found on them is not the caller's (Array.prototype.slice, ...) */
const BUILT_IN = new Set<object>([
  Object.prototype,
  Array.prototype,
  Function.prototype,
  String.prototype,
  Number.prototype,
  Boolean.prototype,
  Symbol.prototype,
  BigInt.prototype,
]);

/**
 * Whether a key of an object is found on a built-in prototype (then its value is not the caller's).
 * @param target - The object.
 * @param key - The key.
 * @returns true when the nearest object that has the key is a built-in prototype.
 */
export function foundOnBuiltIn(target: object, key: string | symbol): boolean {
  for (let o: object | null = target; o !== null; o = Reflect.getPrototypeOf(o)) {
    if (Reflect.getOwnPropertyDescriptor(o, key) !== undefined) return BUILT_IN.has(o);
  }
  return false;
}

/**
 * The text of a key in a place.
 * @param key - A property key.
 * @returns "[0]" for an index, ".name" for another string, "[@@iterator]" for a symbol.
 */
export function keyText(key: string | symbol): string {
  if (typeof key === "symbol") return `[@@${(key.description ?? "").replace(/^Symbol\./, "")}]`;
  return /^(?:0|[1-9]\d*)$/.test(key) ? `[${key}]` : `.${key}`;
}

/**
 * The place without the indexes and the numbers of the calls, to put together the places of the elements of an
 * array and of the results of several calls.
 * @param place - A place of a counter.
 * @returns "arg1.closedDates[].date", "arg1.holidayProvider().length".
 */
export function normalizedPlace(place: string): string {
  return place.replace(/\[\d+\]/g, "[]").replace(/\)#\d+/g, ")");
}

/**
 * Makes a counter.
 * @param options - What is counted.
 * @returns The counter.
 */
export function readCounter(options: ReadCountOptions): ReadCounter {
  const places = new Map<string, Counts>();
  const symbolGets = new Map<string, number>();
  const callerObjects = new WeakSet<object>();
  const proxies = new WeakMap<object, Map<string, object>>();
  const calls = new Map<string, number>();
  /** > 0 while a function of the caller runs */
  let inCaller = 0;
  const bump = (place: string, op: Operation): void => {
    if (inCaller > 0) return;
    let c = places.get(place);
    if (c === undefined) {
      c = { get: 0, has: 0, ownKeys: 0, getOwnPropertyDescriptor: 0, getPrototypeOf: 0 };
      places.set(place, c);
    }
    c[op]++;
  };
  const wrap = <T>(value: T, place: string): T => {
    if (!isObject(value) || Object.isFrozen(value) || value instanceof Date) return value;
    callerObjects.add(value);
    let byPlace = proxies.get(value);
    if (byPlace === undefined) proxies.set(value, (byPlace = new Map()));
    const known = byPlace.get(place);
    if (known !== undefined) return known as T;
    const proxy = new Proxy(value, {
      get(target, key) {
        const at = place + keyText(key);
        if (typeof key === "symbol" && key !== Symbol.iterator) {
          if (inCaller === 0) symbolGets.set(at, (symbolGets.get(at) ?? 0) + 1);
          return Reflect.get(target, key, target);
        }
        if (typeof key === "string" || options.iterator) bump(at, "get");
        const flip = options.flip;
        if (flip !== undefined && flip.place === at && (places.get(at)?.get ?? 0) > flip.after) {
          callerObjects.add(flip.value);
          return flip.value;
        }
        const v = Reflect.get(target, key, target);
        const d = Reflect.getOwnPropertyDescriptor(target, key);
        // A non-configurable, non-writable data property must be returned unchanged (a Proxy invariant)
        if (d !== undefined && "value" in d && d.configurable === false && d.writable === false)
          return v;
        return typeof key === "string" && !foundOnBuiltIn(target, key) ? wrap(v, at) : v;
      },
      has(target, key) {
        bump(place + keyText(key), "has");
        return Reflect.has(target, key);
      },
      ownKeys(target) {
        bump(place, "ownKeys");
        return Reflect.ownKeys(target);
      },
      getOwnPropertyDescriptor(target, key) {
        bump(place + keyText(key), "getOwnPropertyDescriptor");
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
      getPrototypeOf(target) {
        bump(place, "getPrototypeOf");
        return Reflect.getPrototypeOf(target);
      },
      apply(target, self, args) {
        const n = (calls.get(place) ?? 0) + 1;
        calls.set(place, n);
        inCaller++;
        let result: unknown;
        try {
          result = Reflect.apply(target as (...a: unknown[]) => unknown, self, args);
        } finally {
          inCaller--;
        }
        return wrap(result, `${place}()#${n}`);
      },
    });
    byPlace.set(place, proxy);
    callerObjects.add(proxy);
    return proxy as T;
  };
  return {
    wrap,
    places,
    symbolGets,
    isCallerObject: (v) => isObject(v) && callerObjects.has(v),
    reset: () => {
      places.clear();
      symbolGets.clear();
      calls.clear();
    },
  };
}

/** What one counted call gave */
export interface CountedRun {
  readonly counter: ReadCounter;
  /** The error it threw, if any */
  readonly error?: unknown;
}

/**
 * Calls a function with arguments wrapped at the places "arg1", "arg2", ... The result is not looked at (chapter
 * 6 (b): what a comparison reads after the call is not counted).
 * @param fn - The function.
 * @param args - The arguments (not wrapped).
 * @param options - What is counted.
 * @returns The counter and the error.
 */
export function countedCall(
  fn: (...args: unknown[]) => unknown,
  args: readonly unknown[],
  options: ReadCountOptions,
  receiver?: {
    readonly make: (wrap: <T>(value: T, place: string) => T) => object;
    readonly member: string;
  },
): CountedRun {
  const counter = readCounter(options);
  let call = fn;
  if (receiver !== undefined) {
    // What the library reads while it makes the receiver is not a read of this call
    const self = receiver.make(counter.wrap);
    counter.reset();
    const method = (self as Record<string, unknown>)[receiver.member] as (
      ...b: unknown[]
    ) => unknown;
    call = (...a) => method(...a);
  }
  const wrapped = args.map((a, i) => counter.wrap(a, `arg${i + 1}`));
  try {
    call(...wrapped);
  } catch (error) {
    return { counter, error };
  }
  return { counter };
}
