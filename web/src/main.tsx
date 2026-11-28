import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import "./tokens/tokens.css";
import "./tokens/global.css";

const container = document.getElementById("root");
if (!container) throw new Error("Missing #root container");

createRoot(container).render(<App />);
