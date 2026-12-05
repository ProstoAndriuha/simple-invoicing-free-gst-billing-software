import { describe, expect, it } from 'vitest';
import { createPressGate } from './afterPointerRelease';

/* #1373: the hint under the item box waits for a press to end. No DOM: a plain EventTarget stands in for document. */
function setup() {
  const target = new EventTarget();
  const tasks: Array<() => void> = [];
  const gate = createPressGate(target, (fn) => { tasks.push(fn); });
  const fire = (name: string) => target.dispatchEvent(new Event(name));
  const flush = () => { while (tasks.length) tasks.shift()!(); };
  return { gate, fire, flush, target };
}

describe('createPressGate', () => {
  it('runs at once when no mouse press is in progress (Tab, Shift+Tab)', () => {
    const { gate } = setup();
    const ran: string[] = [];
    gate.run(1, () => ran.push('hint'));
    expect(ran).toEqual(['hint']);
  });

  it('holds the work from mousedown until after mouseup and the click, then runs it', () => {
    const { gate, fire, flush } = setup();
    const order: string[] = [];
    fire('mousedown');
    gate.run(1, () => order.push('hint'));
    expect(order).toEqual([]);
    fire('mouseup');
    order.push('click');
    expect(order).toEqual(['click']);
    flush();
    expect(order).toEqual(['click', 'hint']);
    expect(gate.pressed()).toBe(false);
  });

  it('works when the pointer is already up at blur, as on touch (mousedown, blur, mouseup)', () => {
    const { gate, fire, flush } = setup();
    const ran: string[] = [];
    fire('mousedown');
    gate.run(7, () => ran.push('hint'));
    fire('mouseup');
    flush();
    expect(ran).toEqual(['hint']);
  });

  it('still ends when the press is dragged away or cancelled', () => {
    for (const ending of ['dragend', 'pointercancel']) {
      const { gate, fire, flush } = setup();
      const ran: string[] = [];
      fire('mousedown');
      gate.run(1, () => ran.push('hint'));
      fire(ending);
      flush();
      expect(ran).toEqual(['hint']);
    }
  });

  it('ends on a right-click whose context menu gives no mouseup', () => {
    const { gate, fire, flush } = setup();
    const ran: string[] = [];
    fire('mousedown');
    gate.run(1, () => ran.push('hint'));
    fire('contextmenu');
    flush();
    expect(ran).toEqual(['hint']);
    expect(gate.pressed()).toBe(false);
  });

  it('does not stack two calls for the same line, and keeps lines apart', () => {
    const { gate, fire, flush } = setup();
    const ran: string[] = [];
    fire('mousedown');
    gate.run(1, () => ran.push('first'));
    gate.run(1, () => ran.push('second'));
    gate.run(2, () => ran.push('other line'));
    fire('mouseup');
    flush();
    expect(ran).toEqual(['second', 'other line']);
  });

  it('runs at once again after the press has ended', () => {
    const { gate, fire, flush } = setup();
    fire('mousedown');
    fire('mouseup');
    flush();
    const ran: string[] = [];
    gate.run(1, () => ran.push('hint'));
    expect(ran).toEqual(['hint']);
  });

  it('stops listening when disposed', () => {
    const { gate, fire } = setup();
    gate.dispose();
    fire('mousedown');
    expect(gate.pressed()).toBe(false);
  });
});
