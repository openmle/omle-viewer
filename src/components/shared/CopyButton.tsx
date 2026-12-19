import { useEffect, useRef, useState } from 'react';
import './CopyButton.css';

interface Props {
  label: string;
  text?: string;
  getText: () => string;
  disabled?: boolean;
}

async function copyText(text: string) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  // Some local or embedded pages don't expose the asynchronous Clipboard API.
  const previous = document.activeElement;
  const field = document.createElement('textarea');
  field.value = text;
  field.readOnly = true;
  field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  document.body.appendChild(field);
  try {
    field.select();
    if (!document.execCommand('copy')) throw new Error('Copy unavailable');
  } finally {
    field.remove();
    if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
  }
}

export function CopyButton({ label, text, getText, disabled }: Props) {
  const [status, setStatus] = useState<'copied' | 'failed'>();
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await copyText(getText());
      setStatus('copied');
    } catch {
      setStatus('failed');
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setStatus(undefined), 2000);
  };
  const message = status === 'copied' ? 'Copied' : status === 'failed' ? 'Copy failed. Check clipboard access.' : '';
  return (
    <button type="button" className="copy-button" data-status={status}
      title={message || label} aria-label={label} disabled={disabled} onClick={copy}>
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor"
        strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {status === 'copied' ? <path d="M2.5 8.5 6 12l7.5-8" />
          : status === 'failed' ? <path d="M4 4l8 8M12 4l-8 8" />
          : <><rect x="5.5" y="5.5" width="9" height="9" rx="1.5" /><path d="M10.5 3.2V3A1.5 1.5 0 0 0 9 1.5H3A1.5 1.5 0 0 0 1.5 3v6A1.5 1.5 0 0 0 3 10.5h.2" /></>}
      </svg>
      {text && <span className="copy-caption">{text}</span>}
      <span className="copy-feedback" role="status">{message}</span>
    </button>
  );
}
