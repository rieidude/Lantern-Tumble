// Tiny shared app context so the Phaser scene can reach the session and
// save without relying on Phaser boot-order callbacks.
export const ctx = {
  session: null,
  save: null,
};
