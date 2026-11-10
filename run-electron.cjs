const { spawn } = require('child_process');
const electron = require('electron');
const path = require('path');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electron, [path.join(__dirname, '.')], {
  stdio: 'ignore',
  env,
  detached: true,
});

child.unref();
console.log('Notch Prompter launched successfully!');
process.exit(0);
