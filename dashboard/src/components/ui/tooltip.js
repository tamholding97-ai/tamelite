"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

const DELAY_MS = 300;

/**
 * Hover / keyboard-focus tooltip. Spread `triggerProps` on the element and render `bubble` next to
 * it. The bubble is portalled to <body> with fixed positioning, so table scroll areas and panels
 * can't clip it. `content` falsy = no tooltip.
 */
export function useTooltip(content) {
  const id = useId();
  const [anchor, setAnchor] = useState(null); // DOMRect of the trigger while shown
  const timer = useRef(null);

  useEffect(() => {
    if (!anchor) return;
    const hide = () => setAnchor(null);
    // Positions are fixed to the viewport: hide rather than drift when the page moves
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, [anchor]);
  useEffect(() => () => clearTimeout(timer.current), []);

  if (!content) return { triggerProps: {}, bubble: null };

  const show = (event) => {
    const el = event.currentTarget;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setAnchor(el.getBoundingClientRect()), DELAY_MS);
  };
  const hide = () => {
    clearTimeout(timer.current);
    setAnchor(null);
  };

  const below = anchor && anchor.top < 44; // no room above: show underneath
  const bubble =
    anchor &&
    createPortal(
      <span
        role="tooltip"
        id={id}
        style={{
          position: "fixed",
          left: anchor.left + anchor.width / 2,
          top: below ? anchor.bottom + 6 : anchor.top - 6,
          transform: below ? "translateX(-50%)" : "translate(-50%, -100%)",
        }}
        className="pointer-events-none z-[100] max-w-64 rounded-md bg-ink px-2 py-1 text-center text-xs font-medium leading-snug text-white shadow-lg"
      >
        {content}
      </span>,
      document.body,
    );

  return {
    triggerProps: { onMouseEnter: show, onMouseLeave: hide, onFocus: show, onBlur: hide, onMouseDown: hide, "aria-describedby": anchor ? id : undefined },
    bubble,
  };
}

/** Wraps any element (links, tabs, custom controls) with a tooltip. */
export function Tooltip({ content, children }) {
  const { triggerProps, bubble } = useTooltip(content);
  const child = children;
  // Keep the child's own handlers working
  const merged = Object.fromEntries(
    Object.entries(triggerProps).map(([key, handler]) => [
      key,
      typeof handler === "function"
        ? (event) => {
            child.props[key]?.(event);
            handler(event);
          }
        : handler,
    ]),
  );
  return (
    <>
      <child.type {...child.props} {...merged} />
      {bubble}
    </>
  );
}
