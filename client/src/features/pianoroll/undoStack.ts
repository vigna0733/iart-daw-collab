/**
 * Minimal undo/redo stack for immutable clip snapshots.
 *
 * `push` records a new present; `undo`/`redo` walk it. Pushing after an undo
 * drops the redo branch, which is the usual editor behaviour.
 */
export class EditHistory<T> {
  private past: T[] = [];
  private future: T[] = [];
  private present: T;

  constructor(initial: T) {
    this.present = initial;
  }

  current(): T {
    return this.present;
  }

  canUndo(): boolean {
    return this.past.length > 0;
  }

  canRedo(): boolean {
    return this.future.length > 0;
  }

  push(next: T): void {
    this.past.push(this.present);
    this.present = next;
    this.future = [];
  }

  undo(): T | null {
    const previous = this.past.pop();
    if (previous === undefined) {
      return null;
    }
    this.future.push(this.present);
    this.present = previous;
    return this.present;
  }

  redo(): T | null {
    const next = this.future.pop();
    if (next === undefined) {
      return null;
    }
    this.past.push(this.present);
    this.present = next;
    return this.present;
  }

  reset(next: T): void {
    this.past = [];
    this.future = [];
    this.present = next;
  }
}
