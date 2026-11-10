const { spawnSync } = require('child_process');
const electron = require('electron');
const path = require('path');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

spawnSync(electron, ['.'], {
  stdio: 'inherit',
  env,
  cwd: __dirname,
});
