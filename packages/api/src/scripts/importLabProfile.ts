import { resolve } from 'node:path';
import { applyLabProfile, previewLabProfile, readLabProfile } from '../labProfile.js';
import { db, migrate, seed } from '../db.js';

const [, , command, profilePath] = process.argv;

function usage() {
  console.error('Usage: npm --workspace @homelab-ledger/api run lab-profile -- <preview|apply> <profile.json>');
  process.exitCode = 1;
}

if (!command || !profilePath || !['preview', 'apply'].includes(command)) usage();
else {
  try {
    migrate();
    seed();
    const baseDir = process.env.INIT_CWD ?? process.cwd();
    const profile = await readLabProfile(resolve(baseDir, profilePath));
    const result = command === 'apply' ? applyLabProfile(profile) : previewLabProfile(profile);
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  } finally {
    db.close();
  }
}
