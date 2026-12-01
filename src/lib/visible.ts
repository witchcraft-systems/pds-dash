// A Svelte action: run a callback once, when the element first comes near the visible part of the page.
let observer: IntersectionObserver | null = null;
const callbacks = new WeakMap<Element, () => void>();

function sharedObserver(): IntersectionObserver | null {
  if (typeof IntersectionObserver === "undefined") return null;
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const callback = callbacks.get(entry.target);
        callbacks.delete(entry.target);
        observer!.unobserve(entry.target);
        callback?.();
      }
    },
    { rootMargin: "300px 0px" },
  );
  return observer;
}

export function whenVisible(node: Element, callback: () => void) {
  const watching = sharedObserver();
  if (!watching) {
    callback();
    return {};
  }
  callbacks.set(node, callback);
  watching.observe(node);
  return {
    destroy() {
      callbacks.delete(node);
      watching.unobserve(node);
    },
  };
}
