/** The shortcut that sends a message, written the way this computer writes it. */
export const SEND_KEYS =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform ?? "")
    ? "⌘Return"
    : "Ctrl+Enter";
