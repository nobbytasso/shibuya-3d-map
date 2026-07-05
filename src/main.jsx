import React from "react";
import { createRoot } from "react-dom/client";
import ShibuyaStation3DMap from "./ShibuyaStation3DMap.jsx";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ShibuyaStation3DMap />
  </React.StrictMode>
);
