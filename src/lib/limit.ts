/**
 * Runs at most `max` tasks at a time. Waiting tasks start newest first: when a list is scrolled
 * quickly, the rows on screen now load before the ones that already scrolled past.
 */
export function limiter(max: number): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: (() => void)[] = [];
  const startNext = () => {
    if (active < max) waiting.pop()?.();
  };
  return <T>(task: () => Promise<T>) =>
    new Promise<T>((resolve, reject) => {
      waiting.push(() => {
        active++;
        task().then(resolve, reject).finally(() => {
          active--;
          startNext();
        });
      });
      startNext();
    });
}
