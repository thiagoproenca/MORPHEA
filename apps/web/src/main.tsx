import { start } from "@morphea/app";
import { webPlatform } from "./platform";
import "./styles.css";

start(webPlatform, document.getElementById("root") as HTMLElement);
