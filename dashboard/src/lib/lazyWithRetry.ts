import {
  lazy,
  type ComponentType,
  type LazyExoticComponent,
} from "react";

export function lazyWithRetry<P>(
  importer: () => Promise<{ default: ComponentType<P> }>,
  retries = 1,
  delayMs = 350,
): LazyExoticComponent<ComponentType<P>> {
  return lazy(async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await importer();
      } catch (err) {
        if (attempt >= retries) throw err;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  });
}
