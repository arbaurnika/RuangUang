import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "../style.css";

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Elemen root tidak ditemukan.");
const root = createRoot(rootElement);

if (import.meta.env.DEV) {
  import("./DeveloperInspector").then(({ default: DeveloperInspector }) => {
    root.render(
      <StrictMode>
        <div className="react-root">
          <App />
          <DeveloperInspector />
        </div>
      </StrictMode>
    );
  });
} else {
  root.render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
