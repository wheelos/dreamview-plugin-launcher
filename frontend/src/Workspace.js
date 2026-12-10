import LauncherDock from './components/LauncherDock';
import SummaryChip from './components/SummaryChip';

const workspace = {
  async onEnter() {},
  async onLeave() {},
  getSlots() {
    return [
      { slot: 'bottomDock', component: LauncherDock },
      { slot: 'statusBar', component: SummaryChip },
    ];
  },
};

export default workspace;
