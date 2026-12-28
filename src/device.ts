export const client = new URLSearchParams(location.search).get("client");
export const split =
  ["both", "desktop", "phone"].includes(location.hash.slice(1)) ||
  (!location.hash && window.innerWidth >= 840);
