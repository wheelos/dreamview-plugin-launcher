import React from 'react';
import Modal from './Modal';

export default function ConfirmDialog({
  title, message, items, confirmLabel, danger, busy, onConfirm, onCancel, children,
}) {
  return (
    <Modal
      title={title}
      onClose={busy ? () => {} : onCancel}
      footer={(
        <React.Fragment>
          <button type="button" className="launcher-secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className={danger ? 'launcher-danger' : 'launcher-primary'}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </React.Fragment>
      )}
    >
      <p className="launcher-confirm-message">{message}</p>
      {items && items.length > 0 && (
        <ul className="launcher-confirm-items">
          {items.map((item) => <li key={item}>{item}</li>)}
        </ul>
      )}
      {children}
    </Modal>
  );
}
