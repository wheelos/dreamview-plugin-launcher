import React from 'react';
import Modal from './Modal';
import runtime from '../runtime';

function formatSize(n) {
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// Container-filesystem picker, adapted from whl-mission-editor/file-browser.js:
// directory navigation (up / path entry), name search + extension filter,
// click a folder to open, click a file to select, double-click to confirm.
// The backend confines browsing to the apollo root.
export default function FilePicker({
  title, startPath, fileExt, initialPath, onConfirm, onCancel,
}) {
  const [currentPath, setCurrentPath] = React.useState('');
  const [parentPath, setParentPath] = React.useState(null);
  const [entries, setEntries] = React.useState([]);
  const [selected, setSelected] = React.useState(initialPath || '');
  const [pathInput, setPathInput] = React.useState('');
  const [filter, setFilter] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');

  const load = React.useCallback(async (path) => {
    setLoading(true);
    setError('');
    try {
      const r = await runtime.fsBrowse(path);
      if (r.is_file) {
        setSelected(r.current);
        setCurrentPath(r.parent || r.current);
        setParentPath(r.parent || null);
        setPathInput(r.parent || r.current);
        setEntries([]);
      } else {
        setCurrentPath(r.current);
        setParentPath(r.parent);
        setPathInput(r.current);
        setEntries(r.entries || []);
      }
    } catch (e) {
      setError(e.message || 'Cannot open path');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const initialDir = initialPath ? initialPath.replace(/\/[^/]*$/, '') : startPath;
    load(initialDir || startPath || '/apollo/modules');
  }, [load, initialPath, startPath]);

  const extOk = (name) => !fileExt || name.toLowerCase().endsWith(fileExt.toLowerCase());
  const query = filter.trim().toLowerCase();
  const visible = entries.filter((e) => {
    if (query && !e.name.toLowerCase().includes(query)) return false;
    if (e.type === 'file' && !extOk(e.name)) return false;
    return true;
  });

  const openEntry = (entry) => {
    if (entry.type === 'dir') {
      load(entry.path);
    } else {
      setSelected(entry.path);
    }
  };

  const confirm = () => {
    if (selected) onConfirm(selected);
  };

  const canConfirm = Boolean(selected) && (!fileExt || selected.toLowerCase().endsWith(fileExt.toLowerCase()));

  return (
    <Modal
      title={title || 'Select file'}
      subtitle={fileExt ? `Showing ${fileExt} files` : 'Container filesystem'}
      wide
      onClose={onCancel}
      footer={(
        <React.Fragment>
          <span className="launcher-fb-selected mono" title={selected}>
            {selected || 'No file selected'}
          </span>
          <button type="button" className="launcher-secondary" onClick={onCancel}>Cancel</button>
          <button type="button" className="launcher-primary" disabled={!canConfirm} onClick={confirm}>
            Confirm
          </button>
        </React.Fragment>
      )}
    >
      <div className="launcher-fb">
        <div className="launcher-fb-toolbar">
          <button type="button" className="launcher-icon-btn" aria-label="Up one level"
            disabled={!parentPath} onClick={() => parentPath && load(parentPath)}>↑</button>
          <input
            type="text" className="launcher-input mono launcher-fb-path" value={pathInput}
            onChange={(e) => setPathInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && pathInput.trim()) load(pathInput.trim()); }}
            aria-label="Path"
          />
          <button type="button" className="launcher-secondary small"
            onClick={() => pathInput.trim() && load(pathInput.trim())}>Go</button>
        </div>
        <input
          type="text" className="launcher-input launcher-fb-search" placeholder="Search this folder…"
          value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Search files"
        />
        {error && <div className="launcher-banner error">{error}</div>}
        <div className="launcher-fb-list" role="listbox" aria-label="Files">
          {loading && <div className="launcher-empty">Loading…</div>}
          {!loading && visible.length === 0 && (
            <div className="launcher-empty">{query ? 'No match in this folder.' : '(empty directory)'}</div>
          )}
          {!loading && visible.map((entry) => (
            <div
              key={entry.path}
              role="option"
              aria-selected={entry.path === selected}
              className={`launcher-fb-item ${entry.type} ${entry.path === selected ? 'selected' : ''}`}
              onClick={() => openEntry(entry)}
              onDoubleClick={() => { if (entry.type === 'file') { setSelected(entry.path); onConfirm(entry.path); } }}
            >
              <span className="launcher-fb-icon" aria-hidden="true">{entry.type === 'dir' ? '📁' : '📄'}</span>
              <span className="launcher-fb-name">{entry.name}</span>
              <span className="launcher-fb-meta mono">{entry.type === 'file' ? formatSize(entry.size) : ''}</span>
            </div>
          ))}
        </div>
        <div className="launcher-hint">Click a folder to open it; click a file to select; double-click a file to confirm.</div>
      </div>
    </Modal>
  );
}
