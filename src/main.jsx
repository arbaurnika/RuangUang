import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "../style.css";

const root = createRoot(document.getElementById("root"));

if (import.meta.env.DEV) {
  import("./DeveloperInspector.jsx").then(({ default: DeveloperInspector }) => {
    root.render(
      <React.StrictMode>
        <div className="react-root">
          <App />
          <DeveloperInspector />
        </div>
      </React.StrictMode>
    );
  });
} else {
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}
