import type { PortSpec } from "../spec";
import { COMPONENT_SPECS } from "./components";
import { MODULE_SPECS } from "./modules";
import { PAGE_SPECS } from "./pages";

export const ALL_SPECS: PortSpec[] = [...MODULE_SPECS, ...COMPONENT_SPECS, ...PAGE_SPECS];