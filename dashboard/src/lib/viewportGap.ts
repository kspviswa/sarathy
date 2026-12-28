/**
 * An app opened from the iPhone Home Screen with a see-through status bar can be told
 * the screen is shorter than it is, by exactly the height of that bar. The app is drawn
 * from the very top, so the missing part shows as an empty band under the tab bar.
 *
 * The band is measured, never assumed: nothing changes on a device that reports its
 * height correctly, in a browser tab, or while the keyboard is up.
 */
export function viewportGap(screenHeight: number, viewHeight: number, statusBar: number): number {
  const gap = screenHeight - viewHeight;
  return statusBar > 0 && Math.abs(gap - statusBar) <= 4 ? gap : 0;
}

function statusBarHeight(): number {
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;visibility:hidden;height:env(safe-area-inset-top)";
  document.body.appendChild(probe);
  const height = probe.offsetHeight;
  probe.remove();
  return height;
}

export function installViewportGapFix(): void {
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone;
  if (!standalone) return;
  const root = document.documentElement;
  const measure = () => {
    // iOS keeps screen.height at the upright height when the device is turned.
    const upright = window.innerHeight > window.innerWidth;
    const gap = upright
      ? viewportGap(window.screen.height, root.clientHeight, statusBarHeight())
      : 0;
    if (gap) {
      root.style.setProperty("--app-height", `${window.screen.height}px`);
      root.style.setProperty("--view-gap", `${gap}px`);
    } else {
      root.style.removeProperty("--view-gap");
      // The view can settle at full height once the app asks for it: keep asking.
      if (!upright || root.clientHeight > window.screen.height) {
        root.style.removeProperty("--app-height");
      }
    }
  };
  measure();
  window.addEventListener("resize", measure);
}
