#!/usr/bin/env node

/**
 * lightfish-server CLI 入口点
 * 使用 Commander.js 定义命令行接口
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Command } from 'commander';
import { init } from './commands/init';
import { dev } from './commands/dev';
import { buildCommand as build } from './commands/build';
import { createDbCommand } from './commands/db';

function readPackageVersion(): string {
  try {
    const pkgPath = join(__dirname, '..', 'package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

const program = new Command();

program
  .name('lightfish-server')
  .description('CLI tool for lightfish server')
  .version(readPackageVersion());

program
  .command('init')
  .description('Initialize lightfish-server configuration and routes')
  .action(init);

program
  .command('dev')
  .description('Start development server')
  .action(dev);

program
  .command('build')
  .description('Build server for production')
  .action(build);

program.addCommand(createDbCommand());

program.parse(process.argv);