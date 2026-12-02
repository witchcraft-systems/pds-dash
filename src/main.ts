import { mount } from "svelte";
import "./app.css";
import { Config } from "../config";

// THEME "wcs" is a layout of its own (the Witchcraft Systems design system), not only a stylesheet.
// it is imported only when chosen, so its stylesheets never reach the other themes.
const target = document.getElementById("app")!;
const app = Config.THEME === "wcs"
  ? import("./wcs/WcsApp.svelte").then((m) => mount(m.default, { target }))
  : import("./App.svelte").then((m) => mount(m.default, { target }));

export default app;
