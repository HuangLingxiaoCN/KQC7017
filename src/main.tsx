import { split } from "./device";
// Never nest the dual display. A narrow top-level visit uses the responsive client.
if (
  window.self === window.top &&
  !new URLSearchParams(location.search).has("client") &&
  split
) {
  void import("./stage/start");
} else {
  void import("./client");
}
