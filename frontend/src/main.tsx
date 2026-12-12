import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@/styles/globals.css";
import { App } from "@/App";
import { warnMockModeOnce } from "@/lib/config";

warnMockModeOnce();

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Root container '#root' was not found in index.html.");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
