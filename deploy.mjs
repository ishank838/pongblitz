import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const versions = ['agy', 'cursor'];
const configPath = new URL('./deploy.config.json', import.meta.url);
const wranglerPath = new URL('./wrangler.jsonc', import.meta.url);

const config = JSON.parse(readFileSync(configPath, 'utf8'));
const requested = process.argv[2];
const version = requested || config.version;

if (!versions.includes(version)) {
  console.error(`Version must be one of: ${versions.join(', ')}`);
  process.exit(1);
}

const directory = `./${version}`;
if (!existsSync(new URL(`./${version}/index.html`, import.meta.url))) {
  console.error(`${directory}/index.html is missing`);
  process.exit(1);
}

if (config.version !== version) {
  config.version = version;
  writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n');
}

const wrangler = readFileSync(wranglerPath, 'utf8').replace(
  /"directory"\s*:\s*"[^"]*"/,
  `"directory": "${directory}"`
);
writeFileSync(wranglerPath, wrangler);

console.log(`Deploying ${version} to Cloudflare Workers (${directory})`);

const result = spawnSync('npx', ['wrangler', 'deploy'], {
  stdio: 'inherit',
});

process.exit(result.status ?? 1);
