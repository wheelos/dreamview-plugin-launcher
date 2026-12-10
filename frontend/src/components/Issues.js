import React from 'react';
import { issueCounts } from '../conf';

// Validation issues: severity + affected element + plain message + locate.
export default function Issues({ issues, onLocate, compact }) {
  const list = issues || [];
  const counts = issueCounts(list);
  if (!list.length) {
    return compact ? null : (
      <div className="launcher-issues ok">No validation issues.</div>
    );
  }
  const ordered = [...list].sort((a, b) =>
    (a.severity === 'error' ? 0 : 1) - (b.severity === 'error' ? 0 : 1));
  return (
    <div className={`launcher-issues ${counts.errors ? 'has-error' : 'has-warning'}`}>
      <div className="launcher-issues-head">
        {counts.errors > 0 && <span className="launcher-issue-count error">{counts.errors} error{counts.errors > 1 ? 's' : ''}</span>}
        {counts.warnings > 0 && <span className="launcher-issue-count warning">{counts.warnings} warning{counts.warnings > 1 ? 's' : ''}</span>}
      </div>
      <ul>
        {ordered.map((issue, i) => (
          <li key={`${issue.path}-${i}`} className={`launcher-issue ${issue.severity}`}>
            <span className="launcher-issue-sev" aria-hidden="true" />
            <div className="launcher-issue-body">
              <span className="launcher-issue-msg">{issue.message}</span>
              {issue.path && <code className="launcher-issue-path">{issue.path}</code>}
            </div>
            {onLocate && issue.path && (
              <button type="button" className="launcher-link" onClick={() => onLocate(issue)}>
                Locate
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
