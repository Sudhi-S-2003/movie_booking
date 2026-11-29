import { create } from 'zustand';

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmText?: string;
  cancelText?: string;
  /** danger = destructive (red button), warning, info. */
  tone?: 'danger' | 'warning' | 'info';
}

interface ConfirmState {
  request: (ConfirmOptions & { resolve: (ok: boolean) => void }) | null;
  open: (opts: ConfirmOptions) => Promise<boolean>;
  settle: (ok: boolean) => void;
}

export const useConfirmStore = create<ConfirmState>((set, get) => ({
  request: null,
  open: (opts) => new Promise<boolean>((resolve) => {
    get().request?.resolve(false); // only one dialog at a time
    set({ request: { ...opts, resolve } });
  }),
  settle: (ok) => {
    get().request?.resolve(ok);
    set({ request: null });
  },
}));

/**
 * Themed replacement for window.confirm():
 *   if (!(await confirmDialog({ title: 'Delete post?', tone: 'danger' }))) return;
 * Rendered by <ConfirmHost /> (mounted once in App).
 */
export const confirmDialog = (opts: ConfirmOptions) => useConfirmStore.getState().open(opts);
