import { Refusal } from "./http.ts";

type Line = { running: number; waiting: (() => void)[] };

const tooMany = () =>
  new Refusal(
    503,
    "busy",
    "You have too many requests running at once. Nothing was changed. Try again.",
  );

/**
 * Lets each key have only so many pieces of work running, and a few more waiting in order. Any
 * more than that are `busy` at once. Kept in memory, so it is for this server process only. A key
 * with no work takes no memory.
 */
export function fewAtOnce({ running, waiting }: { running: number; waiting: number }) {
  const lines = new Map<string, Line>();

  /** Resolves when it is this one's turn. A caller who gives up leaves the line. */
  const turn = (line: Line, signal: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      const start = () => {
        signal.removeEventListener("abort", leave);
        resolve();
      };
      const leave = () => {
        line.waiting.splice(line.waiting.indexOf(start), 1);
        reject(tooMany());
      };
      line.waiting.push(start);
      signal.addEventListener("abort", leave, { once: true });
    });

  return {
    /** How many keys have work now. */
    size: () => lines.size,
    async run<T>(key: string, signal: AbortSignal, work: () => Promise<T>): Promise<T> {
      const line = lines.get(key) ?? { running: 0, waiting: [] };
      lines.set(key, line);
      if (line.running < running) line.running++;
      else if (line.waiting.length >= waiting || signal.aborted) throw tooMany();
      // Whoever finishes hands over their place, so `running` stays the same.
      else await turn(line, signal);
      try {
        return await work();
      } finally {
        const next = line.waiting.shift();
        if (next) next();
        else if (--line.running === 0) lines.delete(key);
      }
    },
  };
}
