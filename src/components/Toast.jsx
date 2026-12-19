import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';

export default function Toast({ toast, onClose }) {
  if (!toast) return null;
  const Icon = toast.kind === 'success' ? CircleCheck : toast.kind === 'warn' ? CircleAlert : Info;
  return (
    <div className={`toast toast-${toast.kind || 'info'}`} role="status" aria-live="polite">
      <Icon size={17} className="toast-icon" />
      <span className="toast-message">{toast.message}</span>
      <button type="button" className="toast-close" onClick={onClose} aria-label="Dismiss notification">
        <X size={14} />
      </button>
    </div>
  );
}
