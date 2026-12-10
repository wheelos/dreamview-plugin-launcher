import runtime from './runtime';
import './style.css';

const plugin = {
  async activate(host) {
    runtime.activate(host);
  },
  async deactivate() {
    runtime.deactivate();
  },
};

export default plugin;
