import { start } from "@morphea/app";
import { desktopPlatform } from "./platform";
import "./styles.css";

start(desktopPlatform, document.getElementById("root") as HTMLElement);
