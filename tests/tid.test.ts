import { tidToMs } from "../src/lib/tid.ts";
import { assertEquals, tidAt } from "./helpers.ts";

Deno.test("a TID gives back its time", () => {
  for (const ms of [0, 1, 1_700_000_000_123, 1_796_000_000_000, 4_000_000_000_000]) {
    assertEquals(tidToMs(tidAt(ms)), ms);
  }
  // a revision as a PDS hands it out: that repository was last written on 2026-04-08
  const ms = tidToMs("3miz47hqapg2a");
  assertEquals(new Date(ms!).toISOString().slice(0, 10), "2026-04-08");
});

Deno.test("what is not a TID is null", () => {
  for (const bad of ["", "self", "3miz47hqapg2", "3miz47hqapg2a2", "3miz47hqapg2A", "3miz47hqapg21"]) {
    assertEquals(tidToMs(bad), null, bad);
  }
});
