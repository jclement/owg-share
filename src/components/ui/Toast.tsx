import { useState, useCallback, createContext, useContext, type ReactNode } from "react";
import { X, CheckCircle, AlertCircle, Info } from "lucide-react";

interface Toast {
  id: string;
  type: "success" | "error" | "info";
  message: string;
}

interface ToastContextValue {
  toast: (type: Toast["type"], message: string) => void;
}

const ToastContext = createContext<ToastContextValue>({ toast: () => {} });

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const addToast = useCallback((type: Toast["type"], message: string) => {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ toast: addToast }}>
      {children}
      <div className="fixed bottom-4 left-4 right-4 sm:left-auto z-[60] flex flex-col gap-2 items-stretch sm:items-end" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="flex items-center gap-3 pl-3.5 pr-2.5 py-2.5 rounded-xl shadow-[0_12px_40px_rgba(0,0,0,0.3)] border border-line bg-surface text-fg sm:min-w-[300px] sm:max-w-md"
          >
            {t.type === "success" && <CheckCircle size={17} className="text-accent shrink-0" />}
            {t.type === "error" && <AlertCircle size={17} className="text-danger shrink-0" />}
            {t.type === "info" && <Info size={17} className="text-muted shrink-0" />}
            <span className="flex-1 text-sm">{t.message}</span>
            <button type="button" onClick={() => removeToast(t.id)} className="p-1 rounded-md text-muted hover:text-fg cursor-pointer" aria-label="Dismiss">
              <X size={15} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
