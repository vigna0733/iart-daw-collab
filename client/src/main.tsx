import { createRoot } from "react-dom/client";
import { JamWorkbench } from "./features/jam/JamWorkbench";

const root = document.getElementById("root");
if (!root) throw new Error("Missing app root");

/**
 * v3 "Modal 16" live jam sequencer is the default landing page: the room is
 * already playing/auto-generating when it opens, and members join lanes to
 * take them over. The v2 DAW workbench (timeline + draw board + share links)
 * moved to /daw.html; old ?song=v1… links are forwarded there.
 */
const params = new URLSearchParams(window.location.search);
if (params.has("song")) {
  window.location.replace(
    `/daw.html${window.location.search}${window.location.hash}`
  );
} else {
  createRoot(root).render(<JamWorkbench />);
}
