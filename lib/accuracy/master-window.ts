// Sets or clears the "master from SportsCode XML (10s window)" marker on a master report text.
// Pure. Every other key and the layout (pretty or compact) stay as they were.
import { hasXmlWindowMarker, XML_WINDOW_KEY } from "./compare/grade";

/** The report text with the marker on or off. Text that is not a JSON object is returned unchanged. */
export function withXmlWindow(json: string, on: boolean): string {
  if (hasXmlWindowMarker(json) === on) return json;
  const text = json.replace(/^\uFEFF/, "");
  let root: Record<string, unknown>;
  try {
    root = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return json;
  }
  if (!root || typeof root !== "object" || Array.isArray(root)) return json;
  if (on) root[XML_WINDOW_KEY] = true;
  else delete root[XML_WINDOW_KEY];
  return /^\s*\{\s*\n/.test(text) ? JSON.stringify(root, null, 2) : JSON.stringify(root);
}
