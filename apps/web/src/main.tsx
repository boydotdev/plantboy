import { createRoot } from "react-dom/client";
import { ProductionShell } from "./production-shell.js";

const rootElement = document.querySelector<HTMLDivElement>("#root");

if (rootElement === null) {
  throw new Error("Plantboy requires a #root element");
}

const root = createRoot(rootElement);
root.render(<ProductionShell />);
