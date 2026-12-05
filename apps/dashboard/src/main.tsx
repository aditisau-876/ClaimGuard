
import {
  StrictMode,
  useCallback,
  useEffect,
  useState,
} from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import AnalysisWorkspace from "./AnalysisWorkspace";
import LiveChecksWorkspace from "./LiveChecksWorkspace";

import "./styles.css";
import "./analysis-workspace.css";
import "./live-checks.css";
import "./product-navigation.css";

type ProductPage = "dashboard" | "analysis" | "live-checks";

const PAGE_PATHS: Record<ProductPage, string> = {
  dashboard: "/",
  analysis: "/analysis",
  "live-checks": "/live-checks",
};

function getPageFromPath(pathname: string): ProductPage {
  const normalizedPath = pathname.replace(/\/+$/, "") || "/";

  if (normalizedPath === "/analysis") {
    return "analysis";
  }

  if (normalizedPath === "/live-checks") {
    return "live-checks";
  }

  return "dashboard";
}

function ProductNavigation({
  activePage,
  onNavigate,
}: {
  activePage: ProductPage;
  onNavigate: (page: ProductPage) => void;
}) {
  const navigationItems: {
    id: ProductPage;
    label: string;
  }[] = [
    {
      id: "dashboard",
      label: "Dashboard",
    },
    {
      id: "analysis",
      label: "Inspector & Builder",
    },
    {
      id: "live-checks",
      label: "Live Checks",
    },
  ];

  return (
    <header className="cg-product-header">
      <div className="cg-product-header-inner">
        <div className="cg-product-brand">
          <div className="cg-product-brand-mark">CG</div>

          <div className="cg-product-brand-copy">
            <div className="cg-product-brand-name">
              ClaimGuard
            </div>

            <div className="cg-product-brand-tagline">
              Stellar Balance Safety
            </div>
          </div>
        </div>

        <nav
          className="cg-product-nav"
          aria-label="Main navigation"
        >
          {navigationItems.map((item) => {
            const isActive = activePage === item.id;

            return (
              <button
                key={item.id}
                type="button"
                className="cg-product-nav-button"
                aria-current={isActive ? "page" : undefined}
                onClick={() => onNavigate(item.id)}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}

function ClaimGuardApplication() {
  const [activePage, setActivePage] = useState<ProductPage>(() =>
    getPageFromPath(window.location.pathname),
  );

  const navigate = useCallback((page: ProductPage) => {
    const nextPath = PAGE_PATHS[page];

    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, "", nextPath);
    }

    setActivePage(page);
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    const handleBrowserNavigation = () => {
      setActivePage(getPageFromPath(window.location.pathname));
    };

    window.addEventListener("popstate", handleBrowserNavigation);

    return () => {
      window.removeEventListener("popstate", handleBrowserNavigation);
    };
  }, []);

  useEffect(() => {
    const pageTitles: Record<ProductPage, string> = {
      dashboard: "Dashboard",
      analysis: "Inspector & Builder",
      "live-checks": "Live Checks",
    };

    document.title = `${pageTitles[activePage]} | ClaimGuard`;
  }, [activePage]);

  return (
    <div className="cg-product-shell">
      <ProductNavigation
        activePage={activePage}
        onNavigate={navigate}
      />

      <main className="cg-product-main">
        {activePage === "dashboard" && <App />}

        {activePage === "analysis" && <AnalysisWorkspace />}

        {activePage === "live-checks" && <LiveChecksWorkspace />}
      </main>

      <footer className="cg-product-footer">
        <strong>ClaimGuard</strong>
        {" "}· Protect every claim. Prevent permanent lockouts.
        {" "}· Stellar claimable balance safety
      </footer>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ClaimGuardApplication />
  </StrictMode>,
);
