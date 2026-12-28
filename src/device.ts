const params = new URLSearchParams(location.search);
const display = params.get("client");
export const split =
  ["both", "desktop", "phone"].includes(location.hash.slice(1)) ||
  (!location.hash && window.innerWidth >= 840);
export const client =
  display || (window.innerWidth < 840 ? "phone" : "desktop");
export const lab = params.get("lab") === "QA" ? "QA" : "EL";
const second = params.get("person") === "2";
export const persona =
  (lab === "QA" ? "Q" : "") +
  (client === "events"
    ? "FX"
    : (client === "phone" ? "T" : "M") + (second ? "2" : "1"));
export function changeView(
  view: "desktop" | "phone" | "events" | "plans",
  person = second ? "2" : "1",
) {
  const url = new URL(location.href);
  url.hash = view === "plans" ? "plans" : "";
  url.searchParams.set("client", view === "plans" ? "desktop" : view);
  url.searchParams.set("person", person);
  location.assign(url);
}
