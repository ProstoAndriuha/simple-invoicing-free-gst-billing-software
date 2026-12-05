/**
 * Waits for a mouse press or finger tap to finish before showing something that
 * moves the page (#1373). The item box's "isn't saved as an item yet" hint
 * appears when the box loses focus, which on a press happens at mousedown. The
 * hint pushed the button under the pointer down, so the click landed on empty
 * space. Held until the click is done, the hint appears right after it.
 *
 * Tracks `mousedown` (not `pointerdown`): on touch the pointer is already up at
 * blur, but the mouse events still come in the order mousedown, blur, mouseup,
 * click. A keyboard move has no mousedown, so it runs at once. Pure of React so
 * it can be tested with a plain EventTarget.
 */
export type PressGate = {
  /** Runs `fn` now, or after the press that is in progress is released. A later call with the same key replaces the earlier one. */
  run: (key: string | number, fn: () => void) => void;
  /** True between a mousedown and the end of its click. */
  pressed: () => boolean;
  /** Stops listening. */
  dispose: () => void;
};

const CAPTURE = { capture: true };

export function createPressGate(target: EventTarget, defer: (fn: () => void) => void = (fn) => { setTimeout(fn, 0); }): PressGate {
  let down = false;
  let waiting = new Map<string | number, () => void>();

  /* After the click, which follows mouseup in the same task. */
  function release() {
    if (!down) return;
    defer(() => {
      down = false;
      const due = waiting;
      waiting = new Map();
      due.forEach((fn) => fn());
    });
  }

  const onDown = () => { down = true; };
  /* A press released outside the window, a drag that ended, a cancelled touch, or a right-click whose
     native menu took the mouseup still ends the press. */
  const endings = ['mouseup', 'dragend', 'pointercancel', 'contextmenu'] as const;
  target.addEventListener('mousedown', onDown, CAPTURE);
  endings.forEach((name) => target.addEventListener(name, release, CAPTURE));

  return {
    run(key, fn) {
      if (!down) { fn(); return; }
      waiting.set(key, fn);
    },
    pressed: () => down,
    dispose() {
      target.removeEventListener('mousedown', onDown, CAPTURE);
      endings.forEach((name) => target.removeEventListener(name, release, CAPTURE));
    },
  };
}

/* Listening from the moment this file loads: the press that makes the box lose
   focus has already started by the time the first hint is due. */
const pageGate: PressGate | null = typeof document === 'undefined' ? null : createPressGate(document);

/** Runs `fn` now, or after the press on the page that is in progress has ended. */
export function runAfterPress(key: string | number, fn: () => void): void {
  if (pageGate) pageGate.run(key, fn);
  else fn();
}

/** True while a mouse press or tap on the page is not finished. */
export function pressInProgress(): boolean {
  return pageGate?.pressed() ?? false;
}
