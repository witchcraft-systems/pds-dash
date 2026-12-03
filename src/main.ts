import { mount } from "svelte";
import "./app.css";

// a deployment can bring a layout of its own: src/custom/App.svelte (for example copied in from an overrides
// repository at build time, see README) is mounted instead of the default app. without it this is plain pds-dash.
const custom = import.meta.glob("./custom/App.svelte");
const load = custom["./custom/App.svelte"] ?? (() => import("./App.svelte"));
const target = document.getElementById("app")!;
const app = load().then((m) => mount((m as { default: never }).default, { target }));

export default app;
