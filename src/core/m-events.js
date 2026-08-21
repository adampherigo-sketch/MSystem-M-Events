export const MEvents = Object.freeze({
  id: 'm-events',
  name: 'M-Events',
  version: '0.1.0',

  init() {
    return {
      id: this.id,
      version: this.version,
      ready: true
    };
  }
});
