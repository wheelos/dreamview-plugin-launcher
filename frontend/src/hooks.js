import React from 'react';
import runtime from './runtime';

export function useLauncher() {
  const [snap, setSnap] = React.useState(runtime.snapshot());
  React.useEffect(() => runtime.subscribe(setSnap), []);
  return [snap, runtime];
}
