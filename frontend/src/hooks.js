import React from 'react';
import runtime from './runtime';
import confStore from './conf';

export function useLauncher() {
  const [snap, setSnap] = React.useState(runtime.snapshot());
  React.useEffect(() => runtime.subscribe(setSnap), []);
  return [snap, runtime];
}

export function useConf() {
  const [snap, setSnap] = React.useState(confStore.snapshot());
  React.useEffect(() => confStore.subscribe(setSnap), []);
  return [snap, confStore];
}
