import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import "./DeveloperInspector.css";

interface SourceTarget {
  selector: string;
  file: string;
  component: string;
  needle: string;
}

interface SourceLocation {
  line: number;
  code: string;
}

interface InspectorPosition {
  left: number;
  top: number;
}

const sourceFiles = import.meta.glob<string>("/src/**/*.{ts,tsx}", {
  eager: true,
  import: "default",
  query: "?raw"
});

const sourceTargets: SourceTarget[] = [
  { selector: 'dialog[aria-labelledby="wallet-dialog-title"]', file: "src/App.tsx", component: "WalletDialog", needle: "function WalletDialog(" },
  { selector: 'dialog[aria-labelledby="transfer-dialog-title"]', file: "src/App.tsx", component: "TransferDialog", needle: "function TransferDialog(" },
  { selector: ".transaction-dialog", file: "src/App.tsx", component: "TransactionDialog", needle: "function TransactionDialog(" },
  { selector: ".auth-card", file: "src/App.tsx", component: "AuthScreen", needle: "function AuthScreen(" },
  { selector: ".transaction-icon", file: "src/App.tsx", component: "TransactionIcon", needle: "function TransactionIcon(" },
  { selector: "svg", file: "src/App.tsx", component: "Icon", needle: "function Icon(" },
  { selector: ".summary-card", file: "src/App.tsx", component: "SummaryCard", needle: "function SummaryCard(" },
  { selector: ".wallet-card", file: "src/App.tsx", component: "WalletCard", needle: 'className="panel wallet-card"' },
  { selector: ".transfer-history", file: "src/App.tsx", component: "TransferHistory", needle: 'className="panel transfer-history"' },
  { selector: ".wallet-management", file: "src/App.tsx", component: "WalletManagement", needle: "function WalletManagement(" },
  { selector: ".sidebar", file: "src/App.tsx", component: "Sidebar", needle: 'className="sidebar"' },
  { selector: ".topbar", file: "src/App.tsx", component: "Topbar", needle: 'className="topbar"' },
  { selector: ".welcome-row", file: "src/App.tsx", component: "DashboardHeader", needle: 'className="welcome-row"' },
  { selector: ".summary-grid", file: "src/App.tsx", component: "SummaryCards", needle: 'className="summary-grid"' },
  { selector: ".transaction-row", file: "src/App.tsx", component: "TransactionRow", needle: 'className="transaction-row"' },
  { selector: ".transactions-panel", file: "src/App.tsx", component: "TransactionList", needle: 'className="panel transactions-panel"' },
  { selector: ".empty-state", file: "src/App.tsx", component: "EmptyState", needle: 'className="empty-state"' },
  { selector: ".category-row", file: "src/App.tsx", component: "SpendingCategoryRow", needle: 'className="category-row"' },
  { selector: ".insight-panel", file: "src/App.tsx", component: "SpendingInsights", needle: 'className="panel insight-panel"' },
  { selector: ".page-footer", file: "src/App.tsx", component: "PageFooter", needle: 'className="page-footer"' },
  { selector: ".app-shell", file: "src/App.tsx", component: "App", needle: "function App(" },
  { selector: ".react-root", file: "src/main.tsx", component: "ReactRoot", needle: "root.render(" }
];

function findSource({ file, needle }: SourceTarget): SourceLocation {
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

function getTarget(target: EventTarget | null): SourceTarget | null {
  if (!(target instanceof Element)) return null;
  if (target.closest(".dev-inspector")) return null;
  let element: Element | null = target;
  while (element) {
    const currentElement = element;
    const source = sourceTargets.find(({ selector }) => currentElement.matches(selector));
    if (source) return source;
    element = element.parentElement;
  }
  return null;
}

export default function DeveloperInspector() {
  const [active, setActive] = useState(false);
  const [target, setTarget] = useState<SourceTarget | null>(null);
  const [position, setPosition] = useState<InspectorPosition>({ left: 12, top: 12 });

  useEffect(() => {
    function setInspectorActive(value: boolean) {
      setActive(value);
      if (!value) setTarget(null);
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setInspectorActive(false);
        return;
      }
      if (event.altKey && event.ctrlKey && event.shiftKey) setInspectorActive(true);
    }

    function onKeyUp(event: KeyboardEvent) {
      if (!(event.altKey && event.ctrlKey && event.shiftKey)) setInspectorActive(false);
    }

    function onPointerMove(event: PointerEvent) {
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

  const inspectorStyle: CSSProperties = { left: position.left, top: position.top };
  return (
    <aside className="dev-inspector" style={inspectorStyle} aria-live="polite">
      <div className="dev-inspector-heading">
        <span>DEV INSPECTOR</span>
        <kbd>Alt + Ctrl + Shift</kbd>
      </div>
      {target && source ? (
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
