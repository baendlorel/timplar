import { build } from './build.js';
import { publish } from './pub.js';

async function main() {
  const [, , cmd, who] = process.argv;

  if (cmd === 'build') {
    build(who ?? 'core');
  } else if (cmd === 'publish') {
    await publish(who);
  } else if (cmd === 'pubminor') {
    await publish(who, 'minor');
  } else if (cmd === 'pubmajor') {
    await publish(who, 'major');
  } else {
    console.error(`Usage: scripts/index.ts <build|publish|pubminor|pubmajor> [package]`);
    process.exitCode = 1;
  }
}

main();
