interface ConfirmDialogProps {
  title: string;
  message: string;
  isBusy?: boolean;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}

export function ConfirmDialog({
  title,
  message,
  isBusy = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
      <section
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-700 bg-slate-800 p-5 text-slate-100 shadow-xl"
      >
        <div>
          <h2 id="confirm-dialog-title" className="text-base font-bold text-slate-50">
            {title}
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-300">{message}</p>
        </div>
        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancel}
            className="rounded-xl border border-slate-600 px-4 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void onConfirm()}
            className="rounded-xl border border-rose-500/30 bg-rose-500/15 px-4 py-2 text-xs font-bold text-rose-300 transition hover:bg-rose-500/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isBusy ? 'Menghapus...' : 'Hapus'}
          </button>
        </div>
      </section>
    </div>
  );
}
