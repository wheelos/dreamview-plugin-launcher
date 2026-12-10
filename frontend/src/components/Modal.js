import React from 'react';

// Modal shell owned by the plugin: focus trap, Esc to close, restore focus.
// The trap is installed ONCE on mount: the app re-renders on every 1 Hz
// status tick, and re-running the effect would steal focus from an open
// native <select> (the popup closes immediately) or from a text input.
export default function Modal({ title, subtitle, onClose, children, footer, wide }) {
  const ref = React.useRef(null);
  const previous = React.useRef(null);
  const closeRef = React.useRef(onClose);
  closeRef.current = onClose;

  React.useEffect(() => {
    previous.current = document.activeElement;
    const node = ref.current;
    const focusable = () => Array.from(node.querySelectorAll(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    )).filter((el) => !el.disabled && el.offsetParent !== null);
    const first = focusable()[0];
    if (first) first.focus();
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) return;
      const index = items.indexOf(document.activeElement);
      if (event.shiftKey && (index <= 0)) {
        event.preventDefault();
        items[items.length - 1].focus();
      } else if (!event.shiftKey && index === items.length - 1) {
        event.preventDefault();
        items[0].focus();
      }
    };
    node.addEventListener('keydown', onKey);
    return () => {
      node.removeEventListener('keydown', onKey);
      if (previous.current && previous.current.focus) previous.current.focus();
    };
  }, []);

  return (
    <div className="launcher-overlay" data-dv-plugin="wheelos.launcher">
      <div className="launcher-overlay-backdrop" onClick={onClose} />
      <div
        className={`launcher-modal ${wide ? 'wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={ref}
      >
        <div className="launcher-modal-head">
          <div className="launcher-title">
            <span>{title}</span>
            {subtitle && <small>{subtitle}</small>}
          </div>
          <button type="button" className="launcher-close" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="launcher-modal-body">{children}</div>
        {footer && <div className="launcher-modal-foot">{footer}</div>}
      </div>
    </div>
  );
}
