const params = new URLSearchParams(location.search);
const display = params.get("client");
export const split =
  ["both", "desktop", "phone"].includes(location.hash.slice(1)) ||
  (!location.hash && window.innerWidth >= 840);
export const client =
  display || (window.innerWidth < 840 ? "phone" : "desktop");
export const phone = client === "phone";
export const role = phone ? "technician" : "manager";
export function changeView(
  view:
    | "desktop"
    | "phone"
    | "events"
    | "plans"
    | "dashboard"
    | "schedule"
    | "activity",
) {
  const url = new URL(location.pathname, location.origin);
  const managerPage = !["desktop", "events", "phone"].includes(view);
  url.searchParams.set("client", managerPage ? "desktop" : view);
  url.hash = managerPage ? view : "";
  location.assign(url);
}
