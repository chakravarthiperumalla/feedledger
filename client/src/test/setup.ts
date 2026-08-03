import '@testing-library/jest-dom/vitest';

// jsdom does not implement ResizeObserver. recharts' <ResponsiveContainer> (used
// by the Dashboard's monthly chart) needs one to mount at all -- without this
// stub every test that renders it crashes with an uncaught "ResizeObserver is
// not defined", which React 19 treats as fatal and unmounts the whole tree.
if (typeof globalThis.ResizeObserver === 'undefined') {
  class ResizeObserverStub {
    observe() {}

    unobserve() {}

    disconnect() {}
  }
  globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
}

// jsdom also reports every element as 0x0 (no real layout engine). recharts'
// <ResponsiveContainer> reads `getBoundingClientRect()` and refuses to render
// its children at all into a zero-sized box, so the Dashboard's chart would
// silently render empty in every test. No test in this app inspects real
// element geometry, so a fixed non-zero rect is safe app-wide.
Element.prototype.getBoundingClientRect = () => ({
  width: 800,
  height: 400,
  top: 0,
  left: 0,
  bottom: 400,
  right: 800,
  x: 0,
  y: 0,
  toJSON() {},
});
