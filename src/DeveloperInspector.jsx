import { useEffect, useRef, useState } from "react";
import "./DeveloperInspector.css";

const sourceFiles = import.meta.glob("/src/**/*.{js,jsx}", {
  eager: true,
  import: "default",
  query: "?raw"
});

const sourceTargets = [
  { selector: ".transaction-dialog", file: "src/App.jsx", component: "TransactionDialog", needle: "function TransactionDialog(" },
  { selector: ".auth-card", file: "src/App.jsx", component: "AuthScreen", needle: "function AuthScreen(" },
  { selector: ".transaction-icon", file: "src/App.jsx", component: "TransactionIcon", needle: "function TransactionIcon(" },
  { selector: "svg", file: "src/App.jsx", component: "Icon", needle: "function Icon(" },
  { selector: ".summary-card", file: "src/App.jsx", component: "SummaryCard", needle: "function SummaryCard(" },
  { selector: ".sidebar", file: "src/App.jsx", component: "Sidebar", needle: 'className="sidebar"' },
  { selector: ".topbar", file: "src/App.jsx", component: "Topbar", needle: 'className="topbar"' },
  { selector: ".welcome-row", file: "src/App.jsx", component: "DashboardHeader", needle: 'className="welcome-row"' },
  { selector: ".summary-grid", file: "src/App.jsx", component: "SummaryCards", needle: 'className="summary-grid"' },
  { selector: ".transaction-row", file: "src/App.jsx", component: "TransactionRow", needle: 'className="transaction-row"' },
  { selector: ".transactions-panel", file: "src/App.jsx", component: "TransactionList", needle: 'className="panel transactions-panel"' },
  { selector: ".empty-state", file: "src/App.jsx", component: "EmptyState", needle: 'className="empty-state"' },
  { selector: ".category-row", file: "src/App.jsx", component: "SpendingCategoryRow", needle: 'className="category-row"' },
  { selector: ".insight-panel", file: "src/App.jsx", component: "SpendingInsights", needle: 'className="panel insight-panel"' },
  { selector: ".page-footer", file: "src/App.jsx", component: "PageFooter", needle: 'className="page-footer"' },
  { selector: ".app-shell", file: "src/App.jsx", component: "App", needle: "function App(" },
  { selector: ".react-root", file: "src/main.jsx", component: "ReactRoot", needle: "root.render(" }
];

function findSource({ file, component, needle }) {
  const source = sourceFiles[`/${file}`];
  if (!source) return { line: 1, code: "Source file not found." };
  const lines = source.split(/\r?\n/);
  const index = lines.findIndex((line) => line.includes(needle));
  if (index < 0) return { line: 1, code: "Component source location not found." };

  const firstLine = Math.max(0, index - 1);
  const lastLine = Math.min(lines.length, firstLine + 7);
  return {
    line: index + 1,
    code: lines.slice(firstLine, lastLine)
      .map((line, offset) => `${String(firstLine + offset + 1).padStart(3, " ")}  ${line}`)
      .join("\n")
  };
}

function getTarget(target) {
  if (!(target instanceof Element)) return null;
  if (target.closest(".dev-inspector")) return null;
  let element = target;
  while (element) {
    const source = sourceTargets.find(({ selector }) => element.matches(selector));
    if (source) return source;
    element = element.parentElement;
  }
  return null;
}

export default function DeveloperInspector() {
  const [active, setActive] = useState(false);
  const [target, setTarget] = useState(null);
  const [position, setPosition] = useState({ left: 12, top: 12 });

  useEffect(() => {
    function setInspectorActive(value) {
      setActive(value);
      if (!value) setTarget(null);
    }

    function onKeyDown(event) {
      if (event.key === "Escape") {
        setInspectorActive(false);
        return;
      }
      if (event.altKey && event.ctrlKey && event.shiftKey) setInspectorActive(true);
    }

    function onKeyUp(event) {
      if (!(event.altKey && event.ctrlKey && event.shiftKey)) setInspectorActive(false);
    }

    function onPointerMove(event) {
      if (!(event.altKey && event.ctrlKey && event.shiftKey)) return;
      setInspectorActive(true);
      const nextTarget = getTarget(event.target);
      setTarget(nextTarget);
      setPosition({
        left: Math.max(12, Math.min(event.clientX + 16, window.innerWidth - 352)),
        top: Math.max(12, Math.min(event.clientY + 16, window.innerHeight - 190))
      });
    }

    function onBlur() {
      setInspectorActive(false);
    }

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  if (!active) return null;
  const source = target ? findSource(target) : null;

  return (
    <aside className="dev-inspector" style={{ left: position.left, top: position.top }} aria-live="polite">
      <div className="dev-inspector-heading">
        <span>DEV INSPECTOR</span>
        <kbd>Alt + Ctrl + Shift</kbd>
      </div>
      {target ? (
        <>
          <div className="dev-inspector-component">{target.component}</div>
          <div className="dev-inspector-location">{target.file}:{source.line}</div>
          <pre><code>{source.code}</code></pre>
        </>
      ) : (
        <p className="dev-inspector-hint">Arahkan kursor ke bagian UI yang ingin diperiksa.</p>
      )}
      <div className="dev-inspector-footer">Lepaskan tombol atau tekan Esc untuk menutup</div>
    </aside>
  );
}
