#!/usr/bin/env node
/**
 * apply.mjs — 将 smart-sidebar mod 幂等注入/移除 ~/.gemini/antigravity/theme-patch/user/
 * 仅操作 /* __AG_MOD_SMART_SIDEBAR_START__ * / .. /* __AG_MOD_SMART_SIDEBAR_END__ * / 区块，
 * 绝不修改其它已有用户定制内容（如 Quota Bar）。
 *
 * 用法：
 *   node mods/smart-sidebar/apply.mjs
 *   node mods/smart-sidebar/apply.mjs --remove
 *   node mods/smart-sidebar/apply.mjs --target-dir <user目录路径>
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const START_MARKER = '/* __AG_MOD_SMART_SIDEBAR_START__ */';
const END_MARKER = '/* __AG_MOD_SMART_SIDEBAR_END__ */';

const DEFAULT_CONFIG_SECTION = {
  enabled: true,
  recentFinishMinutes: 10,
  dedupePinned: true,
  keywords: ['todo', 'toread', 'toreview', 'suspended', 'wip', 'doing', 'blocked', 'waiting']
};

function getArg(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  return fallback;
}

const isRemove = process.argv.includes('--remove');
const defaultTargetDir = path.join(os.homedir(), '.gemini', 'antigravity', 'theme-patch', 'user');
const targetDir = path.resolve(getArg('--target-dir', defaultTargetDir));

function upsertMarkedBlock(existing, blockContent) {
  const startIdx = existing.indexOf(START_MARKER);
  const endIdx = existing.indexOf(END_MARKER);
  const wrapped = `${START_MARKER}\n${blockContent.trimEnd()}\n${END_MARKER}`;

  if (startIdx !== -1 && endIdx !== -1 && endIdx >= startIdx) {
    const before = existing.slice(0, startIdx).replace(/\s+$/, '');
    const after = existing.slice(endIdx + END_MARKER.length).replace(/^\s+/, '');
    const parts = [before, wrapped, after].filter(Boolean);
    return { text: `${parts.join('\n\n')}\n`, status: 'updated' };
  }
  const trimmed = existing.replace(/\s+$/, '');
  const text = trimmed ? `${trimmed}\n\n${wrapped}\n` : `${wrapped}\n`;
  return { text, status: 'installed' };
}

function removeMarkedBlock(existing) {
  const startIdx = existing.indexOf(START_MARKER);
  const endIdx = existing.indexOf(END_MARKER);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    return { text: existing, status: 'not-present' };
  }
  const before = existing.slice(0, startIdx).replace(/\s+$/, '');
  const after = existing.slice(endIdx + END_MARKER.length).replace(/^\s+/, '');
  const parts = [before, after].filter(Boolean);
  return { text: parts.length ? `${parts.join('\n\n')}\n` : '', status: 'removed' };
}

fs.mkdirSync(targetDir, { recursive: true });
const customJsPath = path.join(targetDir, 'custom.js');
const customCssPath = path.join(targetDir, 'custom.css');
const configJsonPath = path.join(targetDir, 'config.json');

const prevJs = fs.existsSync(customJsPath) ? fs.readFileSync(customJsPath, 'utf8') : '';
const prevCss = fs.existsSync(customCssPath) ? fs.readFileSync(customCssPath, 'utf8') : '';

let jsRes;
let cssRes;
let cfgStatus = 'unchanged';

if (isRemove) {
  jsRes = removeMarkedBlock(prevJs);
  cssRes = removeMarkedBlock(prevCss);
} else {
  const modJs = fs.readFileSync(path.join(__dirname, 'smart-sidebar.js'), 'utf8');
  const modCss = fs.readFileSync(path.join(__dirname, 'smart-sidebar.css'), 'utf8');
  jsRes = upsertMarkedBlock(prevJs, modJs);
  cssRes = upsertMarkedBlock(prevCss, modCss);

  if (fs.existsSync(configJsonPath)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(configJsonPath, 'utf8'));
      if (cfg && typeof cfg === 'object' && !Array.isArray(cfg)) {
        if (!('smartSidebar' in cfg)) {
          cfg.smartSidebar = DEFAULT_CONFIG_SECTION;
          fs.writeFileSync(configJsonPath, `${JSON.stringify(cfg, null, 2)}\n`, 'utf8');
          cfgStatus = 'added-default';
        } else {
          cfgStatus = 'preserved';
        }
      }
    } catch {
      cfgStatus = 'invalid-json-skipped';
    }
  } else {
    cfgStatus = 'missing';
  }
}

fs.writeFileSync(customJsPath, jsRes.text, 'utf8');
fs.writeFileSync(customCssPath, cssRes.text, 'utf8');

console.log(
  JSON.stringify(
    {
      ok: true,
      targetDir,
      action: isRemove ? 'remove' : 'apply',
      customJs: { path: customJsPath, status: jsRes.status, bytes: Buffer.byteLength(jsRes.text, 'utf8') },
      customCss: { path: customCssPath, status: cssRes.status, bytes: Buffer.byteLength(cssRes.text, 'utf8') },
      configJson: { path: configJsonPath, status: cfgStatus }
    },
    null,
    2
  )
);
