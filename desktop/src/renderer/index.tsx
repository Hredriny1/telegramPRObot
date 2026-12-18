import { createRoot } from "react-dom/client";
import logo from "@/assets/images/logo.png";
import App from "./App";
import "./i18n";
import { Suspense, Component, type ReactNode } from "react";

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 20, color: "red", fontFamily: "monospace" }}>
          <h2>Error</h2>
          <pre>{this.state.error.message}</pre>
          <pre>{this.state.error.stack}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}

const container = document.getElementById("root") as HTMLElement;
const root = createRoot(container);

root.render(
  <ErrorBoundary>
    <Suspense
      fallback={
        <div style={{ width: "100vw", height: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#1a1a1a", color: "#fff" }}>
          <div>Loading...</div>
        </div>
      }
    >
      <App />
    </Suspense>
  </ErrorBoundary>
);

if (window.bridge?.renderer?.show) {
  window.bridge.renderer.show().catch(() => {});
}
