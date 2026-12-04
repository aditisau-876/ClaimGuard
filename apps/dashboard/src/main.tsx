import React from "react";
import ReactDOM from "react-dom/client";

import App from "./App";
import AnalysisWorkspace from "./AnalysisWorkspace";

import "./styles.css";
import "./analysis-workspace.css";

function ClaimGuardApplication() {
  const currentPath = window.location.pathname.replace(/\/+$/, "");

  if (currentPath === "/analysis") {
    return <AnalysisWorkspace />;
  }

  return (
    <>
      <App />

      <a href="/analysis" className="cg-floating-entry">
        <FileCode2Icon />
        Inspector & Builder
      </a>
    </>
  );
}

function FileCode2Icon() {
  return (
    <span aria-hidden="true" className="cg-floating-entry-icon">
      ↗
    </span>
  );
}

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("ClaimGuard dashboard root element was not found.");
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <ClaimGuardApplication />
  </React.StrictMode>,
);